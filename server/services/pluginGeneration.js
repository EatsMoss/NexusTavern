import { randomUUID } from 'node:crypto';
import { validatePluginGenerationRequest, validatePluginStructuredResult, generationFail, PluginGenerationError } from '../../src/core/plugins/generationContracts.js';
import { listPluginGenerationTargets, runPluginGenerationProvider } from './pluginGenerationProvider.js';
import { PLUGIN_GENERATION_OUTPUT_MAX_BYTES, PLUGIN_GENERATION_RETAINED_MAX_BYTES, PLUGIN_GENERATION_MAX_CONCURRENT,
  PLUGIN_GENERATION_MAX_CHUNKS, PLUGIN_GENERATION_CHUNK_CHARACTERS } from '../../src/core/plugins/resourceLimits.js';

/** Independent, bounded tasks. Runtime tokens provide namespace identity; no client-supplied grants. */
export function createPluginGenerationService({ authorizeRuntime, targets = listPluginGenerationTargets,
  run = runPluginGenerationProvider, now = Date.now, timeoutMs = 120_000, claimOperation, packages } = {}) {
  const tasks = new Map(); const approvals = new Map(); let retainedBytes = 0;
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
  const sweep = () => { for (const [key, task] of tasks) if (now() - task.created > 300_000 && !task.inFlight) {
    retainedBytes -= task.retainedBytes; tasks.delete(key);
  } };
  const snapshot = (task, offset = 0) => ({ id: task.id, status: task.status, code: task.code ?? null,
    chunks: task.chunks.slice(offset, offset + 8).map((text, index) => ({ index: offset + index, text })),
    nextOffset: Math.min(offset + 8, task.chunks.length), totalChunks: task.chunks.length,
    finishReason: task.finishReason ?? null, tokenUsage: task.tokenUsage ?? null });
  const dispatch = (task) => {
    const assert = () => {
      authorize(task.pluginId, task.token, task.automatic);
      if (task.automatic && packages) {
        const target = packages.getConsents(task.pluginId).generationTarget;
        if (!target || target.connectionId !== task.request.connectionId || target.modelId !== task.request.modelId) generationFail('PLUGIN_GENERATION_DENIED');
      }
    };
    assert();
    if ([...tasks.values()].filter((t) => t.inFlight).length >= PLUGIN_GENERATION_MAX_CONCURRENT) generationFail('PLUGIN_GENERATION_LIMIT');
    task.status = 'running';
    task.inFlight = true;
    const timer = setTimeout(() => { task.timedOut = true; task.controller.abort();
      task.status = 'failed'; task.code = 'PLUGIN_GENERATION_TIMEOUT'; clearInterval(task.guard); }, timeoutMs);
    const guard = setInterval(() => { try { assert(); } catch { cancel(task); } }, 100);
    task.timer = timer; task.guard = guard;
    task.work = Promise.resolve().then(async () => {
      assert(); task.controller.signal.throwIfAborted();
      if (claimOperation && !(await claimOperation(task.pluginId, task.token, `generation:${task.request.requestId}`)).claimed) generationFail('PLUGIN_GENERATION_DENIED');
      assert(); task.controller.signal.throwIfAborted();
      return run(task.request, task.controller.signal, (text) => {
        assert(); task.controller.signal.throwIfAborted();
        if (typeof text !== 'string') generationFail('PLUGIN_GENERATION_INTERRUPTED');
        const bytes = new TextEncoder().encode(text).length;
        if (task.bytes + bytes > PLUGIN_GENERATION_OUTPUT_MAX_BYTES
          || retainedBytes + bytes > PLUGIN_GENERATION_RETAINED_MAX_BYTES) generationFail('PLUGIN_GENERATION_LIMIT');
        const chunks = [];
        for (let start = 0; start < text.length;) {
          let end = Math.min(start + PLUGIN_GENERATION_CHUNK_CHARACTERS, text.length);
          // Do not split an astral character across polling chunks.
          if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end -= 1;
          chunks.push(text.slice(start, end)); start = end;
        }
        if (task.chunks.length + chunks.length > PLUGIN_GENERATION_MAX_CHUNKS) generationFail('PLUGIN_GENERATION_LIMIT');
        task.bytes += bytes; task.retainedBytes += bytes; retainedBytes += bytes;
        task.chunks.push(...chunks);
      });
    }).then((result) => {
      assert(); task.controller.signal.throwIfAborted();
      validatePluginStructuredResult(task.request, task.chunks.join(''), result.finishReason);
      task.finishReason = result.finishReason; task.tokenUsage = result.tokenUsage; task.status = 'completed';
    }).catch((error) => {
      task.status = task.timedOut ? 'failed' : task.controller.signal.aborted ? 'cancelled' : 'failed';
      task.code = task.timedOut ? 'PLUGIN_GENERATION_TIMEOUT' : task.controller.signal.aborted ? 'PLUGIN_GENERATION_CANCELLED'
        : error instanceof PluginGenerationError ? error.code : 'PLUGIN_GENERATION_INTERRUPTED';
    }).finally(() => { task.inFlight = false; clearTimeout(timer); clearInterval(guard); });
  };
  return Object.freeze({
    listTargets(id, token) {
      authorize(id, token);
      return targets().map((target) => ({ connectionId: target.connectionId,
        connectionName: target.connectionName || target.connectionId, protocol: target.protocol || 'openai',
        modelId: target.modelId, modelName: target.modelName || target.modelId, isCurrent: target.current === true }));
    },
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
      const inputBytes = new TextEncoder().encode(JSON.stringify(request)).length;
      if (retainedBytes + inputBytes > PLUGIN_GENERATION_RETAINED_MAX_BYTES) generationFail('PLUGIN_GENERATION_LIMIT');
      const task = { id: randomUUID(), pluginId: id, token, original: request, request: { ...request,
        connectionId: selected.connectionId, modelId: selected.modelId }, targets: choices, status: 'awaiting-consent',
        controller: new AbortController(), chunks: [], bytes: 0, retainedBytes: inputBytes, created: now(), automatic };
      if (automatic) {
        const approval = packages ? packages.getConsents(id).generationTarget : approvals.get(id);
        if (!approval || approval.connectionId !== selected.connectionId || approval.modelId !== selected.modelId) generationFail('PLUGIN_GENERATION_DENIED');
      }
      tasks.set(task.id, task); retainedBytes += inputBytes;
      if (automatic) try { dispatch(task); } catch (error) {
        tasks.delete(task.id); retainedBytes -= inputBytes; throw error;
      }
      return { task: snapshot(task), targets: choices, selected };
    },
    approve(id, token, taskId, target, allowAutomatic = false, ownerAuthorize = () => true) {
      const task = owned(id, token, taskId);
      if (task.status !== 'awaiting-consent') return snapshot(task);
      const selected = task.targets.find((t) => t.connectionId === target?.connectionId && t.modelId === target?.modelId);
      if (!selected || !targets().some((t) => t.connectionId === selected.connectionId && t.modelId === selected.modelId)) generationFail('PLUGIN_GENERATION_DENIED');
      const send = () => {
        authorize(id, token, allowAutomatic);
        if (task.status !== 'awaiting-consent') generationFail('PLUGIN_GENERATION_DENIED');
        if (!targets().some((t) => t.connectionId === selected.connectionId && t.modelId === selected.modelId)) generationFail('PLUGIN_GENERATION_DENIED');
        task.request.connectionId = selected.connectionId; task.request.modelId = selected.modelId;
        dispatch(task); return snapshot(task);
      };
      if (allowAutomatic) {
        authorize(id, token, true);
        if (packages) return packages.updateConsents(id, { generationTarget: { connectionId: selected.connectionId, modelId: selected.modelId } },
          () => { authorize(id, token, true); return ownerAuthorize() && task.status === 'awaiting-consent'; }).then(send);
        approvals.set(id, selected);
      }
      return send();
    },
    poll(id, token, taskId, offset = 0) {
      if (!Number.isSafeInteger(offset) || offset < 0) generationFail('PLUGIN_GENERATION_INVALID');
      return snapshot(owned(id, token, taskId), offset);
    },
    cancel(id, token, taskId) { const task = owned(id, token, taskId); cancel(task); return snapshot(task); },
    closeRuntime(id, token) { for (const task of tasks.values()) if (task.pluginId === id && task.token === token) cancel(task); },
    shutdown() { for (const task of tasks.values()) cancel(task); approvals.clear(); },
  });
}