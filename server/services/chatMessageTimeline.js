import crypto from 'node:crypto';
import { resourceNotFound } from '../utils/httpErrors.js';
import { withChatMutation } from './chatMutationQueue.js';
import { buildChatMessageTimeline } from '../../src/core/chats/chatMessageTimeline.js';
import { getChatMessageTimelinePath } from '../../src/core/chats/chatMessageTimelineLayout.js';
import {
  createCheckpointRecord,
  readSwipeCheckpoint,
  writeSwipeCheckpoint,
  normalizeCheckpointPath,
  normalizeCheckpointsIndex,
  messageHasAnySwipeCheckpoint,
  messageHasAnySwipeContinuation,
  collectChatCheckpointsIndex,
  collectChatBranchesIndex,
} from '../../src/core/chats/chatCheckpoints.js';
import { chatSwipeContinuationStore } from './chatSwipeContinuationStore.js';
import {
  resolveChatFilePath,
  readParsedJsonlChat,
  toCompactClientMessage,
  writeParsedJsonlChat,
  getChatWindow,
  invalidateChatSummaryFileCache,
} from './chatJsonlCodec.js';
import {
  getActiveSwipeId,
  canPersistSwipeContinuation,
  selectUserSwipeContinuation,
} from './chatSwipeContinuations.js';
import { ensureChatBackup } from './chatAttachmentsAndBackups.js';

export function hasAnyKnownCheckpoints(header, messages) {
  const headerList = header?.chat_metadata?.nexustavern_checkpoints;
  if (Array.isArray(headerList) && headerList.length > 0) return true;
  if (!Array.isArray(messages)) return false;
  for (let i = 0; i < messages.length; i += 1) {
    if (messageHasAnySwipeCheckpoint(messages[i])) return true;
  }
  return false;
}

export function hasAnySwipeContinuations(header, messages) {
  const headerBranches = header?.chat_metadata?.nexustavern_branches;
  if (Array.isArray(headerBranches) && headerBranches.length > 0) return true;
  if (!Array.isArray(messages)) return false;
  for (let i = 0; i < messages.length; i += 1) {
    if (messageHasAnySwipeContinuation(messages[i])) return true;
  }
  return false;
}

export async function syncChatCheckpointsHeader(
  header,
  messages,
  { continuationStore = chatSwipeContinuationStore, force = false } = {},
) {
  const safeHeader = header && typeof header === 'object' ? header : {};
  const needsCheckpoints = force || hasAnyKnownCheckpoints(safeHeader, messages);
  const needsBranches = force || hasAnySwipeContinuations(safeHeader, messages);
  if (!needsCheckpoints && !needsBranches) {
    return { header: safeHeader, checkpoints: [], branches: [] };
  }

  const loadContinuation = (reference) => continuationStore.load(reference);
  const checkpoints = needsCheckpoints
    ? await collectChatCheckpointsIndex(messages, { loadContinuation })
    : [];
  const branches = needsBranches
    ? await collectChatBranchesIndex(messages, { loadContinuation })
    : [];

  const nextMeta = { ...(safeHeader.chat_metadata || {}) };
  if (checkpoints.length > 0) {
    nextMeta.nexustavern_checkpoints = checkpoints;
  } else {
    delete nextMeta.nexustavern_checkpoints;
  }
  if (branches.length > 0) {
    nextMeta.nexustavern_branches = branches;
  } else {
    delete nextMeta.nexustavern_branches;
  }

  return {
    header: {
      ...safeHeader,
      chat_metadata: nextMeta,
    },
    checkpoints,
    branches,
  };
}

export async function applyTimelinePathSelection(
  messages,
  path,
  { continuationStore = chatSwipeContinuationStore } = {},
) {
  let changedPath = false;
  for (const selection of path) {
    const message = messages[selection.index];
    if (!message) throw new Error('Timeline path is no longer available');
    const swipes =
      Array.isArray(message.swipes) && message.swipes.length > 0
        ? message.swipes
        : [String(message.mes ?? '')];
    if (selection.swipeId < 0 || selection.swipeId >= swipes.length) {
      throw new Error('Timeline swipe variant is no longer available');
    }
    if (getActiveSwipeId(message) === selection.swipeId) continue;

    if (!canPersistSwipeContinuation(message, selection.index)) {
      if (messages.length > selection.index + 1) {
        throw new Error('Timeline message does not support continuation selection');
      }
      changedPath = true;
      message.swipe_id = selection.swipeId;
      message.mes = String(swipes[selection.swipeId] ?? '');
      message.send_date =
        message.swipe_info?.[selection.swipeId]?.send_date ?? message.send_date;
      continue;
    }

    const changed = await selectUserSwipeContinuation(
      messages,
      selection.index,
      selection.swipeId,
      continuationStore,
    );
    if (!changed) throw new Error('Timeline message does not support continuation selection');
    changedPath = true;
    message.swipe_id = selection.swipeId;
    message.mes = String(swipes[selection.swipeId] ?? '');
    message.send_date =
      message.swipe_info?.[selection.swipeId]?.send_date ?? message.send_date;
  }
  return changedPath;
}

