import { accessPluginPackageConnections } from '../../core/api/pluginsApi.js';
import { validatePluginConnectionRequest, PLUGIN_ENDPOINT_CAPABILITIES } from '../../core/plugins/connectionContracts.js';
import { PluginIntegrationError } from '../../core/plugins/integrationContracts.js';
import { PLUGIN_ENDPOINT_MAX_TASKS } from '../../core/plugins/resourceLimits.js';

const fail = () => { throw new PluginIntegrationError('PLUGIN_INTEGRATION_DENIED'); };
/** Trusted UI approval, token-private lifecycle binding; polling keeps each RPC response bounded. */
export function createPluginConnectionBridge({ tokens, transport = accessPluginPackageConnections }) {
  const tasks = new Map(); const listeners = new Set(); let revision = 0;
  const notify = () => { revision += 1; for (const fn of listeners) { try { fn(); } catch { /* Independent observers. */ } } };
  const assert = (task) => { task.lease.assertCurrent(); if (tokens.get(task.pluginId) !== task.token) fail(); };
  const cancel = (task) => {
    if (task.cancelled) return; task.cancelled = true; task.status = 'cancelled'; task.lease.cancel();
    if (task.serverId) void transport(task.pluginId, task.kind, 'cancel', { token: task.token, id: task.serverId }).catch(() => {}); notify();
  };
  return Object.freeze({ subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }, getRevision: () => revision,
    list: () => [...tasks.values()].map(({ id, pluginId, kind, request, destination, status }) => ({ id, pluginId, kind, request, destination, status })),
    cancel(id) { const task = tasks.get(id); if (task) { cancel(task); tasks.delete(id); notify(); } },
    async approve(id, alwaysAllow = false) {
      const task = tasks.get(id); if (!task || task.status !== 'awaiting-consent') return;
      assert(task); task.status = 'approving'; notify();
      try { const result = await transport(task.pluginId, task.kind, 'approve', { token: task.token, id: task.serverId, alwaysAllow }, task.lease.signal);
        assert(task); task.status = result.task.status; notify(); } catch (error) { cancel(task); throw error; }
    },
    bind(lifecycle, access) {
      const own = (id) => { const task = tasks.get(id); if (!task || task.instanceId !== lifecycle.instanceId) fail(); return task; };
      lifecycle.onDispose(() => { for (const [id, task] of tasks) if (task.instanceId === lifecycle.instanceId) { cancel(task); tasks.delete(id); } notify(); });
      const bindKind = (kind) => Object.freeze({
        async listTargets() {
          const lease = access.createCapabilityLease(PLUGIN_ENDPOINT_CAPABILITIES[kind]); const token = tokens.get(lifecycle.pluginId);
          try { lease.assertCurrent(); const work = transport(lifecycle.pluginId, kind, 'targets', { token }, lease.signal); lease.track?.(work);
            const result = await work; lease.assertCurrent(); if (tokens.get(lifecycle.pluginId) !== token) fail(); return result.targets; }
          finally { lease.close(); }
        },
        async start(raw) {
          const request = validatePluginConnectionRequest(raw, kind);
          const duplicate = [...tasks.values()].find((task) => task.instanceId === lifecycle.instanceId && task.request.requestId === request.requestId);
          if (duplicate) { assert(duplicate); if (duplicate.kind !== kind || JSON.stringify(duplicate.request) !== JSON.stringify(request)) fail(); return duplicate.id; }
          if (tasks.size >= PLUGIN_ENDPOINT_MAX_TASKS) throw new PluginIntegrationError('PLUGIN_INTEGRATION_LIMIT');
          const lease = access.createCapabilityLease(PLUGIN_ENDPOINT_CAPABILITIES[kind]);
          const task = { id: globalThis.crypto.randomUUID(), pluginId: lifecycle.pluginId, instanceId: lifecycle.instanceId,
            kind, request, lease, token: tokens.get(lifecycle.pluginId), status: 'reviewing' };
          tasks.set(task.id, task); lease.signal.addEventListener('abort', () => cancel(task), { once: true });
          try { assert(task); const work = transport(task.pluginId, kind, 'review', { token: task.token, request }, lease.signal); lease.track?.(work);
            const result = await work; task.serverId = result.task.id;
            try { assert(task); } catch (error) { void transport(task.pluginId, kind, 'cancel', { token: task.token, id: task.serverId }).catch(() => {}); throw error; }
            task.destination = result.destination; task.status = result.task.status; notify(); return task.id;
          } catch (error) { cancel(task); lease.close(); tasks.delete(task.id); throw error; }
        },
        async poll(id, offset = 0) {
          const task = own(id); if (task.kind !== kind) fail();
          if (task.cancelled) return { id, status: 'cancelled', code: 'PLUGIN_INTEGRATION_CANCELLED', chunks: [], nextOffset: offset, totalChunks: offset };
          assert(task); const result = await transport(task.pluginId, kind, 'poll', { token: task.token, id: task.serverId, offset }, task.lease.signal);
          assert(task); task.status = result.task.status;
          if (['completed', 'failed', 'cancelled'].includes(task.status) && result.task.nextOffset >= result.task.totalChunks) { tasks.delete(id); task.lease.close(); }
          notify(); return { ...result.task, id };
        },
        cancel(id) { const task = own(id); if (task.kind !== kind) fail(); cancel(task); return null; },
      });
      return Object.freeze({ connections: bindKind('connections'), http: bindKind('http') });
    },
  });
}