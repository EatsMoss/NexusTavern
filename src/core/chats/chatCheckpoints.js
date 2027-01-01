export const CHECKPOINT_KINDS = Object.freeze([
  'manual',
  'merged-fork',
  'merged-endpoint',
]);

const CHECKPOINT_KIND_SET = new Set(CHECKPOINT_KINDS);
const MAX_CHECKPOINT_LABEL_LENGTH = 120;
const MAX_CHECKPOINT_PREVIEW_LENGTH = 160;

function resolveSwipeList(message) {
  if (Array.isArray(message?.swipes) && message.swipes.length > 0) {
    return message.swipes;
  }
  return [String(message?.mes ?? '')];
}

export function resolveMessageActiveSwipeId(message) {
  const swipes = resolveSwipeList(message);
  return Math.max(0, Math.min(Number(message?.swipe_id) || 0, swipes.length - 1));
}

function generateCheckpointId() {
  const rand = Math.random().toString(16).slice(2, 10).padEnd(8, '0').slice(0, 8);
  const time = (Date.now() & 0xffff).toString(16).padStart(4, '0');
  return `cp_${time}${rand}`;
}

export function normalizeCheckpoint(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id) return null;
  const rawLabel = typeof raw.label === 'string' ? raw.label.trim() : '';
  const label = (rawLabel || 'Checkpoint').slice(0, MAX_CHECKPOINT_LABEL_LENGTH);
  const kind = CHECKPOINT_KIND_SET.has(raw.kind) ? raw.kind : 'manual';
  const createdAt =
    typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) && raw.createdAt > 0
      ? Math.trunc(raw.createdAt)
      : 0;
  const labelSource = raw.labelSource === 'manual' ? 'manual' : 'auto';
  const autoTitle =
    typeof raw.autoTitle === 'string' && raw.autoTitle.trim()
      ? raw.autoTitle.trim().slice(0, MAX_CHECKPOINT_LABEL_LENGTH)
      : '';
  const autoTitleLastAiCount =
    typeof raw.autoTitleLastAiCount === 'number' &&
    Number.isFinite(raw.autoTitleLastAiCount) &&
    raw.autoTitleLastAiCount > 0
      ? Math.trunc(raw.autoTitleLastAiCount)
      : 0;
  return {
    id,
    label,
    kind,
    createdAt,
    ...(labelSource === 'manual' ? { labelSource } : {}),
    ...(autoTitle ? { autoTitle } : {}),
    ...(autoTitleLastAiCount > 0 ? { autoTitleLastAiCount } : {}),
  };
}

export function createCheckpointRecord({
  id = '',
  label = '',
  kind = 'manual',
  createdAt = Date.now(),
  fallbackLabel = 'Checkpoint',
} = {}) {
  const cleanId = typeof id === 'string' && id.trim() ? id.trim() : generateCheckpointId();
  const cleanLabel = (
    (typeof label === 'string' && label.trim()) ||
    (typeof fallbackLabel === 'string' && fallbackLabel.trim()) ||
    'Checkpoint'
  ).slice(0, MAX_CHECKPOINT_LABEL_LENGTH);
  const cleanKind = CHECKPOINT_KIND_SET.has(kind) ? kind : 'manual';
  const cleanCreatedAt =
    typeof createdAt === 'number' && Number.isFinite(createdAt) && createdAt > 0
      ? Math.trunc(createdAt)
      : Date.now();
  return { id: cleanId, label: cleanLabel, kind: cleanKind, createdAt: cleanCreatedAt };
}

export function readSwipeCheckpoint(message, swipeId = null) {
  if (!message || typeof message !== 'object') return null;
  const resolvedSwipeId =
    swipeId === null || swipeId === undefined
      ? resolveMessageActiveSwipeId(message)
      : Number(swipeId);
  if (!Number.isInteger(resolvedSwipeId) || resolvedSwipeId < 0) return null;
  const rawCheckpoint =
    message.swipe_info?.[resolvedSwipeId]?.extra?.nexustavern?.checkpoint ?? null;
  return normalizeCheckpoint(rawCheckpoint);
}