function buildAnchoredChatWindow(avatarOrFolder, fileName, totalMessages, targetMessageIndex, options = {}) {
  const isGroup = Boolean(options.isGroup);
  const safeLimit = Math.max(1, Math.min(Number(options.limit) || 20, 100));
  const clampedTarget = Math.max(0, Math.min(Number(targetMessageIndex) || 0, Math.max(0, totalMessages - 1)));
  const needsAnchoredWindow = clampedTarget < totalMessages - safeLimit;
  const afterIndex = needsAnchoredWindow
    ? Math.max(0, clampedTarget - Math.floor(safeLimit / 3))
    : null;
  const windowData = getChatWindow(avatarOrFolder, {
    fileName,
    limit: safeLimit,
    afterIndex,
    isGroup,
  });
  return {
    ...windowData,
    targetMessageIndex: clampedTarget,
  };
}

/** Read only the requested chat and the continuation snapshots it references. */
export async function getChatMessageTimeline(avatarOrFolder, file, {
  continuationStore = chatSwipeContinuationStore,
  maxNodes = 100000,
  isGroup = false,
} = {}) {
  const { fileName, filePath } = resolveChatFilePath(avatarOrFolder, file, isGroup);
  const parsed = readParsedJsonlChat(filePath);
  if (!parsed) throw resourceNotFound();
  const timeline = await buildChatMessageTimeline(parsed.messages, {
    loadContinuation: (reference) => continuationStore.load(reference),
    projectMessage: toCompactClientMessage,
    maxNodes,
  });
  const checkpoints = normalizeCheckpointsIndex(
    parsed.header?.chat_metadata?.nexustavern_checkpoints,
  );
  const revision = crypto.createHash('sha256').update(JSON.stringify(parsed.messages)).digest('hex');
  return { fileName, revision, checkpoints, ...timeline };
}

/** Select an existing graph path with one atomic chat commit and return a window containing the target message. */
export async function selectChatMessageTimelineNode(avatarOrFolder, file, nodeId, options = {}) {
  return withChatMutation(resolveChatFilePath(avatarOrFolder, file, options.isGroup || false).filePath, async () => {
    const isGroup = Boolean(options.isGroup);
    const continuationStore = options.continuationStore || chatSwipeContinuationStore;
    const graph = await getChatMessageTimeline(avatarOrFolder, file, { ...options, continuationStore, isGroup });
    if (options.revision !== graph.revision) {
      throw new Error('Timeline has changed. Reopen it before selecting a continuation.');
    }
    const path = getChatMessageTimelinePath(graph, nodeId);
    const targetMessageIndex = path.at(-1)?.index ?? 0;
    const { fileName, filePath, chatFolder } = resolveChatFilePath(avatarOrFolder, file, isGroup);
    const parsed = readParsedJsonlChat(filePath);
    const messages = structuredClone(parsed.messages);
    const changedPath = await applyTimelinePathSelection(messages, path, { continuationStore });

    if (changedPath) {
      await ensureChatBackup(filePath, chatFolder, false);
      const current = readParsedJsonlChat(filePath);
      const revision = crypto.createHash('sha256').update(JSON.stringify(current.messages)).digest('hex');
      if (revision !== graph.revision) throw new Error('Chat changed while selecting a continuation');
      const synced = await syncChatCheckpointsHeader(parsed.header, messages, { continuationStore });
      await writeParsedJsonlChat(filePath, synced.header, messages);
      invalidateChatSummaryFileCache(filePath);
    }

    return buildAnchoredChatWindow(avatarOrFolder, fileName, messages.length, targetMessageIndex, {
      limit: options.limit,
      isGroup,
    });
  });
}

