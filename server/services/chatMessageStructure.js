import {
  resolveChatFilePath,
  readParsedJsonlChat,
  writeParsedJsonlChat,
  getChatWindow,
  invalidateChatSummaryFileCache,
  extractMessageAttachments,
} from './chatJsonlCodec.js';
import { ensureChatBackup, buildSillyTavernAttachmentExtra } from './chatAttachmentsAndBackups.js';
import { syncChatCheckpointsHeader } from './chatMessageTimeline.js';
import { withChatMutation } from './chatMutationQueue.js';
import { getActiveSwipeId } from './chatSwipeContinuations.js';

/** Copy the displayed variant without sharing checkpoint, image-job or continuation identities. */
export function duplicateMessageVariant(source) {
  const copy = structuredClone(source);
  const activeIndex = getActiveSwipeId(source);
  const activeInfo = source.swipe_info?.[activeIndex];
  const text = String(source.swipes?.[activeIndex] ?? source.mes ?? '');
  const extra = { ...copy.extra, ...structuredClone(activeInfo?.extra || {}) };
  const plugin = activeInfo?.extra?.nexustavern?.plugin ?? source.extra?.nexustavern?.plugin;
  const variantAttachments = plugin?.variants?.[plugin.activeVariant || 0]?.attachments;
  const attachments = variantAttachments
    ? extractMessageAttachments({ extra: { media: variantAttachments } })
    : extractMessageAttachments(source, activeInfo);
  if (extra.nexustavern) {
    extra.nexustavern = { ...extra.nexustavern };
    delete extra.nexustavern.checkpoint;
    delete extra.nexustavern.continuation;
    delete extra.nexustavern.plugin;
    delete extra.nexustavern.imageReply;
    if (!Object.keys(extra.nexustavern).length) delete extra.nexustavern;
  }
  for (const key of ['media', 'media_display', 'media_index', 'image', 'inline_image', 'file', 'files']) {
    delete extra[key];
  }
  Object.assign(extra, buildSillyTavernAttachmentExtra(attachments));
  copy.mes = text;
  copy.send_date = activeInfo?.send_date || source.send_date;
  copy.extra = extra;
  copy.swipes = [text];
  copy.swipe_id = 0;
  copy.swipe_info = [{ send_date: copy.send_date, extra: structuredClone(extra) }];
  return copy;
}

export async function duplicateChatMessage(avatar, file, messageIndex, options = {}) {
  const isGroup = Boolean(options.isGroup);
  const { filePath, chatFolder } = resolveChatFilePath(avatar, file, isGroup);
  return withChatMutation(filePath, async () => {
    const parsed = readParsedJsonlChat(filePath);
    if (!parsed) throw new Error('Chat file not found');
    const index = Number(messageIndex);
    if (!Number.isInteger(index) || index < 0 || index >= parsed.messages.length) {
      throw new Error('Message index out of range');
    }
    const messages = parsed.messages.slice();
    messages.splice(index + 1, 0, duplicateMessageVariant(messages[index]));
    const backupFile = await ensureChatBackup(filePath, chatFolder, true);
    const synced = await syncChatCheckpointsHeader(parsed.header, messages);
    await writeParsedJsonlChat(filePath, synced.header, messages);
    invalidateChatSummaryFileCache(filePath);
    const limit = Math.max(2, Math.min(Number(options.limit) || 20, 100));
    return {
      ...getChatWindow(avatar, { fileName: file, isGroup, limit,
        afterIndex: Math.max(0, index - Math.floor(limit / 3)) }),
      targetMessageIndex: index + 1,
      checkpoints: synced.checkpoints,
      backupFile,
    };
  });
}

/** Reorder only the active history; alternative swipe continuations remain independent. */
export async function moveChatMessage(avatar, file, messageIndex, direction, options = {}) {
  const isGroup = Boolean(options.isGroup);
  const { filePath, chatFolder } = resolveChatFilePath(avatar, file, isGroup);
  return withChatMutation(filePath, async () => {
    const parsed = readParsedJsonlChat(filePath);
    if (!parsed) throw new Error('Chat file not found');
    const index = Number(messageIndex);
    if (!Number.isInteger(index) || index < 0 || index >= parsed.messages.length) {
      throw new Error('Message index out of range');
    }
    if (direction !== 'up' && direction !== 'down') throw new Error('Invalid move direction');
    const targetIndex = index + (direction === 'up' ? -1 : 1);
    const firstMovableIndex = parsed.messages[0]?.is_user ? 0 : 1;
    if (index < firstMovableIndex || targetIndex < firstMovableIndex || targetIndex >= parsed.messages.length) {
      throw new Error('Cannot move message beyond the available history');
    }
    const messages = parsed.messages.slice();
    [messages[index], messages[targetIndex]] = [messages[targetIndex], messages[index]];
    const backupFile = await ensureChatBackup(filePath, chatFolder, true);
    const synced = await syncChatCheckpointsHeader(parsed.header, messages);
    await writeParsedJsonlChat(filePath, synced.header, messages);
    invalidateChatSummaryFileCache(filePath);
    const limit = Math.max(2, Math.min(Number(options.limit) || 20, 100));
    const startIndex = Math.max(0, Math.min(index, targetIndex) - Math.floor(limit / 3));
    return {
      ...getChatWindow(avatar, { fileName: file, isGroup, limit, afterIndex: startIndex }),
      targetMessageIndex: targetIndex,
      checkpoints: synced.checkpoints,
      backupFile,
    };
  });
}