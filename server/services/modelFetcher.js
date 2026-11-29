import {
  DEFAULT_RP_PROXY_ROUTES,
  OFFICIAL_BY_ID,
  normalizeRpProxyBaseUrl,
  normalizeOaiBaseUrl,
  ensureEndpointProtocol,
  hasExplicitRpProxySuffix,
  resolveConnectionEndpointMode,
  buildRouteDescriptorFromSuffix,
  inferReasoningFlag,
  inferModelFamily,
  classifyKeyFailure,
} from './apiHubProviders.js';
import {
  parseRpProxyStatusPage,
  setConnectionRuntimeTelemetry,
} from './proxyTelemetry.js';
import {
  executeWithConnectionKeyFailover,
  getConnectionRoutes,
  saveFetchedConnectionCatalog,
} from './apiHubStore.js';

const FETCH_TIMEOUT_MS = 10000;
const RP_ROUTE_TIMEOUT_MS = 7500;

function buildModelsUrl(baseUrl, suffix = '/models') {
  const clean = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!clean) throw new Error('Base URL is empty');
  if (clean.endsWith('/models')) return clean;
  return `${clean}${suffix}`;
}

function hasModelsCatalogShape(payload) {
  if (!payload) return false;
  if (Array.isArray(payload)) return true;
  if (typeof payload === 'object') {
    return Array.isArray(payload.data) || Array.isArray(payload.models);
  }
  return false;
}