export function writeSwipeCheckpoint(message, swipeId, checkpointOrNull) {
  if (!message || typeof message !== 'object') {
    throw new Error('Cannot write checkpoint on invalid message');
  }
  const swipes = resolveSwipeList(message);
  const resolvedSwipeId =
    swipeId === null || swipeId === undefined
      ? resolveMessageActiveSwipeId(message)
      : Number(swipeId);
  if (
    !Number.isInteger(resolvedSwipeId) ||
    resolvedSwipeId < 0 ||
    resolvedSwipeId >= swipes.length
  ) {
    throw new Error(`Swipe index ${swipeId} out of range`);
  }

  const normalized = checkpointOrNull ? normalizeCheckpoint(checkpointOrNull) : null;
  if (checkpointOrNull && !normalized) {
    throw new Error('Invalid checkpoint record');
  }

  if (!normalized) {
    const existingNt = message.swipe_info?.[resolvedSwipeId]?.extra?.nexustavern;
    if (!existingNt || typeof existingNt !== 'object') return null;
    const nextNt = { ...existingNt };
    delete nextNt.checkpoint;
    const nextExtra = { ...message.swipe_info[resolvedSwipeId].extra };
    if (Object.keys(nextNt).length === 0) {
      delete nextExtra.nexustavern;
    } else {
      nextExtra.nexustavern = nextNt;
    }
    message.swipe_info = message.swipe_info.slice();
    message.swipe_info[resolvedSwipeId] = {
      ...message.swipe_info[resolvedSwipeId],
      extra: nextExtra,
    };
    return null;
  }

  if (!Array.isArray(message.swipes) || message.swipes.length === 0) {
    message.swipes = [String(message.mes ?? '')];
  }
  message.swipe_info = Array.isArray(message.swipe_info) ? message.swipe_info.slice() : [];
  const prevInfo = message.swipe_info[resolvedSwipeId];
  const prevExtra = prevInfo?.extra && typeof prevInfo.extra === 'object' ? prevInfo.extra : {};
  const prevNt =
    prevExtra.nexustavern && typeof prevExtra.nexustavern === 'object'
      ? prevExtra.nexustavern
      : {};

  message.swipe_info[resolvedSwipeId] = {
    send_date: prevInfo?.send_date ?? message.send_date ?? '',
    ...(prevInfo || {}),
    extra: {
      ...prevExtra,
      nexustavern: {
        ...prevNt,
        checkpoint: normalized,
      },
    },
  };
  return normalized;
}


export function normalizeCheckpointPath(rawPath) {
  if (!Array.isArray(rawPath)) return [];
  const out = [];
  for (const step of rawPath) {
    if (!step || typeof step !== 'object') continue;
    const index = Number(step.index);
    const swipeId = Number(step.swipeId);
    if (Number.isInteger(index) && index >= 0 && Number.isInteger(swipeId) && swipeId >= 0) {
      out.push({ index, swipeId });
    }
  }
  return out;
}

export function normalizeCheckpointsIndex(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seenIds = new Set();
  for (const entry of rawList) {
    const base = normalizeCheckpoint(entry);
    if (!base || seenIds.has(base.id)) continue;
    const messageIndex = Number(entry.messageIndex);
    const swipeId = Number(entry.swipeId);
    if (!Number.isInteger(messageIndex) || messageIndex < 0) continue;
    if (!Number.isInteger(swipeId) || swipeId < 0) continue;
    seenIds.add(base.id);
    const path = normalizeCheckpointPath(entry.path);
    const ensuredPath =
      path.length > 0 &&
      path[path.length - 1].index === messageIndex &&
      path[path.length - 1].swipeId === swipeId
        ? path
        : [...path.filter((p) => p.index !== messageIndex), { index: messageIndex, swipeId }];
    out.push({
      ...base,
      messageIndex,
      swipeId,
      path: ensuredPath,
      preview: String(entry.preview || '').slice(0, MAX_CHECKPOINT_PREVIEW_LENGTH),
      sendDate: String(entry.sendDate || ''),
      isUser: Boolean(entry.isUser),
      speakerName: String(entry.speakerName || (entry.isUser ? 'User' : 'Character')),
      isActivePath: Boolean(entry.isActivePath),
    });
  }
  return out;
}

export function messageHasAnySwipeCheckpoint(message) {
  if (!message || !Array.isArray(message.swipe_info)) return false;
  for (let i = 0; i < message.swipe_info.length; i += 1) {
    if (readSwipeCheckpoint(message, i)) return true;
  }
  return false;
}

