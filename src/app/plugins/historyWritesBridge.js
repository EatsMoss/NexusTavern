import { accessPluginPackageHistoryWrite } from '../../core/api/pluginsApi.js';
import { PluginHistoryError } from '../../core/plugins/historyContracts.js';

export function createPluginHistoryWritesBridge({ tokens, chatContext, transport = accessPluginPackageHistoryWrite }) {
  const tasks = new Map(); const listeners = new Set(); let revision = 0;
  const notify = () => { revision += 1; for (const listener of listeners) listener(); };
  const assert = (task) => {
    task.lease.assertCurrent();
    if (task.selection !== JSON.stringify(chatContext.getSelection()) || task.token !== tokens.get(task.pluginId)) throw new PluginHistoryError('PLUGIN_HISTORY_STALE');
  };
  const close = (task, error) => {
    if (!tasks.delete(task.id)) return;
    clearTimeout(task.timer);
    task.lease.signal.removeEventListener('abort', task.abort); task.lease.close();
    if (error) task.reject(error); notify();
  };
  const bridge = Object.freeze({ subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }, getRevision: () => revision,
    list: () => [...tasks.values()].map(({ id, pluginId, review, status }) => ({ id, pluginId, review, status })),
    cancel(id) { const task = tasks.get(id); if (task) close(task, new PluginHistoryError('PLUGIN_HISTORY_DENIED')); },
    async approve(id, draft = false, alwaysAllow = false) {
      const task = tasks.get(id); if (!task) throw new PluginHistoryError('PLUGIN_HISTORY_STALE');
      if (task.status !== 'awaiting-consent') throw new PluginHistoryError('PLUGIN_HISTORY_STALE');
      try {
        assert(task);
        if (draft) { chatContext.insertDraft(task.review.after); close(task); task.resolve({ draft: true }); return; }
        task.status = 'saving'; notify();
        const result = await transport(task.pluginId, 'commit', { token: task.token, id: task.review.id, alwaysAllow,
          background: task.review.autoHistoryWrite === true }, task.lease.signal);
        assert(task);
        task.status = 'saved'; task.undoId = result.undoId; task.resolve({ revision: result.revision }); notify();
        await chatContext.refresh?.();
        const refreshed = chatContext.getSelection(); const previous = JSON.parse(task.selection);
        if (refreshed.cardId === previous.cardId && refreshed.chatFile === previous.chatFile) task.selection = JSON.stringify(refreshed);
      } catch (error) { close(task, error); throw error; }
    },
    async undo(id) {
      const task = tasks.get(id); if (!task?.undoId) throw new PluginHistoryError('PLUGIN_HISTORY_STALE');
      try { assert(task); await transport(task.pluginId, 'undo', { token: task.token, id: task.undoId }, task.lease.signal); await chatContext.refresh?.(); close(task); }
      catch (error) { close(task, error); throw error; }
    },
    bind(lifecycle, access) { return Object.freeze({ async propose(request) {
      const lease = access.createCapabilityLease('history.write');
      const selection = chatContext.getSelection(); const signature = JSON.stringify(selection);
      const token = tokens.get(lifecycle.pluginId);
      let task;
      try {
        lease.assertCurrent();
        if (tasks.size >= 32) {
          for (const existing of tasks.values()) {
            if (existing.status === 'saved') { close(existing); if (tasks.size < 32) break; }
          }
        }
        if (tasks.size >= 32) throw new PluginHistoryError('PLUGIN_HISTORY_LIMIT');
        const review = await transport(lifecycle.pluginId, 'review', { token, target: { cardId: selection.cardId, chatFile: selection.chatFile }, request }, lease.signal);
        if (signature !== JSON.stringify(chatContext.getSelection())) throw new PluginHistoryError('PLUGIN_HISTORY_STALE');
        lease.assertCurrent();
        const promise = new Promise((resolve, reject) => {
          task = { id: review.id, pluginId: lifecycle.pluginId, token, selection: signature, lease, review, resolve, reject, status: 'awaiting-consent' };
        });
        task.abort = () => close(task, new PluginHistoryError('PLUGIN_HISTORY_DENIED'));
        lease.signal.addEventListener('abort', task.abort, { once: true }); tasks.set(task.id, task);
        task.timer = setTimeout(task.abort, 290_000);
        lifecycle.onDispose?.(task.abort);
        if (review.autoHistoryWrite === true) void bridge.approve(task.id).catch(() => {});
        else notify();
        return await promise;
      } catch (error) { if (!task) lease.close(); throw error; }
    } }); },
  });
  return bridge;
}