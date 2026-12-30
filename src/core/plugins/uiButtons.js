import { validatePluginSelectedMessage, assertPluginMessageActionCurrent } from './messageActionContracts.js';

export const PLUGIN_BUTTON_LOCATIONS = Object.freeze(['composer.toolbar', 'chat.header', 'message.actions',
  'character.header', 'navigation.rail', 'floating.fab']);

/** Native declarations and a bounded, lifecycle-owned click queue. Plugin callbacks never enter React. */
export function createPluginUiButtonHost({ chatContext } = {}) {
  const entries = new Map(); const events = new Map(); const listeners = new Set(); const wakes = new Set();
  let revision = 0;
  const invalid = () => { throw new TypeError('Invalid or unavailable plugin button.'); };
  const notify = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch { /* Observer isolation. */ } } };
  const selection = () => JSON.stringify(chatContext?.getSelection() ?? null);
  const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
  const validate = (raw) => {
    const keys = ['id', 'location', 'icon', 'label', 'tooltip', 'badge', 'order'];
    if (!raw || Object.getPrototypeOf(raw) !== Object.prototype || Object.keys(raw).some((key) => !keys.includes(key))
      || typeof raw.id !== 'string' || !/^[a-z0-9_-]{1,64}$/.test(raw.id) || !PLUGIN_BUTTON_LOCATIONS.includes(raw.location)
      || !text(raw.label, 80) || raw.icon !== undefined && !text(raw.icon, 32)
      || raw.tooltip !== undefined && !text(raw.tooltip, 256)
      || raw.badge !== undefined && !(typeof raw.badge === 'string' && raw.badge.length <= 16
        || Number.isSafeInteger(raw.badge) && Math.abs(raw.badge) <= 999999)
      || raw.order !== undefined && (!Number.isSafeInteger(raw.order) || Math.abs(raw.order) > 1000)) invalid();
    return { ...raw, icon: raw.icon ?? 'sparkles', order: raw.order ?? 0 };
  };
  const discard = (event) => { events.delete(event.id); event.messageLease?.close(); };
  const check = (event) => {
    event.entry.lease.assertCurrent(); event.messageLease?.assertCurrent();
    if (entries.get(event.entry.key) !== event.entry || event.selection !== selection()) invalid();
    if (event.context.message) assertPluginMessageActionCurrent(event.context.message, chatContext.readMessage(event.ownerId));
  };
  return Object.freeze({
    subscribe(fn) { if (typeof fn !== 'function') invalid(); listeners.add(fn); return () => listeners.delete(fn); },
    getRevision: () => revision,
    list(location) { return [...entries.values()].filter((entry) => {
      try { entry.lease.assertCurrent(); return !location || entry.location === location; } catch { return false; }
    }).map(({ key, version, pluginId, descriptor }) => ({ key, version, pluginId, ...descriptor }))
      .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key)); },
    invoke(key, version, messageId) {
      const entry = entries.get(key); if (!entry || entry.version !== version) invalid(); entry.lease.assertCurrent();
      if (events.size >= 64 || [...events.values()].some((event) => event.entry === entry
        && event.ownerId === messageId)) invalid();
      let messageLease;
      try {
        const context = entry.location === 'message.actions'
          ? (messageLease = entry.access.createCapabilityLease('messages.selected.read'), messageLease.assertCurrent(),
            { message: validatePluginSelectedMessage(chatContext?.readMessage(messageId)) })
          : { location: entry.location, selection: JSON.parse(selection()) };
        const event = { id: globalThis.crypto.randomUUID(), entry, context, ownerId: messageId, messageLease, selection: selection(), running: false };
        check(event); events.set(event.id, event);
        for (const wake of [...wakes]) { try { wake(entry); } catch { /* Transport isolation. */ } }
        return event.id;
      } catch (error) { messageLease?.close(); throw error; }
    },
    bind(lifecycle, access) {
      const owned = (entry) => entry.pluginId === lifecycle.pluginId && entry.instanceId === lifecycle.instanceId
        && entry.signal === lifecycle.signal;
      const subscriptions = new Set();
      lifecycle.onDispose(() => {
        for (const entry of [...entries.values()]) if (owned(entry)) entry.remove();
        for (const unsubscribe of [...subscriptions]) unsubscribe();
      });
      return Object.freeze({
        register(raw) {
          if (lifecycle.signal.aborted) invalid();
          const descriptor = validate(raw); const key = `${lifecycle.pluginId}:${descriptor.id}`;
          if (entries.has(key) || entries.size >= 128 || [...entries.values()].filter((entry) => entry.pluginId === lifecycle.pluginId).length >= 16) invalid();
          const lease = access.createCapabilityLease('ui.panel');
          try { lease.assertCurrent(); } catch (error) { lease.close(); throw error; }
          const entry = { key, descriptor, location: descriptor.location, version: globalThis.crypto.randomUUID(),
            pluginId: lifecycle.pluginId, instanceId: lifecycle.instanceId, signal: lifecycle.signal, lease, access };
          const remove = () => {
            if (entries.get(key) !== entry) return; entries.delete(key);
            for (const event of [...events.values()]) if (event.entry === entry) discard(event);
            lease.signal.removeEventListener('abort', remove); lifecycle.signal.removeEventListener('abort', remove); lease.close(); notify();
          };
          entry.remove = remove; entries.set(key, entry); lease.signal.addEventListener('abort', remove, { once: true });
          lifecycle.signal.addEventListener('abort', remove, { once: true }); notify(); return key;
        },
        unregister(id) { const entry = entries.get(`${lifecycle.pluginId}:${id}`); if (entry && owned(entry)) entry.remove(); return null; },
        subscribe(listener) {
          if (typeof listener !== 'function' || lifecycle.signal.aborted) invalid();
          const wake = (entry) => { if (owned(entry)) listener(); };
          const unsubscribe = () => { wakes.delete(wake); subscriptions.delete(unsubscribe); };
          wakes.add(wake); subscriptions.add(unsubscribe); return unsubscribe;
        },
        next() {
          for (const event of [...events.values()]) {
            if (!owned(event.entry)) continue;
            try { check(event); } catch { discard(event); continue; }
            if (!event.running) { event.running = true; return { id: event.id, buttonId: event.entry.descriptor.id,
              context: JSON.parse(JSON.stringify(event.context)) }; }
          }
          return null;
        },
        status(id) {
          const event = events.get(id); if (!event || !owned(event.entry)) return { cancelled: true };
          try { check(event); return { cancelled: false }; } catch { discard(event); return { cancelled: true }; }
        },
        complete(id) { const event = events.get(id); if (event && owned(event.entry)) discard(event); return null; },
      });
    },
  });
}