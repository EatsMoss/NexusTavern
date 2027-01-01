import { PluginRpcError } from './rpcErrors.js';
import { copyPluginStorageValue } from './storageContracts.js';

/** Host-local, package-scoped notifications. No persistence, networking or caller-selected IDs. */
export function createPluginRuntimeSync() {
  const bindings = new Set();
  const deliver = (binding, listeners, value) => {
    if (binding.lifecycle.signal.aborted) return;
    for (const listener of [...listeners]) {
      if (binding.lifecycle.signal.aborted) break;
      try { Promise.resolve(listener(copyPluginStorageValue(value))).catch(() => {}); } catch { /* Isolate listeners. */ }
    }
  };
  return Object.freeze({
    publishStorage(pluginId, change) {
      for (const binding of bindings) if (binding.lifecycle.pluginId === pluginId) {
        for (const subscription of [...binding.storage]) {
          try { subscription.lease.assertCurrent(); deliver(binding, [subscription.listener], change); }
          catch { subscription.close(); }
        }
      }
    },
    bind(lifecycle, access) {
      const binding = { lifecycle, messages: new Set(), storage: new Set() };
      bindings.add(binding);
      const close = () => {
        bindings.delete(binding); binding.messages.clear();
        for (const subscription of [...binding.storage]) subscription.close();
        lifecycle.signal.removeEventListener('abort', close);
      };
      lifecycle.signal.addEventListener('abort', close, { once: true });
      if (lifecycle.signal.aborted) close();
      const assertCurrent = () => {
        if (lifecycle.signal.aborted) throw new PluginRpcError('PLUGIN_RPC_CLOSED');
      };
      return Object.freeze({
        runtime: Object.freeze({
          sendMessage(payload) {
            assertCurrent(); const value = copyPluginStorageValue(payload);
            for (const peer of bindings) if (peer !== binding && peer.lifecycle.pluginId === lifecycle.pluginId) {
              deliver(peer, peer.messages, value);
            }
            return null;
          },
          onMessage(listener) {
            assertCurrent();
            if (typeof listener !== 'function') throw new PluginRpcError('PLUGIN_RPC_METHOD_INVALID');
            binding.messages.add(listener);
            return () => binding.messages.delete(listener);
          },
        }),
        onStorageChanged(listener) {
          assertCurrent();
          if (typeof listener !== 'function') throw new PluginRpcError('PLUGIN_RPC_METHOD_INVALID');
          const lease = access.createCapabilityLease('storage.read');
          const subscription = { listener, lease, close() {
            binding.storage.delete(subscription); lease.signal.removeEventListener('abort', subscription.close); lease.close();
          } };
          binding.storage.add(subscription);
          lease.signal.addEventListener('abort', subscription.close, { once: true });
          if (lease.signal.aborted) subscription.close();
          return subscription.close;
        },
      });
    },
  });
}