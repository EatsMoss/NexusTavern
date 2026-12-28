import { validatePluginAdapter } from './adapter.js';
import { PluginRuntimeError } from './errors.js';
import { createPluginLifecycle } from './lifecycle.js';
import { validatePluginManifest } from './manifest.js';

export const PLUGIN_STATES = Object.freeze(['disabled', 'activating', 'active', 'deactivating', 'failed']);

/**
 * In-memory host registry. Adapters are trusted host code, never manifest imports.
 * It owns lifecycle only: no package installation, permission grants, UI, or application data.
 */
export function createPluginRegistry({ activationTimeoutMs = 5000, cleanupTimeoutMs = 2000,
  maxPlugins = 128, maxDisposers = 128 } = {}) {
  for (const [value, maximum] of [[activationTimeoutMs, 120_000], [cleanupTimeoutMs, 120_000],
    [maxPlugins, 1024], [maxDisposers, 1024]]) {
    if (!Number.isSafeInteger(value) || value < 1 || value > maximum) throw new TypeError('Invalid plugin registry limits.');
  }
  const plugins = new Map();
  const listeners = new Set();
  let registrationSequence = 0;
  let sequence = 0;
  let closing = false;
  let notifying = false;
  let shutdownPromise;

  const snapshot = (entry) => ({ id: entry.manifest.id, registrationId: entry.registrationId,
    manifest: structuredClone(entry.manifest),
    state: entry.state, instanceId: entry.instanceId, error: structuredClone(entry.error),
    recoveryRequired: entry.recoveryRequired });
  const list = () => Array.from(plugins.values(), snapshot);
  const notify = () => {
    // Reentrant changes are coalesced; notifications are invalidations, not an event history.
    if (notifying) return;
    notifying = true;
    try {
      for (const listener of [...listeners]) {
        try { Promise.resolve(listener()).catch(() => {}); } catch { /* An observer cannot control plugin lifecycle. */ }
      }
    } finally {
      notifying = false;
    }
  };
  const requireOpen = (operation) => {
    if (closing) throw new PluginRuntimeError('PLUGIN_REGISTRY_CLOSED', operation);
  };
  const find = (id, operation) => {
    const entry = plugins.get(id);
    if (!entry) throw new PluginRuntimeError('PLUGIN_NOT_FOUND', operation);
    return entry;
  };
  const requireRecovery = (entry, operation) => {
    if (entry.recoveryRequired) throw new PluginRuntimeError('PLUGIN_RECOVERY_REQUIRED', operation);
  };
  const finishStop = (entry, result, error = null) => {
    entry.recoveryRequired = result.recoveryRequired;
    entry.error = (result.error ?? error)?.toJSON() ?? null;
    entry.state = entry.error || entry.recoveryRequired ? 'failed' : 'disabled';
    if (!entry.recoveryRequired) { entry.instance = null; entry.instanceId = null; }
  };

  const disable = (id) => {
    let entry;
    try {
      entry = find(id, 'disable');
      if (entry.disablePromise) return entry.disablePromise;
      requireRecovery(entry, 'disable');
    } catch (error) { return Promise.reject(error); }
    if (!entry.instance) {
      if (entry.state !== 'disabled' || entry.error) {
        entry.state = 'disabled'; entry.error = null;
        notify();
      }
      return Promise.resolve(snapshot(entry));
    }
    entry.state = 'deactivating';
    const instance = entry.instance;
    const pendingEnable = entry.enablePromise;
    const operation = Promise.resolve().then(async () => {
      const result = await instance.stop();
      await pendingEnable?.catch(() => {});
      finishStop(entry, result);
      entry.disablePromise = null;
      notify();
      if (result.error) throw result.error;
      requireRecovery(entry, 'disable');
      return snapshot(entry);
    });
    entry.disablePromise = operation;
    operation.catch(() => {});
    instance.stop();
    notify();
    return operation;
  };

  const registry = {
    get closed() { return closing; },
    register(raw, adapter) {
      requireOpen('register');
      const manifest = validatePluginManifest(raw);
      const lifecycleAdapter = validatePluginAdapter(adapter);
      if (plugins.has(manifest.id)) throw new PluginRuntimeError('PLUGIN_ALREADY_REGISTERED', 'register');
      if (plugins.size >= maxPlugins) throw new PluginRuntimeError('PLUGIN_REGISTRY_LIMIT', 'register');
      const entry = { manifest, adapter: lifecycleAdapter, registrationId: `${manifest.id}:registration:${++registrationSequence}`,
        state: 'disabled', instance: null, instanceId: null,
        error: null, recoveryRequired: false, enablePromise: null, disablePromise: null };
      plugins.set(manifest.id, entry);
      notify();
      return snapshot(entry);
    },
    list,
    get(id) { const entry = plugins.get(id); return entry ? snapshot(entry) : null; },
    /** Host boundary: strings, copied records and contexts from other registries cannot impersonate an instance. */
    getInstance(context) {
      if (closing) return null;
      for (const entry of plugins.values()) {
        if ((entry.state === 'activating' || entry.state === 'active') && entry.instance?.ownsContext(context)) {
          return snapshot(entry);
        }
      }
      return null;
    },
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('Invalid plugin registry listener.');
      if (closing) throw new TypeError('The plugin registry is shutting down.');
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    enable(id) {
      let entry;
      try {
        requireOpen('enable');
        entry = find(id, 'enable');
        requireRecovery(entry, 'enable');
        if (entry.disablePromise || entry.state === 'deactivating') throw new PluginRuntimeError('PLUGIN_BUSY', 'enable');
        if (entry.enablePromise) return entry.enablePromise;
      } catch (error) { return Promise.reject(error); }
      if (entry.state === 'active') return Promise.resolve(snapshot(entry));
      entry.instanceId = `${entry.manifest.id}:${++sequence}`;
      const instance = createPluginLifecycle({ ...entry.adapter, pluginId: entry.manifest.id,
        instanceId: entry.instanceId, activationTimeoutMs, cleanupTimeoutMs, maxDisposers });
      entry.instance = instance; entry.error = null; entry.state = 'activating';
      const operation = Promise.resolve().then(async () => {
        try {
          await instance.start();
          if (entry.disablePromise || closing) throw new PluginRuntimeError('PLUGIN_OPERATION_CANCELLED', 'activate');
          entry.state = 'active'; entry.enablePromise = null;
          notify();
          return snapshot(entry);
        } catch (error) {
          const result = await instance.stop();
          if (!entry.disablePromise) {
            finishStop(entry, result, error);
            entry.enablePromise = null;
            notify();
          }
          throw result.error ?? error;
        } finally {
          if (entry.enablePromise === operation) entry.enablePromise = null;
        }
      });
      entry.enablePromise = operation;
      operation.catch(() => {});
      instance.start();
      notify();
      return operation;
    },
    disable,
    unregister(id) {
      requireOpen('unregister');
      const entry = find(id, 'unregister');
      requireRecovery(entry, 'unregister');
      if (entry.instance || entry.enablePromise || entry.disablePromise) throw new PluginRuntimeError('PLUGIN_BUSY', 'unregister');
      const result = snapshot(entry);
      plugins.delete(id);
      notify();
      return result;
    },
    shutdown() {
      if (shutdownPromise) return shutdownPromise;
      closing = true;
      shutdownPromise = Promise.resolve().then(async () => {
        const results = await Promise.allSettled([...plugins.keys()].map(disable));
        const result = { graceful: results.every(({ status }) => status === 'fulfilled')
          && [...plugins.values()].every((entry) => !entry.recoveryRequired), plugins: list() };
        notify();
        listeners.clear();
        return result;
      });
      // Stop existing instances before returning; shutdown cannot wait for a subscriber to cooperate.
      for (const entry of plugins.values()) entry.instance?.stop();
      return shutdownPromise;
    },
  };
  return registry;
}
