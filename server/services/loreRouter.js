import crypto from 'node:crypto';
import { resolveActiveGenerationTarget, readApiHubStore } from './apiHubStore.js';
import { buildProviderRequestPayload, openUpstreamStreamWithFailover, parseProtocolSseDataPayload } from './llmProviderAdapters.js';
import { resolveModelCapabilities } from './modelCapabilities.js';
import { prepareLoreRetrievalContext } from './worldInfoScanner.js';
import { retrieveLoreEntries } from '../../src/core/lore/retriever.js';
import { buildLoreRouterCatalog, buildLoreRouterMessages, parseLoreRouterResponse } from '../../src/core/lore/llmRouter.js';
import { recordConsoleLog } from './consoleLogger.js';

export const LORE_ROUTER_TIMEOUT_MS = 6000;
export const LORE_ROUTER_CACHE_SIZE = 32;

function resolveRouterTarget(router, mainTarget) {
  if (router.useMainModel) return resolveActiveGenerationTarget(mainTarget || {});
  // The general resolver falls back to the active connection for unknown IDs.
  // A dedicated router must instead fail softly, not silently use a costly model.
  const store = readApiHubStore();
  if (!router.connectionId || !router.modelId || !store.connections.some((item) => item.id === router.connectionId)) {
    throw new Error('Lore Router model connection unavailable');
  }
  return resolveActiveGenerationTarget({ connectionId: router.connectionId, modelId: router.modelId });
}

async function requestRouter(target, messages, signal) {
  const compiled = { messages, samplers: { max_tokens: 256, temperature: 0, stream: false,
    upstream_non_streaming: true, reasoning_effort: 'none', show_thoughts: false }, charName: '' };
  const caps = resolveModelCapabilities({ ...target, modelId: target.upstreamModelId });
  const payload = buildProviderRequestPayload(target, compiled, caps);
  const { res, onExternalAbort } = await openUpstreamStreamWithFailover(target, payload, signal, '', { serverManagedTimeout: true });
  try {
    const json = await res.json();
    let text = '';
    parseProtocolSseDataPayload(target.protocol, json, () => {}, (part) => { text += part; });
    return text;
  } finally { signal.removeEventListener('abort', onExternalAbort); }
}

/** Successful ID picks only; no secrets or user-file mutations in this cache. */
export function createLoreRouter({ resolveTarget = resolveRouterTarget, request = requestRouter,
  warn = (summary) => recordConsoleLog({ category: 'error', level: 'warn', scope: 'LoreRetrieval',
    title: 'Lore Router fallback to BM25', summary }), timeoutMs = LORE_ROUTER_TIMEOUT_MS } = {}) {
  const cache = new Map();
  return {
    get cacheSize() { return cache.size; },
    clear() { cache.clear(); },
    async retrieve(context, { mainTarget, signal, assertCurrent = () => {} } = {}) {
      const check = () => { signal?.throwIfAborted(); assertCurrent(); };
      check();
      const settings = context.retrievalSettings;
      if (!settings.enabled || !settings.router.enabled || settings.routerWeight <= 0) return null;
      try {
        const baseline = retrieveLoreEntries(context);
        const catalog = buildLoreRouterCatalog(context.chunkSets, { entries: context.entries,
          activationContext: { ...context.activationContext, queryTerms: baseline.terms } });
        if (!catalog.items.length || !context.queryText.trim()) return null;
        const target = resolveTarget(settings.router, mainTarget);
        check();
        const key = crypto.createHash('sha256').update(JSON.stringify({
          // Include full entry metadata/content: edits outside the short preview invalidate too.
          books: context.entries, catalog: catalog.items, query: context.queryText, target,
          topK: context.topK, facets: context.facets,
        })).digest('hex');
        let ids = cache.get(key);
        if (ids) { cache.delete(key); cache.set(key, ids); }
        else {
          const controller = new AbortController();
          const activeSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
          let timer;
          let onAbort;
          try {
            const aborted = new Promise((_, reject) => {
              onAbort = () => reject(activeSignal.reason);
              activeSignal.addEventListener('abort', onAbort, { once: true });
              timer = setTimeout(() => controller.abort(new DOMException('Lore Router timeout', 'TimeoutError')), timeoutMs);
            });
            const raw = await Promise.race([request(target, buildLoreRouterMessages({
              catalogText: catalog.catalogText, queryText: context.queryText, topK: context.topK }), activeSignal), aborted]);
            check();
            ids = parseLoreRouterResponse(raw, { validIds: catalog.validIds, maxPick: context.topK });
            if (!ids.length) throw new Error('Lore Router returned no valid picks');
            cache.set(key, ids);
            while (cache.size > LORE_ROUTER_CACHE_SIZE) cache.delete(cache.keys().next().value);
          } finally {
            clearTimeout(timer);
            activeSignal.removeEventListener('abort', onAbort);
          }
        }
        check();
        const routerEntries = ids.map((id) => catalog.items[id].key);
        return { ...retrieveLoreEntries({ ...context, routerEntries,
          bm25Weight: settings.bm25Weight, routerWeight: settings.routerWeight }), routerEntries };
      } catch (error) {
        check(); // Cancellation/staleness is not a retrieval failure and must propagate.
        warn(error.message);
        return null;
      }
    },
  };
}

export const loreRouter = createLoreRouter();

export async function prepareLoreRouterRetrieval(loreContext, options) {
  try { return await loreRouter.retrieve(prepareLoreRetrievalContext(loreContext), options); }
  catch (error) {
    options.signal?.throwIfAborted();
    options.assertCurrent?.();
    recordConsoleLog({ category: 'error', level: 'warn', scope: 'LoreRetrieval',
      title: 'Lore Router preparation fallback to BM25', summary: error.message });
    return null;
  }
}