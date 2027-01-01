import crypto from 'node:crypto';
import { loreIndexStore } from './loreIndexStore.js';
import { loreEmbeddingsTransport, resolveLoreEmbeddingTarget, loreEmbeddingTargetScope } from './loreEmbeddings.js';
import { hashLoreEmbeddingChunk } from './loreVectorStore.js';
import { prepareLoreRetrievalContext } from './worldInfoScanner.js';
import { loreRouter } from './loreRouter.js';
import { retrieveLoreEntries } from '../../src/core/lore/retriever.js';
import { buildLoreActivationIndex } from '../../src/core/lore/activation.js';
import { rankChunksByEmbedding, packEmbeddingBatches } from '../../src/core/lore/embeddings.js';
import { recordConsoleLog } from './consoleLogger.js';
import { normalizeLoreEmbeddingBatchSettings } from '../../src/core/lore/retrievalSettings.js';

const idle = () => ({ state: 'idle', indexedChunks: 0, totalChunks: 0, indexedBatches: 0, totalBatches: 0, lastError: '' });
const digest = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function createLoreEmbeddingRetrieval({ store = loreIndexStore, transport = loreEmbeddingsTransport,
  resolveTarget = resolveLoreEmbeddingTarget, router = loreRouter, queryTimeoutMs = 6000,
  retryMs = 30000, warn = (summary) => recordConsoleLog({ category: 'error', level: 'warn',
    scope: 'LoreRetrieval', title: 'Lore Embeddings fallback to BM25/Router', summary }) } = {}) {
  const books = new Map();
  const queries = new Map();
  const jobs = new Set();
  const activeBooks = new Map();
  let connectionError = '';
  let queryError = '';
  function stop(row) { row.controller.abort(); }
  function current(row) {
    row.controller.signal.throwIfAborted();
    if (books.get(row.name) !== row || !store.isEmbeddingPlanCurrent(row.token)) {
      throw new DOMException('Lore embedding index stale', 'AbortError');
    }
    const latest = resolveTarget(row.settings);
    if (loreEmbeddingTargetScope(latest) !== row.scope) throw new DOMException('Lore embedding target stale', 'AbortError');
  }
  function begin(name, chunks, settings, target, scope) {
    const signature = digest([scope, settings.dimensions, normalizeLoreEmbeddingBatchSettings(settings),
      chunks.map((chunk) => [hashLoreEmbeddingChunk(chunk), chunk.id, chunk.entryUid])]);
    const existing = books.get(name);
    if (existing?.signature === signature && existing.status.state !== 'idle'
      && (existing.status.state !== 'degraded' || Date.now() < existing.retryAt)
      && (!existing.token || store.isEmbeddingPlanCurrent(existing.token))) {
      books.delete(name); books.set(name, existing); return existing;
    }
    if (existing) stop(existing);
    const row = { name, signature, settings, target, scope, chunks, token: null, vectors: [], retryAt: 0,
      controller: new AbortController(), status: { ...idle(), state: 'indexing', totalChunks: chunks.length,
        runId: crypto.randomUUID(), startedAt: Date.now() } };
    books.delete(name); books.set(name, row);
    const job = (async () => {
      try {
        const config = { name, chunks, model: target.upstreamModelId, dimensions: settings.dimensions, scope };
        const plan = await store.prepareEmbeddingIndex(config);
        row.token = plan.token; current(row);
        if (plan.stale) throw new DOMException('Lore embedding index stale', 'AbortError');
        row.status.indexedChunks = plan.chunkVectors.length;
        const contentCounts = new Map();
        for (const chunk of chunks) {
          const hash = hashLoreEmbeddingChunk(chunk);
          contentCounts.set(hash, (contentCounts.get(hash) || 0) + 1);
        }
        // Group original chunks by request-sized batch; transport also segments a
        // single oversized chunk. Commit each group before moving to the next.
        const groups = [];
        const assigned = new Set();
        for (const batch of packEmbeddingBatches(plan.missingChunks.map((item) => item.chunk),
          normalizeLoreEmbeddingBatchSettings(settings))) {
          const group = batch.map((item) => item.chunk).filter((chunk) => {
            if (assigned.has(chunk)) return false; assigned.add(chunk); return true;
          });
          if (group.length) groups.push(group);
        }
        row.status.totalBatches = groups.length;
        for (const group of groups) {
          current(row);
          const result = await transport.embedChunks(settings, group, { signal: row.controller.signal, assertCurrent: () => current(row) });
          current(row);
          if (result.scope !== scope) throw new DOMException('Lore embedding target stale', 'AbortError');
          const committed = await store.commitEmbeddingVectors({ token: row.token,
            vectors: result.vectors.map(({ chunk, vector }) => ({ chunkHash: hashLoreEmbeddingChunk(chunk), vector })) });
          current(row);
          if (!committed) throw new DOMException('Lore embedding index stale', 'AbortError');
          row.status.indexedBatches += 1;
          const completed = new Set(result.vectors.map(({ chunk }) => hashLoreEmbeddingChunk(chunk)));
          for (const hash of completed) row.status.indexedChunks += contentCounts.get(hash) || 0;
        }
        const ready = await store.prepareEmbeddingIndex(config); current(row);
        if (ready.stale || ready.missingChunks.length) throw new Error('Lore embedding index incomplete');
        row.token = ready.token; row.vectors = ready.chunkVectors;
        row.status = { ...row.status, state: 'ready', indexedChunks: chunks.length, totalChunks: chunks.length, lastError: '' };
      } catch (error) {
        if (books.get(name) !== row) return;
        row.vectors = [];
        row.status.state = error.name === 'AbortError' ? 'idle' : 'degraded';
        row.retryAt = Math.max(Date.now() + retryMs, error.retryAt || 0);
        row.status.lastError = error.name === 'AbortError' ? '' : error.retryAt
          ? `Embedding provider rate limited; retry after ${new Date(row.retryAt).toISOString()}. Using BM25/Router.`
          : 'Embedding indexing failed; using BM25/Router.';
        if (error.name !== 'AbortError' && error.safeDiagnostic) row.status.lastError += ` ${error.safeDiagnostic}`;
        if (error.name !== 'AbortError') warn(row.status.lastError);
      }
    })();
    jobs.add(job); job.finally(() => jobs.delete(job));
    return row;
  }
  return {
    startBookIndex({ name, chunks, settings }) {
      if (!settings?.enabled) throw new Error('Enable Embeddings in Scan & Budget Rules first.');
      const target = resolveTarget(settings);
      const row = begin(name, chunks, settings, target, loreEmbeddingTargetScope(target));
      row.manual = true;
      return { name, ...row.status, retryAt: row.retryAt || null };
    },
    async inspectBookIndex({ name, chunks, settings }) {
      if (!settings?.enabled) return { name, ...idle(), state: 'disabled', totalChunks: chunks.length };
      let target;
      try { target = resolveTarget(settings); } catch {
        return { name, ...idle(), state: 'degraded', totalChunks: chunks.length,
          lastError: 'Embedding connection unavailable. Configure it in Scan & Budget Rules.' };
      }
      const scope = loreEmbeddingTargetScope(target);
      const progress = await store.inspectEmbeddingIndex({ name, chunks, model: target.upstreamModelId,
        dimensions: settings.dimensions, scope });
      const row = books.get(name);
      const signature = digest([scope, settings.dimensions, normalizeLoreEmbeddingBatchSettings(settings),
        chunks.map((chunk) => [hashLoreEmbeddingChunk(chunk), chunk.id, chunk.entryUid])]);
      const active = row?.signature === signature && row.token && store.isEmbeddingPlanCurrent(row.token);
      const state = progress.indexedChunks === progress.totalChunks ? 'ready'
        : active && ['indexing', 'degraded'].includes(row.status.state) ? row.status.state : 'idle';
      return { name, ...progress, state, lastError: state === 'degraded' ? row.status.lastError : '',
        indexedBatches: active ? row.status.indexedBatches : null, totalBatches: active ? row.status.totalBatches : null,
        retryAt: active && row.retryAt ? row.retryAt : null };
    },
    clear() { for (const row of books.values()) stop(row); books.clear(); queries.clear(); connectionError = ''; queryError = ''; },
    async flush() { await Promise.all([...jobs]); },
    getStatus(name = '') {
      const rows = name ? [...books.values()].filter((row) => row.name === name) : [...books.values()];
      const statuses = rows.map((row) => ({ name: row.name, ...row.status,
        ...(row.token && !store.isEmbeddingPlanCurrent(row.token) ? { state: 'idle', indexedChunks: 0, lastError: '' } : {}) }));
      const state = connectionError || queryError ? 'degraded'
        : ['indexing', 'degraded', 'ready'].find((value) => statuses.some((row) => row.state === value)) || 'idle';
      return { state, indexedChunks: statuses.reduce((sum, row) => sum + row.indexedChunks, 0),
        totalChunks: statuses.reduce((sum, row) => sum + row.totalChunks, 0),
        lastError: connectionError || queryError || statuses.find((row) => row.lastError)?.lastError || '', books: statuses };
    },
    async retrieve(context, options = {}) {
      const names = new Set(context.chunkSets.map((set) => set.name));
      for (const name of names) activeBooks.set(name, (activeBooks.get(name) || 0) + 1);
      // Reclaim only settled books outside all concurrent retrieval requests.
      for (const [name, row] of books) {
        if (!activeBooks.has(name) && row.status.state !== 'indexing') books.delete(name);
      }
      try {
        const check = () => { options.signal?.throwIfAborted(); options.assertCurrent?.(); };
        check();
        const settings = context.retrievalSettings;
        if (!settings.enabled || !settings.embeddings.enabled || settings.embeddingWeight <= 0) {
          for (const [name, row] of books) {
            if (!row.manual && names.has(name) && (activeBooks.get(name) || 0) <= 1) {
              stop(row); books.delete(name);
            }
          }
          connectionError = ''; queryError = '';
          if (!settings.enabled) return null;
        }
        let rows = [];
        if (settings.embeddings.enabled && settings.embeddingWeight > 0 && context.queryText.trim()) {
          try {
            const target = resolveTarget(settings.embeddings); const scope = loreEmbeddingTargetScope(target);
            connectionError = '';
            rows = context.chunkSets.map((set) => begin(set.name, set.chunks, settings.embeddings, target, scope));
          } catch {
            connectionError = 'Embedding connection unavailable; using BM25/Router.';
            warn(connectionError);
          }
        }
        const routed = await router.retrieve(context, options); check();
        const ready = rows.filter((row) => row.status.state === 'ready' && store.isEmbeddingPlanCurrent(row.token));
        if (!ready.length) return routed;
        try {
          const target = ready[0].target; const scope = ready[0].scope;
          const key = digest([scope, settings.embeddings.dimensions, context.queryText]);
          let vector = queries.get(key);
          if (!vector) {
            const controller = new AbortController();
            const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
            let timer; let onAbort;
            const aborted = new Promise((_, reject) => {
              onAbort = () => reject(signal.reason);
              signal.addEventListener('abort', onAbort, { once: true });
              timer = setTimeout(() => controller.abort(new DOMException('Lore query timeout', 'AbortError')), queryTimeoutMs);
            });
            let result;
            try {
              result = await Promise.race([transport.embedQuery(settings.embeddings, context.queryText,
                { ...options, signal, timeoutMs: queryTimeoutMs }), aborted]);
            } finally { clearTimeout(timer); signal.removeEventListener('abort', onAbort); }
            check();
            if (result.scope !== scope || !result.vector) throw new Error('Invalid query embedding');
            vector = result.vector; queries.set(key, vector);
            while (queries.size > 32) queries.delete(queries.keys().next().value);
          } else { queries.delete(key); queries.set(key, vector); }
          if (loreEmbeddingTargetScope(resolveTarget(settings.embeddings)) !== loreEmbeddingTargetScope(target)) {
            throw new Error('Embedding target changed');
          }
          check();
          const baseline = retrieveLoreEntries(context);
          const activationIndex = buildLoreActivationIndex(context.entries, { ...context.activationContext, queryTerms: baseline.terms });
          const embeddingDiagnostics = {};
          const picks = rankChunksByEmbedding(vector, ready.filter((row) => store.isEmbeddingPlanCurrent(row.token))
            .flatMap((row) => row.vectors), { topK: context.topK * 2, activationIndex,
              minScore: settings.embeddings.minScore, diagnostics: embeddingDiagnostics });
          queryError = '';
          return retrieveLoreEntries({ ...context, routerEntries: routed?.routerEntries || [], embeddingPassages: picks, embeddingDiagnostics,
            bm25Weight: settings.bm25Weight, routerWeight: settings.routerWeight, embeddingWeight: settings.embeddingWeight });
        } catch {
          check(); queryError = 'Query embedding failed; using BM25/Router.'; warn(queryError); return routed;
        }
      } finally {
        for (const name of names) {
          const count = activeBooks.get(name) - 1;
          if (count > 0) activeBooks.set(name, count);
          else activeBooks.delete(name);
        }
      }
    },
  };
}

export const loreEmbeddingRetrieval = createLoreEmbeddingRetrieval();

export async function prepareLoreAsyncRetrieval(loreContext, options = {}) {
  try { return await loreEmbeddingRetrieval.retrieve(prepareLoreRetrievalContext(loreContext), options); }
  catch {
    options.signal?.throwIfAborted(); options.assertCurrent?.();
    recordConsoleLog({ category: 'error', level: 'warn', scope: 'LoreRetrieval',
      title: 'Lore preparation fallback to BM25', summary: 'Async lore preparation failed.' });
    return null;
  }
}