async function fetchJsonWithTimeout(
  url,
  options = {},
  timeoutMs = FETCH_TIMEOUT_MS,
  fetchFn = fetch,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, {
      ...options,
      signal: controller.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const apiMsg =
        json?.error?.message ||
        json?.error ||
        json?.message ||
        (text ? text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180) : `HTTP ${res.status}`);
      const err = new Error(`Provider returned HTTP ${res.status}: ${apiMsg}`);
      err.httpStatus = res.status;
      err.bodyJson = json;
      throw err;
    }
    return json;
  } catch (err) {
    if (err.name === 'AbortError') {
      const tErr = new Error(`Connection timed out after ${Math.round(timeoutMs / 1000)}s`);
      tErr.httpStatus = 0;
      throw tErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function parseOpenAiCompatibleModels(payload, meta = {}) {
  const rawList = Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(payload?.models)
      ? payload.models
      : Array.isArray(payload)
        ? payload
        : [];

  const parsed = [];
  for (const item of rawList) {
    const id = String(item?.id || item?.name || '').trim();
    if (!id) continue;
    const rawModelMax = Number(item?.context_length || item?.max_model_len) || null;
    const rawProviderLocked =
      Number(
        item?.top_provider?.context_length ||
          item?.locked_context_length ||
          item?.max_context_tokens ||
          item?.proxy_max_context,
      ) || null;

    parsed.push({
      id,
      name: String(item?.name || item?.display_name || id).trim(),
      lockedContextLength: rawProviderLocked,
      maxContextLength: rawModelMax,
      contextLength: rawProviderLocked || null,
      reasoning: inferReasoningFlag(id),
      family: inferModelFamily(id, meta.routeId),
      routeId: meta.routeId || '',
      protocol: meta.protocol || 'openai',
    });
  }

  parsed.sort((a, b) => a.id.localeCompare(b.id, undefined, { sensitivity: 'base' }));
  return parsed;
}

function parseGeminiModels(payload, meta = {}) {
  const rawList = Array.isArray(payload?.models) ? payload.models : [];
  const parsed = [];
  for (const item of rawList) {
    const rawName = String(item?.name || '').trim();
    if (!rawName) continue;
    const methods = Array.isArray(item?.supportedGenerationMethods)
      ? item.supportedGenerationMethods
      : [];
    if (methods.length > 0 && !methods.includes('generateContent')) {
      continue;
    }
    const id = rawName.replace(/^models\//i, '');
    parsed.push({
      id,
      name: String(item?.displayName || id).trim(),
      lockedContextLength: null,
      maxContextLength: Number(item?.inputTokenLimit) || null,
      contextLength: null,
      reasoning: Boolean(item?.thinking) || inferReasoningFlag(id),
      family: 'gemini',
      routeId: meta.routeId || '',
      protocol: 'gemini',
    });
  }
  parsed.sort((a, b) => a.id.localeCompare(b.id, undefined, { sensitivity: 'base' }));
  return parsed;
}

function parseAnthropicModels(payload, fallbackSuggested = [], meta = {}) {
  const rawList = Array.isArray(payload?.data) ? payload.data : [];
  const sourceList = rawList.length > 0 ? rawList : fallbackSuggested;
  return sourceList
    .map((item) => {
      const id = String(item?.id || '').trim();
      if (!id) return null;
      return {
        id,
        name: String(item?.display_name || item?.name || id).trim(),
        lockedContextLength: null,
        maxContextLength: Number(item?.context_window || item?.contextLength) || null,
        contextLength: null,
        reasoning: inferReasoningFlag(id),
        family: 'claude',
        routeId: meta.routeId || '',
        protocol: 'anthropic',
      };
    })
    .filter(Boolean);
}

async function fetchModelsForProtocolUrl({
  endpointUrl,
  protocol,
  apiKey,
  routeId = '',
  fallbackModels = [],
  timeoutMs = FETCH_TIMEOUT_MS,
  requireCatalogShape = false,
  fetchFn = fetch,
}) {
  if (protocol === 'gemini') {
    const sep = endpointUrl.includes('?') ? '&' : '?';
    const url = apiKey
      ? `${endpointUrl}${sep}key=${encodeURIComponent(apiKey)}&pageSize=200`
      : endpointUrl;
    const headers = apiKey ? { Authorization: `Bearer ${apiKey}`, 'x-goog-api-key': apiKey } : {};
    const json = await fetchJsonWithTimeout(url, { method: 'GET', headers }, timeoutMs, fetchFn);
    if (requireCatalogShape && !hasModelsCatalogShape(json)) {
      const shapeErr = new Error('Endpoint did not return a JSON models catalog');
      shapeErr.invalidCatalogPayload = true;
      throw shapeErr;
    }
    return parseGeminiModels(json, { routeId });
  }

  if (protocol === 'anthropic') {
    const headers = { 'anthropic-version': '2023-06-01' };
    if (apiKey) {
      headers['x-api-key'] = apiKey;
      headers.Authorization = `Bearer ${apiKey}`;
    }
    const json = await fetchJsonWithTimeout(
      endpointUrl,
      { method: 'GET', headers },
      timeoutMs,
      fetchFn,
    );
    if (requireCatalogShape && !hasModelsCatalogShape(json) && fallbackModels.length === 0) {
      const shapeErr = new Error('Endpoint did not return a JSON models catalog');
      shapeErr.invalidCatalogPayload = true;
      throw shapeErr;
    }
    return parseAnthropicModels(json, fallbackModels, { routeId });
  }

  const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
  const json = await fetchJsonWithTimeout(
    endpointUrl,
    { method: 'GET', headers },
    timeoutMs,
    fetchFn,
  );
  if (requireCatalogShape && !hasModelsCatalogShape(json)) {
    const shapeErr = new Error('Endpoint did not return a JSON models catalog');
    shapeErr.invalidCatalogPayload = true;
    throw shapeErr;
  }
  return parseOpenAiCompatibleModels(json, { routeId, protocol });
}

function buildBaseRpCandidateRoutes(connection) {
  const existing = getConnectionRoutes({ ...connection, endpointMode: 'rp_proxy' });
  if (existing.length > 0) return existing;
  return DEFAULT_RP_PROXY_ROUTES.map((r) => ({ ...r, enabled: true }));
}

async function scrapeRpProxyStatusRoutes(base, apiKey, fetchFn = fetch) {
  const scrapeUrls = [`${base}/`, `${base}/status`];
  const scrapedTexts = await Promise.all(
    scrapeUrls.map(async (u) => {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3800);
      try {
        const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
        const r = await fetchFn(u, { method: 'GET', headers, signal: ctrl.signal });
        if (!r.ok) return '';
        return await r.text();
      } catch {
        return '';
      } finally {
        clearTimeout(t);
      }
    }),
  );

  const endpointRegex = /\/proxy\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*/gi;
  const combinedScraped = scrapedTexts.filter(Boolean).join('\n');
  const scrapedRouteDescriptors = [];
  const seenIds = new Set();

  for (const body of scrapedTexts) {
    if (!body) continue;
    const matches = body.match(endpointRegex) || [];
    for (const rawMatch of matches) {
      const cleaned = rawMatch
        .replace(/\/(?:v1|v1beta)(?:\/.*)?$/i, '')
        .replace(/\/(?:models|messages|chat|completions)(?:\/.*)?$/i, '')
        .replace(/\.(?:js|css|png|svg|ico|json|html)$/i, '');
      if (!cleaned || cleaned.toLowerCase() === '/proxy') continue;
      const desc = buildRouteDescriptorFromSuffix(cleaned);
      if (desc && !seenIds.has(desc.id)) {
        seenIds.add(desc.id);
        scrapedRouteDescriptors.push(desc);
      }
    }
  }

  return {
    combinedScraped,
    scrapedRouteDescriptors,
    hasProxyMarkers: scrapedRouteDescriptors.length > 0,
  };
}

async function probeRpProxyEndpoints({
  base,
  connection,
  apiKey,
  t0,
  preScraped = null,
  allowStarterFallback = true,
  fetchFn = fetch,
}) {
  const scraped = preScraped || (await scrapeRpProxyStatusRoutes(base, apiKey, fetchFn));
  const discoveredMap = new Map();
  for (const r of buildBaseRpCandidateRoutes(connection)) {
    discoveredMap.set(r.id, r);
  }
  for (const desc of scraped.scrapedRouteDescriptors) {
    if (!discoveredMap.has(desc.id)) {
      discoveredMap.set(desc.id, desc);
    }
  }

  const routes = Array.from(discoveredMap.values());
  const settled = await Promise.all(
    routes.map(async (route) => {
      const fullUrl = `${base}${route.suffix}${route.modelsPath || '/v1/models'}`;
      try {
        const list = await fetchModelsForProtocolUrl({
          endpointUrl: fullUrl,
          protocol: route.protocol || 'openai',
          apiKey,
          routeId: route.id,
          fallbackModels: route.fallbackModels || [],
          timeoutMs: RP_ROUTE_TIMEOUT_MS,
          requireCatalogShape: true,
          fetchFn,
        });
        return { ok: true, route, models: list };
      } catch (err) {
        return { ok: false, route, err };
      }
    }),
  );

  const mergedMap = new Map();
  const liveRouteIds = [];
  let hardKeyError = null;
  let gatewayErr = null;

  for (const res of settled) {
    if (res.ok && res.models.length > 0) {
      liveRouteIds.push(res.route.id);
    }
  }

  const multipleLiveRoutes = liveRouteIds.length > 1;

  for (const res of settled) {
    if (res.ok) {
      for (const m of res.models) {
        const collision = mergedMap.has(m.id) && mergedMap.get(m.id).routeId !== res.route.id;
        const entryId = collision ? `${res.route.id}::${m.id}` : m.id;
        if (!mergedMap.has(entryId)) {
          mergedMap.set(entryId, {
            ...m,
            id: entryId,
            upstreamModelId: m.id,
            name:
              collision || (multipleLiveRoutes && res.route.id.includes('/'))
                ? `${m.name || m.id}`
                : m.name || m.id,
            routeId: res.route.id,
          });
        }
      }
    } else {
      const verdict = classifyKeyFailure({
        status: res.err?.httpStatus || 0,
        message: res.err?.message || '',
        bodyJson: res.err?.bodyJson || null,
      });
      if (verdict.markDead || verdict.kind === 'rate_limit') hardKeyError = res.err;
      else if (verdict.kind === 'proxy_down') gatewayErr = res.err;
    }
  }

  const confirmedRpProxy = liveRouteIds.length > 0 || scraped.hasProxyMarkers;

  if (confirmedRpProxy && scraped.combinedScraped && connection?.id) {
    const parsedTelemetry = parseRpProxyStatusPage(scraped.combinedScraped);
    setConnectionRuntimeTelemetry(connection.id, {
      state: 'online',
      latencyMs: Math.max(1, Math.round(performance.now() - t0)),
      error: '',
      ...parsedTelemetry,
    });
  }

  if (!confirmedRpProxy) {
    return {
      detected: false,
      hardKeyError,
      gatewayErr,
    };
  }

  if (mergedMap.size === 0 && hardKeyError) throw hardKeyError;
  if (
    mergedMap.size === 0 &&
    gatewayErr &&
    settled.every((s) => !s.ok && (s.err?.httpStatus === 0 || s.err?.httpStatus >= 500))
  ) {
    throw gatewayErr;
  }

  if (mergedMap.size === 0 && allowStarterFallback) {
    for (const r of buildBaseRpCandidateRoutes(connection)) {
      for (const fm of r.fallbackModels || []) {
        if (!mergedMap.has(fm.id)) {
          mergedMap.set(fm.id, {
            ...fm,
            upstreamModelId: fm.id,
            family: r.family || inferModelFamily(fm.id, r.id),
            routeId: r.id,
            protocol: r.protocol || 'openai',
          });
        }
      }
    }
  }

  return {
    detected: true,
    endpointMode: 'rp_proxy',
    models: Array.from(mergedMap.values()),
    resolvedBaseUrl: base,
    discoveredRoutes: liveRouteIds,
  };
}

async function probeDirectCustomEndpoint(cleanBaseUrl, apiKey, fetchFn = fetch) {
  const cleanBase = normalizeOaiBaseUrl(ensureEndpointProtocol(cleanBaseUrl));
  if (!cleanBase) throw new Error('Endpoint URL is required');

  const isGeminiBetaPath = /\/v1beta$/i.test(cleanBase);
  const primaryProtocol = isGeminiBetaPath ? 'gemini' : 'openai';

  try {
    const models = await fetchModelsForProtocolUrl({
      endpointUrl: buildModelsUrl(cleanBase, '/models'),
      protocol: primaryProtocol,
      apiKey,
      requireCatalogShape: true,
      fetchFn,
    });
    return { endpointMode: 'direct', models, resolvedBaseUrl: cleanBase, discoveredRoutes: [] };
  } catch (firstErr) {
    const canTryV1Fallback =
      !isGeminiBetaPath &&
      !/\/v1$/i.test(cleanBase) &&
      (firstErr.httpStatus === 404 ||
        firstErr.httpStatus === 405 ||
        Boolean(firstErr.invalidCatalogPayload));

    if (canTryV1Fallback) {
      const v1Base = `${cleanBase}/v1`;
      const models = await fetchModelsForProtocolUrl({
        endpointUrl: `${v1Base}/models`,
        protocol: 'openai',
        apiKey,
        requireCatalogShape: true,
        fetchFn,
      });
      return { endpointMode: 'direct', models, resolvedBaseUrl: v1Base, discoveredRoutes: [] };
    }
    throw firstErr;
  }
}

export async function detectAndFetchCustomEndpointModels({
  connection,
  apiKey = '',
  t0 = performance.now(),
  fetchFn = fetch,
}) {
  const rawBase = ensureEndpointProtocol(connection?.baseUrl || '').replace(/\/+$/, '');
  if (!rawBase) throw new Error('Endpoint URL is required');

  const explicitProxySuffix = hasExplicitRpProxySuffix(rawBase);
  const rpRoot = ensureEndpointProtocol(
    normalizeRpProxyBaseUrl(rawBase, connection?.customRoutes),
  ).replace(/\/+$/, '');

  const previouslyConfirmedRp =
    resolveConnectionEndpointMode(connection) === 'rp_proxy' &&
    Array.isArray(connection?.discoveredRoutes) &&
    connection.discoveredRoutes.length > 0;

  if (explicitProxySuffix || previouslyConfirmedRp) {
    const rpResult = await probeRpProxyEndpoints({
      base: rpRoot,
      connection,
      apiKey,
      t0,
      allowStarterFallback: explicitProxySuffix,
      fetchFn,
    });
    if (rpResult.detected) return rpResult;
    if (explicitProxySuffix) {
      if (rpResult.hardKeyError) throw rpResult.hardKeyError;
      if (rpResult.gatewayErr) throw rpResult.gatewayErr;
    }
  }

  let pathname;
  try {
    pathname = new URL(rawBase).pathname.replace(/\/+$/, '') || '/';
  } catch {
    pathname = '/';
  }
  const isRootHostUrl = pathname === '/' || pathname.toLowerCase() === '/status';

  if (isRootHostUrl) {
    const scraped = await scrapeRpProxyStatusRoutes(rpRoot, apiKey, fetchFn);
    if (scraped.hasProxyMarkers) {
      const rpResult = await probeRpProxyEndpoints({
        base: rpRoot,
        connection,
        apiKey,
        t0,
        preScraped: scraped,
        allowStarterFallback: true,
        fetchFn,
      });
      if (rpResult.detected) return rpResult;
    }

    try {
      return await probeDirectCustomEndpoint(rawBase, apiKey, fetchFn);
    } catch (directErr) {
      const verdict = classifyKeyFailure({
        status: directErr?.httpStatus || 0,
        message: directErr?.message || '',
        bodyJson: directErr?.bodyJson || null,
      });
      if (verdict.markDead || verdict.kind === 'rate_limit') throw directErr;

      const rpFallback = await probeRpProxyEndpoints({
        base: rpRoot,
        connection,
        apiKey,
        t0,
        preScraped: scraped,
        allowStarterFallback: false,
        fetchFn,
      });
      if (rpFallback.detected) return rpFallback;
      if (rpFallback.hardKeyError) throw rpFallback.hardKeyError;
      throw directErr;
    }
  }

  try {
    return await probeDirectCustomEndpoint(rawBase, apiKey, fetchFn);
  } catch (directErr) {
    const verdict = classifyKeyFailure({
      status: directErr?.httpStatus || 0,
      message: directErr?.message || '',
      bodyJson: directErr?.bodyJson || null,
    });
    if (verdict.markDead || verdict.kind === 'rate_limit') throw directErr;

    if (
      rpRoot &&
      (directErr.httpStatus === 404 ||
        directErr.httpStatus === 405 ||
        Boolean(directErr.invalidCatalogPayload))
    ) {
      const rpFallback = await probeRpProxyEndpoints({
        base: rpRoot,
        connection,
        apiKey,
        t0,
        allowStarterFallback: false,
        fetchFn,
      });
      if (rpFallback.detected) return rpFallback;
      if (rpFallback.hardKeyError) throw rpFallback.hardKeyError;
    }
    throw directErr;
  }
}

export async function testAndFetchProviderModels(connectionId) {
  const t0 = performance.now();

  const outcome = await executeWithConnectionKeyFailover(
    connectionId,
    async ({ apiKey, connection }) => {
      if (connection.type === 'official_api') {
        const off = OFFICIAL_BY_ID.get(connection.officialProviderId);
        const base = (off?.defaultBaseUrl || connection.baseUrl || '').replace(/\/+$/, '');
        const models = await fetchModelsForProtocolUrl({
          endpointUrl: buildModelsUrl(base, '/models'),
          protocol: off?.protocol || 'openai',
          apiKey,
          fallbackModels: off?.suggestedModels || [],
        });
        return { models, resolvedBaseUrl: null, endpointMode: 'official' };
      }
      return detectAndFetchCustomEndpointModels({ connection, apiKey, t0 });
    },
  );

  const hub = await saveFetchedConnectionCatalog(
    connectionId,
    outcome.models,
    outcome.resolvedBaseUrl,
    outcome.discoveredRoutes || null,
    outcome.endpointMode || null,
  );
  return {
    fetchedCount: outcome.models.length,
    endpointMode: outcome.endpointMode || 'direct',
    discoveredRoutes: outcome.discoveredRoutes || [],
    elapsedMs: Math.round(performance.now() - t0),
    hub,
  };
}

