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
  const modalListeners = new Set(); let modal = null;
  const storageListeners = new Set(); const messageListeners = new Set();
  const chatMessageListeners = new Set(); let chatMessageQueue = Promise.resolve();
  let beforeSendHandler; let beforeSendTimer; let beforeSendPolling = false; const beforeSendControllers = new Map();
  const actionHandlers = new Map();
  const rendererHandlers = new Map(); const rendererControllers = new Set(); const rendererListeners = new Set();
  const messageActionListeners = new Set(); let rendererDraining = false; let rendererWake = false; let renderersSubscribed = false;
  const actionControllers = new Set();
  const uiHandlers = new Map(); const uiControllers = new Set(); let uiTimer; let uiPolling = false;
  const buttonHandlers = new Map(); const buttonListeners = new Set(); const buttonTasks = new Map();
  let buttonDraining = false; let buttonWake = false; let buttonsSubscribed = false;
  const toolHandlers = new Map(); const toolControllers = new Map(); let toolTimer; let toolPolling = false;
  const promptHandlers = new Map(); const promptControllers = new Map(); let promptTimer; let promptPolling = false;
  let actionTimer;
  let actionPolling = false;
  let sequence = 0;
  let closed = false;
  const failure = (code) => Object.assign(new Error('Plugin RPC operation failed.'), { code });
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(beforeSendTimer); beforeSendHandler = undefined;
    for (const task of beforeSendControllers.values()) { clearInterval(task.timer); task.controller.abort(); }
    beforeSendControllers.clear();
    clearInterval(actionTimer); actionHandlers.clear();
    rendererHandlers.clear(); rendererListeners.clear(); messageActionListeners.clear();
    for (const task of rendererControllers) { clearInterval(task.timer); task.controller.abort(); } rendererControllers.clear();
    clearInterval(uiTimer); uiHandlers.clear();
    buttonHandlers.clear(); buttonListeners.clear();
    for (const task of buttonTasks.values()) { clearInterval(task.timer); task.controller.abort(); } buttonTasks.clear();
    for (const task of uiControllers) { clearInterval(task.timer); task.controller.abort(); } uiControllers.clear();
    clearInterval(toolTimer); toolHandlers.clear();
    for (const controller of toolControllers.values()) controller.abort(); toolControllers.clear();
    clearInterval(promptTimer); promptHandlers.clear();
    for (const task of promptControllers.values()) task.controller.abort(); promptControllers.clear();
    for (const action of actionControllers) { clearInterval(action.timer); action.controller.abort(); }
    actionControllers.clear();
    port.removeEventListener('message', receive);
    port.removeEventListener('messageerror', close);
    for (const task of pending.values()) { clearTimeout(task.timer); task.reject(failure('PLUGIN_RPC_CLOSED')); }
    pending.clear(); listeners.clear(); themeListeners.clear(); modalListeners.clear(); modal = null; storageListeners.clear(); messageListeners.clear(); chatMessageListeners.clear(); port.close();
  };
  function receive(event) {
    if (closed) return;
    if (event.ports?.length) { for (const transferred of event.ports) transferred.close(); close(); return; }
    let message;
    try { message = parseMessage(event.data); } catch { close(); return; }
    if (message.channel !== channel) { close(); return; }
    if (message.type === 'event') {
      if (message.event === 'modalChanged') modal = message.value;
      const targets = { theme: themeListeners, selectedChat: listeners, storageChanged: storageListeners, runtimeMessage: messageListeners, modalChanged: modalListeners, buttonQueued: buttonListeners, rendererQueued: rendererListeners, chatMessage: chatMessageListeners };
      for (const listener of targets[message.event]) {
        try { Promise.resolve(Object.hasOwn(message, 'value') ? listener(JSON.parse(JSON.stringify(message.value))) : listener()).catch(() => {}); } catch { /* Isolate each plugin listener. */ }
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
    if (pending.size >= 64) return Promise.reject(failure('PLUGIN_RPC_LIMIT'));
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
  const drainButtons = async () => {
    buttonWake = true;
    if (closed || buttonDraining) return;
    buttonDraining = true;
    try {
      while (!closed && buttonWake) {
        buttonWake = false;
        let event;
        while (!closed && (event = await request('ui.nextButton', []))) {
          const call = event; const handler = buttonHandlers.get(call.buttonId);
          if (!handler) { await request('ui.completeButton', [call.id]); continue; }
          const controller = new AbortController(); let checking = false;
          const timer = setInterval(async () => {
            if (checking || closed) return; checking = true;
            try { if ((await request('ui.buttonStatus', [call.id])).cancelled) controller.abort(); }
            catch { controller.abort(); } finally { checking = false; }
          }, 150);
          buttonTasks.set(call.id, { buttonId: call.buttonId, controller, timer });
          void Promise.resolve().then(async () => {
            if ((await request('ui.buttonStatus', [call.id])).cancelled) controller.abort();
            controller.signal.throwIfAborted(); await handler(call.context, { signal: controller.signal });
          }).catch(() => {}).finally(() => {
            clearInterval(timer); buttonTasks.delete(call.id); void request('ui.completeButton', [call.id]).catch(() => {});
          });
        }
      }
    } catch { /* Revocation and shutdown invalidate queued clicks. */ }
    finally { buttonDraining = false; }
  };
  buttonListeners.add(drainButtons);
  const unregisterButton = async (id) => {
    buttonHandlers.delete(id);
    for (const task of buttonTasks.values()) if (task.buttonId === id) { clearInterval(task.timer); task.controller.abort(); }
    await request('ui.unregisterButton', [id]);
  };
  const endpointApi = (kind) => Object.freeze({
    listTargets: (...params) => request(`${kind}.listTargets`, params),
    cancel: (id) => request(`${kind}.cancel`, [id]),
    async request(options, { signal, onChunk } = {}) {
      if (signal?.aborted) throw failure('PLUGIN_INTEGRATION_CANCELLED');
      if (onChunk !== undefined && typeof onChunk !== 'function') throw failure('PLUGIN_INTEGRATION_INVALID');
      let id; let text = ''; let offset = 0;
      if (options?.body instanceof Uint8Array) {
        if (options.body.byteLength > 6 * 1024 * 1024) throw failure('PLUGIN_INTEGRATION_INVALID');
        let binary = '';
        for (let index = 0; index < options.body.length; index += 8192) binary += String.fromCharCode(...options.body.subarray(index, index + 8192));
        options = { ...options, body: btoa(binary), bodyType: 'base64' };
      }
      const abort = () => { if (id) void request(`${kind}.cancel`, [id]).catch(() => {}); };
      signal?.addEventListener('abort', abort, { once: true });
      try {
        id = await request(`${kind}.start`, [options]);
        while (!closed) {
          if (signal?.aborted) { abort(); throw failure('PLUGIN_INTEGRATION_CANCELLED'); }
          const task = await request(`${kind}.poll`, [id, offset]);
          if (signal?.aborted) { abort(); throw failure('PLUGIN_INTEGRATION_CANCELLED'); }
          for (const chunk of task.chunks) {
            if (signal?.aborted) throw failure('PLUGIN_INTEGRATION_CANCELLED');
            text += chunk; if (onChunk) await onChunk(chunk);
          }
          offset = task.nextOffset;
          if (['failed', 'cancelled'].includes(task.status)) throw failure(task.code || 'PLUGIN_INTEGRATION_UNAVAILABLE');
          if (task.status === 'completed' && offset >= task.totalChunks) return { ...task.response,
            data: task.response.responseType === 'json' ? JSON.parse(text) : text };
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        throw failure('PLUGIN_RPC_CLOSED');
      } catch (error) { abort(); throw error; }
      finally { signal?.removeEventListener('abort', abort); }
    },
  });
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
  const subscribeSync = (targets, method, offMethod) => {
    let queue = Promise.resolve(); let subscribed = false;
    const enqueue = (work) => { const result = queue.then(work); queue = result.catch(() => {}); return result; };
    return async (listener) => {
      if (typeof listener !== 'function') throw failure('PLUGIN_RPC_METHOD_INVALID');
      const wrapped = (value) => listener(value);
      targets.add(wrapped);
      try { await enqueue(async () => { if (!subscribed) { await request(method, []); subscribed = true; } }); }
      catch (error) { targets.delete(wrapped); throw error; }
      let disposed = false;
      return async () => {
        if (disposed) return;
        disposed = true; targets.delete(wrapped);
        await enqueue(async () => {
          if (!targets.size && subscribed) { subscribed = false; if (!closed) await request(offMethod, []); }
        });
      };
    };
  };
  const subscribeModal = subscribeSync(modalListeners, 'ui.subscribeModal', 'ui.unsubscribeModal');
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
      // Multiple independent APIs share the same 64 requests/second broker budget.
      }, 150);
      const active = { controller, timer }; actionControllers.add(active);
      // Do not block admission of actions from other messages while a handler awaits generation.
      Promise.resolve().then(() => handler(invocation.message, { id: invocation.id, signal: controller.signal }))
        .then((text) => request('messageActions.result', [invocation.id, text]), () => request('messageActions.fail', [invocation.id]))
        .catch(() => {}).finally(() => { clearInterval(timer); actionControllers.delete(active); });
    } catch { /* Stale invocation or revoked registration: no source data is logged. */ }
    finally { actionPolling = false; }
  };
  const drainRenderers = async () => {
    rendererWake = true;
    if (closed || rendererDraining || !rendererHandlers.size) return;
    rendererDraining = true;
    try {
      while (!closed && rendererWake && rendererHandlers.size) {
        rendererWake = false;
        let task;
        while (!closed && rendererControllers.size < 128 && (task = await request('messageRenderers.next', []))) {
          const current = task;
          const controller = new AbortController(); let checking = false;
          const timer = setInterval(async () => {
            if (checking || closed) return; checking = true;
            try { if ((await request('messageRenderers.status', [current.id])).cancelled) controller.abort(); }
            catch { controller.abort(); } finally { checking = false; }
          }, 150);
          const active = { controller, timer }; rendererControllers.add(active);
          Promise.resolve().then(async () => {
            controller.signal.throwIfAborted();
            if (current.kind === 'action') {
              for (const listener of [...messageActionListeners]) {
                controller.signal.throwIfAborted(); await listener(current.event, { signal: controller.signal });
              }
              return null;
            }
            const handler = rendererHandlers.get(current.rendererId);
            if (!handler) throw failure('PLUGIN_RPC_METHOD_INVALID');
            return (await handler(current.message, { signal: controller.signal })) ?? null;
          }).then((value) => request('messageRenderers.result', [current.id, value]),
            () => request('messageRenderers.fail', [current.id])).catch(() => {})
            .finally(() => { clearInterval(timer); rendererControllers.delete(active); });
        }
      }
    } catch { /* Revocation and stale results are local to this projection. */ }
    finally { rendererDraining = false; }
  };
  rendererListeners.add(drainRenderers);
  const updateStorage = async (readMethod, writeMethod, key, updater) => {
    if (typeof updater !== 'function') throw failure('PLUGIN_RPC_METHOD_INVALID');
    for (let attempt = 0; ; attempt += 1) {
      const snapshot = await request(readMethod, [key]);
      // The callback may mutate its input; preserve the original snapshot for a no-op.
      const value = await updater(JSON.parse(JSON.stringify(snapshot.value)));
      if (value === undefined) return snapshot;
      try { return await request(writeMethod, [key, value, snapshot.revision]); }
      catch (error) {
        if (attempt >= 4 || !(error.code === 'PLUGIN_STORAGE_CONFLICT'
          || readMethod === 'history.sceneRead' && error.code === 'PLUGIN_SCENE_CONFLICT')) throw error;
      }
    }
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
      await request('contributions.prompt', [options.id, value, revision ?? null, options.priority ?? 0, options.strictRevision ?? false]);
      return () => request('contributions.remove', [options.id, 'prompt']);
    }, async registerDynamic(options, handler) {
      if (typeof handler !== 'function' || promptHandlers.has(options?.id)) throw failure('PLUGIN_RPC_METHOD_INVALID');
      promptHandlers.set(options.id, handler);
      try { await request('contributions.promptDynamic', [options]); }
      catch (error) { promptHandlers.delete(options.id); throw error; }
      promptTimer ??= setInterval(async () => {
        if (promptPolling || closed || !promptHandlers.size && !promptControllers.size) return;
        promptPolling = true;
        try {
          for (const call of await request('contributions.nextPrompt', [])) {
            if (call.cancelled) { promptControllers.get(call.id)?.controller.abort(); promptControllers.delete(call.id); continue; }
            const callback = promptHandlers.get(call.promptId);
            if (!callback) { await request('contributions.failPrompt', [call.id]); continue; }
            const task = { promptId: call.promptId, controller: new AbortController() }; promptControllers.set(call.id, task);
            void Promise.resolve().then(() => {
              task.controller.signal.throwIfAborted(); return callback(call.context, { signal: task.controller.signal });
            }).then((value) => {
              task.controller.signal.throwIfAborted(); return request('contributions.resultPrompt', [call.id, value]);
            }).catch(() => {
              if (!closed && !task.controller.signal.aborted) return request('contributions.failPrompt', [call.id]).catch(() => {});
            }).finally(() => promptControllers.delete(call.id));
          }
        } catch {
          for (const task of promptControllers.values()) task.controller.abort(); promptControllers.clear();
        } finally { promptPolling = false; }
      }, 150);
      let disposed = false;
      return async () => {
        if (disposed) return; disposed = true; promptHandlers.delete(options.id);
        for (const task of promptControllers.values()) if (task.promptId === options.id) task.controller.abort();
        await request('contributions.remove', [options.id, 'prompt']);
      };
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
      }, 150);
      return async () => { toolHandlers.delete(options.id); await request('contributions.remove', [options.id, 'tool']); };
    } }),
    history: Object.freeze({ context: (options) => request('history.context', [options]), page: (options) => request('history.page', [options]), card: () => request('history.card', []),
      // Review is deliberately asynchronous: the owner can take longer than a normal RPC timeout.
      propose: (options) => request('history.propose', [options]),
      persona: () => request('history.persona', []), lore: () => request('history.lore', []), events: (after, epoch) => request('history.events', epoch === undefined ? [after] : [after, epoch]),
      sceneRead: (key) => request('history.sceneRead', [key]), sceneWrite: (key, value, revision) => request('history.sceneWrite', [key, value, revision]),
      sceneUpdate: (key, updater) => updateStorage('history.sceneRead', 'history.sceneWrite', key, updater),
      sceneExport: (before = 0) => request('history.sceneExport', [before]), sceneRestore: (values, revision) => request('history.sceneRestore', [values, revision]),
      claimEvent: (id, epoch) => request('history.claimEvent', [id, epoch]),
      sceneDelete: (key, revision) => request('history.sceneDelete', [key, revision]), sceneClear: (revision) => request('history.sceneClear', [revision]),
      sceneMigrate: (operations, revision) => request('history.sceneMigrate', [operations, revision]),
      countTokens: (text) => request('history.countTokens', [text]) }),
    generation: Object.freeze({ generate, listTargets: (...params) => request('generation.listTargets', params),
      cancel: (id) => request('generation.cancel', [id]) }),
    connections: endpointApi('connections'), http: endpointApi('http'),
    messages: Object.freeze({
      async registerRenderer(options, handler) {
        if (typeof handler !== 'function' || rendererHandlers.has(options?.id)) throw failure('PLUGIN_RPC_METHOD_INVALID');
        rendererHandlers.set(options.id, handler);
        try {
          if (!renderersSubscribed) { await request('messageRenderers.subscribe', []); renderersSubscribed = true; }
          await request('messageRenderers.register', [options]);
        } catch (error) { rendererHandlers.delete(options.id); throw error; }
        void drainRenderers();
        let disposed = false;
        return async () => { if (disposed) return; disposed = true; rendererHandlers.delete(options.id);
          await request('messageRenderers.unregister', [options.id]); };
      },
      invalidate: () => request('messageRenderers.invalidate', []),
      onMessageActionClick(listener) {
        if (typeof listener !== 'function') throw failure('PLUGIN_RPC_METHOD_INVALID');
        messageActionListeners.add(listener); return () => messageActionListeners.delete(listener);
      },
    }),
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
    storage: Object.freeze({ read: (...args) => request('storage.read', args), write: (...args) => request('storage.write', args),
      update: (key, updater) => updateStorage('storage.read', 'storage.write', key, updater) }),
    ui: Object.freeze({ getTheme: (...args) => request('ui.getTheme', args), subscribeTheme,
      async registerButton(descriptor, onClick) {
        if (typeof onClick !== 'function' || buttonHandlers.has(descriptor?.id)) throw failure('PLUGIN_RPC_METHOD_INVALID');
        buttonHandlers.set(descriptor.id, onClick);
        try {
          if (!buttonsSubscribed) { await request('ui.subscribeButtons', []); buttonsSubscribed = true; }
          await request('ui.registerButton', [descriptor]);
        } catch (error) { buttonHandlers.delete(descriptor.id); throw error; }
        let disposed = false;
        return async () => { if (disposed) return; disposed = true; await unregisterButton(descriptor.id); };
      },
      unregisterButton,
      get modalId() { return modal?.id ?? null; },
      async subscribeModal(listener) {
        const dispose = await subscribeModal(listener);
        try { modal = await request('ui.getModal', []); } catch (error) { await dispose(); throw error; }
        return dispose;
      },
      async openModal(...args) { const result = await request('ui.openModal', args); modal = await request('ui.getModal', []); return result; },
      async closeModal() { const result = await request('ui.closeModal', []); modal = null; return result; },
      setOverlayInteractive: (interactive) => request('ui.setOverlayInteractive', [interactive]),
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
    chat: Object.freeze({ onMessage(handler, options = {}) {
      if (typeof handler !== 'function' || chatMessageListeners.size || !options || Object.getPrototypeOf(options) !== Object.prototype
        || Object.keys(options).some((key) => key !== 'includeOwn')
        || options.includeOwn !== undefined && typeof options.includeOwn !== 'boolean') throw failure('PLUGIN_RPC_METHOD_INVALID');
      const wrapped = (message) => handler(message); chatMessageListeners.add(wrapped);
      let disposed = false;
      const start = chatMessageQueue.then(() => request('chat.onMessage', [options]));
      chatMessageQueue = start.catch(() => { chatMessageListeners.delete(wrapped); });
      return () => {
        if (disposed) return; disposed = true; chatMessageListeners.delete(wrapped);
        chatMessageQueue = chatMessageQueue.then(() => { if (!closed) return request('chat.offMessage', []); }).catch(() => {});
      };
    }, async onBeforeSend(handler) {
      if (typeof handler !== 'function' || beforeSendHandler) throw failure('PLUGIN_RPC_METHOD_INVALID');
      beforeSendHandler = handler;
      try { await request('chat.register', []); } catch (error) { beforeSendHandler = undefined; throw error; }
      beforeSendTimer = setInterval(async () => {
        if (closed || beforeSendPolling || !beforeSendHandler) return;
        beforeSendPolling = true;
        try {
          const call = await request('chat.next', []); if (!call) return;
          const callback = beforeSendHandler;
          const controller = new AbortController();
          let checking = false;
          const timer = setInterval(async () => {
            if (checking || closed) return; checking = true;
            try { if ((await request('chat.status', [call.id])).cancelled) controller.abort(); }
            catch { controller.abort(); } finally { checking = false; }
          }, 100);
          beforeSendControllers.set(call.id, { controller, timer });
          controller.signal.addEventListener('abort', () => { clearInterval(timer); beforeSendControllers.delete(call.id); }, { once: true });
          void Promise.resolve().then(() => { controller.signal.throwIfAborted(); return callback(call.input, { signal: controller.signal }); })
            .then((value) => { controller.signal.throwIfAborted(); return request('chat.result', [call.id, value ?? null]); })
            .catch(() => { if (!closed && !controller.signal.aborted) return request('chat.fail', [call.id]).catch(() => {}); })
            .finally(() => { clearInterval(timer); beforeSendControllers.delete(call.id); });
        } catch { /* Host owns cancellation and fixed diagnostics. */ } finally { beforeSendPolling = false; }
      }, 150);
      let disposed = false;
      return async () => {
        if (disposed) return; disposed = true; beforeSendHandler = undefined; clearInterval(beforeSendTimer);
        for (const task of beforeSendControllers.values()) { clearInterval(task.timer); task.controller.abort(); }
        beforeSendControllers.clear(); if (!closed) await request('chat.unregister', []);
      };
    } }),
    runtime: Object.freeze({ sendMessage: (payload) => request('runtime.sendMessage', [payload]),
      onMessage: subscribeSync(messageListeners, 'runtime.onMessage', 'runtime.offMessage') }),
    events: Object.freeze({ onStorageChanged: subscribeSync(storageListeners, 'events.onStorageChanged', 'events.offStorageChanged'), async subscribeSelectedChat(listener) {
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
