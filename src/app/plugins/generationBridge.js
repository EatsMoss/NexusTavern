import { accessPluginPackageGeneration } from '../../core/api/pluginsApi.js';
import { validatePluginGenerationRequest, PluginGenerationError } from '../../core/plugins/generationContracts.js';

/** Trusted consent bridge; the sandbox never receives approval authority or runtime tokens. */
export function createPluginGenerationBridge({ tokens, chatContext, history, transport = accessPluginPackageGeneration }) {
  const tasks = new Map(); const listeners = new Set(); let revision = 0;
  const notify = () => { revision += 1; for (const fn of listeners) { try { fn(); } catch { /* Observer isolation. */ } } };
  const abort = (task) => {
    if (!task.active) return;
    task.active = false; task.cancelled = true; task.lease.cancel();
    if (task.serverId) void transport(task.pluginId, 'cancel', { token: task.token, id: task.serverId }).catch(() => {});
    notify();
  };
  const selection = () => JSON.stringify(chatContext.getSelection());
  const assert = (task) => {
    task.lease.assertCurrent();
    if (selection() !== task.selection || tokens.get(task.pluginId) !== task.token) throw new PluginGenerationError('PLUGIN_GENERATION_CANCELLED');
    if (task.invocationId) task.actions.assertInvocation(task.invocationId);
  };
  return Object.freeze({ subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }, getRevision: () => revision,
    list: () => [...tasks.values()].filter((t) => t.active).map((t) => ({ id: t.id, pluginId: t.pluginId, status: t.status,
      instruction: t.request.instruction, messages: t.request.messages, targets: t.targets, selected: t.selected, automatic: t.automatic })),
    invalidate() { for (const task of tasks.values()) if (task.active) { try { assert(task); } catch { abort(task); } } },
    cancel(id) { const task = tasks.get(id); if (task) abort(task); },
    async approve(id, target, allowAutomatic) {
      const task = tasks.get(id); if (!task?.active || task.status !== 'awaiting-consent') return;
      assert(task);
      try {
        if (task.contextRevision) {
          const current = await task.history.context({ ...task.contextSelection, revision: task.contextRevision });
          if (current.revision !== task.contextRevision || current.contextRevision !== task.contextFingerprint) throw new PluginGenerationError('PLUGIN_GENERATION_CANCELLED');
        }
        await transport(task.pluginId, 'approve', { token: task.token, id: task.serverId, target, allowAutomatic }, task.lease.signal);
        assert(task); task.selected = task.targets.find((t) => t.connectionId === target.connectionId && t.modelId === target.modelId);
        task.status = 'running'; notify(); }
      catch (error) { abort(task); throw error; }
    },
    bind(lifecycle, access) {
      const own = (id) => { const task = tasks.get(id);
        if (!task || task.pluginId !== lifecycle.pluginId || task.instanceId !== lifecycle.instanceId) throw new PluginGenerationError('PLUGIN_GENERATION_DENIED');
        return task; };
      lifecycle.onDispose(() => { for (const [key, task] of tasks) if (task.instanceId === lifecycle.instanceId) { abort(task); tasks.delete(key); } });
      return Object.freeze({
        async listTargets() {
          const lease = access.createCapabilityLease('generation.request');
          try {
            lease.assertCurrent();
            const token = tokens.get(lifecycle.pluginId);
            const work = transport(lifecycle.pluginId, 'targets', { token }, lease.signal);
            lease.track?.(work);
            const result = await work;
            lease.assertCurrent();
            if (token !== tokens.get(lifecycle.pluginId)) throw new PluginGenerationError('PLUGIN_GENERATION_CANCELLED');
            return result.targets;
          } finally { lease.close(); }
        },
        async start(raw, invocationId = null, actions = null, automatic = false) {
          let request = validatePluginGenerationRequest(raw);
          let contextRevision; let contextFingerprint; const contextSelection = request.context;
          const selectedHistory = history?.bind(lifecycle, access);
          if (request.context) {
            if (!history) throw new PluginGenerationError('PLUGIN_GENERATION_INVALID');
            const selected = await selectedHistory.context(request.context);
            contextRevision = selected.revision;
            contextFingerprint = selected.contextRevision;
            const plain = { ...request }; delete plain.context;
            request = validatePluginGenerationRequest({ ...plain, messages: [...selected.messages, ...plain.messages] });
          }
          const duplicate = [...tasks.values()].find((t) => t.instanceId === lifecycle.instanceId && t.request.requestId === request.requestId);
          if (duplicate) {
            if (JSON.stringify(duplicate.request) !== JSON.stringify(request)) throw new PluginGenerationError('PLUGIN_GENERATION_INVALID');
            return duplicate.id;
          }
          if ([...tasks.values()].filter((t) => t.instanceId === lifecycle.instanceId).length >= 64) throw new PluginGenerationError('PLUGIN_GENERATION_LIMIT');
          const lease = access.createCapabilityLease('generation.request');
          try { if (automatic) { const automaticLease = access.createCapabilityLease('generation.automatic'); automaticLease.close(); } }
          catch (error) { lease.close(); throw error; }
          let invocationSignal;
          try { if (invocationId) invocationSignal = actions.assertInvocation(invocationId); }
          catch (error) { lease.close(); throw error; }
          const token = tokens.get(lifecycle.pluginId);
          const task = { id: globalThis.crypto.randomUUID(), pluginId: lifecycle.pluginId, instanceId: lifecycle.instanceId,
            request, contextRevision, contextFingerprint, contextSelection, history: selectedHistory, invocationId, actions, token, lease, automatic, selection: selection(), active: true, status: 'reviewing' };
          tasks.set(task.id, task); lease.signal.addEventListener('abort', () => abort(task), { once: true }); notify();
          invocationSignal?.addEventListener('abort', () => abort(task), { once: true });
          try {
            assert(task);
            if (contextRevision) {
              const current = await selectedHistory.context({ ...contextSelection, revision: contextRevision });
              if (current.contextRevision !== contextFingerprint) throw new PluginGenerationError('PLUGIN_GENERATION_CANCELLED');
            }
            const review = await transport(task.pluginId, 'review', { token, request, automatic }, lease.signal);
            task.serverId = review.task.id;
            try { assert(task); } catch (error) {
              void transport(task.pluginId, 'cancel', { token, id: task.serverId }).catch(() => {}); throw error;
            }
            task.targets = review.targets; task.selected = review.selected; task.status = review.task.status; notify(); return task.id;
          } catch (error) { abort(task); lease.close(); throw error; }
        },
        async poll(id, offset) {
          const task = own(id);
          if (task.cancelled) return { id, status: 'cancelled', code: 'PLUGIN_GENERATION_CANCELLED', chunks: [], nextOffset: offset,
            totalChunks: offset, finishReason: null, tokenUsage: null };
          assert(task);
          const result = await transport(task.pluginId, 'poll', { token: task.token, id: task.serverId, offset }, task.lease.signal);
          assert(task); task.status = result.task.status;
          if (task.status === 'completed' && task.contextRevision) {
            const current = await task.history.context({ ...task.contextSelection, revision: task.contextRevision });
            if (current.contextRevision !== task.contextFingerprint) { abort(task); throw new PluginGenerationError('PLUGIN_GENERATION_CANCELLED'); }
          }
          if (!['awaiting-consent', 'running'].includes(task.status) && result.task.nextOffset >= result.task.totalChunks) { task.active = false; task.lease.close(); }
          notify(); return { ...result.task, id };
        },
        cancel(id) { abort(own(id)); return null; },
      });
    },
  });
}