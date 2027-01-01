import { PluginExtensionError } from './extensionErrors.js';

/** One host-owned modal at a time. Runtime identity and grants come only from the host. */
export function createPluginDocumentSurfaceHost({ getManifest }) {
  const listeners = new Set();
  const overlays = new Map();
  let opened = null;
  let resource = null;
  let owner = null;
  let options = null;
  const notify = () => { for (const listener of [...listeners]) { try { listener(); } catch { /* Observer isolation. */ } } };
  const close = (id) => { if (opened === id) { opened = null; owner = null; options = null; resource?.close(); resource = null; notify(); } };
  const clearOverlay = (id) => {
    const current = overlays.get(id);
    if (!current) return;
    overlays.delete(id); current.subscription.close(); notify();
  };
  return Object.freeze({
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    isOpen: (id) => opened === id,
    getModal: (id) => opened === id ? { ...options } : null,
    close,
    isOverlayInteractive: (id) => overlays.has(id),
    clearOverlay,
    bind(lifecycle, access) {
      const releaseOverlay = () => { if (overlays.get(lifecycle.pluginId)?.owner === lifecycle) clearOverlay(lifecycle.pluginId); };
      lifecycle.signal.addEventListener('abort', () => { if (owner === lifecycle) close(lifecycle.pluginId); releaseOverlay(); }, { once: true });
      return Object.freeze({
        releaseOverlay,
        setOverlayInteractive(value) {
          const lease = access.createCapabilityLease('ui.panel');
          try {
            lease.assertCurrent();
            if (lifecycle.signal.aborted) throw new PluginExtensionError('PLUGIN_EXTENSION_UNAVAILABLE');
            if (typeof value !== 'boolean' || !getManifest(lifecycle.pluginId)?.surfaces?.includes('chat.overlay')) {
              throw new PluginExtensionError('PLUGIN_UI_SURFACE_INVALID');
            }
            if (!value) { clearOverlay(lifecycle.pluginId); return null; }
            if (overlays.has(lifecycle.pluginId)) return null;
            const subscription = access.createSubscription('ui.panel');
            subscription.assertCurrent();
            overlays.set(lifecycle.pluginId, { owner: lifecycle, subscription });
            subscription.signal.addEventListener('abort', () => clearOverlay(lifecycle.pluginId), { once: true });
            notify(); return null;
          } finally { lease.close(); }
        },
        getModal() {
          const lease = access.createCapabilityLease('ui.panel');
          try { lease.assertCurrent(); return opened === lifecycle.pluginId ? { ...options } : null; } finally { lease.close(); }
        },
        subscribeModal(listener) {
          const subscription = access.createSubscription('ui.panel');
          subscription.assertCurrent();
          const update = () => listener(opened === lifecycle.pluginId ? { ...options } : null);
          listeners.add(update);
          const dispose = () => { listeners.delete(update); subscription.close(); };
          subscription.signal.addEventListener('abort', dispose, { once: true });
          lifecycle.onDispose(dispose);
          return dispose;
        },
        closeModal() {
          const lease = access.createCapabilityLease('ui.panel');
          try { lease.assertCurrent(); close(lifecycle.pluginId); return null; } finally { lease.close(); }
        },
        openModal(raw = {}) {
        const lease = access.createCapabilityLease('ui.panel');
        try {
          lease.assertCurrent();
          if (lifecycle.signal.aborted) throw new PluginExtensionError('PLUGIN_EXTENSION_UNAVAILABLE');
          const manifest = getManifest(lifecycle.pluginId);
          if (!raw || Object.getPrototypeOf(raw) !== Object.prototype
            || Object.keys(raw).some((key) => !['id', 'title', 'size'].includes(key))
            || raw.id !== undefined && (typeof raw.id !== 'string' || !/^[a-z0-9_-]{1,64}$/.test(raw.id))
            || raw.title !== undefined && typeof raw.title !== 'string'
            || raw.size !== undefined && !['sm', 'md', 'lg', 'xl'].includes(raw.size)
            || !manifest?.surfaces?.includes('chat.modal')) throw new PluginExtensionError('PLUGIN_UI_SURFACE_INVALID');
          const next = { id: raw.id ?? 'default', title: raw.title ?? '', size: raw.size ?? 'md' };
          if (opened && opened !== lifecycle.pluginId) throw new PluginExtensionError('PLUGIN_UI_SURFACE_BUSY');
          if (!opened) {
            const subscription = access.createSubscription('ui.panel');
            subscription.assertCurrent();
            opened = lifecycle.pluginId; owner = lifecycle; resource = subscription;
            subscription.signal.addEventListener('abort', () => close(lifecycle.pluginId), { once: true });
          }
          if (JSON.stringify(options) !== JSON.stringify(next)) { options = next; notify(); }
          return null;
        } finally { lease.close(); }
      } });
    },
  });
}