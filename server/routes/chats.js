import { respondHttpError } from '../utils/httpErrorHandler.js';
import { respondStoredDataError } from '../utils/storedJson.js';
import { Router } from 'express';
import {
  listCharacterChats,
  listGroupChats,
  listGroupChatsById,
  listChatBackups,
  getChatWindow,
  getChatMessageTimeline,
  selectChatMessageTimelineNode,
  manageChatCheckpoint,
  selectChatCheckpoint,
  selectChatBranch,
  getChatOlderTokenSummary,
  getOrSelectMessageSwipe,
  saveChatAttachments,
  appendChatMessage,
  patchChatMessage,
  deleteMessageSwipe,
  patchChatMetadata,
  replacePersonaInChat,
  deleteChatMessage,
  deleteChatMessagesBatch,
  createNewCharacterChat,
  createNewGroupChat,
  branchCharacterChat,
  deleteCharacterChatFiles,
  deleteAllCharacterChats,
  deduplicateCharacterChats,
  cleanDeadEndCharacterChats,
  mergeCharacterLegacyBranches,
  listLegacyBranchBackups,
  restoreLegacyBranchBackup,
  deleteLegacyBranchBackup,
  exportCharacterChatsZip,
  importCharacterChats,
} from '../services/chatStore.js';
import { saveSession } from '../services/sessionStore.js';
import { duplicateChatMessage, moveChatMessage } from '../services/chatMessageStructure.js';
import { recordConsoleLog } from '../services/consoleLogger.js';

export const chatsRouter = Router();

