import { validatePluginSelectedMessage, assertPluginMessageActionCurrent } from './messageActionContracts.js';
import { PluginGenerationError } from './generationContracts.js';

/** App-owned action queue, bound to the actual lifecycle. No history read API. */
export function createPluginMessageActionHost({ chatContext } = {}) {
  const registrations = new Map(); const tasks = new Map(); const listeners = new Set();
  let revision = 0;
  const notify = () => { revision += 1; for (const fn of listeners) { try { fn(); } catch { /* Observer isolation. */ } } };
  const fail = () => { throw new PluginGenerationError('PLUGIN_GENERATION_DENIED'); };
  const cancel = (task) => { task.controller.abort(); task.status = 'cancelled'; task.text = ''; notify(); };
  const check = (task) => {
    task.lease.assertCurrent();
    if (task.controller.signal.aborted) fail();
    const selection = chatContext.getSelection();
    if (JSON.stringify(selection) !== task.selection) fail();
    assertPluginMessageActionCurrent(task.message, chatContext.readMessage(task.ownerId));
  };
  return Object.freeze({
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    getRevision: () => revision,
    list() { return [...registrations.values()].filter((r) => { try { r.lease.assertCurrent(); return true; } catch { return false; } })
      .map(({ key, label, pluginId }) => ({ key, label, pluginId })).sort((a, b) => a.key.localeCompare(b.key)); },
    getTasks(ownerId) { return [...tasks.values()].filter((t) => t.ownerId === ownerId).map((t) => ({
      id: t.id, pluginId: t.pluginId, label: t.label, status: t.status, text: t.text })); },
    invoke(key, ownerId) {
      const registration = registrations.get(key); if (!registration) fail();
      registration.lease.assertCurrent();
      const existing = [...tasks.values()].find((t) => t.key === key && t.ownerId === ownerId && ['queued', 'running'].includes(t.status));
      if (existing) return existing.id;
      if (tasks.size >= 64) {
        const finished = [...tasks.values()].find((t) => !['queued', 'running'].includes(t.status));
        if (!finished) throw new PluginGenerationError('PLUGIN_GENERATION_LIMIT');
        tasks.delete(finished.id);
      }
      const message = validatePluginSelectedMessage(chatContext.readMessage(ownerId));
      const task = { ...registration, id: globalThis.crypto.randomUUID(), ownerId, message,
        selection: JSON.stringify(chatContext.getSelection()), controller: new AbortController(), status: 'queued', text: '' };
      tasks.set(task.id, task); notify(); return task.id;
    },
    cancel(id) { const task = tasks.get(id); if (task) cancel(task); },
    invalidate() {
      for (const task of tasks.values()) {
        if (task.status === 'cancelled') continue;
        try { check(task); } catch { cancel(task); }
      }
    },
    bind(lifecycle, access) {
      const own = (id) => { const task = tasks.get(id); if (!task || task.instanceId !== lifecycle.instanceId || task.pluginId !== lifecycle.pluginId) fail(); return task; };
      const register = (options) => {
        if (!options || Object.keys(options).length !== 2 || typeof options.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(options.id)
          || typeof options.label !== 'string' || !options.label.trim() || options.label.length > 80) fail();
        const key = `${lifecycle.pluginId}:${options.id}`;
        if (registrations.has(key) || [...registrations.values()].filter((r) => r.pluginId === lifecycle.pluginId).length >= 8) fail();
        const lease = access.createCapabilityLease('messages.selected.read');
        const entry = { key, label: options.label, pluginId: lifecycle.pluginId, instanceId: lifecycle.instanceId, lease };
        registrations.set(key, entry);
      const remove = () => { if (registrations.get(key) !== entry) return; registrations.delete(key);
          for (const task of tasks.values()) if (task.key === key) { cancel(task); tasks.delete(task.id); }
          lease.close(); notify(); };
        entry.remove = remove;
        lifecycle.onDispose(remove); lease.signal.addEventListener('abort', remove, { once: true }); notify();
        return key;
      };
      return Object.freeze({ register,
        unregister(id) { const key = `${lifecycle.pluginId}:${id}`; const entry = registrations.get(key);
          if (entry?.instanceId === lifecycle.instanceId) entry.remove(); },
        next() { const task = [...tasks.values()].find((t) => t.instanceId === lifecycle.instanceId && t.pluginId === lifecycle.pluginId && t.status === 'queued');
          if (!task) return null; check(task); task.status = 'running'; notify(); return { id: task.id, actionId: task.key.split(':').at(-1), message: { ...task.message } }; },
        status(id) { const task = own(id); try { check(task); } catch { cancel(task); }
          return { cancelled: task.controller.signal.aborted }; },
        result(id, text) { const task = own(id); check(task);
          if (task.status !== 'running' || typeof text !== 'string' || new TextEncoder().encode(text).length > 12 * 1024) fail();
          task.text = text; task.status = 'completed'; notify(); return null; },
        fail(id) { const task = own(id); check(task); task.status = 'failed'; notify(); return null; },
        assertInvocation(id) { const task = own(id); check(task); return task.controller.signal; },
      });
    },
  });
}