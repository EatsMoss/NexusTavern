import { randomUUID } from 'node:crypto';
import { validatePluginGenerationRequest, validatePluginStructuredResult, generationFail, PluginGenerationError } from '../../src/core/plugins/generationContracts.js';
import { listPluginGenerationTargets, runPluginGenerationProvider } from './pluginGenerationProvider.js';

/** Independent, bounded tasks. Runtime tokens provide namespace identity; no client-supplied grants. */
export function createPluginGenerationService({ authorizeRuntime, targets = listPluginGenerationTargets,
  run = runPluginGenerationProvider, now = Date.now, timeoutMs = 120_000, claimOperation } = {}) {
  const tasks = new Map(); const budgets = new Map(); const approvals = new Map();
  const authorize = (id, token, automatic = false) => {
    const grants = authorizeRuntime(id, token);
    if (!grants.includes('generation.request') || automatic && !grants.includes('generation.automatic')) generationFail('PLUGIN_GENERATION_DENIED');
  };
  const owned = (id, token, taskId) => {
    authorize(id, token); const task = tasks.get(taskId);
    if (!task || task.pluginId !== id || task.token !== token) generationFail('PLUGIN_GENERATION_DENIED');
    return task;
  };
  const cancel = (task) => { if (!['awaiting-consent', 'running'].includes(task.status)) return;
    task.controller.abort(); task.status = 'cancelled'; task.code = 'PLUGIN_GENERATION_CANCELLED'; clearTimeout(task.timer); clearInterval(task.guard); };
  const sweep = () => { for (const [key, task] of tasks) if (now() - task.created > 300_000 && !task.inFlight) tasks.delete(key); };
  const snapshot = (task, offset = 0) => ({ id: task.id, status: task.status, code: task.code ?? null,
    chunks: task.chunks.slice(offset, offset + 8).map((text, index) => ({ index: offset + index, text })),
    nextOffset: Math.min(offset + 8, task.chunks.length), totalChunks: task.chunks.length,
    finishReason: task.finishReason ?? null, tokenUsage: task.tokenUsage ?? null });
  const dispatch = (task) => {
    authorize(task.pluginId, task.token);
    const budget = budgets.get(task.pluginId) ?? { started: [], tokens: 0, hour: now() };
    if (now() - budget.hour >= 3600_000) { budget.hour = now(); budget.tokens = 0; }
    budget.started = budget.started.filter((time) => now() - time < 60_000);
    const inputBudget = new TextEncoder().encode(task.request.instruction + task.request.messages.map((m) => m.content).join('')).length;
    const reservation = inputBudget + task.request.maxTokens;
    if (budget.started.length >= 6 || budget.tokens + reservation > 32_768
      || [...tasks.values()].filter((t) => t.inFlight).length >= 8
      || [...tasks.values()].filter((t) => t.pluginId === task.pluginId && t.inFlight).length >= 2) generationFail('PLUGIN_GENERATION_LIMIT');
    // Reserve conservatively before network dispatch; cancellation does not refund unknown provider cost.
    budget.tokens += reservation; budget.started.push(now()); budgets.set(task.pluginId, budget);
    task.status = 'running';
    task.inFlight = true;
    const timer = setTimeout(() => { task.timedOut = true; task.controller.abort();
      task.status = 'failed'; task.code = 'PLUGIN_GENERATION_TIMEOUT'; clearInterval(task.guard); }, timeoutMs);
    const guard = setInterval(() => { try { authorize(task.pluginId, task.token); } catch { cancel(task); } }, 100);
    task.timer = timer; task.guard = guard;
    task.work = Promise.resolve().then(async () => {
      authorize(task.pluginId, task.token); task.controller.signal.throwIfAborted();
      if (claimOperation && !(await claimOperation(task.pluginId, task.token, `generation:${task.request.requestId}`)).claimed) generationFail('PLUGIN_GENERATION_DENIED');
      authorize(task.pluginId, task.token); task.controller.signal.throwIfAborted();
      return run(task.request, task.controller.signal, (text) => {
        authorize(task.pluginId, task.token); task.controller.signal.throwIfAborted();
        if (typeof text !== 'string') generationFail('PLUGIN_GENERATION_INTERRUPTED');
        task.bytes += new TextEncoder().encode(text).length;
        if (task.bytes > 12 * 1024 || task.chunks.length >= 4096) generationFail('PLUGIN_GENERATION_LIMIT');
        // Bound individual RPC polling responses as well as the total output.
        for (let start = 0; start < text.length; start += 256) task.chunks.push(text.slice(start, start + 256));
      });
    }).then((result) => {
      authorize(task.pluginId, task.token); task.controller.signal.throwIfAborted();
      validatePluginStructuredResult(task.request, task.chunks.join(''), result.finishReason);
      task.finishReason = result.finishReason; task.tokenUsage = result.tokenUsage; task.status = 'completed';
    }).catch((error) => {
      task.status = task.timedOut ? 'failed' : task.controller.signal.aborted ? 'cancelled' : 'failed';
      task.code = task.timedOut ? 'PLUGIN_GENERATION_TIMEOUT' : task.controller.signal.aborted ? 'PLUGIN_GENERATION_CANCELLED'
        : error instanceof PluginGenerationError ? error.code : 'PLUGIN_GENERATION_INTERRUPTED';
    }).finally(() => { task.inFlight = false; clearTimeout(timer); clearInterval(guard); });
  };
  return Object.freeze({
    review(id, token, raw, automatic = false) {
      authorize(id, token, automatic); sweep(); const request = validatePluginGenerationRequest(raw);
      if (request.context) generationFail('PLUGIN_GENERATION_INVALID');
      // Native schema delivery is not advertised by the existing transport adapter.
      // Fail before consent/network instead of silently downgrading provider guarantees.
      if (request.structured?.mode === 'native') generationFail('PLUGIN_GENERATION_UNSUPPORTED');
      // A deterministic operation ID belongs to the package, not an individual tab.
      // Never disclose another runtime's result or dispatch a second paid request.
      const duplicate = [...tasks.values()].find((t) => t.pluginId === id && t.request.requestId === request.requestId);
      if (duplicate) {
        if (duplicate.token !== token) generationFail('PLUGIN_GENERATION_DENIED');
        if (JSON.stringify(duplicate.original) !== JSON.stringify(request)) generationFail('PLUGIN_GENERATION_INVALID');
        return { task: snapshot(duplicate), targets: duplicate.targets };
      }
      if (tasks.size >= 128) generationFail('PLUGIN_GENERATION_LIMIT');
      const choices = targets(); if (!choices.length) generationFail('PLUGIN_GENERATION_NO_CONNECTION');
      const selected = choices.find((t) => (!request.connectionId || t.connectionId === request.connectionId)
        && (!request.modelId || t.modelId === request.modelId) && (request.connectionId || request.modelId || t.current));
      if (!selected) generationFail('PLUGIN_GENERATION_NO_CONNECTION');
      const task = { id: randomUUID(), pluginId: id, token, original: request, request: { ...request,
        connectionId: selected.connectionId, modelId: selected.modelId }, targets: choices, status: 'awaiting-consent',
        controller: new AbortController(), chunks: [], bytes: 0, created: now() };
      if (automatic) {
        const approval = approvals.get(`${id}:${token}`);
        if (!approval || approval.connectionId !== selected.connectionId || approval.modelId !== selected.modelId) generationFail('PLUGIN_GENERATION_DENIED');
      }
      tasks.set(task.id, task);
      if (automatic) dispatch(task);
      return { task: snapshot(task), targets: choices, selected };
    },
    approve(id, token, taskId, target, allowAutomatic = false) {
      const task = owned(id, token, taskId);
      if (task.status !== 'awaiting-consent') return snapshot(task);
      const selected = task.targets.find((t) => t.connectionId === target?.connectionId && t.modelId === target?.modelId);
      if (!selected || !targets().some((t) => t.connectionId === selected.connectionId && t.modelId === selected.modelId)) generationFail('PLUGIN_GENERATION_DENIED');
      if (allowAutomatic) { authorize(id, token, true); approvals.set(`${id}:${token}`, selected); }
      task.request.connectionId = selected.connectionId; task.request.modelId = selected.modelId;
      dispatch(task); return snapshot(task);
    },
    poll(id, token, taskId, offset = 0) {
      if (!Number.isSafeInteger(offset) || offset < 0) generationFail('PLUGIN_GENERATION_INVALID');
      return snapshot(owned(id, token, taskId), offset);
    },
    cancel(id, token, taskId) { const task = owned(id, token, taskId); cancel(task); return snapshot(task); },
    closeRuntime(id, token) { for (const task of tasks.values()) if (task.pluginId === id && task.token === token) cancel(task);
      approvals.delete(`${id}:${token}`); },
    shutdown() { for (const task of tasks.values()) cancel(task); approvals.clear(); },
  });
}