async function mutateSwipeAlongTimelinePath(
  slice,
  baseIndex,
  remainingPath,
  mutator,
  continuationStore,
) {
  if (!Array.isArray(remainingPath) || remainingPath.length === 0) {
    throw new Error('Empty checkpoint target path');
  }
  const step = remainingPath[0];
  const localOffset = step.index - baseIndex;
  if (localOffset < 0 || localOffset >= slice.length) {
    throw new Error('Checkpoint target message is out of bounds');
  }
  const msg = slice[localOffset];
  if (!msg || typeof msg !== 'object') {
    throw new Error('Checkpoint target message is invalid');
  }

  if (remainingPath.length === 1) {
    return mutator(msg, step.swipeId, step.index);
  }

  const activeSwipeId = getActiveSwipeId(msg);
  if (step.swipeId === activeSwipeId) {
    return mutateSwipeAlongTimelinePath(
      slice,
      baseIndex,
      remainingPath.slice(1),
      mutator,
      continuationStore,
    );
  }

  const ref = msg.swipe_info?.[step.swipeId]?.extra?.nexustavern?.continuation ?? null;
  if (!ref) {
    throw new Error('Checkpoint continuation snapshot is no longer available');
  }
  const tail = structuredClone(await continuationStore.load(ref));
  const result = await mutateSwipeAlongTimelinePath(
    tail,
    step.index + 1,
    remainingPath.slice(1),
    mutator,
    continuationStore,
  );
  const nextRef = await continuationStore.save(tail);
  if (!Array.isArray(msg.swipe_info)) msg.swipe_info = [];
  msg.swipe_info[step.swipeId] = {
    ...(msg.swipe_info[step.swipeId] || { send_date: msg.send_date ?? '' }),
    extra: {
      ...(msg.swipe_info[step.swipeId]?.extra || {}),
      nexustavern: {
        ...(msg.swipe_info[step.swipeId]?.extra?.nexustavern || {}),
        continuation: nextRef,
      },
    },
  };
  return result;
}

export async function manageChatCheckpoint(avatarOrFolder, file, options = {}) {
  return withChatMutation(resolveChatFilePath(avatarOrFolder, file, options.isGroup || false).filePath, async () => {
    const {
      action = 'set',
      messageIndex = null,
      swipeId = null,
      nodeId = null,
      checkpointId = null,
      label = '',
      kind = 'manual',
      limit = 20,
      isGroup = false,
      continuationStore = chatSwipeContinuationStore,
    } = options;

    if (!['set', 'rename', 'remove'].includes(action)) {
      throw new Error(`Unsupported checkpoint action "${action}"`);
    }

    const { fileName, filePath, chatFolder } = resolveChatFilePath(avatarOrFolder, file, isGroup);
    const parsed = readParsedJsonlChat(filePath);
    if (!parsed) throw new Error(`Chat "${fileName}" not found`);
    const messages = structuredClone(parsed.messages);

    let targetPath;
    if (nodeId) {
      const graph = await buildChatMessageTimeline(messages, {
        loadContinuation: (ref) => continuationStore.load(ref),
        projectMessage: toCompactClientMessage,
      });
      targetPath = getChatMessageTimelinePath(graph, nodeId);
    } else if (checkpointId) {
      let indexList = normalizeCheckpointsIndex(
        parsed.header?.chat_metadata?.nexustavern_checkpoints,
      );
      let found = indexList.find((cp) => cp.id === checkpointId);
      if (!found) {
        indexList = await collectChatCheckpointsIndex(messages, {
          loadContinuation: (ref) => continuationStore.load(ref),
        });
        found = indexList.find((cp) => cp.id === checkpointId);
      }
      if (!found) throw new Error('Checkpoint not found');
      targetPath = found.path;
    } else {
      const idx = Number(messageIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= messages.length) {
        throw new Error(`Message index ${messageIndex} out of range`);
      }
      const resolvedSwipeId =
        swipeId === null || swipeId === undefined ? getActiveSwipeId(messages[idx]) : Number(swipeId);
      targetPath = [{ index: idx, swipeId: resolvedSwipeId }];
    }

    await ensureChatBackup(filePath, chatFolder, false);

    const checkpoint = await mutateSwipeAlongTimelinePath(
      messages,
      0,
      targetPath,
      (targetMsg, targetSwipeId, targetIdx) => {
        const existing = readSwipeCheckpoint(targetMsg, targetSwipeId);
        if (action === 'remove') {
          writeSwipeCheckpoint(targetMsg, targetSwipeId, null);
          return null;
        }
        if (action === 'rename') {
          if (!existing) throw new Error('No checkpoint exists on this message swipe');
          const nextLabel = String(label || '').trim();
          if (!nextLabel) throw new Error('Checkpoint name cannot be empty');
          const { autoTitle: _dropAutoTitle, autoTitleLastAiCount: _dropCount, ...restExisting } = existing;
          return writeSwipeCheckpoint(targetMsg, targetSwipeId, {
            ...restExisting,
            label: nextLabel,
            labelSource: 'manual',
          });
        }
        const nextRecord = createCheckpointRecord({
          id: existing?.id || '',
          label,
          kind: existing?.kind || kind,
          createdAt: existing?.createdAt || Date.now(),
          fallbackLabel: `Checkpoint #${targetIdx + 1}`,
        });
        return writeSwipeCheckpoint(targetMsg, targetSwipeId, nextRecord);
      },
      continuationStore,
    );

    const synced = await syncChatCheckpointsHeader(parsed.header, messages, {
      continuationStore,
      force: true,
    });
    await writeParsedJsonlChat(filePath, synced.header, messages);
    invalidateChatSummaryFileCache(filePath);

    const windowData = getChatWindow(avatarOrFolder, {
      fileName,
      limit,
      isGroup,
    });

    return {
      checkpoint,
      checkpoints: synced.checkpoints,
      ...windowData,
    };
  });
}


