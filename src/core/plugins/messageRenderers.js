import { PluginExtensionError } from './extensionErrors.js';
import { validatePluginSelectedMessage, assertPluginMessageActionCurrent } from './messageActionContracts.js';
import { validatePluginRichMessage, parsePluginRichAction } from './richMessageContracts.js';

const invalid = () => { throw new PluginExtensionError('PLUGIN_MESSAGE_RENDER_INVALID'); };

/** Host-owned visible-message projection and private runtime queue. Never writes history. */
export function createPluginMessageRendererHost({ chatContext, timeoutMs = 2500 } = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10_000) invalid();
  const entries = new Map(); const tasks = new Map(); const listeners = new Set(); const wakes = new Set();
  let revision = 0;
  const selection = () => JSON.stringify(chatContext.getSelection());
  const notify = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch { /* Observer isolation. */ } } };
  const check = (task) => {
    task.entry.signal.throwIfAborted();
    task.entry.lease.assertCurrent(); task.actionLease?.assertCurrent(); task.signal?.throwIfAborted();
    if (entries.get(task.entry.key) !== task.entry || task.selection !== selection()) invalid();
    assertPluginMessageActionCurrent(task.message, chatContext.readMessage(task.ownerId));
  };
  const removeTask = (task) => {
    if (tasks.get(task.id) !== task) return;
    tasks.delete(task.id); clearTimeout(task.timer);
    task.island?.close(); task.island = null;
    task.signal?.removeEventListener('abort', task.remove);
    task.actionLease?.signal.removeEventListener('abort', task.remove); task.actionLease?.close();
    task.resolve?.(null); task.resolve = null;
  };
  const enqueue = (entry, ownerId, message, kind, signal, event, parentId) => {
    if (tasks.size >= 1024) invalid();
    const task = { id: globalThis.crypto.randomUUID(), entry, ownerId, message, kind, signal, event, parentId,
      selection: selection(), running: false, completed: false };
    task.remove = () => removeTask(task);
    if (kind === 'action') {
      task.actionLease = entry.access.createCapabilityLease('ui.panel');
      try { task.actionLease.assertCurrent(); } catch (error) { task.actionLease.close(); throw error; }
    }
    const promise = new Promise((resolve) => { task.resolve = resolve; });
    tasks.set(task.id, task); task.timer = setTimeout(task.remove, timeoutMs);
    signal?.addEventListener('abort', task.remove, { once: true });
    task.actionLease?.signal.addEventListener('abort', task.remove, { once: true });
    try { check(task); } catch (error) { task.remove(); throw error; }
    for (const wake of [...wakes]) { try { wake(entry); } catch { /* Transport isolation. */ } }
    return { task, promise };
  };
  return Object.freeze({
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    getRevision: () => revision,
    hasRenderers: () => entries.size > 0,
    async render(ownerId, text, { signal } = {}) {
      signal?.throwIfAborted();
      const target = chatContext.getSelection();
      if (!target?.cardId || !target.chatFile) return null;
      const message = validatePluginSelectedMessage(chatContext.readMessage(ownerId));
      if (message.text !== text) return null;
      const epoch = revision; const selected = selection();
      const ordered = [...entries.values()].sort((a, b) => b.priority - a.priority || a.key.localeCompare(b.key));
      for (const entry of ordered) {
        if (signal?.aborted || epoch !== revision || selected !== selection()) return null;
        let queued;
        try {
          queued = enqueue(entry, ownerId, message, 'render', signal);
          const value = await queued.promise;
          if (value !== null) {
            check(queued.task);
            if (epoch !== revision) { queued.task.remove(); return null; }
            return { ...value, pluginId: entry.pluginId, rendererId: entry.id, token: queued.task.id };
          }
        } catch { queued?.task.remove(); /* Failed renderer falls back without source logging. */ }
      }
      return null;
    },
    async renderAll(ownerId, text, { signal } = {}) {
      signal?.throwIfAborted();
      const target = chatContext.getSelection();
      if (!target?.cardId || !target.chatFile) return [];
      const message = validatePluginSelectedMessage(chatContext.readMessage(ownerId));
      if (message.text !== text) return [];
      const epoch = revision; const selected = selection();
      const ordered = [...entries.values()].sort((a, b) => b.priority - a.priority || a.key.localeCompare(b.key));
      const results = [];
      let hasReplace = false;
      for (const entry of ordered) {
        if (signal?.aborted || epoch !== revision || selected !== selection()) {
          for (const item of results) removeTask(tasks.get(item.token));
          return [];
        }
        let queued;
        try {
          queued = enqueue(entry, ownerId, message, 'render', signal);
          const value = await queued.promise;
          if (value !== null) {
            check(queued.task);
            if (epoch !== revision) { queued.task.remove(); continue; }
            if (value.mode === 'replace') {
              if (hasReplace) { queued.task.remove(); continue; }
              hasReplace = true;
            }
            results.push({ ...value, pluginId: entry.pluginId, rendererId: entry.id, token: queued.task.id });
          }
        } catch { queued?.task.remove(); /* Failed renderer falls back without source logging. */ }
      }
      return results;
    },
    release(token) {
      const task = tasks.get(token); if (!task) return;
      for (const child of [...tasks.values()]) if (child.parentId === token) child.remove();
      task.remove();
    },
    mountIsland(token, pluginId, mount) {
      const task = tasks.get(token);
      if (!task || !task.completed || !task.value?.island || task.entry.pluginId !== pluginId || task.island) invalid();
      check(task);
      const lease = task.entry.access.createCapabilityLease('ui.panel');
      const controller = new AbortController(); let session; let closed = false;
      const close = () => {
        if (closed) return;
        closed = true; controller.abort(); session?.close();
        lease.signal.removeEventListener('abort', close); lease.close();
        if (task.island?.close === close) task.island = null;
      };
      task.island = { close };
      lease.signal.addEventListener('abort', close, { once: true });
      try {
        lease.assertCurrent();
        const pending = mount({ signal: controller.signal, message: { ...task.message }, rendererId: task.entry.id });
        Promise.resolve(pending).then((value) => {
          session = value;
          if (closed) session?.close();
          else { check(task); lease.assertCurrent(); }
        }).catch(close);
      } catch (error) { close(); throw error; }
      return close;
    },
    invoke(token, action, payload = 'null') {
      const parent = tasks.get(token);
      if (!parent || parent.kind !== 'render' || !parent.completed) invalid();
      check(parent);
      const event = parsePluginRichAction(action, payload);
      if ([...tasks.values()].some((task) => task.parentId === token)) return null;
      enqueue(parent.entry, parent.ownerId, parent.message, 'action', parent.signal,
        { messageId: parent.message.id, rendererId: parent.entry.id, ...event }, token);
      return null;
    },
    bind(lifecycle, access) {
      const ownedEntries = new Set();
      const wakeSubscriptions = new Set();
      const invalidate = () => {
        let stale = false;
        for (const task of [...tasks.values()]) {
          try { check(task); } catch { task.remove(); stale = true; }
        }
        if (stale) notify();
      };
      const unsubscribe = chatContext.subscribe?.(invalidate, () => {
        for (const task of [...tasks.values()]) task.remove(); notify();
      });
      if (unsubscribe) {
        let disposed = false;
        const dispose = () => { if (disposed) return; disposed = true;
          lifecycle.signal.removeEventListener('abort', dispose); unsubscribe(); };
        lifecycle.signal.addEventListener('abort', dispose, { once: true }); lifecycle.onDispose(dispose);
      }
      const own = (id) => {
        const task = tasks.get(id);
        if (!task || !ownedEntries.has(task.entry)) invalid();
        return task;
      };
      const removeEntry = (entry) => {
        if (entries.get(entry.key) !== entry) return;
        entries.delete(entry.key);
        ownedEntries.delete(entry);
        for (const task of [...tasks.values()]) if (task.entry === entry) task.remove();
        entry.lease.signal.removeEventListener('abort', entry.remove); entry.lease.close(); notify();
      };
      lifecycle.onDispose(() => {
        for (const entry of [...ownedEntries]) entry.remove();
        for (const off of [...wakeSubscriptions]) off();
      });
      const closeEntries = () => {
        for (const entry of [...ownedEntries]) entry.remove();
        for (const off of [...wakeSubscriptions]) off();
      };
      lifecycle.signal.addEventListener('abort', closeEntries, { once: true });
      lifecycle.onDispose(() => lifecycle.signal.removeEventListener('abort', closeEntries));
      return Object.freeze({
        register(raw) {
          lifecycle.signal.throwIfAborted();
          if (!raw || Object.getPrototypeOf(raw) !== Object.prototype
            || Reflect.ownKeys(raw).some((key) => !['id', 'priority'].includes(key)
              || !Object.hasOwn(Object.getOwnPropertyDescriptor(raw, key), 'value'))
            || typeof raw.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(raw.id)
            || raw.priority !== undefined && (!Number.isSafeInteger(raw.priority) || Math.abs(raw.priority) > 1000)) invalid();
          const key = `${lifecycle.pluginId}:${raw.id}`;
          if (entries.has(key) || entries.size >= 64 || [...entries.values()].filter((entry) => entry.pluginId === lifecycle.pluginId).length >= 8) invalid();
          const lease = access.createCapabilityLease('text.display');
          try { lease.assertCurrent(); } catch (error) { lease.close(); throw error; }
          const entry = { id: raw.id, priority: raw.priority ?? 0, key, pluginId: lifecycle.pluginId,
            instanceId: lifecycle.instanceId, signal: lifecycle.signal, lease, access };
          entry.remove = () => removeEntry(entry); entries.set(key, entry);
          ownedEntries.add(entry);
          lease.signal.addEventListener('abort', entry.remove, { once: true }); notify(); return key;
        },
        unregister(id) {
          const entry = entries.get(`${lifecycle.pluginId}:${id}`);
          if (ownedEntries.has(entry)) entry.remove(); return null;
        },
        subscribe(listener) {
          if (typeof listener !== 'function' || lifecycle.signal.aborted) invalid();
          const wake = (entry) => { if (ownedEntries.has(entry)) listener(); };
          const off = () => { wakes.delete(wake); wakeSubscriptions.delete(off); };
          wakes.add(wake); wakeSubscriptions.add(off); return off;
        },
        invalidate() {
          lifecycle.signal.throwIfAborted();
          const lease = access.createCapabilityLease('text.display');
          try { lease.assertCurrent(); } finally { lease.close(); }
          for (const task of [...tasks.values()]) if (ownedEntries.has(task.entry)) task.remove();
          notify(); return null;
        },
        next() {
          for (const task of [...tasks.values()]) {
            if (!ownedEntries.has(task.entry) || task.running || task.completed) continue;
            try { check(task); } catch { task.remove(); continue; }
            task.running = true;
            return { id: task.id, kind: task.kind, rendererId: task.entry.id,
              ...(task.kind === 'render' ? { message: { ...task.message } } : { event: structuredClone(task.event) }) };
          }
          return null;
        },
        status(id) {
          let task;
          try { task = own(id); check(task); return { cancelled: false }; }
          catch { task?.remove(); return { cancelled: true }; }
        },
        result(id, raw) {
          const task = own(id);
          try {
            check(task); if (!task.running || task.completed) invalid();
            if (task.kind === 'action' || raw === null) { task.remove(); return null; }
            const value = validatePluginRichMessage(raw);
            task.value = value;
            clearTimeout(task.timer); task.completed = true;
            task.resolve(value); task.resolve = null; return null;
          } catch (error) { task.remove(); throw error; }
        },
        fail(id) { own(id).remove(); return null; },
      });
    },
  });
}