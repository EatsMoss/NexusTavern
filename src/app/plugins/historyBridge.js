import { accessPluginPackageHistory, accessPluginPackageScenes } from '../../core/api/pluginsApi.js';
import { PluginHistoryError, validatePluginHistoryPage, validatePluginContextSelection } from '../../core/plugins/historyContracts.js';
import { estimateTextTokens } from '../../core/presets/tokenEstimator.js';

/** Selected target comes from the chat owner, never the sandbox. */
export function createPluginHistoryBridge({ tokens, chatContext, transport = accessPluginPackageHistory, sceneTransport = accessPluginPackageScenes, onStorageChanged = () => {} }) {
  return Object.freeze({ bind(lifecycle, access) {
    const run = async (operation, capability, request, send = transport) => {
      const lease = access.createCapabilityLease(capability);
      try {
        lease.assertCurrent();
        const selection = chatContext.getSelection(); const signature = JSON.stringify(selection);
        if (!selection.cardId || !selection.chatFile) throw new PluginHistoryError('PLUGIN_HISTORY_UNAVAILABLE');
        const status = await chatContext.readStatus({ selection, signal: lease.signal });
        if (status.loading) throw new PluginHistoryError('PLUGIN_HISTORY_UNAVAILABLE');
        if (operation === 'messageEvents' && request.after !== undefined && status.isGenerating) throw new PluginHistoryError('PLUGIN_HISTORY_UNAVAILABLE');
        const token = tokens.get(lifecycle.pluginId);
        const work = send(lifecycle.pluginId, { token, operation,
          target: { cardId: selection.cardId, chatFile: selection.chatFile }, request }, lease.signal);
        lease.track?.(work);
        const result = await work;
        lease.assertCurrent();
        if (signature !== JSON.stringify(chatContext.getSelection()) || token !== tokens.get(lifecycle.pluginId)) throw new PluginHistoryError('PLUGIN_HISTORY_STALE');
        if (operation === 'scenes' && capability === 'storage.write') {
          onStorageChanged(lifecycle.pluginId, { scope: 'scene', key: request.key ?? null, revision: result.revision,
            target: { cardId: selection.cardId, chatFile: selection.chatFile } });
        }
        return result;
      } finally { lease.close(); }
    };
    return Object.freeze({
      onMessage(handler, options = {}) {
        if (typeof handler !== 'function' || !options || Object.getPrototypeOf(options) !== Object.prototype
          || Object.keys(options).some((key) => key !== 'includeOwn')
          || options.includeOwn !== undefined && typeof options.includeOwn !== 'boolean') throw new PluginHistoryError('PLUGIN_HISTORY_INVALID');
        const leases = [];
        try { for (const capability of ['events.chat.read', 'history.read']) leases.push(access.createSubscription(capability)); }
        catch (error) { for (const lease of leases) lease.close(); throw error; }
        let closed = false; let running = false; let cursor; let epoch; let target; let timer; let unsubscribe;
        const close = () => {
          if (closed) return; closed = true; clearInterval(timer);
          try { unsubscribe?.(); } catch { /* Source cleanup must not retain capability leases. */ }
          for (const lease of leases) { lease.signal.removeEventListener('abort', close); lease.close(); }
        };
        const poll = async () => {
          if (closed || running) return; running = true;
          try {
            for (const lease of leases) lease.assertCurrent();
            const selection = chatContext.getSelection();
            const selectedTarget = JSON.stringify([selection.cardId, selection.chatFile]);
            if (target !== selectedTarget) { target = selectedTarget; cursor = undefined; epoch = undefined; }
            const result = await run('messageEvents', 'events.chat.read', {
              ...(cursor === undefined ? {} : { after: cursor }), ...(epoch ? { epoch } : {}),
            });
            for (const lease of leases) lease.assertCurrent();
            if (closed) return;
            cursor = result.cursor; epoch = result.epoch;
            for (const message of result.messages) {
              if (closed || target !== JSON.stringify([chatContext.getSelection().cardId, chatContext.getSelection().chatFile])) break;
              for (const lease of leases) lease.assertCurrent();
              if (message.sourcePluginId === lifecycle.pluginId && options.includeOwn !== true) continue;
              try { await handler(message); } catch { /* Independent plugin callback failures do not replay events. */ }
            }
          } catch { /* Loading/selection races are retried, revoked subscriptions close through their signals. */ }
          finally { running = false; }
        };
        try {
          for (const lease of leases) lease.signal.addEventListener('abort', close, { once: true });
          lifecycle.onDispose(close);
          unsubscribe = chatContext.subscribe?.(() => { void poll(); }, close);
          if (closed) { unsubscribe?.(); return close; }
          timer = setInterval(() => { void poll(); }, unsubscribe ? 2000 : 250); timer.unref?.();
          void poll(); return close;
        } catch (error) { close(); throw error; }
      },
      context: (options) => {
        const selection = validatePluginContextSelection(options);
        for (const [key, capability] of [['last', 'history.read'], ['card', 'context.card.read'], ['persona', 'context.persona.read'], ['lore', 'context.lore.read']]) {
          if (selection[key]) { const lease = access.createCapabilityLease(capability); lease.close(); }
        }
        return run('context', selection.last ? 'history.read' : selection.card ? 'context.card.read' : selection.persona ? 'context.persona.read' : 'context.lore.read', selection);
      },
      page: (options) => run('page', 'history.read', validatePluginHistoryPage(options)),
      card: () => run('card', 'context.card.read', {}),
      persona: () => run('persona', 'context.persona.read', {}),
      lore: () => run('lore', 'context.lore.read', {}),
      events: (after, epoch) => run('events', 'events.chat.read', { after, ...(epoch === undefined ? {} : { epoch }) }),
      claimEvent: (id, epoch) => run('claimEvent', 'events.chat.read', { id, epoch }),
      sceneRead: (key) => run('scenes', 'storage.read', { operation: 'read', key }, sceneTransport),
      sceneWrite: (key, value, revision) => run('scenes', 'storage.write', { operation: 'write', key, value, revision }, sceneTransport),
      sceneExport: (before = 0) => run('scenes', 'storage.read', { operation: 'export-page', before }, sceneTransport),
      sceneRestore: (values, revision) => run('scenes', 'storage.write', { operation: 'restore-scene', value: values, revision }, sceneTransport),
      sceneDelete: (key, revision) => run('scenes', 'storage.write', { operation: 'delete', key, revision }, sceneTransport),
      sceneClear: (revision) => run('scenes', 'storage.write', { operation: 'delete-scene', revision }, sceneTransport),
      sceneMigrate: (operations, revision) => run('scenes', 'storage.write', { operation: 'migrate-scene', value: operations, revision }, sceneTransport),
      countTokens(text) {
        if (typeof text !== 'string' || new TextEncoder().encode(text).length > 1024 * 1024) throw new PluginHistoryError('PLUGIN_HISTORY_INVALID');
        return { tokens: estimateTextTokens(text), estimated: true };
      },
    });
  } });
}