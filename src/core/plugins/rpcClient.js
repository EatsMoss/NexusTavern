/** Standalone worker client. Dependencies are explicit so bootstrap embeds the same implementation, not a second protocol. */
export function createPluginRpcClient({ port, channel, parseMessage, timeoutMs = 2000 } = {}) {
  if (!port || typeof port.postMessage !== 'function' || typeof port.addEventListener !== 'function'
    || typeof port.close !== 'function' || typeof parseMessage !== 'function'
    || typeof channel !== 'string' || !/^[a-f0-9]{64}$/.test(channel)
    || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    throw new TypeError('Invalid plugin RPC client adapters.');
  }
  const pending = new Map();
  const listeners = new Set();
  const themeListeners = new Set();
  const actionHandlers = new Map();
  const actionControllers = new Set();
  const uiHandlers = new Map(); const uiControllers = new Set(); let uiTimer; let uiPolling = false;
  const toolHandlers = new Map(); const toolControllers = new Map(); let toolTimer; let toolPolling = false;
  let actionTimer;
  let actionPolling = false;
  let sequence = 0;
  let closed = false;
  const failure = (code) => Object.assign(new Error('Plugin RPC operation failed.'), { code });
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(actionTimer); actionHandlers.clear();
    clearInterval(uiTimer); uiHandlers.clear();
    for (const task of uiControllers) { clearInterval(task.timer); task.controller.abort(); } uiControllers.clear();
    clearInterval(toolTimer); toolHandlers.clear();
    for (const controller of toolControllers.values()) controller.abort(); toolControllers.clear();
    for (const action of actionControllers) { clearInterval(action.timer); action.controller.abort(); }
    actionControllers.clear();
    port.removeEventListener('message', receive);
    port.removeEventListener('messageerror', close);
    for (const task of pending.values()) { clearTimeout(task.timer); task.reject(failure('PLUGIN_RPC_CLOSED')); }
    pending.clear(); listeners.clear(); themeListeners.clear(); port.close();
  };
  function receive(event) {
    if (closed) return;
    if (event.ports?.length) { for (const transferred of event.ports) transferred.close(); close(); return; }
    let message;
    try { message = parseMessage(event.data); } catch { close(); return; }
    if (message.channel !== channel) { close(); return; }
    if (message.type === 'event') {
      for (const listener of message.event === 'theme' ? themeListeners : listeners) {
        try { Promise.resolve(listener()).catch(() => {}); } catch { /* Isolate each plugin listener. */ }
      }
      return;
    }
    const task = pending.get(message.id);
    if (message.type !== 'response' || !task) { close(); return; }
    pending.delete(message.id); clearTimeout(task.timer);
    if (message.ok) task.resolve(message.value);
    else task.reject(failure(typeof message.value?.code === 'string' ? message.value.code : 'PLUGIN_RPC_FAILED'));
  }
  const request = (method, params) => {
    if (closed) return Promise.reject(failure('PLUGIN_RPC_CLOSED'));
    if (pending.size >= 16) return Promise.reject(failure('PLUGIN_RPC_LIMIT'));
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(close, method === 'history.propose' ? 300_000 : timeoutMs);
      pending.set(id, { resolve, reject, timer });
      try {
        const raw = JSON.stringify({ v: 1, channel, type: 'request', id, method, params });
        parseMessage(raw); port.postMessage(raw);
      } catch { close(); }
    });
  };
  port.addEventListener('message', receive);
  port.addEventListener('messageerror', close);
  port.start?.();
  port.postMessage(JSON.stringify({ v: 1, channel, type: 'ready' }));
  const subscribeTheme = async (listener) => {
    if (typeof listener !== 'function' || themeListeners.size) throw failure('PLUGIN_RPC_METHOD_INVALID');
    themeListeners.add(listener);
    try { await request('ui.subscribeTheme', []); } catch (error) { themeListeners.delete(listener); throw error; }
    let disposed = false;
    return async () => {
      if (disposed) return;
      disposed = true; themeListeners.delete(listener); await request('ui.unsubscribeTheme', []);
    };
  };
  const pollActions = async () => {
    if (closed || actionPolling || !actionHandlers.size) return;
    actionPolling = true;
    try {
      const invocation = await request('messageActions.next', []);
      if (!invocation) return;
      const handler = actionHandlers.get(invocation.actionId);
      if (!handler) { await request('messageActions.fail', [invocation.id]); return; }
      const controller = new AbortController();
      let checking = false;
      const timer = setInterval(async () => {
        if (checking) return; checking = true;
        try { if ((await request('messageActions.status', [invocation.id])).cancelled) controller.abort(); }
        catch { controller.abort(); }
        finally { checking = false; }
      }, 150);
      const active = { controller, timer }; actionControllers.add(active);
      // Do not block admission of actions from other messages while a handler awaits generation.
      Promise.resolve().then(() => handler(invocation.message, { id: invocation.id, signal: controller.signal }))
        .then((text) => request('messageActions.result', [invocation.id, text]), () => request('messageActions.fail', [invocation.id]))
        .catch(() => {}).finally(() => { clearInterval(timer); actionControllers.delete(active); });
    } catch { /* Stale invocation or revoked registration: no source data is logged. */ }
    finally { actionPolling = false; }
  };
  const generate = async (options, { invocationId = null, signal, onChunk, automatic = false } = {}) => {
    if (signal?.aborted) throw failure('PLUGIN_GENERATION_CANCELLED');
    const id = await request('generation.start', [options, invocationId, automatic]);
    const cancel = () => { void request('generation.cancel', [id]).catch(() => {}); };
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    let offset = 0; let text = '';
    try {
      while (!closed) {
        const task = await request('generation.poll', [id, offset]);
        for (const chunk of task.chunks) {
          if (chunk.index !== offset) throw failure('PLUGIN_GENERATION_INTERRUPTED');
          offset += 1; text += chunk.text;
          if (typeof onChunk === 'function') onChunk(chunk.text, chunk.index);
        }
        if (!['awaiting-consent', 'running'].includes(task.status) && offset >= task.totalChunks) {
          if (task.status !== 'completed') throw failure(task.code || 'PLUGIN_GENERATION_INTERRUPTED');
          return { id, text, status: 'completed', finishReason: task.finishReason, tokenUsage: task.tokenUsage };
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      throw failure('PLUGIN_RPC_CLOSED');
    } catch (error) { cancel(); throw error; }
    finally { signal?.removeEventListener('abort', cancel); }
  };
  return Object.freeze({ close, api: Object.freeze({
    integrations: Object.freeze({ start: (options) => request('integrations.start', [options]),
      poll: (id) => request('integrations.poll', [id]), cancel: (id) => request('integrations.cancel', [id]) }),
    prompt: Object.freeze({ async register(options, value, revision) {
      await request('contributions.prompt', [options.id, value, revision, options.priority ?? 0]);
      return () => request('contributions.remove', [options.id, 'prompt']);
    } }),
    tools: Object.freeze({ async register(options, handler) {
      if (typeof handler !== 'function' || toolHandlers.has(options?.id)) throw failure('PLUGIN_RPC_METHOD_INVALID');
      await request('contributions.tool', [options]); toolHandlers.set(options.id, handler);
      toolTimer ??= setInterval(async () => {
        if (toolPolling || closed || !toolHandlers.size) return;
        toolPolling = true;
        try {
          for (const call of await request('contributions.next', [])) {
            if (call.cancelled) { toolControllers.get(call.id)?.abort(); toolControllers.delete(call.id); continue; }
            const fn = toolHandlers.get(call.toolId);
            const controller = new AbortController(); toolControllers.set(call.id, controller);
            if (fn) void Promise.resolve().then(() => fn(call.arguments, { callId: call.id, signal: controller.signal }))
              .then((value) => { controller.signal.throwIfAborted(); return request('contributions.result', [call.id, value]); }).catch(() => {}).finally(() => toolControllers.delete(call.id));
            else toolControllers.delete(call.id);
          }
        } catch { /* Server timeout/cancellation owns failed calls. */ }
        finally { toolPolling = false; }
      }, 50);
      return async () => { toolHandlers.delete(options.id); await request('contributions.remove', [options.id, 'tool']); };
    } }),
    history: Object.freeze({ context: (options) => request('history.context', [options]), page: (options) => request('history.page', [options]), card: () => request('history.card', []),
      // Review is deliberately asynchronous: the owner can take longer than a normal RPC timeout.
      propose: (options) => request('history.propose', [options]),
      persona: () => request('history.persona', []), lore: () => request('history.lore', []), events: (after, epoch) => request('history.events', epoch === undefined ? [after] : [after, epoch]),
      sceneRead: (key) => request('history.sceneRead', [key]), sceneWrite: (key, value, revision) => request('history.sceneWrite', [key, value, revision]),
      sceneExport: (before = 0) => request('history.sceneExport', [before]), sceneRestore: (values, revision) => request('history.sceneRestore', [values, revision]),
      claimEvent: (id, epoch) => request('history.claimEvent', [id, epoch]),
      sceneDelete: (key, revision) => request('history.sceneDelete', [key, revision]), sceneClear: (revision) => request('history.sceneClear', [revision]),
      sceneMigrate: (operations, revision) => request('history.sceneMigrate', [operations, revision]),
      countTokens: (text) => request('history.countTokens', [text]) }),
    generation: Object.freeze({ generate, cancel: (id) => request('generation.cancel', [id]) }),
    messageActions: Object.freeze({ async register(options, handler) {
      if (typeof handler !== 'function' || actionHandlers.has(options?.id)) throw failure('PLUGIN_RPC_METHOD_INVALID');
      await request('messageActions.register', [options]); actionHandlers.set(options.id, handler);
      actionTimer ??= setInterval(pollActions, 150);
      let disposed = false;
      return async () => { if (disposed) return; disposed = true; actionHandlers.delete(options.id);
        await request('messageActions.unregister', [options.id]); };
    } }),
    context: Object.freeze({ getSelectedChat: (...args) => request('context.getSelectedChat', args) }),
    commands: Object.freeze({ stopSelectedChatGeneration: (...args) => request('commands.stopSelectedChatGeneration', args) }),
    storage: Object.freeze({ read: (...args) => request('storage.read', args), write: (...args) => request('storage.write', args) }),
    ui: Object.freeze({ getTheme: (...args) => request('ui.getTheme', args), subscribeTheme,
      async attach(options, handler) {
        if (handler !== undefined && typeof handler !== 'function') throw failure('PLUGIN_RPC_METHOD_INVALID');
        const key = await request('ui.attach', [options]);
        uiHandlers.delete(options.id); if (handler) uiHandlers.set(options.id, handler);
        if (handler) uiTimer ??= setInterval(async () => {
          if (uiPolling || closed || !uiHandlers.size) return; uiPolling = true;
          try {
            const event = await request('ui.next', []); if (!event) return;
            const callback = uiHandlers.get(event.attachmentId);
            if (!callback) { await request('ui.complete', [event.id]); return; }
            const controller = new AbortController();
            const task = { controller, timer: setInterval(async () => {
              try { if ((await request('ui.status', [event.id])).cancelled) controller.abort(); } catch { controller.abort(); }
            }, 150) }; uiControllers.add(task);
            Promise.resolve().then(() => callback(event, { signal: controller.signal }))
              .catch(() => {}).finally(() => {
                clearInterval(task.timer); uiControllers.delete(task); request('ui.complete', [event.id]).catch(() => {});
              });
          } catch { /* Host revocation owns unavailable events. */ } finally { uiPolling = false; }
        }, 150);
        return key;
      },
      async detach(id) { const result = await request('ui.detach', [id]); uiHandlers.delete(id); return result; },
      dialog: (options) => request('ui.dialog', [options]), notify: (options) => request('ui.notify', [options]) }),
    events: Object.freeze({ async subscribeSelectedChat(listener) {
      if (typeof listener !== 'function' || listeners.size) throw failure('PLUGIN_RPC_METHOD_INVALID');
      listeners.add(listener);
      try { await request('events.subscribeSelectedChat', []); } catch (error) { listeners.delete(listener); throw error; }
      let disposed = false;
      return async () => {
        if (disposed) return;
        disposed = true; listeners.delete(listener);
        await request('events.unsubscribeSelectedChat', []);
      };
    } }),
  }) });
}