export function messageHasAnySwipeContinuation(message) {
  if (!message || !Array.isArray(message.swipe_info)) return false;
  for (let i = 0; i < message.swipe_info.length; i += 1) {
    if (message.swipe_info[i]?.extra?.nexustavern?.continuation) return true;
  }
  return false;
}

export function normalizeBranchesIndex(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seenIds = new Set();
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if (!id || seenIds.has(id)) continue;
    const path = normalizeCheckpointPath(entry.path);
    if (path.length === 0) continue;
    const forkMessageIndex = Number(entry.forkMessageIndex);
    const forkSwipeId = Number(entry.forkSwipeId);
    const endMessageIndex = Number(entry.endMessageIndex);
    const totalMessages = Number(entry.totalMessages);
    if (
      !Number.isInteger(forkMessageIndex) ||
      forkMessageIndex < 0 ||
      !Number.isInteger(endMessageIndex) ||
      endMessageIndex < 0 ||
      !Number.isInteger(totalMessages) ||
      totalMessages <= 0
    ) {
      continue;
    }
    seenIds.add(id);
    const title =
      typeof entry.title === 'string' && entry.title.trim()
        ? entry.title.trim().slice(0, MAX_CHECKPOINT_LABEL_LENGTH)
        : '';
    out.push({
      id,
      path,
      forkMessageIndex,
      forkSwipeId: Number.isInteger(forkSwipeId) && forkSwipeId >= 0 ? forkSwipeId : 0,
      endMessageIndex,
      totalMessages,
      ...(title ? { title } : {}),
      preview: String(entry.preview || '').slice(0, MAX_CHECKPOINT_PREVIEW_LENGTH),
      sendDate: String(entry.sendDate || ''),
      isUser: Boolean(entry.isUser),
      speakerName: String(entry.speakerName || (entry.isUser ? 'User' : 'Character')),
    });
  }
  return out;
}

export async function collectChatBranchesIndex(
  messages,
  { loadContinuation = async () => [], maxNodes = 100000, maxBranches = 50 } = {},
) {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  if (typeof loadContinuation !== 'function') {
    throw new Error('Branch continuation loader is required');
  }

  const results = [];
  const seenIds = new Set();
  let visitedCount = 0;
  const tasks = [
    {
      messages,
      offset: 0,
      index: 0,
      active: true,
      branchSteps: [],
      forkMessageIndex: -1,
      forkSwipeId: -1,
      branchTitle: '',
      references: new Set(),
    },
  ];

  while (tasks.length > 0) {
    const task = tasks.pop();
    if (task.offset >= task.messages.length) continue;
    const raw = task.messages[task.offset];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;

    const swipes = resolveSwipeList(raw);
    const activeSwipeId = resolveMessageActiveSwipeId(raw);
    const hasMultipleSwipes = swipes.length > 1;

    for (let swipeId = swipes.length - 1; swipeId >= 0; swipeId -= 1) {
      const isCurrentActiveSwipe = swipeId === activeSwipeId;
      const isOnActivePath = task.active && isCurrentActiveSwipe;
      const reference = !isCurrentActiveSwipe
        ? raw.swipe_info?.[swipeId]?.extra?.nexustavern?.continuation ?? null
        : null;

      if (!isCurrentActiveSwipe && reference === null) continue;

      visitedCount += 1;
      if (visitedCount > maxNodes) {
        throw new Error('Timeline exceeds the message node limit while indexing branches');
      }

      const stepPath =
        hasMultipleSwipes || swipeId > 0
          ? [...task.branchSteps, { index: task.index, swipeId }]
          : task.branchSteps;

      if (isCurrentActiveSwipe) {
        if (task.offset + 1 < task.messages.length) {
          tasks.push({
            messages: task.messages,
            offset: task.offset + 1,
            index: task.index + 1,
            active: isOnActivePath,
            branchSteps: stepPath,
            forkMessageIndex: task.forkMessageIndex,
            forkSwipeId: task.forkSwipeId,
            branchTitle: task.branchTitle,
            references: task.references,
          });
        } else if (!isOnActivePath && stepPath.length > 0) {
          const id = `br_${stepPath.map((s) => `${s.index}_${s.swipeId}`).join('_')}`;
          if (!seenIds.has(id)) {
            seenIds.add(id);
            const swipeText = String(swipes[swipeId] ?? raw.mes ?? '');
            const swipeDate = String(
              raw.swipe_info?.[swipeId]?.send_date ?? raw.send_date ?? '',
            );
            const resolvedBranchTitle = String(task.branchTitle || '').trim();
            results.push({
              id,
              path: stepPath,
              forkMessageIndex: task.forkMessageIndex >= 0 ? task.forkMessageIndex : task.index,
              forkSwipeId: task.forkSwipeId >= 0 ? task.forkSwipeId : swipeId,
              endMessageIndex: task.index,
              totalMessages: task.index + 1,
              ...(resolvedBranchTitle
                ? { title: resolvedBranchTitle.slice(0, MAX_CHECKPOINT_LABEL_LENGTH) }
                : {}),
              preview: swipeText.slice(0, MAX_CHECKPOINT_PREVIEW_LENGTH),
              sendDate: swipeDate,
              isUser: Boolean(raw.is_user),
              speakerName: String(raw.name || (raw.is_user ? 'User' : 'Character')),
            });
          }
        }
      } else if (reference !== null) {
        if (task.references.has(reference)) {
          throw new Error('Cyclic timeline continuation reference');
        }
        let tail;
        try {
          tail = await loadContinuation(reference);
        } catch (err) {
          if (err?.code === 'ENOENT') continue;
          throw err;
        }
        if (!Array.isArray(tail)) {
          throw new Error('Timeline continuation must be an array');
        }
        if (tail.length > 0) {
          const forkSwipeBranchTitle = String(
            raw.swipe_info?.[swipeId]?.extra?.nexustavern?.branchTitle || '',
          ).trim();
          tasks.push({
            messages: tail,
            offset: 0,
            index: task.index + 1,
            active: false,
            branchSteps: stepPath,
            forkMessageIndex: task.active ? task.index : task.forkMessageIndex,
            forkSwipeId: task.active ? swipeId : task.forkSwipeId,
            branchTitle: forkSwipeBranchTitle || (task.active ? '' : task.branchTitle),
            references: new Set([...task.references, reference]),
          });
        }
      }
    }
  }

  results.sort(
    (a, b) =>
      b.forkMessageIndex - a.forkMessageIndex ||
      b.totalMessages - a.totalMessages ||
      a.id.localeCompare(b.id),
  );
  return results.slice(0, maxBranches);
}

