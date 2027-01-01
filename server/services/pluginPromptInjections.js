import { randomUUID } from 'node:crypto';
import { canonicalPromptContribution, contributionError } from '../../src/core/plugins/contributionContracts.js';
import { estimateTokens } from './macroResolver.js';

/** Server-only, short-lived permits. HTTP carries opaque IDs, never trusted prompt text. */
export function createPluginPromptInjections({ now = Date.now, ttlMs = 30000, maxPending = 128 } = {}) {
  if (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || !Number.isSafeInteger(maxPending) || maxPending < 1) {
    throw new TypeError('Invalid prompt injection limits.');
  }
  const pending = new Map();
  const invalid = () => { throw contributionError('PLUGIN_CONTRIBUTION_INVALID'); };
  const prune = () => {
    for (const [id, permit] of pending) if (permit.expires <= now()) pending.delete(id);
  };
  const targetKey = (target) => {
    if (!target || Object.getPrototypeOf(target) !== Object.prototype
      || Object.keys(target).sort().join(',') !== 'cardId,chatFile'
      || typeof target.cardId !== 'string' || !target.cardId || target.cardId.length > 256
      || typeof target.chatFile !== 'string' || !target.chatFile || target.chatFile.length > 256) invalid();
    return JSON.stringify([target.cardId, target.chatFile]);
  };
  const requestKey = (requestId) => {
    if (typeof requestId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(requestId)) invalid();
    return requestId;
  };
  return Object.freeze({
    issue({ pluginId, runtimeToken, target, requestId, values, assertCurrent }) {
      prune();
      const key = targetKey(target); requestKey(requestId);
      if (typeof runtimeToken !== 'string' || !runtimeToken || typeof assertCurrent !== 'function'
        || !Array.isArray(values) || values.length < 1 || values.length > 16) invalid();
      assertCurrent();
      const contributions = values.map((value, index) => canonicalPromptContribution(value, pluginId,
        `send-${index}`, 0, estimateTokens));
      if (contributions.reduce((sum, value) => sum + value.tokens, 0) > 4096) {
        throw contributionError('PLUGIN_CONTRIBUTION_BUDGET');
      }
      if (pending.size >= maxPending) throw contributionError('PLUGIN_CONTRIBUTION_LIMIT');
      assertCurrent();
      const id = randomUUID();
      pending.set(id, { runtimeToken, target: key, requestId, contributions, assertCurrent, expires: now() + ttlMs });
      return id;
    },
    consume(ids, { target, requestId, mode, signal, retainAuthorization = false } = {}) {
      prune();
      if (!Array.isArray(ids) || ids.length > 32 || ids.some((id) => typeof id !== 'string')
        || new Set(ids).size !== ids.length) invalid();
      if (!ids.length) return retainAuthorization ? { contributions: [], assertCurrent() {} } : [];
      const key = targetKey(target); requestKey(requestId);
      const permits = ids.map((id) => pending.get(id));
      // Burn the entire presented batch even when one permit is forged, stale or out of scope.
      // A failed admission must never leave a valid contribution available for a later turn.
      ids.forEach((id) => pending.delete(id));
      signal?.throwIfAborted();
      if (!['reply', 'continue'].includes(mode) || permits.some((permit) => !permit
        || permit.target !== key || permit.requestId !== requestId)) invalid();
      for (const permit of permits) permit.assertCurrent();
      const contributions = permits.flatMap((permit) => permit.contributions);
      if (contributions.reduce((sum, value) => sum + value.tokens, 0) > 4096) {
        throw contributionError('PLUGIN_CONTRIBUTION_BUDGET');
      }
      const detached = structuredClone(contributions);
      return retainAuthorization ? { contributions: detached, assertCurrent() {
        signal?.throwIfAborted(); for (const permit of permits) permit.assertCurrent();
      } } : detached;
    },
    discard(runtimeToken, ids) {
      if (!Array.isArray(ids) || ids.length > 32 || ids.some((id) => typeof id !== 'string')) invalid();
      for (const id of ids) if (pending.get(id)?.runtimeToken === runtimeToken) pending.delete(id);
    },
    close(runtimeToken) {
      for (const [id, permit] of pending) if (permit.runtimeToken === runtimeToken) pending.delete(id);
    },
  });
}

export const pluginPromptInjections = createPluginPromptInjections();