import { createPluginHost } from '@core/plugins/host.js';
import { createPluginContributionHost } from '@core/plugins/contributions.js';
import { createPluginDisplayTransform } from './pluginDisplayTransform.js';
import { createPluginPackageHost } from '../plugins/packageHost.js';
import { createPluginMessageActionHost } from '@core/plugins/messageActions.js';
import { createPluginUiAttachmentHost } from '@core/plugins/uiAttachments.js';
import { createPluginUiButtonHost } from '@core/plugins/uiButtons.js';
import { createPluginBeforeSendHost } from '@core/plugins/beforeSend.js';
import { createPluginMessageRendererHost } from '@core/plugins/messageRenderers.js';

/** App-only lifetime owner. Construction is inert; mount runs only after React commit. */
export function createPluginHostOwner({ createHost = createPluginHost, packages = false } = {}) {
  if (typeof createHost !== 'function') throw new TypeError('Invalid plugin host factory.');
  let current = null;
  let host = null;
  let draining = false;
  let state = 'idle';
  let reason = null;
  const listeners = new Set();
  const notify = () => { for (const listener of [...listeners]) { try { listener(); } catch { /* Observer isolation. */ } } };

  const start = (mount) => {
    if (current !== mount || reason || mount.host) return;
    try {
      mount.contributions = createPluginContributionHost();
      mount.beforeSend = createPluginBeforeSendHost({ chatContext: mount.chatContext });
      mount.uiAttachments = createPluginUiAttachmentHost({ chatContext: mount.chatContext });
      mount.unsubscribeUi = mount.uiAttachments.subscribe(notify);
      mount.uiButtons = createPluginUiButtonHost({ chatContext: mount.chatContext });
      mount.unsubscribeButtons = mount.uiButtons.subscribe(notify);
      mount.messageActions = createPluginMessageActionHost({ chatContext: mount.chatContext });
      mount.messageRenderers = createPluginMessageRendererHost({ chatContext: mount.chatContext });
      mount.unsubscribeRenderers = mount.messageRenderers.subscribe(notify);
      mount.unsubscribeActions = mount.messageActions.subscribe(notify);
      mount.unsubscribeDisplay = mount.contributions.subscribe(() => {
        mount.displayTransform = mount.contributions.hasTextStage('display')
          ? createPluginDisplayTransform(mount.contributions, mount.chatContext, () => {
            if (current !== mount || host !== mount.host || mount.host.closed) throw new Error('Display owner closed');
          }) : null;
        notify();
      });
      mount.host = packages ? createPluginPackageHost({ createHost, chatContext: mount.chatContext, contributions: mount.contributions, messageActions: mount.messageActions, messageRenderers: mount.messageRenderers, uiAttachments: mount.uiAttachments, uiButtons: mount.uiButtons, beforeSend: mount.beforeSend })
        : createHost({ chatContext: mount.chatContext, contributions: mount.contributions, messageActions: mount.messageActions, messageRenderers: mount.messageRenderers, uiAttachments: mount.uiAttachments, uiButtons: mount.uiButtons, beforeSend: mount.beforeSend });
      mount.unsubscribeGeneration = mount.host.generationTasks?.subscribe(notify);
      mount.unsubscribeIntegrations = mount.host.integrationTasks?.subscribe(notify);
      mount.unsubscribeConnections = mount.host.connectionTasks?.subscribe(notify);
      mount.unsubscribeWrites = mount.host.historyWrites?.subscribe(notify);
      host = mount.host;
      state = 'ready';
    } catch {
      mount.unsubscribeDisplay?.();
      mount.unsubscribeUi?.();
      mount.unsubscribeButtons?.();
      mount.unsubscribeRenderers?.();
      mount.unsubscribeActions?.(); mount.unsubscribeGeneration?.(); mount.unsubscribeWrites?.();
      mount.unsubscribeIntegrations?.(); mount.unsubscribeConnections?.();
      reason = 'initialization'; state = 'blocked';
    }
    notify();
  };

  return Object.freeze({
    getHost: () => host,
    async interceptSend(input, options) {
      const mount = current;
      if (state !== 'ready' || !host || host.closed || !mount?.beforeSend) throw new Error('Plugin send owner unavailable.');
      const selection = mount.chatContext?.getSelection?.();
      if (!selection?.cardId || !selection?.chatFile) {
        return { cancel: false, clearComposer: false, text: String(input?.text ?? ''), injectionTurn: null };
      }
      const result = await mount.beforeSend.intercept(input, options);
      if (current !== mount || host !== mount.host || host.closed) {
        await result.injectionTurn?.release(); throw new Error('Plugin send owner changed.');
      }
      return result;
    },
    getDisplayTransform: () => current?.displayTransform || null,
    getMessageActions: () => current?.messageActions || null,
    getMessageRenderers: () => current?.messageRenderers || null,
    getUiAttachments: () => current?.uiAttachments || null,
    getUiButtons: () => current?.uiButtons || null,
    getGenerationTasks: () => current?.host?.generationTasks || null,
    getIntegrationTasks: () => current?.host?.integrationTasks || null,
    getConnectionTasks: () => current?.host?.connectionTasks || null,
    getHistoryWrites: () => current?.host?.historyWrites || null,
    // Fixed owner-local diagnostics, not plugin errors or raw factory/cleanup exceptions.
    getStatus: () => ({ state, reason }),
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('Invalid plugin host owner listener.');
      listeners.add(listener); return () => listeners.delete(listener);
    },
    mount(chatContext) {
      if (current) throw new TypeError('The plugin host owner is already mounted.');
      const mount = { chatContext, host: null, displayTransform: null };
      current = mount;
      if (!draining) start(mount);
      return () => {
        if (current !== mount) return;
        current = null;
        host = null;
        mount.unsubscribeDisplay?.();
        mount.unsubscribeUi?.();
        mount.unsubscribeButtons?.();
        mount.unsubscribeRenderers?.();
        mount.unsubscribeActions?.(); mount.unsubscribeGeneration?.(); mount.unsubscribeWrites?.();
        mount.unsubscribeIntegrations?.(); mount.unsubscribeConnections?.();
        if (!mount.host) { notify(); return; }
        state = 'stopping';
        // Publish the barrier before shutdown's synchronous abort listeners can re-enter.
        draining = true;
        notify();
        const finish = (result) => {
          if (result?.graceful !== true) reason = 'cleanup';
          draining = false;
          state = reason ? 'blocked' : 'idle';
          notify();
          // Retain only the latest pending mount, not a promise handler/port per replacement.
          if (current) start(current);
        };
        try { Promise.resolve(mount.host.shutdown()).then(finish, () => finish(null)); }
        catch { finish(null); }
      };
    },
  });
}
