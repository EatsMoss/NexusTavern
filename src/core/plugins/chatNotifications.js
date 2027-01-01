import { PluginAccessError } from './errors.js';

const operation = 'events.chat.subscribe';
const observe = (callback) => {
  try { Promise.resolve(callback()).catch(() => {}); } catch { /* One host observer cannot control the owner. */ }
};

/** Internal owner notifications. Retains only a revision/status signature, never chat data or an event history. */
export function createSelectedChatNotifications({ maxListeners = 128 } = {}) {
  if (!Number.isSafeInteger(maxListeners) || maxListeners < 1 || maxListeners > 1024) {
    throw new TypeError('Invalid selected chat notification limit.');
  }
  const listeners = new Set();
  let signature;
  let closed = false;
  let notifying = false;
  return Object.freeze({
    subscribe(listener, onClose) {
      if (typeof listener !== 'function' || typeof onClose !== 'function') throw new TypeError('Invalid selected chat host listeners.');
      if (closed) throw new PluginAccessError('PLUGIN_EVENT_SOURCE_CLOSED', operation);
      if (listeners.size >= maxListeners) throw new PluginAccessError('PLUGIN_SUBSCRIPTION_LIMIT', operation);
      const record = { listener, onClose };
      listeners.add(record);
      return () => { listeners.delete(record); };
    },
    publish({ revision, loading, isGenerating }) {
      if (closed) return;
      if (!Number.isSafeInteger(revision) || revision < 0 || typeof loading !== 'boolean' || typeof isGenerating !== 'boolean') {
        throw new TypeError('Invalid selected chat notification signature.');
      }
      const next = [revision, loading, isGenerating];
      const changed = !signature || next.some((value, index) => value !== signature[index]);
      signature = next;
      // Invalidations are not an event history. Reentrant publication is coalesced.
      if (!changed || notifying) return;
      notifying = true;
      try {
        for (const record of [...listeners]) if (listeners.has(record)) observe(record.listener);
      } finally { notifying = false; }
    },
    open() { closed = false; signature = undefined; },
    close() {
      if (closed) return;
      closed = true;
      const records = [...listeners];
      listeners.clear(); signature = undefined;
      for (const record of records) observe(record.onClose);
    },
  });
}
