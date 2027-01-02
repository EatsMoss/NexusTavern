import { PluginAccessError } from './errors.js';
import { PluginRpcError } from './rpcErrors.js';
import { parsePluginRpcMessage, PLUGIN_RPC_MAX_BYTES } from './rpcProtocol.js';
import { PluginExtensionError } from './extensionErrors.js';
import { PluginGenerationError } from './generationContracts.js';
import { PluginHistoryError } from './historyContracts.js';
import { PluginIntegrationError } from './integrationContracts.js';

/** One private port, one actual lifecycle-bound API. No caller IDs, namespaces, grants or generic dispatch. */
export function createPluginRpcBroker({ port, channel, context, onFault = () => {},
  maxPending = 64, maxRequestsPerSecond = 256, maxRequests = Number.MAX_SAFE_INTEGER, allowExtensions = false } = {}) {
  if (!port || typeof port.postMessage !== 'function' || typeof port.addEventListener !== 'function'
    || typeof port.close !== 'function' || !/^[a-f0-9]{64}$/.test(channel)
    || !context?.signal || typeof context.context?.getSelectedChat !== 'function'
    || typeof context.events?.subscribeSelectedChat !== 'function'
    || typeof context.commands?.stopSelectedChatGeneration !== 'function' || typeof onFault !== 'function') {
    throw new TypeError('Invalid plugin RPC broker adapters.');
  }
  for (const [limit, maximum] of [[maxPending, 128], [maxRequestsPerSecond, 1024], [maxRequests, Number.MAX_SAFE_INTEGER]]) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > maximum) throw new TypeError('Invalid plugin RPC limits.');
  }
  let closed = false;
  let ready = false;
  let lastId = 0;
  let pending = 0;
  let windowStart = Date.now();
  let requests = 0;
  let unsubscribe;
  let unsubscribeTheme;
  const syncSubscriptions = new Map();
  let eventPending = false;
  const close = () => {
    if (closed) return;
    closed = true;
    port.removeEventListener('message', receive);
    port.removeEventListener('messageerror', messageError);
    context.signal.removeEventListener('abort', close);
    try { unsubscribe?.(); } catch { /* Cleanup cannot retain a closed transport. */ }
    unsubscribe = undefined;
    try { unsubscribeTheme?.(); } catch { /* Close independently. */ }
    unsubscribeTheme = undefined;
    for (const dispose of syncSubscriptions.values()) { try { dispose(); } catch { /* Independent cleanup. */ } }
    syncSubscriptions.clear();
    try { context.documentSurfaces?.releaseOverlay(); } catch { /* A closed channel cannot retain pointer capture. */ }
    try { context.chat?.unregister(); } catch { /* Release pending interception independently. */ }
    port.close();
  };
  const fault = (code) => {
    if (closed) return;
    close();
    try { onFault(new PluginRpcError(code)); } catch { /* Host diagnostics cannot revive a channel. */ }
  };
  const send = (message) => {
    if (closed || context.signal.aborted) { close(); return; }
    try {
      const raw = JSON.stringify({ v: 1, channel, ...message });
      parsePluginRpcMessage(raw, PLUGIN_RPC_MAX_BYTES);
      port.postMessage(raw);
    } catch { fault('PLUGIN_RPC_FAILED'); }
  };
  const invalidate = () => {
    if (eventPending || closed) return;
    eventPending = true;
    queueMicrotask(() => {
      eventPending = false;
      send({ type: 'event', event: 'selectedChat' });
    });
  };
  const invoke = ({ method, params }) => {
    if (method === 'chat.onMessage' && params.length === 1 && context.history?.onMessage) {
      if (syncSubscriptions.has('chatMessage')) throw new PluginRpcError('PLUGIN_RPC_METHOD_INVALID');
      syncSubscriptions.set('chatMessage', context.history.onMessage((value) => send({ type: 'event', event: 'chatMessage', value }), params[0]));
      return null;
    }
    if (method === 'chat.offMessage' && params.length === 0) {
      syncSubscriptions.get('chatMessage')?.(); syncSubscriptions.delete('chatMessage'); return null;
    }
    if (context.uiButtons) {
      const methods = { 'ui.registerButton': ['register', 1], 'ui.unregisterButton': ['unregister', 1],
        'ui.nextButton': ['next', 0], 'ui.buttonStatus': ['status', 1], 'ui.completeButton': ['complete', 1] };
      if (Object.hasOwn(methods, method) && params.length === methods[method][1]) return context.uiButtons[methods[method][0]](...params);
      if (method === 'ui.subscribeButtons' && params.length === 0) {
        if (!syncSubscriptions.has('buttonQueued')) syncSubscriptions.set('buttonQueued',
          context.uiButtons.subscribe(() => send({ type: 'event', event: 'buttonQueued' })));
        return null;
      }
      if (method === 'ui.unsubscribeButtons' && params.length === 0) {
        syncSubscriptions.get('buttonQueued')?.(); syncSubscriptions.delete('buttonQueued'); return null;
      }
    }
    if (context.messageRenderers) {
      const methods = { 'messageRenderers.register': 1, 'messageRenderers.unregister': 1,
        'messageRenderers.next': 0, 'messageRenderers.status': 1, 'messageRenderers.result': 2, 'messageRenderers.fail': 1,
        'messageRenderers.invalidate': 0 };
      if (Object.hasOwn(methods, method) && params.length === methods[method]) return context.messageRenderers[method.split('.')[1]](...params);
      if (method === 'messageRenderers.subscribe' && params.length === 0) {
        if (!syncSubscriptions.has('rendererQueued')) syncSubscriptions.set('rendererQueued',
          context.messageRenderers.subscribe(() => send({ type: 'event', event: 'rendererQueued' })));
        return null;
      }
      if (method === 'messageRenderers.unsubscribe' && params.length === 0) {
        syncSubscriptions.get('rendererQueued')?.(); syncSubscriptions.delete('rendererQueued'); return null;
      }
    }
    if (context.documentSurfaces) {
      if (method === 'ui.setOverlayInteractive' && params.length === 1) return context.documentSurfaces.setOverlayInteractive(params[0]);
      if (method === 'ui.openModal' && params.length <= 1) return context.documentSurfaces.openModal(...params);
      if (method === 'ui.closeModal' && params.length === 0) return context.documentSurfaces.closeModal();
      if (method === 'ui.getModal' && params.length === 0) return context.documentSurfaces.getModal();
      if (method === 'ui.subscribeModal' && params.length === 0) {
        if (!syncSubscriptions.has('modalChanged')) syncSubscriptions.set('modalChanged',
          context.documentSurfaces.subscribeModal((value) => send({ type: 'event', event: 'modalChanged', value })));
        return null;
      }
      if (method === 'ui.unsubscribeModal' && params.length === 0) {
        syncSubscriptions.get('modalChanged')?.(); syncSubscriptions.delete('modalChanged'); return null;
      }
    }
    for (const kind of ['connections', 'http']) if (context[kind]) {
      if (method === `${kind}.listTargets` && params.length === 0) return context[kind].listTargets();
      if (method === `${kind}.start` && params.length === 1) return context[kind].start(params[0]);
      if (method === `${kind}.poll` && params.length === 2) return context[kind].poll(...params);
      if (method === `${kind}.cancel` && params.length === 1) return context[kind].cancel(params[0]);
    }
    if (context.chat) {
      if (['chat.register', 'chat.unregister', 'chat.next'].includes(method) && params.length === 0) return context.chat[method.split('.')[1]]();
      if (['chat.status', 'chat.fail'].includes(method) && params.length === 1) return context.chat[method.split('.')[1]](params[0]);
      if (method === 'chat.result' && params.length === 2) return context.chat.result(...params);
    }
    if (context.runtime && method === 'runtime.sendMessage' && params.length === 1) return context.runtime.sendMessage(params[0]);
    const syncMethods = { 'runtime.onMessage': ['runtimeMessage', context.runtime?.onMessage],
      'events.onStorageChanged': ['storageChanged', context.events.onStorageChanged] };
    if (Object.hasOwn(syncMethods, method) && params.length === 0) {
      const [event, subscribe] = syncMethods[method];
      if (typeof subscribe !== 'function') throw new PluginRpcError('PLUGIN_RPC_METHOD_INVALID');
      if (!syncSubscriptions.has(event)) syncSubscriptions.set(event, subscribe((value) => send({ type: 'event', event, value })));
      return null;
    }
    if (['runtime.offMessage', 'events.offStorageChanged'].includes(method) && params.length === 0) {
      const event = method === 'runtime.offMessage' ? 'runtimeMessage' : 'storageChanged';
      syncSubscriptions.get(event)?.(); syncSubscriptions.delete(event); return null;
    }
    if (context.integrations && params.length === 1 && ['integrations.start', 'integrations.poll', 'integrations.cancel'].includes(method)) return context.integrations[method.split('.')[1]](params[0]);
    if (context.uiAttachments && params.length === 1) {
      const methods = { 'ui.attach': 'attach', 'ui.detach': 'detach', 'ui.dialog': 'dialog', 'ui.notify': 'notify',
        'ui.status': 'status', 'ui.complete': 'complete' };
      if (Object.hasOwn(methods, method)) return context.uiAttachments[methods[method]](params[0]);
    }
    if (context.uiAttachments && method === 'ui.next' && params.length === 0) return context.uiAttachments.next();
    if (context.historyWrites && method === 'history.propose' && params.length === 1) return context.historyWrites.propose(params[0]);
    if (context.zipContributions) {
      if (method === 'contributions.prompt' && (params.length === 4 || params.length === 5)) return context.zipContributions.prompt(...params);
      const methods = { 'contributions.tool': 1, 'contributions.next': 0, 'contributions.result': 2, 'contributions.remove': 2,
        'contributions.promptDynamic': 1, 'contributions.nextPrompt': 0, 'contributions.resultPrompt': 2, 'contributions.failPrompt': 1 };
      if (Object.hasOwn(methods, method) && params.length === methods[method]) return context.zipContributions[method.split('.')[1]](...params);
    }
    if (context.history) {
      if (method === 'history.events' && params.length === 2) return context.history.events(...params);
      const methods = { 'history.context': 1, 'history.page': 1, 'history.card': 0, 'history.persona': 0, 'history.lore': 0, 'history.events': 1, 'history.countTokens': 1,
        'history.claimEvent': 2, 'history.sceneRead': 1, 'history.sceneWrite': 3, 'history.sceneExport': 1, 'history.sceneRestore': 2,
        'history.sceneDelete': 2, 'history.sceneClear': 1, 'history.sceneMigrate': 2 };
      if (Object.hasOwn(methods, method) && params.length === methods[method]) return context.history[method.split('.')[1]](...params);
    }
    if (context.storage) {
      if (method === 'storage.read' && params.length === 1) return context.storage.read(...params);
      if (method === 'storage.write' && params.length === 3) return context.storage.write(...params);
    }
    if (context.messageActions) {
      const actionMethods = { 'messageActions.register': 1, 'messageActions.unregister': 1, 'messageActions.next': 0,
        'messageActions.status': 1, 'messageActions.result': 2, 'messageActions.fail': 1 };
      if (Object.hasOwn(actionMethods, method) && params.length === actionMethods[method]) {
        return context.messageActions[method.split('.')[1]](...params);
      }
    }
    if (context.generation) {
      if (method === 'generation.listTargets' && params.length === 0) return context.generation.listTargets();
      if (method === 'generation.start' && params.length === 3 && typeof params[2] === 'boolean') return context.generation.start(params[0], params[1], context.messageActions, params[2]);
      if (method === 'generation.poll' && params.length === 2) return context.generation.poll(...params);
      if (method === 'generation.cancel' && params.length === 1) return context.generation.cancel(...params);
    }
    if (method === 'context.getSelectedChat' && params.length === 0) return context.context.getSelectedChat();
    if (method === 'commands.stopSelectedChatGeneration' && params.length === 1) {
      return context.commands.stopSelectedChatGeneration(params[0]);
    }
    if (method === 'events.subscribeSelectedChat' && params.length === 0 && !unsubscribe) {
      unsubscribe = context.events.subscribeSelectedChat(invalidate);
      return null;
    }
    if (method === 'events.unsubscribeSelectedChat' && params.length === 0) {
      unsubscribe?.(); unsubscribe = undefined;
      return null;
    }
    if (allowExtensions && context.storage && context.ui) {
      if (method === 'storage.read' && params.length === 1) return context.storage.read(...params);
      if (method === 'storage.write' && params.length === 3) return context.storage.write(...params);
      if (method === 'ui.getTheme' && params.length === 0) return context.ui.getTheme();
      if (method === 'ui.subscribeTheme' && params.length === 0 && !unsubscribeTheme) {
        unsubscribeTheme = context.ui.subscribeTheme(() => send({ type: 'event', event: 'theme' }));
        return null;
      }
      if (method === 'ui.unsubscribeTheme' && params.length === 0) {
        unsubscribeTheme?.(); unsubscribeTheme = undefined; return null;
      }
    }
    throw new PluginRpcError('PLUGIN_RPC_METHOD_INVALID');
  };
  function receive(event) {
    if (closed) return;
    if (event.ports?.length) {
      for (const transferred of event.ports) transferred.close();
      fault('PLUGIN_RPC_MESSAGE_INVALID'); return;
    }
    let message;
    try { message = parsePluginRpcMessage(event.data); }
    catch (error) { fault(error.message === 'PLUGIN_RPC_SIZE_INVALID' ? error.message : 'PLUGIN_RPC_MESSAGE_INVALID'); return; }
    if (message.channel !== channel) { fault('PLUGIN_RPC_CHANNEL_INVALID'); return; }
    if (message.type === 'ready' && !ready) { ready = true; return; }
    if (!ready || message.type !== 'request') { fault('PLUGIN_RPC_MESSAGE_INVALID'); return; }
    if (message.id !== lastId + 1) { fault('PLUGIN_RPC_REPLAY'); return; }
    lastId = message.id;
    if (Date.now() - windowStart >= 1000) { windowStart = Date.now(); requests = 0; }
    if (++requests > maxRequestsPerSecond || lastId > maxRequests || pending >= maxPending) {
      fault('PLUGIN_RPC_LIMIT'); return;
    }
    pending += 1;
    // This microtask is also an admission boundary; the existing APIs recheck grants/targets across their own awaits.
    Promise.resolve().then(() => {
      if (closed || context.signal.aborted) throw new PluginRpcError('PLUGIN_RPC_CLOSED');
      return invoke(message);
    }).then((value) => send({ type: 'response', id: message.id, ok: true, value }), (error) => {
      const diagnostic = error instanceof PluginAccessError ? new PluginAccessError(error.code, error.operation)
        : error instanceof PluginRpcError ? new PluginRpcError(error.code)
           : error instanceof PluginExtensionError ? new PluginExtensionError(error.code)
              : error instanceof PluginGenerationError ? new PluginGenerationError(error.code)
                : error instanceof PluginHistoryError ? new PluginHistoryError(error.code)
                  : error instanceof PluginIntegrationError ? new PluginIntegrationError(error.code) : new PluginRpcError('PLUGIN_RPC_FAILED');
      send({ type: 'response', id: message.id, ok: false, value: diagnostic.toJSON() });
    }).finally(() => { pending -= 1; });
  }
  function messageError() { fault('PLUGIN_RPC_MESSAGE_INVALID'); }
  port.addEventListener('message', receive);
  port.addEventListener('messageerror', messageError);
  context.signal.addEventListener('abort', close, { once: true });
  port.start?.();
  if (context.signal.aborted) close();
  return Object.freeze({ close, get closed() { return closed; }, get pending() { return pending; } });
}
