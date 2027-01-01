import { PluginAccessError } from './errors.js';

const operation = 'events.chat.subscribe';

/** Named permission-bound invalidations, not a generic event bus or a persisted-message event contract. */
export function createPluginEventHost({ access, subscribe } = {}) {
  if (!access || typeof access.bind !== 'function' || subscribe !== undefined && typeof subscribe !== 'function') {
    throw new TypeError('Invalid plugin event host adapters.');
  }
  return Object.freeze({
    bind(context) {
      const binding = access.bind(context);
      return Object.freeze({
        /**
         * @param {...import('./authorContracts.js').PluginSelectedChatListener} args Exactly one payload-free listener, checked at runtime.
         * @returns {() => void} Idempotent unsubscribe; does not await already-running listener work.
         */
        subscribeSelectedChat(...args) {
          if (args.length !== 1 || typeof args[0] !== 'function') throw new PluginAccessError('PLUGIN_EVENT_LISTENER_INVALID', operation);
          const listener = args[0];
          const lease = binding.createSubscription('context.chat.read');
          let unsubscribe;
          let closed = false;
          let scheduled = false;
          let running = false;
          let dirty = false;
          const close = () => {
            if (closed) return;
            closed = true; dirty = false;
            lease.signal.removeEventListener('abort', close);
            lease.close();
            try { Promise.resolve(unsubscribe?.()).catch(() => {}); } catch { /* Host-source cleanup cannot retain permission resources. */ }
          };
          const invalidate = () => {
            if (closed) return;
            dirty = true;
            if (scheduled || running) return;
            scheduled = true;
            queueMicrotask(() => {
              scheduled = false;
              if (closed || !dirty) return;
              try { lease.assertCurrent(); } catch { close(); return; }
              dirty = false; running = true;
              // Observe sync/async failures; only one callback per subscription is in flight.
              const task = Promise.resolve().then(() => {
                if (closed) return;
                lease.assertCurrent();
                return listener();
              });
              lease.track(task);
              task.catch(() => {}).finally(() => {
                running = false;
                if (dirty && !closed) invalidate();
              });
            });
          };
          try {
            if (!subscribe) throw new PluginAccessError('PLUGIN_EVENTS_UNAVAILABLE', operation);
            lease.signal.addEventListener('abort', close, { once: true });
            if (lease.signal.aborted) close();
            let cleanup;
            try { cleanup = subscribe(invalidate, close); }
            catch (error) {
              // Only fixed source-admission codes cross this boundary, never a mutable host exception.
              const code = error instanceof PluginAccessError && ['PLUGIN_EVENT_SOURCE_CLOSED', 'PLUGIN_SUBSCRIPTION_LIMIT'].includes(error.code)
                ? error.code : 'PLUGIN_EVENT_SOURCE_INVALID';
              throw new PluginAccessError(code, operation);
            }
            if (typeof cleanup !== 'function') {
              Promise.resolve(cleanup).catch(() => {});
              throw new PluginAccessError('PLUGIN_EVENT_SOURCE_INVALID', operation);
            }
            unsubscribe = cleanup;
            if (closed) {
              try { Promise.resolve(unsubscribe()).catch(() => {}); } catch { /* Still reject admission even if the source cleanup fails. */ }
              throw new PluginAccessError('PLUGIN_EVENT_SOURCE_CLOSED', operation);
            }
            lease.assertCurrent();
            return close;
          } catch (error) {
            close();
            if (error instanceof PluginAccessError) throw error;
            throw new PluginAccessError('PLUGIN_EVENT_SOURCE_INVALID', operation);
          }
        },
      });
    },
  });
}
