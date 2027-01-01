import { PluginRpcError } from './rpcErrors.js';
import { copyPluginStorageValue } from './storageContracts.js';
import { canonicalPromptContribution } from './contributionContracts.js';

/** Owner-local interception queue. The selected target is supplied by the chat owner, never RPC. */
export function createPluginBeforeSendHost({ chatContext, timeoutMs = 5000 } = {}) {
  if (!chatContext || typeof chatContext.getSelection !== 'function'
    || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw new TypeError('Invalid before-send host.');
  const registrations = new Set(); const tasks = new Map(); let nextOrder = 0;
  let running = false;
  const fail = (code = 'PLUGIN_RPC_FAILED') => { throw new PluginRpcError(code); };
  const check = (task) => {
    task.registration.lease.assertCurrent();
    if (task.registration.lifecycle.signal.aborted || task.signal?.aborted
      || task.selection !== JSON.stringify(chatContext.getSelection())) fail('PLUGIN_RPC_CLOSED');
  };
  const finish = (task, error, value) => {
    if (!tasks.delete(task.id)) return;
    clearTimeout(task.timer);
    task.registration.lease.signal.removeEventListener('abort', task.abort);
    task.signal?.removeEventListener('abort', task.abort);
    if (error) task.reject(error); else task.resolve(value);
  };
  const validateResult = (raw) => {
    if (raw === null || raw === undefined) return {};
    const value = copyPluginStorageValue(raw);
    if (!value || Array.isArray(value) || typeof value !== 'object'
      || Object.keys(value).some((key) => !['cancel', 'clearComposer', 'text', 'promptInjections'].includes(key))
      || value.cancel !== undefined && typeof value.cancel !== 'boolean'
      || value.clearComposer !== undefined && (value.cancel !== true || typeof value.clearComposer !== 'boolean')
      || value.text !== undefined && typeof value.text !== 'string'
      || value.cancel === true && (value.text !== undefined || value.promptInjections !== undefined)
      || value.promptInjections !== undefined && (!Array.isArray(value.promptInjections) || value.promptInjections.length > 16)) fail('PLUGIN_RPC_MESSAGE_INVALID');
    return value;
  };
  return Object.freeze({
    async intercept(raw, { signal } = {}) {
      if (running) fail('PLUGIN_RPC_LIMIT');
      const value = copyPluginStorageValue(raw);
      const selection = chatContext.getSelection();
      if (!selection.cardId || !selection.chatFile || typeof value?.text !== 'string'
        || !['reply', 'continue', 'swipe'].includes(value.mode) || !Array.isArray(value.attachments)
        || Object.keys(value).some((key) => !['text', 'mode', 'attachments'].includes(key))) fail('PLUGIN_RPC_MESSAGE_INVALID');
      const attachments = value.attachments.map((item) => {
        if (!item || Object.keys(item).sort().join(',') !== 'name,size,type'
          || typeof item.name !== 'string' || typeof item.type !== 'string'
          || !Number.isSafeInteger(item.size) || item.size < 0) fail('PLUGIN_RPC_MESSAGE_INVALID');
        return item;
      });
      running = true;
      let text = value.text;
      const permits = []; const contributing = [];
      const requestId = `gen_${globalThis.crypto.randomUUID()}`;
      const release = async () => { await Promise.allSettled(permits.splice(0).map((permit) => permit.release())); };
      const assertCurrent = () => {
        if (signal?.aborted || JSON.stringify(selection) !== JSON.stringify(chatContext.getSelection())) fail('PLUGIN_RPC_CLOSED');
        for (const entry of contributing) {
          if (!registrations.has(entry)) fail('PLUGIN_RPC_CLOSED');
          entry.lease.assertCurrent(); entry.lifecycle.signal.throwIfAborted();
        }
        for (const permit of permits) permit.assertCurrent();
      };
      let transferred = false;
      try {
        const entries = [...registrations].sort((a, b) => a.lifecycle.pluginId.localeCompare(b.lifecycle.pluginId) || a.order - b.order);
        for (const registration of entries) {
          if (!registrations.has(registration)) fail('PLUGIN_RPC_CLOSED');
          const result = await new Promise((resolve, reject) => {
            const task = { id: globalThis.crypto.randomUUID(), registration, selection: JSON.stringify(selection), signal,
              input: { text, mode: value.mode, target: { cardId: selection.cardId, chatFile: selection.chatFile }, attachments },
              resolve, reject, claimed: false };
            task.abort = () => finish(task, new PluginRpcError('PLUGIN_RPC_CLOSED'));
            tasks.set(task.id, task);
            task.timer = setTimeout(() => finish(task, new PluginRpcError('PLUGIN_SANDBOX_TIMEOUT')), timeoutMs);
            registration.lease.signal.addEventListener('abort', task.abort, { once: true });
            signal?.addEventListener('abort', task.abort, { once: true });
            try { check(task); } catch (error) { finish(task, error); }
          });
          registration.lease.assertCurrent();
          if (signal?.aborted || JSON.stringify(selection) !== JSON.stringify(chatContext.getSelection())) fail('PLUGIN_RPC_CLOSED');
          if (result.cancel) return { cancel: true, clearComposer: result.clearComposer === true };
          if (result.text !== undefined) text = result.text;
          if (result.promptInjections?.length) {
            if (!registration.promptBridge?.promptOnce || permits.length >= 32) fail('PLUGIN_RPC_METHOD_INVALID');
            result.promptInjections.forEach((item, index) => canonicalPromptContribution(item,
              registration.lifecycle.pluginId, `send-${index}`, 0, () => 0));
            const lease = registration.access.createCapabilityLease('prompt.contribute');
            try { lease.assertCurrent(); } finally { lease.close(); }
            const permit = await registration.promptBridge.promptOnce({ cardId: selection.cardId, chatFile: selection.chatFile },
              requestId, result.promptInjections);
            permits.push(permit); contributing.push(registration);
            assertCurrent();
          }
        }
        if (signal?.aborted || JSON.stringify(selection) !== JSON.stringify(chatContext.getSelection())) fail('PLUGIN_RPC_CLOSED');
        assertCurrent();
        if (permits.length) {
          transferred = true;
          return { text, cancel: false, injectionTurn: { requestId, ids: permits.map((permit) => permit.id), assertCurrent, release } };
        }
        return { text, cancel: false };
      } finally { running = false; if (!transferred) await release(); }
    },
    bind(lifecycle, access, promptBridge) {
      let registration;
      const remove = () => {
        if (!registration) return;
        const entry = registration; registration = undefined; registrations.delete(entry);
        entry.lease.signal.removeEventListener('abort', remove);
        lifecycle.signal.removeEventListener('abort', remove);
        for (const task of tasks.values()) if (task.registration === entry) finish(task, new PluginRpcError('PLUGIN_RPC_CLOSED'));
        entry.lease.close();
      };
      const own = (id) => {
        const task = tasks.get(id);
        if (!task || task.registration !== registration) fail('PLUGIN_RPC_METHOD_INVALID');
        try { check(task); } catch (error) { finish(task, error); throw error; }
        return task;
      };
      return Object.freeze({
        register() {
          if (registration || lifecycle.signal.aborted) fail('PLUGIN_RPC_METHOD_INVALID');
          const lease = access.createCapabilityLease('messages.send.intercept');
          registration = { lifecycle, lease, access, promptBridge, order: nextOrder++ }; registrations.add(registration);
          lease.signal.addEventListener('abort', remove, { once: true });
          lifecycle.signal.addEventListener('abort', remove, { once: true });
          if (lease.signal.aborted) remove();
          return null;
        },
        unregister() { remove(); return null; },
        next() {
          const task = [...tasks.values()].find((entry) => entry.registration === registration && !entry.claimed);
          if (!task) return null;
          own(task.id); task.claimed = true;
          return { id: task.id, input: copyPluginStorageValue(task.input) };
        },
        status(id) { const task = tasks.get(id); if (!task || task.registration !== registration) return { cancelled: true };
          try { own(id); return { cancelled: false }; } catch { return { cancelled: true }; } },
        result(id, raw) { const task = own(id); if (!task.claimed) fail('PLUGIN_RPC_METHOD_INVALID');
          try { finish(task, null, validateResult(raw)); } catch (error) { finish(task, error); throw error; }
          return null; },
        fail(id) { const task = own(id); finish(task, new PluginRpcError('PLUGIN_RPC_FAILED')); return null; },
      });
    },
  });
}