export async function selectChatCheckpoint(avatarOrFolder, file, checkpointId, options = {}) {
  return withChatMutation(resolveChatFilePath(avatarOrFolder, file, options.isGroup || false).filePath, async () => {
    const isGroup = Boolean(options.isGroup);
    const continuationStore = options.continuationStore || chatSwipeContinuationStore;
    const cleanId = typeof checkpointId === 'string' ? checkpointId.trim() : '';
    if (!cleanId) throw new Error('Checkpoint ID is required');

    const { fileName, filePath, chatFolder } = resolveChatFilePath(avatarOrFolder, file, isGroup);
    const parsed = readParsedJsonlChat(filePath);
    if (!parsed) throw new Error(`Chat "${fileName}" not found`);

    let indexList = normalizeCheckpointsIndex(
      parsed.header?.chat_metadata?.nexustavern_checkpoints,
    );
    let targetEntry = indexList.find((cp) => cp.id === cleanId) || null;
    let needsFreshScan = !targetEntry;

    let messages = structuredClone(parsed.messages);
    let changedPath = false;

    if (targetEntry) {
      try {
        changedPath = await applyTimelinePathSelection(messages, targetEntry.path, {
          continuationStore,
        });
        const landedMsg = messages[targetEntry.messageIndex];
        const landedCp = readSwipeCheckpoint(landedMsg, targetEntry.swipeId);
        if (!landedCp || landedCp.id !== cleanId) {
          needsFreshScan = true;
        }
      } catch {
        needsFreshScan = true;
      }
    }

    if (needsFreshScan) {
      messages = structuredClone(parsed.messages);
      indexList = await collectChatCheckpointsIndex(messages, {
        loadContinuation: (ref) => continuationStore.load(ref),
      });
      targetEntry = indexList.find((cp) => cp.id === cleanId) || null;
      if (!targetEntry) throw new Error('Checkpoint is no longer available in this chat');
      changedPath = await applyTimelinePathSelection(messages, targetEntry.path, {
        continuationStore,
      });
    }

    const synced = await syncChatCheckpointsHeader(parsed.header, messages, {
      continuationStore,
      force: true,
    });

    if (changedPath || needsFreshScan) {
      await ensureChatBackup(filePath, chatFolder, false);
      await writeParsedJsonlChat(filePath, synced.header, messages);
      invalidateChatSummaryFileCache(filePath);
    }

    const resolvedCheckpoint =
      synced.checkpoints.find((cp) => cp.id === cleanId) || targetEntry;
    const windowData = buildAnchoredChatWindow(
      avatarOrFolder,
      fileName,
      messages.length,
      resolvedCheckpoint.messageIndex,
      { limit: options.limit, isGroup },
    );

    return {
      ...windowData,
      checkpoint: resolvedCheckpoint,
      checkpoints: synced.checkpoints,
      branches: synced.branches,
    };
  });
}