export async function collectChatCheckpointsIndex(
  messages,
  { loadContinuation = async () => [], maxNodes = 100000 } = {},
) {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  if (typeof loadContinuation !== 'function') {
    throw new Error('Checkpoint continuation loader is required');
  }

  const results = [];
  let visitedCount = 0;
  const tasks = [
    {
      messages,
      offset: 0,
      index: 0,
      active: true,
      branchSteps: [],
      references: new Set(),
    },
  ];

  while (tasks.length > 0) {
    const task = tasks.pop();
    if (task.offset >= task.messages.length) continue;
    const raw = task.messages[task.offset];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;

    const swipes = resolveSwipeList(raw);
    const activeSwipeId = resolveMessageActiveSwipeId(raw);
    const hasMultipleSwipes = swipes.length > 1;

    for (let swipeId = swipes.length - 1; swipeId >= 0; swipeId -= 1) {
      const isCurrentActiveSwipe = swipeId === activeSwipeId;
      const isOnActivePath = task.active && isCurrentActiveSwipe;
      const checkpoint = readSwipeCheckpoint(raw, swipeId);
      const reference = !isCurrentActiveSwipe
        ? raw.swipe_info?.[swipeId]?.extra?.nexustavern?.continuation ?? null
        : null;

      if (!isCurrentActiveSwipe && reference === null && !checkpoint) continue;

      visitedCount += 1;
      if (visitedCount > maxNodes) {
        throw new Error('Timeline exceeds the message node limit while indexing checkpoints');
      }

      const stepPath =
        hasMultipleSwipes || swipeId > 0
          ? [...task.branchSteps, { index: task.index, swipeId }]
          : task.branchSteps;

      if (checkpoint) {
        const finalPath =
          stepPath.length > 0 &&
          stepPath[stepPath.length - 1].index === task.index &&
          stepPath[stepPath.length - 1].swipeId === swipeId
            ? stepPath
            : [...task.branchSteps, { index: task.index, swipeId }];
        const swipeText = String(swipes[swipeId] ?? (isCurrentActiveSwipe ? raw.mes ?? '' : ''));
        const swipeDate = String(
          raw.swipe_info?.[swipeId]?.send_date ?? raw.send_date ?? '',
        );
        results.push({
          ...checkpoint,
          messageIndex: task.index,
          swipeId,
          path: finalPath,
          preview: swipeText.slice(0, MAX_CHECKPOINT_PREVIEW_LENGTH),
          sendDate: swipeDate,
          isUser: Boolean(raw.is_user),
          speakerName: String(raw.name || (raw.is_user ? 'User' : 'Character')),
          isActivePath: isOnActivePath,
        });
      }

      if (isCurrentActiveSwipe) {
        if (task.offset + 1 < task.messages.length) {
          tasks.push({
            messages: task.messages,
            offset: task.offset + 1,
            index: task.index + 1,
            active: isOnActivePath,
            branchSteps: stepPath,
            references: task.references,
          });
        }
      } else if (reference !== null) {
        if (task.references.has(reference)) {
          throw new Error('Cyclic timeline continuation reference');
        }
        let tail;
        try {
          tail = await loadContinuation(reference);
        } catch (err) {
          if (err?.code === 'ENOENT') continue;
          throw err;
        }
        if (!Array.isArray(tail)) {
          throw new Error('Timeline continuation must be an array');
        }
        if (tail.length > 0) {
          tasks.push({
            messages: tail,
            offset: 0,
            index: task.index + 1,
            active: false,
            branchSteps: stepPath,
            references: new Set([...task.references, reference]),
          });
        }
      }
    }
  }

  return results;
}


