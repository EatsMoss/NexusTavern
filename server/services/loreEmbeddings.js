import { executeWithConnectionKeyFailover, readApiHubStore, buildConnectionModelsList,
  resolveGenerationTargetFromConnection } from './apiHubStore.js';
import { normalizeVector, packEmbeddingBatches } from '../../src/core/lore/embeddings.js';
import { createLoreEmbeddingRequestQueue } from './loreEmbeddingRequestQueue.js';
import { estimateLoreTokens } from '../../src/core/worlds/worldInfoModel.js';
import { recordConsoleLog } from './consoleLogger.js';
import { normalizeLoreEmbeddingBatchSettings } from '../../src/core/lore/retrievalSettings.js';

// Inspect a bounded body only in memory. Never expose provider prose: it may
// echo credentials or lore. Diagnostics use a fixed vocabulary instead.
async function providerFailureReason(response) {
  const reader = response.body?.getReader();
  if (!reader) return 'unspecified';
  const decoder = new TextDecoder();
  let text = ''; let bytes = 0;
  try {
    while (bytes < 8192) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value.subarray(0, 8192 - bytes), { stream: true });
      bytes += value.length;
    }
    let json;
    try { json = JSON.parse(text); } catch { return 'unspecified'; }
    const message = typeof json?.error?.message === 'string' ? json.error.message
      : typeof json?.message === 'string' ? json.message : '';
    if (/requests? per minute|\brpm\b/i.test(message)) return 'request-rate-limit';
    if (/tokens? per minute|\btpm\b/i.test(message)) return 'token-rate-limit';
    if (/quota|billing|credits|balance/i.test(message)) return 'quota-or-billing';
    if (/model.*(?:not found|unavailable|not supported)|unsupported model/i.test(message)) return 'model-unavailable';
    if (/rate.limit|too many requests|resource.exhausted/i.test(message)) return 'rate-limit';
    if (/permission|access denied|unauthorized/i.test(message)) return 'access-denied';
    return 'unspecified';
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

export const LORE_EMBEDDING_TIMEOUT_MS = 30000;

/** A dedicated embedding connection must never silently use the active chat model. */
export function resolveLoreEmbeddingTarget(settings) {
  const connectionId = String(settings?.connectionId || '').trim();
  const modelId = String(settings?.modelId || '').trim();
  const connection = readApiHubStore().connections.find((conn) => conn.id === connectionId);
  if (!connectionId || !modelId || !connection) {
    throw new Error('Lore Embeddings model connection unavailable');
  }
  // Dedicated embeddings must not inherit the mutable active chat route. Preserve
  // catalog/explicit model routes; otherwise API Hub infers from the model family.
  const target = resolveGenerationTargetFromConnection({ ...connection, activeRouteId: '' },
    buildConnectionModelsList(connection), modelId);
  if (!['openai', 'gemini'].includes(target.protocol)) throw new Error('Unsupported lore embedding protocol');
  return target;
}

export function resolveLoreEmbeddingUrl(target, batch = false) {
  const url = new URL(target.endpointUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid embedding endpoint');
  url.search = ''; url.hash = '';
  if (target.protocol === 'gemini') {
    if (!/:(?:streamGenerateContent|generateContent|embedContent|batchEmbedContents)$/.test(url.pathname)) {
      throw new Error('Invalid Gemini embedding endpoint');
    }
    url.pathname = url.pathname.replace(/:(?:streamGenerateContent|generateContent|embedContent|batchEmbedContents)$/, batch ? ':batchEmbedContents' : ':embedContent');
  } else if (target.protocol === 'openai') {
    if (!/\/(?:chat\/completions|embeddings)\/?$/.test(url.pathname)) throw new Error('Invalid OpenAI embedding endpoint');
    url.pathname = url.pathname.replace(/\/(?:chat\/completions|embeddings)\/?$/, '/embeddings');
  } else throw new Error('Unsupported lore embedding protocol');
  return url.toString();
}

/** Identity contains no API keys, query credentials or user lore content. */
export function loreEmbeddingTargetScope(target) {
  return JSON.stringify([target.connectionId, target.protocol, resolveLoreEmbeddingUrl(target), target.upstreamModelId]);
}

function decodeVector(value, dimensions) {
  if (!Array.isArray(value) || value.length !== dimensions || value.some((item) => typeof item !== 'number'
    || !Number.isFinite(item)) || !value.some((item) => item !== 0)) throw new Error('Invalid embedding response vector');
  return normalizeVector(value);
}

async function mapConcurrent(items, limit, operation) {
  const results = new Array(items.length);
  let next = 0;
  let failure = null;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!failure && next < items.length) {
      const index = next; next += 1;
      try { results[index] = await operation(items[index]); } catch (error) { failure ||= error; }
    }
  }));
  if (failure) throw failure;
  return results;
}

