import { accessPluginPackageIntegrations } from '../../core/api/pluginsApi.js';
import { PLUGIN_INTEGRATION_OPERATIONS, PluginIntegrationError } from '../../core/plugins/integrationContracts.js';

/** Owner UI approves; RPC only requests and polls fixed operations. */
export function createPluginIntegrationBridge({ tokens, transport = accessPluginPackageIntegrations }) {
  const tasks = new Map(); const listeners = new Set(); let revision = 0;
  const notify = () => { revision += 1; for (const fn of listeners) { try { fn(); } catch { /* Observer isolation. */ } } };
  const assert = (task) => { task.lease.assertCurrent(); if (tokens.get(task.pluginId) !== task.token) throw new PluginIntegrationError('PLUGIN_INTEGRATION_CANCELLED'); };
  const cancel = (task) => { if (task.status === 'cancelled') return;
    task.status = 'cancelled'; task.lease.cancel();
    if (task.serverId) void transport(task.pluginId, 'cancel', { token: task.token, id: task.serverId }).catch(() => {}); notify(); };
  return Object.freeze({ subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }, getRevision: () => revision,
    list: () => [...tasks.values()].map(({ id, pluginId, request, targets, status, code }) => ({ id, pluginId, request, targets, status, code })),
    cancel(id) { const task = tasks.get(id); if (task) { cancel(task); tasks.delete(id); notify(); } },
    async approve(id, target, prompts) {
      const task = tasks.get(id); if (!task || task.status !== 'awaiting-consent') return;
      assert(task); task.status = 'approving'; notify();
      try { const result = await transport(task.pluginId, 'approve', { token: task.token, id: task.serverId, target, prompts }, task.lease.signal);
        assert(task); task.status = result.task.status; notify(); } catch (error) { cancel(task); throw error; }
    },
    bind(lifecycle, access) {
      const own = (id) => { const task = tasks.get(id); if (!task || task.instanceId !== lifecycle.instanceId) throw new PluginIntegrationError('PLUGIN_INTEGRATION_DENIED'); return task; };
      lifecycle.onDispose(() => { for (const [id, task] of tasks) if (task.instanceId === lifecycle.instanceId) { cancel(task); tasks.delete(id); } notify(); });
      return Object.freeze({
        async start(request) {
          if (!request || Object.keys(request).sort().join(',') !== 'operation,requestId' || !Object.hasOwn(PLUGIN_INTEGRATION_OPERATIONS, request.operation)
            || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(request.requestId)) throw new PluginIntegrationError('PLUGIN_INTEGRATION_INVALID');
          if (tasks.size >= 128 || [...tasks.values()].filter((task) => task.instanceId === lifecycle.instanceId).length >= 32) throw new PluginIntegrationError('PLUGIN_INTEGRATION_LIMIT');
          const lease = access.createCapabilityLease(PLUGIN_INTEGRATION_OPERATIONS[request.operation].capability);
          const task = { id: globalThis.crypto.randomUUID(), pluginId: lifecycle.pluginId, instanceId: lifecycle.instanceId, token: tokens.get(lifecycle.pluginId),
            request: { ...request }, lease, status: 'reviewing' };
          tasks.set(task.id, task); lease.signal.addEventListener('abort', () => cancel(task), { once: true });
          try { assert(task); const review = await transport(task.pluginId, 'review', { token: task.token, request }, lease.signal);
            task.serverId = review.task.id;
            try { assert(task); } catch (error) { void transport(task.pluginId, 'cancel', { token: task.token, id: task.serverId }).catch(() => {}); throw error; }
            task.targets = review.targets; task.status = review.task.status; notify(); return task.id;
          } catch (error) { cancel(task); tasks.delete(task.id); lease.close(); throw error; }
        },
        async poll(id) { const task = own(id); if (task.status === 'cancelled') return { id, status: 'cancelled', code: 'PLUGIN_INTEGRATION_CANCELLED' };
          assert(task); const { task: result } = await transport(task.pluginId, 'poll', { token: task.token, id: task.serverId }, task.lease.signal);
          assert(task); task.status = result.status; task.code = result.code;
          if (['completed', 'failed'].includes(task.status)) task.lease.close(); notify(); return { ...result, id }; },
        cancel(id) { cancel(own(id)); return null; },
      });
    },
  });
}