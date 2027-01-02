import { randomUUID } from 'node:crypto';
import { withFileMutation } from '../utils/fileMutation.js';
import { resolveChatFilePath, readParsedJsonlChat, writeParsedJsonlChat } from './chatJsonlCodec.js';
import { pluginHistoryRevision } from './pluginHistory.js';
import { PluginHistoryError } from '../../src/core/plugins/historyContracts.js';

/** Review tokens are host-only; commit and undo both compare the complete persisted revision. */
export function createPluginHistoryWrites({ authorizeRuntime, resolve = resolveChatFilePath,
  read = readParsedJsonlChat, write = writeParsedJsonlChat, lock = withFileMutation, now = Date.now } = {}) {
  const reviews = new Map(); const undos = new Map();
  const fail = (code) => { throw new PluginHistoryError(code); };
  const authorize = (id, token) => { if (!authorizeRuntime(id, token).includes('history.write')) fail('PLUGIN_HISTORY_DENIED'); };
  const sweep = () => { for (const map of [reviews, undos]) for (const [key, item] of map) if (item.expires <= now()) map.delete(key); };
  return Object.freeze({
    async review(id, token, target, request) {
      authorize(id, token); sweep();
      if (reviews.size >= 64 || !request || Object.keys(request).sort().join(',') !== 'messageId,revision,text'
        || typeof request.messageId !== 'string' || typeof request.text !== 'string' || Buffer.byteLength(request.text) > 256 * 1024
        || !/^[a-f0-9]{64}$/.test(request.revision)
        || !target || Object.keys(target).sort().join(',') !== 'cardId,chatFile') fail('PLUGIN_HISTORY_INVALID');
      const { filePath } = resolve(target.cardId, target.chatFile, false);
      return lock(filePath, async () => {
        authorize(id, token); const parsed = read(filePath);
        if (!parsed || pluginHistoryRevision(parsed.messages) !== request.revision) fail('PLUGIN_HISTORY_STALE');
        const index = parsed.messages.findIndex((message) => message.extra?.nexustavern?.messageId === request.messageId);
        if (index < 0) fail('PLUGIN_HISTORY_STALE');
        const reviewId = randomUUID(); const before = parsed.messages[index].mes || '';
        if (Buffer.byteLength(before) > 256 * 1024) fail('PLUGIN_HISTORY_LIMIT');
        reviews.set(reviewId, { id, token, filePath, request: structuredClone(request), index, expires: now() + 300_000 });
        return { id: reviewId, before, after: request.text, revision: request.revision };
      });
    },
    async commit(id, token, reviewId) {
      authorize(id, token); sweep(); const review = reviews.get(reviewId);
      while (undos.size >= 64) undos.delete(undos.keys().next().value);
      if (!review || review.id !== id || review.token !== token) fail('PLUGIN_HISTORY_DENIED');
      return lock(review.filePath, async () => {
        authorize(id, token); const parsed = read(review.filePath);
        if (!parsed || pluginHistoryRevision(parsed.messages) !== review.request.revision) fail('PLUGIN_HISTORY_STALE');
        const before = structuredClone(parsed.messages[review.index]);
        const message = parsed.messages[review.index]; message.mes = review.request.text;
        if (Array.isArray(message.swipes)) message.swipes[message.swipe_id || 0] = review.request.text;
        authorize(id, token);
        await write(review.filePath, parsed.header, parsed.messages, { eventSource: { type: 'plugin', pluginId: id }, authorize: () => authorize(id, token) });
        reviews.delete(reviewId);
        const revision = pluginHistoryRevision(parsed.messages); const undoId = randomUUID();
        undos.set(undoId, { id, token, filePath: review.filePath, index: review.index, before, revision, expires: now() + 300_000 });
        return { revision, undoId };
      });
    },
    async undo(id, token, undoId) {
      authorize(id, token); sweep(); const item = undos.get(undoId);
      if (!item || item.id !== id || item.token !== token) fail('PLUGIN_HISTORY_DENIED');
      return lock(item.filePath, async () => {
        authorize(id, token); const parsed = read(item.filePath);
        if (!parsed || pluginHistoryRevision(parsed.messages) !== item.revision) fail('PLUGIN_HISTORY_STALE');
        parsed.messages[item.index] = item.before;
        authorize(id, token);
        await write(item.filePath, parsed.header, parsed.messages, { eventSource: { type: 'plugin', pluginId: id }, authorize: () => authorize(id, token) });
        undos.delete(undoId); return { revision: pluginHistoryRevision(parsed.messages) };
      });
    },
  });
}