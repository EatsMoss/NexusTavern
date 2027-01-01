import { assertToolProtocol, buildToolContinuation } from '../../src/core/tools/protocols.js';
import { applyApplicationToolPolicy } from '../../src/core/tools/settings.js';

function abortError() {
  return new DOMException('Tool generation cancelled', 'AbortError');
}

function checkAbort(signal) {
  if (signal?.aborted) throw abortError();
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sumToolTurnUsage(turns) {
  const usages = turns.map((turn) => turn?.tokenUsage).filter(Boolean);
  if (!usages.length) return null;
  const result = {};
  for (const key of ['promptTokens', 'cachedTokens', 'cacheWriteTokens', 'completionTokens', 'breakpointsInjected']) {
    result[key] = usages.reduce((sum, usage) => sum + Math.max(0, Number(usage[key]) || 0), 0);
  }
  result.reportedByProvider = usages.some((usage) => usage.reportedByProvider);
  const tier = usages.at(-1).serviceTier;
  if (tier) result.serviceTier = tier;
  return result;
}

async function executeHandler(handler, call, signal, timeoutMs, maxResultBytes) {
  const controller = new AbortController();
  let timer;
  let onAbort;
  const interruption = new Promise((_, reject) => {
    onAbort = () => { controller.abort(); reject(abortError()); };
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('Tool execution timed out'));
    }, timeoutMs);
  });
  try {
    checkAbort(signal);
    const output = await Promise.race([
      Promise.resolve().then(() => {
        checkAbort(signal);
        return handler(structuredClone(call.arguments), { signal: controller.signal, callId: call.id });
      }), interruption,
    ]);
    checkAbort(signal);
    if (!output || typeof output !== 'object' || Array.isArray(output)) throw new Error('Invalid tool result');
    const json = JSON.stringify(output);
    if (Buffer.byteLength(json) > maxResultBytes) throw new Error('Tool result exceeds limit');
    return { id: call.id, output: JSON.parse(json) };
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError') throw abortError();
    return { id: call.id, output: { status: 'failed', code: controller.signal.aborted ? 'tool_timeout' : 'tool_failed' }, isError: true };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

// Create once per generation; never share this execution ledger across chats.
export function createToolExecution({ registry, handlers = new Map(), maxCalls = 8,
  maxRounds = 4, timeoutMs = 120000, maxResultBytes = 65536, authorize = () => {}, getDefinitions = () => registry.list() } = {}) {
  for (const limit of [maxCalls, maxRounds, timeoutMs, maxResultBytes]) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid tool execution limits');
  }
  const definitions = registry.list();
  const availableHandlers = new Map(handlers);
  const ledger = new Map();
  let running = false;
  let settled = false;

  return {
    async run({ protocol, payload, requestTurn, enabled = false, signal, stopAfterTools = () => false }) {
      assertToolProtocol(protocol);
      if (running || settled) throw new Error('Tool generation already started');
      if (typeof requestTurn !== 'function') throw new Error('Missing tool turn transport');
      running = true;
      try {
        let current = structuredClone(payload);
        applyApplicationToolPolicy(current, protocol, definitions, enabled);
        const key = protocol === 'gemini' ? 'contents' : 'messages';
        if (!Array.isArray(current[key])) throw new Error('Missing provider conversation');
        const transcript = [];
        let rounds = 0;
        while (true) {
          checkAbort(signal);
          const activeDefinitions = getDefinitions();
          applyApplicationToolPolicy(current, protocol, activeDefinitions, enabled);
          if (enabled) for (const { name } of activeDefinitions) { checkAbort(signal); await authorize(name); }
          checkAbort(signal);
          const turn = await requestTurn({ protocol, payload: structuredClone(current), signal });
          checkAbort(signal);
          if (!Array.isArray(turn?.calls)) throw new Error('Invalid tool turn');
          if (!turn.calls.length) return { turn, transcript, executedCalls: ledger.size };
          if (!enabled) throw new Error('Tool execution is disabled');
          if (rounds >= maxRounds) throw new Error('Tool round limit exceeded');
          if (turn.calls.length > maxCalls) throw new Error('Tool call limit exceeded');
          const seen = new Set();
          const validated = turn.calls.map((raw) => {
            // Gemini omits IDs on some routes; generated IDs are unique to this turn.
            const call = registry.validateCall(protocol === 'gemini' && !raw.wireId
              ? { ...raw, id: `round-${rounds}-${raw.id}` } : raw);
            if (seen.has(call.id)) throw new Error('Duplicate tool call ID');
            seen.add(call.id);
            if (typeof availableHandlers.get(call.name) !== 'function') throw new Error('Tool handler is unavailable');
            const fingerprint = stableJson({ name: call.name, arguments: call.arguments });
            if (ledger.has(call.id) && ledger.get(call.id).fingerprint !== fingerprint) {
              throw new Error('Conflicting replayed tool call');
            }
            return { ...call, ...(raw.wireId ? { wireId: raw.wireId } : {}), fingerprint };
          });
          const newCalls = validated.filter((call) => !ledger.has(call.id)).length;
          if (ledger.size + newCalls > maxCalls) throw new Error('Tool call limit exceeded');
          for (const call of validated) { checkAbort(signal); await authorize(call.name); }
          const results = [];
          for (const call of validated) {
            checkAbort(signal);
            await authorize(call.name); checkAbort(signal);
            if (!ledger.has(call.id)) {
              const result = await executeHandler(availableHandlers.get(call.name), call, signal, timeoutMs, maxResultBytes);
              ledger.set(call.id, { fingerprint: call.fingerprint, result });
            }
            results.push(structuredClone(ledger.get(call.id).result));
          }
          const normalizedTurn = { ...turn, calls: validated.map(({ fingerprint: _fingerprint, ...call }) => call) };
          const messages = buildToolContinuation(protocol, normalizedTurn, results);
          current[key].push(...messages);
          transcript.push({ turn: structuredClone(normalizedTurn), results });
          if (stopAfterTools(results)) return { turn: { text: '', calls: [] }, transcript, executedCalls: ledger.size };
          rounds += 1;
        }
      } finally {
        running = false;
        settled = true;
      }
    },
  };
}
