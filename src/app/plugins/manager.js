import { PluginManagerError, pluginManagerDiagnostic } from '../../core/plugins/managerContracts.js';
import { PluginRpcError } from '../../core/plugins/rpcErrors.js';

/** App authority composes existing lifecycle; this object is never passed to plugins or UI. */
export function createPluginManager() {
  let host = null;
  let unsubscribe = null;
  let connected = false;
  let canManage = false;
  let safeMode = true;
  let generation = 0;
  const listeners = new Set();
  const operations = new Map();
  const errors = new Map();
  const notify = () => { for (const listener of [...listeners]) { try { listener(); } catch { /* Observer isolation. */ } } };
  const snapshot = () => ({ connected, canManage, safeMode,
    entries: (host?.list() ?? []).map((entry) => ({ ...entry,
      // A retained UI record cannot approve a new host with a colliding registry sequence.
      registrationId: `${generation}:${entry.registrationId}`,
      grants: host.closed ? [] : host.getGrants(entry.id), origin: 'Host registration',
      operation: operations.get(entry.id)?.name ?? null,
      diagnostic: errors.get(entry.id) ?? host.getDiagnostic?.(entry.id) ?? entry.error ?? null,
    })) });
  const requireAuthority = () => {
    if (!connected || !host || host.closed) throw new PluginManagerError('PLUGIN_MANAGER_DISCONNECTED');
    if (!canManage) throw new PluginManagerError('PLUGIN_MANAGER_OWNER_ONLY');
  };
  const run = (id, registrationId, name, execute) => {
    let current;
    const epoch = generation;
    try {
      requireAuthority();
      current = host;
      if (`${generation}:${current.get(id)?.registrationId}` !== registrationId) throw new PluginManagerError('PLUGIN_MANAGER_STALE');
      if (operations.has(id)) throw new PluginManagerError('PLUGIN_MANAGER_BUSY');
      if ((name === 'enable' || name === 'retry') && safeMode) throw new PluginRpcError('PLUGIN_SAFE_MODE');
    } catch (error) { return Promise.reject(error); }
    const check = () => {
      requireAuthority();
      if (epoch !== generation || host !== current || `${generation}:${current.get(id)?.registrationId}` !== registrationId) {
        throw new PluginManagerError('PLUGIN_MANAGER_STALE');
      }
    };
    const token = { name };
    operations.set(id, token); errors.delete(id); notify();
    return Promise.resolve().then(() => { check(); return execute(current, check); }).catch((error) => {
      if (epoch === generation && host === current) {
        errors.set(id, pluginManagerDiagnostic(current.getDiagnostic?.(id) ?? error));
      }
      throw error;
    }).finally(() => {
      if (operations.get(id) === token) operations.delete(id);
      notify();
    });
  };
  const view = Object.freeze({ getSnapshot: () => structuredClone(snapshot()),
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('Invalid plugin manager listener.');
      listeners.add(listener); return () => listeners.delete(listener);
    },
    enable: (id, registrationId) => run(id, registrationId, 'enable', (current) => current.enable(id)),
    disable: (id, registrationId) => run(id, registrationId, 'disable', (current) => current.disable(id)),
    retry: (id, registrationId) => run(id, registrationId, 'retry', async (current, check) => {
      await current.disable(id); check();
      if (safeMode) throw new PluginRpcError('PLUGIN_SAFE_MODE');
      return current.enable(id);
    }),
    reviewGrants: (id, registrationId, grants) => {
      // Detach the UI draft before scheduling. Authority/registration are checked again after cleanup.
      let copy;
      try { copy = structuredClone(grants); } catch { return Promise.reject(new PluginManagerError('PLUGIN_POLICY_INVALID')); }
      return run(id, registrationId, 'permissions', async (current, check) => {
        await current.disable(id); check();
        return current.setGrants(id, copy);
      });
    },
    revoke: (id, registrationId) => run(id, registrationId, 'revoke', async (current) => {
      current.revoke(id); return current.disable(id);
    }),
  });
  return Object.freeze({ view,
    attach(next) {
      if (host === next) return;
      generation += 1; unsubscribe?.(); unsubscribe = null;
      // Detachment is fail-closed and never restarts an old registration.
      if (host && !host.closed) void Promise.resolve(host.setSafeMode(true)).catch(() => {});
      host = next; operations.clear(); errors.clear();
      if (host && !host.closed) {
        unsubscribe = host.subscribe(notify);
        void Promise.resolve(host.setSafeMode(safeMode || !connected || !canManage)).catch(() => {});
      }
      notify();
    },
    async configure({ connected: online, canManage: owner = false, safeMode: safe = true }) {
      if ([online, owner, safe].some((value) => typeof value !== 'boolean')) throw new TypeError('Invalid plugin manager authority.');
      connected = online; canManage = online && owner; safeMode = safe || !online;
      if (!online || !owner) generation += 1;
      notify();
      if (host && !host.closed) await host.setSafeMode(safeMode || !canManage);
    },
    dispose() {
      generation += 1; unsubscribe?.(); unsubscribe = null;
      if (host && !host.closed) void Promise.resolve(host.setSafeMode(true)).catch(() => {});
      host = null; connected = false; canManage = false; safeMode = true;
      operations.clear(); errors.clear(); notify();
    },
  });
}
