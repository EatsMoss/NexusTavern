import { PluginAccessError } from './errors.js';
import { assertPluginSelection as assertSelection, pluginDataProperty as dataProperty,
  projectPluginSelection as projectSelection } from './selection.js';

const operation = 'context.chat.read';
const invalid = () => { throw new PluginAccessError('PLUGIN_CONTEXT_INVALID', operation); };

function waitForStatus(task, lease, timeoutMs) {
  return new Promise((resolve, reject) => {
    let timer;
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      lease.signal.removeEventListener('abort', cancel);
      if (error) reject(error);
      else resolve(result);
    };
    const cancel = () => {
      try { lease.assertCurrent(); } catch (error) { finish(error); return; }
      finish(new PluginAccessError('PLUGIN_CONTEXT_CANCELLED', operation));
    };
    // Observe failures even if a host adapter settles after cancellation or deadline.
    task.then((result) => finish(null, result), () => finish(new PluginAccessError('PLUGIN_CONTEXT_FAILED', operation)));
    if (lease.signal.aborted) { cancel(); return; }
    lease.signal.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(() => {
      finish(new PluginAccessError('PLUGIN_CONTEXT_TIMEOUT', operation));
      lease.cancel();
    }, timeoutMs);
  });
}

/**
 * Host composition for the single implemented read operation. No React, network, storage, or new chat owner.
 * getSelection is synchronous and supplies an admission epoch, not a persisted chat/message revision.
 */
export function createPluginContextHost({ access, getSelection, readStatus, timeoutMs = 2000 } = {}) {
  if (!access || typeof access.bind !== 'function' || typeof getSelection !== 'function' || typeof readStatus !== 'function') {
    throw new TypeError('Invalid plugin context host adapters.');
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) throw new TypeError('Invalid plugin context deadline.');
  const selection = () => {
    try { return projectSelection(getSelection()); } catch { invalid(); }
  };
  return Object.freeze({
    bind(context) {
      const binding = access.bind(context);
      return Object.freeze({
        /** @returns {Promise<import('./authorContracts.js').PluginSelectedChatSnapshot>} Detached allowlisted read, never mutation authority. */
        async getSelectedChat(...args) {
          if (args.length) throw new PluginAccessError('PLUGIN_CONTEXT_REQUEST_INVALID', operation);
          const lease = binding.createLease('context.chat.read');
          try {
            const expected = selection();
            await Promise.resolve();
            lease.assertCurrent();
            assertSelection(expected, selection());
            lease.assertCurrent();
            let status = null;
            if (expected.cardId !== null) {
              let task;
              try { task = Promise.resolve(readStatus({ selection: { ...expected }, signal: lease.signal })); }
              catch { throw new PluginAccessError('PLUGIN_CONTEXT_FAILED', operation); }
              lease.track(task);
              status = await waitForStatus(task, lease, timeoutMs);
            }
            lease.assertCurrent();
            assertSelection(expected, selection());
            if (expected.cardId === null) {
              lease.assertCurrent();
              return { selectionRevision: expected.revision, chat: null };
            }
            let loading;
            let isGenerating;
            try {
              loading = dataProperty(status, 'loading');
              isGenerating = dataProperty(status, 'isGenerating');
              if (typeof loading !== 'boolean' || typeof isGenerating !== 'boolean') invalid();
            } catch { invalid(); }
            // Adapter/projection calls can synchronously revoke or stop an instance too.
            assertSelection(expected, selection());
            lease.assertCurrent();
            return { selectionRevision: expected.revision,
              chat: { cardId: expected.cardId, chatFile: expected.chatFile, loading, isGenerating } };
          } finally {
            lease.close();
          }
        },
      });
    },
  });
}
