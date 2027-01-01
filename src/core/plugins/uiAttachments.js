import { PluginAccessError } from './errors.js';

export const PLUGIN_UI_SLOTS = Object.freeze(['panel', 'message', 'composer', 'settings']);

/** Host-rendered declarations only. No HTML, selectors, URLs or plugin callbacks enter React. */
export function createPluginUiAttachmentHost({ chatContext } = {}) {
  const entries = new Map(); const notices = new Map(); const listeners = new Set();
  const events = new Map();
  let revision = 0; let opened = null; let openedSelection = null;
  const selection = () => JSON.stringify(chatContext?.getSelection() ?? null);
  const invalid = () => { throw new TypeError('Invalid plugin UI attachment.'); };
  const notify = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch { /* Observer isolation. */ } } };
  const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
  const validate = (raw) => {
    if (!raw || Object.getPrototypeOf(raw) !== Object.prototype
      || Object.keys(raw).some((key) => !['id', 'slot', 'label', 'text', 'order', 'presentation', 'fields', 'actions'].includes(key))) invalid();
    if (typeof raw.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(raw.id) || !PLUGIN_UI_SLOTS.includes(raw.slot)
      || !text(raw.label, 80) || !text(raw.text, 8192)
      || raw.order !== undefined && (!Number.isSafeInteger(raw.order) || Math.abs(raw.order) > 1000)) invalid();
    if (raw.presentation !== undefined && !['dialog', 'inline'].includes(raw.presentation)
      || raw.presentation === 'inline' && raw.slot !== 'composer') invalid();
    const fields = raw.fields ?? []; const actions = raw.actions ?? [];
    if (!Array.isArray(fields) || fields.length > 8 || !Array.isArray(actions) || actions.length > 8) invalid();
    const ids = new Set();
    const control = (item, keys) => {
      if (!item || Object.getPrototypeOf(item) !== Object.prototype || Object.keys(item).some((key) => !keys.includes(key))
        || typeof item.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(item.id) || ids.has(item.id) || !text(item.label, 80)) invalid();
      ids.add(item.id);
    };
    const normalizedFields = fields.map((field) => {
      control(field, ['id', 'label', 'value']);
      if (field.value !== undefined && (typeof field.value !== 'string' || field.value.length > 512)) invalid();
      return { id: field.id, label: field.label, value: field.value ?? '' };
    });
    const normalizedActions = actions.map((action) => {
      control(action, ['id', 'label', 'draftText']);
      if (action.draftText !== undefined && !text(action.draftText, 4096)) invalid();
      return { id: action.id, label: action.label, ...(action.draftText === undefined ? {} : { draftText: action.draftText }) };
    });
    if (new TextEncoder().encode(JSON.stringify(raw)).length > 12 * 1024) invalid();
    return { id: raw.id, slot: raw.slot, label: raw.label, text: raw.text, order: raw.order ?? 0,
      presentation: raw.presentation ?? 'dialog', fields: normalizedFields, actions: normalizedActions };
  };
  const projection = ({ key, pluginId, id, slot, label, text: body, order, presentation, fields, actions, version }) =>
    ({ key, pluginId, id, slot, label, text: body, order, presentation, version,
      fields: fields.map((field) => ({ ...field })), actions: actions.map((action) => ({ ...action })) });
  const current = (entry) => { entry.lease.assertCurrent(); return entry; };
  const checkEvent = (event) => {
    if (entries.get(event.entry.key) !== event.entry || event.selection !== selection()) invalid();
    current(event.entry);
  };
  return Object.freeze({
    subscribe(fn) { if (typeof fn !== 'function') invalid(); listeners.add(fn); return () => listeners.delete(fn); },
    getRevision: () => revision,
    list(slot) { return [...entries.values()].filter((entry) => {
      try { current(entry); return slot === undefined || slot === entry.slot; } catch { return false; }
    }).map(projection).sort((a, b) => a.order - b.order || a.key.localeCompare(b.key)); },
    getOpened() { const entry = entries.get(opened); if (!entry) return null;
      try { return openedSelection === selection() ? projection(current(entry)) : null; } catch { return null; } },
    open(key) { const entry = entries.get(key); if (!entry) throw new PluginAccessError('PLUGIN_PERMISSION_DENIED', 'ui.panel');
      current(entry); opened = key; openedSelection = selection(); notify(); },
    close() { opened = null; notify(); },
    notifications() { return [...notices.values()].map(projection); },
    dismiss(key) { notices.get(key)?.remove(); },
    invoke(key, version, actionId, values) {
      const entry = entries.get(key); if (!entry || entry.version !== version) invalid(); current(entry);
      if (entry.presentation !== 'inline' && (opened !== key || openedSelection !== selection())) invalid();
      const action = entry.actions.find((item) => item.id === actionId);
      if (!action || action.draftText !== undefined || !values || Object.getPrototypeOf(values) !== Object.prototype
        || Object.keys(values).length !== entry.fields.length
        || entry.fields.some((field) => !Object.hasOwn(values, field.id) || typeof values[field.id] !== 'string' || values[field.id].length > 512)) invalid();
      for (const [id, event] of events) { try { checkEvent(event); } catch { events.delete(id); } }
      if ([...events.values()].some((event) => event.entry === entry) || events.size >= 64) invalid();
      const id = globalThis.crypto.randomUUID();
      events.set(id, { id, entry, actionId, values: { ...values }, selection: selection(), running: false });
      return id;
    },
    insertDraft(key, version, actionId, expectedSelection) {
      const entry = entries.get(key); if (!entry || entry.version !== version || expectedSelection !== selection()) invalid();
      current(entry); const action = entry.actions.find((item) => item.id === actionId);
      const target = chatContext?.getSelection();
      if (!action?.draftText || !target?.cardId || chatContext.readStatus?.({ selection: target, signal: entry.lease.signal }).loading
        || typeof chatContext.insertDraft !== 'function') invalid();
      chatContext.insertDraft(action.draftText); return null;
    },
    getSelectionToken: selection,
    bind(lifecycle, access) {
      lifecycle.onDispose(() => {
        for (const collection of [entries, notices]) for (const entry of [...collection.values()]) {
          if (entry.pluginId === lifecycle.pluginId && entry.instanceId === lifecycle.instanceId) entry.remove();
        }
      });
      const create = (raw, collection) => {
        const value = validate(raw); const key = `${lifecycle.pluginId}:${value.id}`;
        if (collection === notices && (value.fields.length || value.actions.length || value.presentation === 'inline')) invalid();
        const previous = collection.get(key);
        if (previous && previous.instanceId !== lifecycle.instanceId) invalid();
        if (!previous && (collection.size >= 128 || [...collection.values()].filter((e) => e.pluginId === lifecycle.pluginId).length >= 8)) invalid();
        const lease = access.createCapabilityLease('ui.panel');
        try { lease.assertCurrent(); } catch (error) { lease.close(); throw error; }
        previous?.remove();
        const entry = { ...value, key, version: globalThis.crypto.randomUUID(), pluginId: lifecycle.pluginId, instanceId: lifecycle.instanceId, lease };
        const remove = () => { if (collection.get(key) !== entry) return;
          collection.delete(key); if (collection === entries && opened === key) opened = null;
          for (const [id, event] of events) if (event.entry === entry) events.delete(id);
          lease.signal.removeEventListener('abort', remove); lease.close(); notify(); };
        entry.remove = remove; collection.set(key, entry);
        lease.signal.addEventListener('abort', remove, { once: true }); notify();
        return key;
      };
      return Object.freeze({
        attach(raw) { return create(raw, entries); },
        detach(id) { const entry = entries.get(`${lifecycle.pluginId}:${id}`);
          if (entry?.instanceId === lifecycle.instanceId) entry.remove(); return null; },
        dialog(raw) { const key = create({ ...raw, slot: 'panel' }, entries); opened = key; openedSelection = selection(); notify(); return key; },
        notify(raw) { return create({ ...raw, slot: 'panel' }, notices); },
        next() {
          for (const [id, event] of events) {
            if (event.entry.pluginId !== lifecycle.pluginId || event.entry.instanceId !== lifecycle.instanceId) continue;
            try { checkEvent(event); } catch { events.delete(id); continue; }
            if (!event.running) { event.running = true; return { id, attachmentId: event.entry.id, actionId: event.actionId, values: { ...event.values } }; }
          }
          return null;
        },
        status(id) {
          const event = events.get(id);
          if (!event || event.entry.pluginId !== lifecycle.pluginId || event.entry.instanceId !== lifecycle.instanceId) return { cancelled: true };
          try { checkEvent(event); return { cancelled: false }; } catch { events.delete(id); return { cancelled: true }; }
        },
        complete(id) {
          const event = events.get(id);
          if (event?.entry.pluginId === lifecycle.pluginId && event.entry.instanceId === lifecycle.instanceId) events.delete(id);
          return null;
        },
      });
    },
  });
}