export function createLoreEmbeddingsTransport({ resolveTarget = resolveLoreEmbeddingTarget,
  execute = executeWithConnectionKeyFailover, fetchImpl = (...args) => fetch(...args),
  timeoutMs = LORE_EMBEDDING_TIMEOUT_MS, requestQueue = createLoreEmbeddingRequestQueue(),
  diagnose = (details) => recordConsoleLog({ category: 'system', level: 'warn', scope: 'LoreEmbeddings',
    title: 'Embedding HTTP diagnostic', summary: JSON.stringify(details) }) } = {}) {
  // Free-tier batch support is remembered per endpoint/model, not per book or key.
  const singleOnly = new Set();
  async function requestBatch(target, inputs, dimensions, taskType, options) {
    const check = () => { options.signal?.throwIfAborted(); options.assertCurrent?.(); };
    check();
    const controller = new AbortController();
    const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
    let timedOut = false;
    let onAbort;
    let timer;
    const aborted = new Promise((_, reject) => {
      onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => {
        timedOut = true;
        // API Hub must not classify cancellation as a failed/dead key.
        controller.abort(new DOMException('Lore Embeddings request timeout', 'AbortError'));
      }, (options.timeoutMs || timeoutMs) + Math.max(0, Math.min(60000, options.requestIntervalMs || 0)) * (inputs.length + 1));
    });
    const run = Promise.resolve().then(() => execute(target.connectionId, async ({ apiKey, keyEntry, attemptIndex }) => {
      signal.throwIfAborted(); check();
      const post = async (batch, body) => {
        signal.throwIfAborted(); check();
        const headers = { 'Content-Type': 'application/json' };
        if (apiKey) {
          if (target.protocol === 'gemini') {
            headers['x-goog-api-key'] = apiKey;
            // Match chat transport: proxies authenticate the client with a Bearer
            // token even when their upstream uses Gemini's native key header.
            if (target.connectionType !== 'official_api') headers.Authorization = `Bearer ${apiKey}`;
          } else headers.Authorization = `Bearer ${apiKey}`;
        }
        let timing;
        const url = resolveLoreEmbeddingUrl(target, batch);
        const payload = JSON.stringify(body);
        const { response: res, retryAt } = await requestQueue.run(target, signal, check, (admission) => {
          timing = admission;
          return fetchImpl(url, { method: 'POST', headers, body: payload, signal });
        }, options.requestIntervalMs, options.requestsPerMinute);
        if (!res.ok) {
          let reason = 'unspecified';
          try { reason = await providerFailureReason(res); } catch { signal.throwIfAborted(); }
          signal.throwIfAborted(); check();
          // IDs and endpoint query credentials are not needed in the public log.
          const connection = readApiHubStore().connections.find((row) => row.id === target.connectionId);
          const keySlot = connection?.keys?.findIndex((row) => row.id === keyEntry?.id);
          const endpoint = new URL(url);
          const texts = target.protocol === 'openai' ? body.input
            : batch ? body.requests.map((row) => row.content.parts[0].text) : [body.content.parts[0].text];
          const details = { endpoint: `${endpoint.origin}${endpoint.pathname}`, model: target.upstreamModelId,
            keySlot: keySlot >= 0 ? keySlot + 1 : null, attempt: Number.isInteger(attemptIndex) ? attemptIndex + 1 : null,
            batch, taskType, dimensions, inputs: texts.length,
            estimatedTokens: texts.reduce((sum, text) => sum + estimateLoreTokens(text), 0),
            payloadBytes: Buffer.byteLength(payload), intervalMs: timing?.intervalMs ?? null,
            elapsedMs: timing ? Date.now() - timing.startedAt : null, httpStatus: res.status,
            providerReason: reason, retryAt: retryAt ? new Date(retryAt).toISOString() : null };
          diagnose(details);
          const error = new Error(`Lore Embeddings HTTP ${res.status}`);
          error.httpStatus = res.status;
          error.safeDiagnostic = `HTTP ${res.status}; provider reason: ${reason}; ${texts.length} input(s), ${details.estimatedTokens} estimated tokens.`;
          if (retryAt) error.retryAt = retryAt;
          throw error;
        }
        const json = await res.json(); signal.throwIfAborted(); check();
        return json;
      };
      if (target.protocol === 'openai') {
        const json = await post(false, { model: target.upstreamModelId, input: inputs, dimensions });
        if (!Array.isArray(json?.data) || json.data.length !== inputs.length) throw new Error('Invalid embedding response count');
        const ordered = new Array(inputs.length);
        for (const row of json.data) {
          if (!Number.isInteger(row?.index) || row.index < 0 || row.index >= inputs.length || ordered[row.index]) {
            throw new Error('Invalid embedding response index');
          }
          ordered[row.index] = decodeVector(row.embedding, dimensions);
        }
        return ordered;
      }
      const scope = loreEmbeddingTargetScope(target);
      const bodies = inputs.map((text) => ({ model: `models/${target.upstreamModelId.replace(/^models\//, '')}`,
        content: { parts: [{ text }] }, taskType, outputDimensionality: dimensions }));
      if (inputs.length > 1 && (options.singleRequest || !singleOnly.has(scope))) {
        try {
          const json = await post(true, { requests: bodies });
          if (!Array.isArray(json?.embeddings) || json.embeddings.length !== inputs.length) throw new Error('Invalid embedding response count');
          return json.embeddings.map((row) => decodeVector(row?.values, dimensions));
        } catch (error) {
          signal.throwIfAborted(); check();
          if (options.singleRequest || ![400, 403, 404].includes(error.httpStatus)) throw error;
          singleOnly.add(scope);
          if (singleOnly.size > 32) singleOnly.delete(singleOnly.values().next().value);
        }
      }
      return mapConcurrent(bodies, 4, async (body) => {
        const json = await post(false, body);
        return decodeVector(json?.embedding?.values, dimensions);
      });
    }));
    try { return await Promise.race([run, aborted]); }
    catch (error) {
      check();
      if (timedOut) throw new DOMException('Lore Embeddings request timeout', 'TimeoutError');
      throw error;
    } finally { clearTimeout(timer); signal.removeEventListener('abort', onAbort); }
  }
  return {
    clear() { singleOnly.clear(); },
    async embedChunks(settings, chunks, options = {}) {
      options.signal?.throwIfAborted(); options.assertCurrent?.();
      if (!settings?.enabled) return null;
      if (!Number.isSafeInteger(settings.dimensions) || settings.dimensions < 1) throw new Error('Invalid embedding dimensions');
      const batches = packEmbeddingBatches(chunks, options.singleRequest
        ? { maxTokensPerBatch: Number.MAX_SAFE_INTEGER, maxItemsPerBatch: Number.MAX_SAFE_INTEGER }
        : normalizeLoreEmbeddingBatchSettings(settings));
      if (!batches.length) return { target: null, scope: '', vectors: [] };
      const target = resolveTarget(settings);
      const scope = loreEmbeddingTargetScope(target);
      const aggregate = new Map();
      const rpm = settings.rateLimitMode === 'rpm'
        ? Math.max(1, Math.min(600, Math.trunc(Number(settings.requestsPerMinute)) || 30)) : undefined;
      const requestIntervalMs = rpm ? Math.ceil(60000 / rpm) : settings.requestIntervalMs;
      for (const batch of batches) {
        const vectors = await requestBatch(target, batch.map((item) => item.input), settings.dimensions,
          options.taskType || 'RETRIEVAL_DOCUMENT', { ...options, requestIntervalMs, requestsPerMinute: rpm });
        batch.forEach((item, index) => {
          let row = aggregate.get(item.chunk);
          if (!row) { row = { chunk: item.chunk, sum: new Float64Array(settings.dimensions) }; aggregate.set(item.chunk, row); }
          const weight = Math.max(1, item.tokens);
          vectors[index].forEach((value, dimension) => { row.sum[dimension] += value * weight; });
        });
      }
      options.signal?.throwIfAborted(); options.assertCurrent?.();
      return { target, scope, vectors: [...aggregate.values()].map(({ chunk, sum }) => {
        const vector = normalizeVector(sum);
        if (!vector.some((value) => value !== 0)) throw new Error('Invalid aggregated embedding vector');
        return { chunk, vector };
      }) };
    },
    async embedQuery(settings, queryText, options = {}) {
      const result = await this.embedChunks(settings, [{ id: 'query', title: '', text: String(queryText || '') }],
        { ...options, taskType: 'RETRIEVAL_QUERY' });
      return result ? { ...result, vector: result.vectors[0]?.vector || null } : null;
    },
  };
}

export const loreEmbeddingsTransport = createLoreEmbeddingsTransport();