export async function selectChatBranch(avatarOrFolder, file, rawPath, options = {}) {
  return withChatMutation(resolveChatFilePath(avatarOrFolder, file, options.isGroup || false).filePath, async () => {
    const isGroup = Boolean(options.isGroup);
    const continuationStore = options.continuationStore || chatSwipeContinuationStore;
    const cleanPath = normalizeCheckpointPath(rawPath);
    if (cleanPath.length === 0) {
      throw new Error('Branch path is required');
    }

    const { fileName, filePath, chatFolder } = resolveChatFilePath(avatarOrFolder, file, isGroup);
    const parsed = readParsedJsonlChat(filePath);
    if (!parsed) throw new Error(`Chat "${fileName}" not found`);

    const messages = structuredClone(parsed.messages);
    const changedPath = await applyTimelinePathSelection(messages, cleanPath, {
      continuationStore,
    });

    const synced = await syncChatCheckpointsHeader(parsed.header, messages, {
      continuationStore,
      force: true,
    });

    if (changedPath) {
      await ensureChatBackup(filePath, chatFolder, false);
      await writeParsedJsonlChat(filePath, synced.header, messages);
      invalidateChatSummaryFileCache(filePath);
    }

    const windowData = getChatWindow(avatarOrFolder, {
      fileName,
      limit: options.limit || 20,
      isGroup,
    });

    return {
      ...windowData,
      checkpoints: synced.checkpoints,
      branches: synced.branches,
    };
  });
}

/**
 * Persists an auto-generated title onto an active branch fork swipe or an active checkpoint,
 * then resyncs `nexustavern_branches` / `nexustavern_checkpoints` in chat_metadata.
 */
export async function applyAutoTitleToBranchOrCheckpoint(
  avatarOrFolder,
  file,
  {
    target = 'branch',
    title = '',
    forkIndex = null,
    forkSwipeId = null,
    checkpointIndex = null,
    checkpointSwipeId = null,
    nextAiReplyCount = 1,
    isGroup = false,
    continuationStore = chatSwipeContinuationStore,
  } = {},
) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return null;
  const resolved = resolveChatFilePath(avatarOrFolder, file, isGroup);
  return withChatMutation(resolved.filePath, async () => {
    const parsed = readParsedJsonlChat(resolved.filePath);
    if (!parsed) return null;
    const messages = structuredClone(parsed.messages);
    let mutated = false;

    if (target === 'branch' && Number.isInteger(forkIndex) && forkIndex >= 0 && forkIndex < messages.length) {
      const msg = messages[forkIndex];
      const swipes = Array.isArray(msg.swipes) && msg.swipes.length > 0 ? msg.swipes : [String(msg.mes ?? '')];
      const sId = Number.isInteger(forkSwipeId) && forkSwipeId >= 0 && forkSwipeId < swipes.length
        ? forkSwipeId
        : getActiveSwipeId(msg);
      if (!Array.isArray(msg.swipe_info)) msg.swipe_info = [];
      const prevInfo = msg.swipe_info[sId] || { send_date: msg.send_date ?? '', extra: {} };
      const prevExtra = prevInfo.extra && typeof prevInfo.extra === 'object' ? prevInfo.extra : {};
      const prevNt = prevExtra.nexustavern && typeof prevExtra.nexustavern === 'object' ? prevExtra.nexustavern : {};
      if (prevNt.branchTitleSource !== 'manual') {
        msg.swipe_info[sId] = {
          ...prevInfo,
          extra: {
            ...prevExtra,
            nexustavern: {
              ...prevNt,
              branchTitle: cleanTitle,
              branchTitleSource: 'auto',
              branchTitleLastAiCount: Math.max(1, Number(nextAiReplyCount) || 1),
            },
          },
        };
        mutated = true;
      }
    } else if (
      target === 'checkpoint' &&
      Number.isInteger(checkpointIndex) &&
      checkpointIndex >= 0 &&
      checkpointIndex < messages.length
    ) {
      const msg = messages[checkpointIndex];
      const sId = Number.isInteger(checkpointSwipeId) && checkpointSwipeId >= 0
        ? checkpointSwipeId
        : getActiveSwipeId(msg);
      const existing = readSwipeCheckpoint(msg, sId);
      if (existing && existing.labelSource !== 'manual') {
        writeSwipeCheckpoint(msg, sId, {
          ...existing,
          autoTitle: cleanTitle,
          autoTitleLastAiCount: Math.max(1, Number(nextAiReplyCount) || 1),
        });
        mutated = true;
      }
    }

    if (!mutated) return null;

    const synced = await syncChatCheckpointsHeader(parsed.header, messages, {
      continuationStore,
      force: true,
    });
    await writeParsedJsonlChat(resolved.filePath, synced.header, messages);
    invalidateChatSummaryFileCache(resolved.filePath);
    return {
      header: synced.header,
      checkpoints: synced.checkpoints,
      branches: synced.branches,
    };
  });
}