chatsRouter.get('/groups/list', (_req, res) => {
  try {
    const groups = listGroupChats();
    res.json({ ok: true, count: groups.length, groups });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.get('/backups/list', (_req, res) => {
  try {
    const backups = listChatBackups();
    res.json({ ok: true, count: backups.length, backups });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.get('/:avatar', (req, res) => {
  try {
    const startMs = performance.now();
    const { offset, limit, group } = req.query;
    const result = group === 'true'
      ? listGroupChatsById(req.params.avatar, { offset: offset !== undefined ? Number(offset) : 0, limit: limit !== undefined ? Number(limit) : null })
      : listCharacterChats(req.params.avatar, { offset: offset !== undefined ? Number(offset) : 0, limit: limit !== undefined ? Number(limit) : null });
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    res.json({ ok: true, elapsedMs, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.get('/:avatar/messages', (req, res) => {
  try {
    const startMs = performance.now();
    const { file, beforeIndex, afterIndex, limit, group } = req.query;
    const windowData = getChatWindow(req.params.avatar, {
      fileName: file || null,
      beforeIndex: beforeIndex !== undefined ? beforeIndex : null,
      afterIndex: afterIndex !== undefined ? afterIndex : null,
      limit: limit ? Number(limit) : 20,
      isGroup: group === 'true',
    });
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    res.json({ ok: true, elapsedMs, ...windowData });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.get('/:avatar/message-timeline', async (req, res) => {
  try {
    const timeline = await getChatMessageTimeline(req.params.avatar, req.query.file, {
      isGroup: req.query.group === 'true',
    });
    res.json({ ok: true, ...timeline });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/message-timeline/select', async (req, res) => {
  try {
    const { file, nodeId, limit, revision, isGroup = false } = req.body || {};
    const window = await selectChatMessageTimelineNode(req.params.avatar, file, nodeId, {
      limit,
      revision,
      isGroup: Boolean(isGroup),
    });
    res.json({ ok: true, ...window });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/checkpoints', async (req, res) => {
  try {
    const {
      file,
      action = 'set',
      messageIndex = null,
      swipeId = null,
      nodeId = null,
      checkpointId = null,
      label = '',
      kind = 'manual',
      limit = 20,
      isGroup = false,
    } = req.body || {};
    if (!file) {
      return res.status(400).json({ ok: false, error: 'Target chat file is required' });
    }
    const result = await manageChatCheckpoint(req.params.avatar, file, {
      action,
      messageIndex,
      swipeId,
      nodeId,
      checkpointId,
      label,
      kind,
      limit,
      isGroup: Boolean(isGroup),
    });
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Checkpoint',
      title:
        action === 'remove'
          ? `Removed checkpoint in "${file}"`
          : action === 'rename'
            ? `Renamed checkpoint to "${result.checkpoint?.label || label}"`
            : `Saved checkpoint "${result.checkpoint?.label || 'Checkpoint'}"`,
      summary: `${req.params.avatar} • "${file}"`,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

chatsRouter.post('/:avatar/checkpoints/select', async (req, res) => {
  try {
    const { file, checkpointId, limit = 20, isGroup = false } = req.body || {};
    if (!file || !checkpointId) {
      return res
        .status(400)
        .json({ ok: false, error: 'Both chat file and checkpointId are required' });
    }
    const result = await selectChatCheckpoint(req.params.avatar, file, checkpointId, {
      limit,
      isGroup: Boolean(isGroup),
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

chatsRouter.post('/:avatar/branches/select', async (req, res) => {
  try {
    const { file, path: branchPath, limit = 20, isGroup = false } = req.body || {};
    if (!file || !Array.isArray(branchPath) || branchPath.length === 0) {
      return res
        .status(400)
        .json({ ok: false, error: 'Both chat file and branch path are required' });
    }
    const result = await selectChatBranch(req.params.avatar, file, branchPath, {
      limit,
      isGroup: Boolean(isGroup),
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

chatsRouter.get('/:avatar/token-summary', (req, res) => {
  try {
    const { file, beforeIndex, group } = req.query;
    const summary = getChatOlderTokenSummary(req.params.avatar, {
      fileName: file || null,
      beforeIndex: beforeIndex !== undefined ? Number(beforeIndex) : 0,
      isGroup: group === 'true',
    });
    res.json({ ok: true, ...summary });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/new', async (req, res) => {
  try {
    const startMs = performance.now();
    const { greetingIndex = 0, greetingText = null, introPortraitUrl = null, introTitle = null, isGroup = false } = req.body || {};
    const windowData = isGroup
      ? await createNewGroupChat(req.params.avatar, { greetingText, introTitle })
      : await createNewCharacterChat(req.params.avatar, { greetingIndex, greetingText, introPortraitUrl, introTitle });
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Chat',
      title: `Created new chat "${windowData.fileName}"`,
      summary: `Character: ${req.params.avatar} • Intro #${Number(greetingIndex) + 1}`,
      badges: [{ label: `${elapsedMs}ms`, tone: 'neutral' }],
    });
    res.json({ ok: true, elapsedMs, ...windowData });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/branch', async (req, res) => {
  try {
    const startMs = performance.now();
    const { file, upToMessageIndex = null, isGroup = false } = req.body || {};
    if (!file) {
      return res.status(400).json({ ok: false, error: 'Source chat file is required' });
    }
    const windowData = await branchCharacterChat(req.params.avatar, file, { upToMessageIndex, isGroup: Boolean(isGroup) });
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Chat',
      title: `Created timeline branch "${windowData.fileName}"`,
      summary: `From "${file}"${upToMessageIndex !== null ? ` at message #${Number(upToMessageIndex) + 1}` : ''}`,
      badges: [{ label: 'BRANCH', tone: 'accent' }],
    });
    res.json({ ok: true, elapsedMs, ...windowData });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/deduplicate', async (req, res) => {
  try {
    const startMs = performance.now();
    const { dryRun = false, rootFile = null, activeChatFile = '' } = req.body || {};
    const result = await deduplicateCharacterChats(req.params.avatar, {
      dryRun: Boolean(dryRun),
      rootFile: rootFile || null,
      activeChatFile: activeChatFile || '',
    });
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    if (!dryRun && result.duplicateCount > 0) {
      recordConsoleLog({
        category: 'change',
        level: 'info',
        scope: 'Timeline',
        title: `Removed ${result.duplicateCount} duplicate branch(es)`,
        summary: `${req.params.avatar}: deleted ${result.deleted.join(', ')}${
          result.reparentedCount > 0 ? ` • reparented ${result.reparentedCount} child branch(es)` : ''
        }`,
      });
    }
    res.json({ ok: true, elapsedMs, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/dead-ends', async (req, res) => {
  try {
    const startMs = performance.now();
    const {
      dryRun = true,
      rootFile = null,
      activeChatFile = '',
      maxNewMessages = 2,
      minAgeDays = 7,
      filesToDelete = null,
    } = req.body || {};
    const result = await cleanDeadEndCharacterChats(req.params.avatar, {
      dryRun: Boolean(dryRun),
      rootFile: rootFile || null,
      activeChatFile: activeChatFile || '',
      maxNewMessages: Number(maxNewMessages ?? 2),
      minAgeDays: Number(minAgeDays ?? 7),
      filesToDelete: Array.isArray(filesToDelete) ? filesToDelete : null,
    });
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    if (!dryRun && result.deletedCount > 0) {
      recordConsoleLog({
        category: 'change',
        level: 'info',
        scope: 'Timeline',
        title: `Cleaned ${result.deletedCount} dead-end branch(es)`,
        summary: `${req.params.avatar}: deleted ${result.deleted.join(', ')}`,
      });
    }
    res.json({ ok: true, elapsedMs, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/merge-legacy-branches', async (req, res) => {
  try {
    const startMs = performance.now();
    const {
      dryRun = true,
      mode = 'archive',
      rootFile = null,
      activeChatFile = '',
      targetFiles = null,
    } = req.body || {};
    const result = await mergeCharacterLegacyBranches(req.params.avatar, {
      dryRun: Boolean(dryRun),
      mode: mode === 'delete' ? 'delete' : 'archive',
      rootFile: rootFile || null,
      activeChatFile: activeChatFile || '',
      targetFiles: Array.isArray(targetFiles) ? targetFiles : null,
    });
    if (
      !dryRun &&
      activeChatFile &&
      result.replacementActiveFile &&
      result.replacementActiveFile !== activeChatFile
    ) {
      await saveSession({
        lastChats: { [req.params.avatar]: result.replacementActiveFile },
      }).catch(() => {});
    }
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    if (!dryRun && result.absorbedDeletedFiles?.length > 0) {
      recordConsoleLog({
        category: 'change',
        level: 'info',
        scope: 'Timeline',
        title: `Merged ${result.absorbedDeletedFiles.length} legacy branch(es) into ${result.mergedGroups.length} timeline(s)`,
        summary: `${req.params.avatar} • mode: ${result.mode}${
          result.backupBatchId ? ` • backup: ${result.backupBatchId}` : ''
        }`,
      });
    }
    res.json({ ok: true, elapsedMs, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.get('/:avatar/legacy-backups', (req, res) => {
  try {
    const backups = listLegacyBranchBackups(req.params.avatar);
    res.json({ ok: true, ...backups });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/legacy-backups/:batchId/restore', async (req, res) => {
  try {
    const { fileNames = null, removeBatchAfterRestore = false } = req.body || {};
    const result = await restoreLegacyBranchBackup(req.params.avatar, req.params.batchId, {
      fileNames: Array.isArray(fileNames) ? fileNames : null,
      removeBatchAfterRestore: Boolean(removeBatchAfterRestore),
    });
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Timeline',
      title: `Restored ${result.restoredCount} legacy chat file(s) from backup`,
      summary: `${req.params.avatar} • batch: ${result.batchId}`,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

chatsRouter.delete('/:avatar/legacy-backups/:batchId', async (req, res) => {
  try {
    const result = await deleteLegacyBranchBackup(req.params.avatar, req.params.batchId);
    recordConsoleLog({
      category: 'change',
      level: 'warn',
      scope: 'Timeline',
      title: `Deleted legacy branch backup "${req.params.batchId}"`,
      summary: `${req.params.avatar}`,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

chatsRouter.delete('/:avatar/legacy-backups', async (req, res) => {
  try {
    const result = await deleteLegacyBranchBackup(req.params.avatar, null);
    recordConsoleLog({
      category: 'change',
      level: 'warn',
      scope: 'Timeline',
      title: `Deleted all legacy branch backups (${result.deletedBatches})`,
      summary: `${req.params.avatar}`,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

chatsRouter.delete('/:avatar/all', async (req, res) => {
  try {
    const startMs = performance.now();
    const result = await deleteAllCharacterChats(req.params.avatar);
    await saveSession({ lastChats: { [req.params.avatar]: null } }).catch(() => {});
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    res.json({ ok: true, elapsedMs, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/export-zip', (req, res) => {
  try {
    const isGroup = Boolean(req.body?.isGroup || req.query?.group === 'true'); const zip = exportCharacterChatsZip(req.params.avatar, { isGroup });
    if (zip.count === 0) {
      return res.status(404).json({ ok: false, error: 'No chat files found to export' });
    }
    res.json({
      ok: true,
      fileName: zip.fileName,
      count: zip.count,
      zipBase64: zip.buffer.toString('base64'),
    });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/import', async (req, res) => {
  try {
    const startMs = performance.now();
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const isGroup = Boolean(req.body?.isGroup || req.query?.group === 'true'); const result = await importCharacterChats(req.params.avatar, items, { isGroup });
    const listed = isGroup ? listGroupChatsById(req.params.avatar, { offset: 0, limit: null }) : listCharacterChats(req.params.avatar, { offset: 0, limit: null });
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    res.json({
      ok: true,
      elapsedMs,
      ...result,
      chats: listed.chats || [],
      totalChats: listed.totalChats ?? 0,
    });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

chatsRouter.delete('/:avatar', async (req, res) => {
  try {
    const startMs = performance.now();
    const filesParam = req.body?.files || req.body?.file || req.query.file;
    const filesList = Array.isArray(filesParam)
      ? filesParam
      : filesParam
        ? [filesParam]
        : [];
    if (filesList.length === 0) {
      return res.status(400).json({ ok: false, error: 'At least one chat file is required' });
    }
    const result = await deleteCharacterChatFiles(req.params.avatar, filesList, { isGroup: Boolean(req.body?.isGroup || req.query?.group === 'true') });
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    recordConsoleLog({
      category: 'change',
      level: 'warn',
      scope: 'Chat',
      title: `Deleted ${filesList.length} chat file(s)`,
      summary: `${req.params.avatar}: ${filesList.join(', ')}`,
    });
    res.json({ ok: true, elapsedMs, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/attachments', async (req, res) => {
  try {
    const startMs = performance.now();
    const rawList = Array.isArray(req.body?.attachments) ? req.body.attachments : [];
    if (rawList.length === 0) {
      return res.status(400).json({ ok: false, error: 'Attachments array is required' });
    }
    const attachments = await saveChatAttachments(req.params.avatar, rawList);
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    res.json({ ok: true, elapsedMs, attachments });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/messages', async (req, res) => {
  try {
    const startMs = performance.now();
    const { file, isGroup = false, ...messagePayload } = req.body || {};
    if (!file) {
      return res.status(400).json({ ok: false, error: 'Target chat file is required' });
    }
    const result = await appendChatMessage(req.params.avatar, file, messagePayload, Boolean(isGroup));
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Chat',
      title: `Appended ${messagePayload.is_user !== false ? 'user' : 'assistant'} message (#${result.totalMessages || '?'})`,
      summary: `"${file}" (${String(messagePayload.mes || '').slice(0, 90)}${String(messagePayload.mes || '').length > 90 ? '…' : ''})`,
    });
    res.json({ ok: true, elapsedMs, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/messages/:index/swipe', async (req, res) => {
  try {
    const startMs = performance.now();
    const { file, swipeId, persist = true, limit = 20, isGroup = false } = req.body || {};
    if (!file) {
      return res.status(400).json({ ok: false, error: 'Target chat file is required' });
    }
    const result = await getOrSelectMessageSwipe(req.params.avatar, file, Number(req.params.index), Number(swipeId), { persistSelection: Boolean(persist), limit, isGroup: Boolean(isGroup) });
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    res.json({ ok: true, elapsedMs, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.patch('/:avatar/messages/:index', async (req, res) => {
  try {
    const startMs = performance.now();
    const { file, isGroup = false, ...patch } = req.body || {};
    if (!file) {
      return res.status(400).json({ ok: false, error: 'Target chat file is required' });
    }
    const result = await patchChatMessage(req.params.avatar, file, Number(req.params.index), patch, Boolean(isGroup));
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Chat',
      title: `Edited message #${Number(req.params.index) + 1} in "${file}"`,
      summary: `Character: ${req.params.avatar}`,
    });
    res.json({ ok: true, elapsedMs, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.delete('/:avatar/messages/:index/swipes/:swipeId', async (req, res) => {
  try {
    const startMs = performance.now();
    const file = req.query.file || req.body?.file;
    if (!file) {
      return res.status(400).json({ ok: false, error: 'Target chat file is required' });
    }
    const isGroup = req.query.isGroup === 'true' || req.query.group === 'true' || Boolean(req.body?.isGroup);
    const result = await deleteMessageSwipe(req.params.avatar, file, Number(req.params.index), Number(req.params.swipeId), isGroup);
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    res.json({ ok: true, elapsedMs, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

chatsRouter.post('/:avatar/messages/:index/duplicate', async (req, res) => {
  try {
    const { file, isGroup = false, limit } = req.body || {};
    if (!file) return res.status(400).json({ ok: false, error: 'Target chat file is required' });
    const result = await duplicateChatMessage(req.params.avatar, file, req.params.index, { isGroup, limit });
    res.json({ ok: true, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

chatsRouter.post('/:avatar/messages/:index/move', async (req, res) => {
  try {
    const { file, direction, isGroup = false, limit } = req.body || {};
    if (!file) return res.status(400).json({ ok: false, error: 'Target chat file is required' });
    const result = await moveChatMessage(req.params.avatar, file, req.params.index, direction, { isGroup, limit });
    res.json({ ok: true, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

chatsRouter.post('/:avatar/messages/delete-batch', async (req, res) => {
  try {
    const startMs = performance.now();
    const { file, indices, isGroup = false } = req.body || {};
    if (!file) {
      return res.status(400).json({ ok: false, error: 'Target chat file is required' });
    }
    if (!Array.isArray(indices) || indices.length === 0) {
      return res
        .status(400)
        .json({ ok: false, error: 'At least one message index is required' });
    }
    const result = await deleteChatMessagesBatch(req.params.avatar, file, indices, {
      isGroup: Boolean(isGroup),
    });
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    recordConsoleLog({
      category: 'change',
      level: 'warn',
      scope: 'Chat',
      title: `Batch-deleted ${result.deletedCount} message(s) from "${file}"`,
      summary: `Indices: ${indices.map((idx) => `#${Number(idx) + 1}`).join(', ')} • Backup saved`,
    });
    res.json({ ok: true, elapsedMs, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

chatsRouter.delete('/:avatar/messages/:index', async (req, res) => {
  try {
    const startMs = performance.now();
    const file = req.query.file || req.body?.file;
    const truncateTail = req.query.truncateTail === 'true' || Boolean(req.body?.truncateTail);
    const isGroup = req.query.isGroup === 'true' || Boolean(req.body?.isGroup);
    if (!file) {
      return res.status(400).json({ ok: false, error: 'Target chat file is required' });
    }
    const result = await deleteChatMessage(
      req.params.avatar,
      file,
      Number(req.params.index),
      { truncateTail, isGroup },
    );
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    recordConsoleLog({
      category: 'change',
      level: 'warn',
      scope: 'Chat',
      title: `${truncateTail ? 'Truncated chat from' : 'Deleted'} message #${Number(req.params.index) + 1}`,
      summary: `"${file}" (${result.totalMessages} remaining)`,
    });
    res.json({ ok: true, elapsedMs, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.patch('/:avatar/metadata', async (req, res) => {
  try {
    const { file, metadata, isGroup = false } = req.body || {};
    if (!file) {
      return res.status(400).json({ ok: false, error: 'Target chat file is required' });
    }
    const result = await patchChatMetadata(
      req.params.avatar,
      file,
      metadata || {},
      Boolean(isGroup),
    );
    res.json({ ok: true, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

chatsRouter.post('/:avatar/replace-persona', async (req, res) => {
  try {
    const startMs = performance.now();
    const { file, personaAvatar, personaName, isGroup = false } = req.body || {};
    if (!file || !personaAvatar) {
      return res
        .status(400)
        .json({ ok: false, error: 'Both chat file and personaAvatar are required' });
    }
    const result = await replacePersonaInChat(req.params.avatar, file, {
      personaAvatar,
      personaName,
      isGroup: Boolean(isGroup),
    });
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    res.json({ ok: true, elapsedMs, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});
