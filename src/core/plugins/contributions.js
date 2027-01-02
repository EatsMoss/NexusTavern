import { CONTRIBUTION_CAPABILITIES, TEXT_STAGES, canonicalPromptContribution,
  contributionBytes, contributionError, contributionId, pluginToolName, projectContributionContext } from './contributionContracts.js';
import { createToolRegistry } from '../tools/registry.js';
import { applyExtensionPromptOverride } from '../presets/extensionPromptOverrides.js';
import { validateToolSchema, validateToolArguments } from '../tools/schema.js';

/** Host-only lifecycle registry. Bindings come from the existing access controller, never HTTP. */
export function createPluginContributionHost({ timeoutMs = 250, totalTimeoutMs = 2000,
  maxRegistrations = 64, maxTextBytes = 262144, maxPromptTokens = 4096 } = {}) {
  for (const limit of [timeoutMs, totalTimeoutMs, maxRegistrations, maxTextBytes, maxPromptTokens]) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new TypeError('Invalid contribution limits.');
  }
  const entries = new Map();
  const listeners = new Set();
  let epoch = 0;
  const changed = () => {
    epoch += 1;
    for (const listener of [...listeners]) { try { listener(); } catch { /* Observer isolation. */ } }
  };
  const ordered = (kind) => [...entries.values()].filter((entry) => entry.kind === kind)
    .sort((a, b) => b.priority - a.priority || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const check = (request) => { request.signal?.throwIfAborted(); request.assertCurrent?.(); };
  const run = async (entry, input, request, deadline) => {
    check(request);
    const lease = entry.binding.createCapabilityLease(CONTRIBUTION_CAPABILITIES[entry.stage || entry.kind]);
    const controller = new AbortController();
    let timer;
    const cancel = () => controller.abort(contributionError('PLUGIN_CONTRIBUTION_CANCELLED'));
    const sources = [lease.signal, request.signal].filter(Boolean);
    sources.forEach((signal) => { signal.addEventListener('abort', cancel, { once: true }); if (signal.aborted) cancel(); });
    let interrupt;
    const interrupted = new Promise((_, reject) => {
      interrupt = () => reject(controller.signal.reason);
      controller.signal.addEventListener('abort', interrupt, { once: true });
      timer = setTimeout(() => controller.abort(contributionError('PLUGIN_CONTRIBUTION_TIMEOUT')),
        Math.max(1, Math.min(timeoutMs, deadline - Date.now())));
    });
    try {
      lease.assertCurrent(); controller.signal.throwIfAborted();
      const task = Promise.resolve().then(() => {
        check(request); lease.assertCurrent(); controller.signal.throwIfAborted();
        return entry.handler(structuredClone(input), { signal: controller.signal, ...(request.callId ? { callId: request.callId } : {}),
          ...(request.executionId ? { executionId: request.executionId } : {}), ...(request.target ? { target: request.target } : {}) });
      });
      lease.track(task);
      const output = await Promise.race([task, interrupted]);
      check(request); lease.assertCurrent(); controller.signal.throwIfAborted();
      return output;
    } finally {
      clearTimeout(timer); controller.signal.removeEventListener('abort', interrupt);
      sources.forEach((signal) => signal.removeEventListener('abort', cancel)); lease.close();
    }
  };
  const diagnostic = (entry, status) => ({ pluginId: entry.pluginId, id: entry.id, stage: entry.stage || entry.kind, status });
  const safeDiagnostic = (error) => ['PLUGIN_CONTRIBUTION_INVALID', 'PLUGIN_CONTRIBUTION_TIMEOUT',
    'PLUGIN_CONTRIBUTION_BUDGET', 'PLUGIN_CONTRIBUTION_CANCELLED', 'PLUGIN_PERMISSION_DENIED', 'PLUGIN_PERMISSION_REVOKED']
    .includes(error?.code) ? error.code : 'PLUGIN_CONTRIBUTION_FAILED';
  return Object.freeze({
    get revision() { return epoch; },
    hasTextStage: (stage) => ordered(`text-${stage}`).length > 0,
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('Invalid contribution listener.');
      listeners.add(listener); return () => listeners.delete(listener);
    },
    bind(lifecycle, binding) {
      const register = (kind, options, handler, stage) => {
        if (!options || Object.keys(options).some((key) => !['id', 'priority', 'errorPolicy', 'definition', 'target'].includes(key))
          || typeof handler !== 'function') throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
        const id = contributionId(options.id);
        const priority = options.priority ?? 0;
        const errorPolicy = options.errorPolicy ?? 'skip';
        if (!Number.isSafeInteger(priority) || Math.abs(priority) > 1000 || !['skip', 'fail'].includes(errorPolicy)) {
          throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
        }
        const lease = binding.createCapabilityLease(CONTRIBUTION_CAPABILITIES[stage || kind]);
        const key = `${lifecycle.pluginId}/${kind}/${id}`;
        try {
          lease.assertCurrent();
          if (entries.has(key) || entries.size >= maxRegistrations) throw contributionError('PLUGIN_CONTRIBUTION_LIMIT');
          let definition;
          if (options.target !== undefined && (kind !== 'tool' || !options.target
            || Object.keys(options.target).sort().join(',') !== 'cardId,chatFile'
            || typeof options.target.cardId !== 'string' || typeof options.target.chatFile !== 'string')) throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
          if (kind === 'tool') {
            const raw = options.definition;
            if (!raw || Object.keys(raw).some((key) => !['description', 'parameters'].includes(key))
              || typeof raw.description !== 'string' || !raw.description.trim() || raw.description.length > 2048) {
              throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
            }
            const parameters = validateToolSchema(raw.parameters);
            definition = { name: pluginToolName(lifecycle.pluginId, id), description: raw.description, parameters,
              validateArguments: (args) => validateToolArguments(parameters, args) };
          }
          const entry = { kind, stage, id, key, pluginId: lifecycle.pluginId, binding, handler, priority, errorPolicy, definition,
            ...(options.target ? { target: structuredClone(options.target) } : {}) };
          entries.set(key, entry);
          const close = () => {
            if (entries.get(key) === entry) { entries.delete(key); changed(); }
            lease.signal.removeEventListener('abort', close); lease.close();
          };
          lease.signal.addEventListener('abort', close, { once: true }); lifecycle.onDispose(close);
          changed();
          return close;
        } catch (error) { lease.close(); throw error; }
      };
      return Object.freeze({
        text: Object.freeze({ register(stage, options, handler) {
          if (!TEXT_STAGES.includes(stage)) throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
          return register(`text-${stage}`, options, handler, stage);
        } }),
        prompt: Object.freeze({ register: (options, handler) => register('prompt', options, handler) }),
        tools: Object.freeze({ register: (options, handler) => register('tool', options, handler) }),
      });
    },
    async transformText(stage, text, context = {}, request = {}) {
      if (!TEXT_STAGES.includes(stage) || typeof text !== 'string') {
        throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
      }
      check(request);
      const selected = ordered(`text-${stage}`);
      if (!selected.length) return { text, trace: [] };
      if (contributionBytes(text) > maxTextBytes) throw contributionError('PLUGIN_CONTRIBUTION_BUDGET');
      const trace = []; const deadline = Math.min(Date.now() + totalTimeoutMs, request.deadline ?? Infinity);
      const initialEpoch = epoch;
      for (const entry of selected) {
        check(request);
        try {
          if (Date.now() >= deadline) throw contributionError('PLUGIN_CONTRIBUTION_BUDGET');
          const output = await run(entry, { text, context: projectContributionContext(context) }, request, deadline);
          if (typeof output !== 'string' || contributionBytes(output) > maxTextBytes) throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
          text = output; trace.push(diagnostic(entry, 'applied'));
        } catch (error) {
          check(request); trace.push({ ...diagnostic(entry, 'skipped'), code: safeDiagnostic(error) });
          if (entry.errorPolicy === 'fail') throw contributionError('PLUGIN_CONTRIBUTION_FAILED');
        }
      }
      check(request);
      if (epoch !== initialEpoch) throw contributionError('PLUGIN_CONTRIBUTION_STALE');
      return { text, trace };
    },
    async preparePrompt(context, { estimateTokens, promptOverrides = {}, ...request } = {}) {
      if (typeof estimateTokens !== 'function') throw new TypeError('Supply the canonical token estimator.');
      context = projectContributionContext(context);
      const contributions = []; const trace = []; const conflicts = new Set();
      let tokens = 0; const deadline = Math.min(Date.now() + totalTimeoutMs, request.deadline ?? Infinity);
      const initialEpoch = epoch;
      for (const entry of ordered('prompt')) {
        check(request);
        const override = promptOverrides?.[`plugin:${entry.pluginId}/${entry.id}`] || {};
        try {
          if (Date.now() >= deadline) throw contributionError('PLUGIN_CONTRIBUTION_BUDGET');
          const raw = await run(entry, context, request, deadline);
          if (raw === null) { trace.push(diagnostic(entry, 'empty')); continue; }
          const original = canonicalPromptContribution(raw, entry.pluginId, entry.id, entry.priority, estimateTokens);
          if (override.enabled === false) {
            contributions.push({ ...original, disabled: true });
            trace.push(diagnostic(entry, 'disabled'));
            continue;
          }
          const edited = applyExtensionPromptOverride(raw, override);
          if (edited.position !== 'depth') delete edited.depth;
          const item = canonicalPromptContribution(edited, entry.pluginId, entry.id, entry.priority, estimateTokens);
          if (item.models && !item.models.includes(context.model.modelId) || item.modes && !item.modes.includes(context.mode)) {
            trace.push(diagnostic(entry, 'out-of-scope')); continue;
          }
          if (item.conflictKey && conflicts.has(item.conflictKey)) { trace.push(diagnostic(entry, 'conflict')); continue; }
          if (tokens + item.tokens > Math.min(maxPromptTokens, context.contextTokens)) throw contributionError('PLUGIN_CONTRIBUTION_BUDGET');
          tokens += item.tokens; if (item.conflictKey) conflicts.add(item.conflictKey);
          contributions.push(item); trace.push(diagnostic(entry, 'applied'));
        } catch (error) {
          check(request); trace.push({ ...diagnostic(entry, 'skipped'), code: safeDiagnostic(error) });
          if (entry.errorPolicy === 'fail') throw contributionError('PLUGIN_CONTRIBUTION_FAILED');
        }
      }
      check(request);
      if (epoch !== initialEpoch) throw contributionError('PLUGIN_CONTRIBUTION_STALE');
      return { contributions, trace, tokens };
    },
    createToolRuntime({ enabled = false, signal, assertCurrent, executionId, target, markSideEffect = () => {} } = {}) {
      if (typeof enabled !== 'boolean') throw new TypeError('Invalid tool availability.');
      const selected = enabled ? ordered('tool').filter((entry) => !entry.target
        || target?.cardId === entry.target.cardId && target?.chatFile === entry.target.chatFile) : [];
      const handlers = new Map(selected.map((entry) => [entry.definition.name, async (args, request) => {
        if (entries.get(entry.key) !== entry) throw contributionError('PLUGIN_TOOL_UNAVAILABLE');
        check({ signal, assertCurrent });
        const combinedSignal = signal && request.signal ? AbortSignal.any([signal, request.signal]) : signal || request.signal;
        return run({ ...entry, handler: async (input, options) => {
          check({ signal, assertCurrent }); markSideEffect(); return entry.handler(input, options);
        } }, args, { signal: combinedSignal, assertCurrent, callId: request.callId, executionId, target }, Date.now() + totalTimeoutMs);
      }]));
      const authorize = (name) => {
        check({ signal, assertCurrent });
        const entry = selected.find((item) => item.definition.name === name);
        if (!entry || entries.get(entry.key) !== entry) throw contributionError('PLUGIN_TOOL_UNAVAILABLE');
        const lease = entry.binding.createCapabilityLease('tools.execute');
        try { lease.assertCurrent(); } finally { lease.close(); }
      };
      selected.forEach((entry) => authorize(entry.definition.name));
      return { registry: createToolRegistry(selected.map((entry) => entry.definition)), handlers, authorize };
    },
  });
}