export function computeActiveHeadPoint(source, checkpoints = null) {
  if (!source) return null;

  if (Array.isArray(source)) {
    if (source.length === 0) return null;
    const messageIndex = source.length - 1;
    const lastMsg = source[messageIndex];
    const swipes = resolveSwipeList(lastMsg);
    const swipeId = resolveMessageActiveSwipeId(lastMsg);
    const directCp = readSwipeCheckpoint(lastMsg, swipeId);
    const resolvedCheckpoints = Array.isArray(checkpoints) ? checkpoints : [];
    const indexedMatch =
      directCp ||
      resolvedCheckpoints.find(
        (cp) => cp.isActivePath && cp.messageIndex === messageIndex && cp.swipeId === swipeId,
      ) ||
      null;
    const text = String(swipes[swipeId] ?? lastMsg?.mes ?? '');
    const sendDate = String(
      lastMsg?.swipe_info?.[swipeId]?.send_date ?? lastMsg?.send_date ?? '',
    );
    return {
      messageIndex,
      swipeId,
      preview: text.slice(0, MAX_CHECKPOINT_PREVIEW_LENGTH),
      sendDate,
      isUser: Boolean(lastMsg?.is_user),
      speakerName: String(lastMsg?.name || (lastMsg?.is_user ? 'User' : 'Character')),
      matchingCheckpointId: indexedMatch?.id || null,
    };
  }

  const count = Number(source.messageCount ?? 0);
  if (!Number.isFinite(count) || count <= 0) return null;
  const messageIndex = count - 1;
  const lastMsg = source.lastMessage || null;
  const swipeId = Number.isInteger(lastMsg?.swipe_id) ? lastMsg.swipe_id : 0;
  const list = Array.isArray(checkpoints)
    ? checkpoints
    : normalizeCheckpointsIndex(source.checkpoints);
  const matchingCp =
    lastMsg?.checkpoint ||
    list.find(
      (cp) => cp.isActivePath && cp.messageIndex === messageIndex && cp.swipeId === swipeId,
    ) ||
    null;

  return {
    messageIndex,
    swipeId,
    preview: String(source.lastPreview || lastMsg?.mes || '').slice(
      0,
      MAX_CHECKPOINT_PREVIEW_LENGTH,
    ),
    sendDate: String(source.lastSendDate || lastMsg?.send_date || ''),
    isUser: Boolean(lastMsg?.is_user),
    speakerName: String(
      lastMsg?.name || (lastMsg?.is_user ? source.personaName || 'User' : 'Character'),
    ),
    matchingCheckpointId: matchingCp?.id || null,
  };
}
