import {
  DEFAULT_RP_PROXY_ROUTES,
  LOCAL_LLM_PRESETS,
  OFFICIAL_BY_ID,
  isLocalEndpointUrl,
  normalizeRpProxyBaseUrl,
  normalizeOaiBaseUrl,
  ensureEndpointProtocol,
  hasExplicitRpProxySuffix,
  resolveConnectionEndpointMode,
  buildRouteDescriptorFromSuffix,
  formatRpRouteDisplayLabel,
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
    const rawModelMax =
      Number(
        item?.context_length ||
          item?.max_model_len ||
          item?.max_context_length ||
          item?.n_ctx ||
          item?.meta?.n_ctx_train,
      ) || null;
    const rawProviderLocked =
      Number(
        item?.top_provider?.context_length ||
          item?.locked_context_length ||
          item?.loaded_context_length ||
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

export async function fetchModelsForProtocolUrl({
  endpointUrl,
  protocol,
  apiKey,
  routeId = '',
  fallbackModels = [],
  timeoutMs = FETCH_TIMEOUT_MS,
  requireCatalogShape = false,
  isOfficialApi = false,
  fetchFn = fetch,
}) {
  if (protocol === 'gemini') {
    const sep = endpointUrl.includes('?') ? '&' : '?';
    const url = apiKey
      ? `${endpointUrl}${sep}key=${encodeURIComponent(apiKey)}&pageSize=200`
      : endpointUrl;
    const headers = {};
    if (apiKey) {
      headers['x-goog-api-key'] = apiKey;
      if (!isOfficialApi) {
        headers.Authorization = `Bearer ${apiKey}`;
      }
    }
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
      if (!isOfficialApi) {
        headers.Authorization = `Bearer ${apiKey}`;
      }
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

function parseStatusHtmlDashboardModels(rawHtml = '') {
  const modelsByRoute = new Map();
  const routeLabels = new Map();
  if (!rawHtml || typeof rawHtml !== 'string' || !rawHtml.includes('/proxy/')) {
    return { modelsByRoute, routeLabels };
  }

  const blockRegex = /<div\s+class="p(?:\s+[^"]*)?"[^>]*>([\s\S]*?)(?=<div\s+class="p(?:\s+[^"]*)?"[^>]*>|<\/main>|$)/gi;
  let blockMatch;
  while ((blockMatch = blockRegex.exec(rawHtml)) !== null) {
    const block = blockMatch[1];
    const epMatch = block.match(/\/proxy\/([a-z0-9_-]+(?:\/[a-z0-9_-]+)*)/i);
    if (!epMatch) continue;

    const routeDesc = buildRouteDescriptorFromSuffix(`/proxy/${epMatch[1]}`);
    if (!routeDesc) continue;

    const titleMatch = block.match(/<span\s+class="n">([^<]+)<\/span>/i);
    if (titleMatch && titleMatch[1]?.trim()) {
      routeLabels.set(routeDesc.id, formatRpRouteDisplayLabel(routeDesc.id));
    }

    const tagRegex = /<span\s+class="tag([^"]*)"[^>]*data-model-id="([^"]+)"([^>]*)>/gi;
    let tagMatch;
    while ((tagMatch = tagRegex.exec(block)) !== null) {
      const cls = tagMatch[1] || '';
      const rawModelId = String(tagMatch[2] || '').trim();
      const restAttrs = tagMatch[3] || '';
      if (!rawModelId) continue;

      const tipMatch = restAttrs.match(/data-tip="([^"]*)"/i);
      const tip = tipMatch ? tipMatch[1] : '';
      const keysMatch = tip.match(/(\d+)\s+active\s+keys/i);
      const poolActiveKeys = keysMatch ? Number(keysMatch[1]) : cls.includes('dead') ? 0 : null;
      const ctxMatch = tip.match(/([\d,]+)-token\s+context/i);
      const maxContextLength = ctxMatch
        ? Number(ctxMatch[1].replace(/,/g, '')) || null
        : null;
      const hasThinking = /\bthinking\b|\breasoning\b/i.test(tip);

      if (!modelsByRoute.has(routeDesc.id)) {
        modelsByRoute.set(routeDesc.id, []);
      }
      modelsByRoute.get(routeDesc.id).push({
        id: rawModelId,
        name: rawModelId,
        lockedContextLength: null,
        maxContextLength,
        contextLength: null,
        reasoning: hasThinking || inferReasoningFlag(rawModelId),
        family: routeDesc.family || inferModelFamily(rawModelId, routeDesc.id),
        routeId: routeDesc.id,
        protocol: routeDesc.protocol || 'openai',
        ...(typeof poolActiveKeys === 'number'
          ? {
              poolActiveKeys,
              availability: poolActiveKeys > 0 ? 'up' : 'down',
            }
          : {}),
      });
    }
  }

  return { modelsByRoute, routeLabels };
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
  const dashboardModelsByRoute = new Map();

  for (const body of scrapedTexts) {
    if (!body) continue;
    const dashboard = parseStatusHtmlDashboardModels(body);
    for (const [rId, mList] of dashboard.modelsByRoute.entries()) {
      if (!dashboardModelsByRoute.has(rId) && mList.length > 0) {
        dashboardModelsByRoute.set(rId, mList);
      }
    }

    const matches = body.match(endpointRegex) || [];
    for (const rawMatch of matches) {
      const cleaned = rawMatch
        .replace(/\/(?:v1|v1beta)(?:\/.*)?$/i, '')
        .replace(/\/(?:models|messages|chat|completions|generations|images)(?:\/.*)?$/i, '')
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
    dashboardModelsByRoute,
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
      const primaryModelsPath = route.modelsPath || '/v1/models';
      const primaryUrl = `${base}${route.suffix}${primaryModelsPath}`;
      try {
        const list = await fetchModelsForProtocolUrl({
          endpointUrl: primaryUrl,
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
        if (
          route.protocol === 'gemini' &&
          primaryModelsPath === '/v1beta/models' &&
          (err?.httpStatus === 404 || err?.httpStatus === 405 || Boolean(err?.invalidCatalogPayload))
        ) {
          try {
            const fallbackList = await fetchModelsForProtocolUrl({
              endpointUrl: `${base}${route.suffix}/v1/models`,
              protocol: 'openai',
              apiKey,
              routeId: route.id,
              timeoutMs: RP_ROUTE_TIMEOUT_MS,
              requireCatalogShape: true,
              fetchFn,
            });
            return {
              ok: true,
              route: { ...route, protocol: 'openai', modelsPath: '/v1/models' },
              models: fallbackList,
            };
          } catch {
            // keep original error below
          }
        }
        return { ok: false, route, err };
      }
    }),
  );

  const mergedMap = new Map();
  const liveRouteSet = new Set();
  let hardKeyError = null;
  let gatewayErr = null;

  for (const desc of scraped.scrapedRouteDescriptors) {
    if (desc?.id) liveRouteSet.add(desc.id);
  }
  for (const cr of Array.isArray(connection?.customRoutes) ? connection.customRoutes : []) {
    if (cr?.id && cr.enabled !== false) liveRouteSet.add(String(cr.id).toLowerCase());
  }

  for (const res of settled) {
    if (res.ok && res.models.length > 0) {
      liveRouteSet.add(res.route.id);
    }
  }

  const dashboardModelsByRoute = scraped.dashboardModelsByRoute || new Map();

  for (const res of settled) {
    const dashList = dashboardModelsByRoute.get(res.route.id) || [];
    const dashById = new Map(dashList.map((dm) => [dm.id, dm]));

    if (res.ok) {
      const effectiveModels =
        res.models.length > 0
          ? res.models.map((m) => {
              const dashMeta = dashById.get(m.id);
              if (!dashMeta) return m;
              return {
                ...m,
                maxContextLength: m.maxContextLength || dashMeta.maxContextLength || null,
                reasoning: Boolean(m.reasoning || dashMeta.reasoning),
              };
            })
          : dashList;

      if (effectiveModels.length > 0) {
        liveRouteSet.add(res.route.id);
      }

      for (const m of effectiveModels) {
        const collision = mergedMap.has(m.id) && mergedMap.get(m.id).routeId !== res.route.id;
        const entryId = collision ? `${res.route.id}::${m.id}` : m.id;
        if (!mergedMap.has(entryId)) {
          mergedMap.set(entryId, {
            ...m,
            id: entryId,
            upstreamModelId: m.id,
            name: m.name || m.id,
            routeId: res.route.id,
          });
        }
      }
    } else {
      if (dashList.length > 0) {
        liveRouteSet.add(res.route.id);
        for (const m of dashList) {
          const collision = mergedMap.has(m.id) && mergedMap.get(m.id).routeId !== res.route.id;
          const entryId = collision ? `${res.route.id}::${m.id}` : m.id;
          if (!mergedMap.has(entryId)) {
            mergedMap.set(entryId, {
              ...m,
              id: entryId,
              upstreamModelId: m.id,
              name: m.name || m.id,
              routeId: res.route.id,
            });
          }
        }
      }
      const verdict = classifyKeyFailure({
        status: res.err?.httpStatus || 0,
        message: res.err?.message || '',
        bodyJson: res.err?.bodyJson || null,
      });
      if (verdict.markDead || verdict.kind === 'rate_limit') hardKeyError = res.err;
      else if (verdict.kind === 'proxy_down') gatewayErr = res.err;
    }
  }

  const liveRouteIds = Array.from(liveRouteSet);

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
      try {
        const models = await fetchModelsForProtocolUrl({
          endpointUrl: `${v1Base}/models`,
          protocol: 'openai',
          apiKey,
          requireCatalogShape: true,
          fetchFn,
        });
        return { endpointMode: 'direct', models, resolvedBaseUrl: v1Base, discoveredRoutes: [] };
      } catch (v1Err) {
        if (isLocalEndpointUrl(cleanBase)) {
          try {
            const ollamaModels = await fetchModelsForProtocolUrl({
              endpointUrl: `${cleanBase}/api/tags`,
              protocol: 'openai',
              apiKey,
              requireCatalogShape: true,
              fetchFn,
            });
            return {
              endpointMode: 'direct',
              models: ollamaModels,
              resolvedBaseUrl: v1Base,
              discoveredRoutes: [],
            };
          } catch {
            // fall through to v1Err
          }
        }
        throw v1Err;
      }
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
  const isLocalHost = isLocalEndpointUrl(rawBase);
  if (isLocalHost && !explicitProxySuffix) {
    return probeDirectCustomEndpoint(rawBase, apiKey, fetchFn);
  }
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

export async function scanLocalLlmServers(fetchFn = fetch, timeoutMs = 900) {
  const results = await Promise.all(
    LOCAL_LLM_PRESETS.map(async (preset) => {
      const t0 = performance.now();
      try {
        const models = await fetchModelsForProtocolUrl({
          endpointUrl: `${preset.baseUrl}/models`,
          protocol: 'openai',
          apiKey: '',
          timeoutMs,
          requireCatalogShape: true,
          fetchFn,
        });
        return {
          id: preset.id,
          name: preset.name,
          baseUrl: preset.baseUrl,
          iconKey: preset.iconKey,
          online: true,
          requiresAuth: false,
          modelCount: models.length,
          sampleModels: models.slice(0, 3).map((m) => m.name || m.id),
          latencyMs: Math.max(1, Math.round(performance.now() - t0)),
        };
      } catch (err) {
        if (err?.httpStatus === 401 || err?.httpStatus === 403) {
          return {
            id: preset.id,
            name: preset.name,
            baseUrl: preset.baseUrl,
            iconKey: preset.iconKey,
            online: true,
            requiresAuth: true,
            modelCount: 0,
            sampleModels: [],
            latencyMs: Math.max(1, Math.round(performance.now() - t0)),
          };
        }
        return {
          id: preset.id,
          name: preset.name,
          baseUrl: preset.baseUrl,
          iconKey: preset.iconKey,
          online: false,
          requiresAuth: false,
          modelCount: 0,
          sampleModels: [],
          latencyMs: null,
        };
      }
    }),
  );
  return results;
}

export async function testAndFetchProviderModels(connectionId) {
  const t0 = performance.now();

  const outcome = await executeWithConnectionKeyFailover(
    connectionId,
    async ({ apiKey, connection }) => {
      if (connection.type === 'official_api') {
        const off = OFFICIAL_BY_ID.get(connection.officialProviderId);
        const base = (off?.defaultBaseUrl || connection.baseUrl || '').replace(/\/+$/, '');
        const suggested = (off?.suggestedModels || []).map((sm) => ({
          id: sm.id,
          name: sm.name || sm.id,
          lockedContextLength: null,
          maxContextLength: Number(sm.contextLength) || null,
          contextLength: null,
          reasoning: Boolean(sm.reasoning ?? inferReasoningFlag(sm.id)),
          family: inferModelFamily(sm.id),
          routeId: '',
          protocol: off?.protocol || 'openai',
        }));

        if (off?.supportsModelsEndpoint === false) {
          return { models: suggested, resolvedBaseUrl: null, endpointMode: 'official' };
        }

        try {
          const models = await fetchModelsForProtocolUrl({
            endpointUrl: buildModelsUrl(base, '/models'),
            protocol: off?.protocol || 'openai',
            apiKey,
            fallbackModels: off?.suggestedModels || [],
            isOfficialApi: true,
          });
          return {
            models: models.length > 0 ? models : suggested,
            resolvedBaseUrl: null,
            endpointMode: 'official',
          };
        } catch (err) {
          if (
            suggested.length > 0 &&
            (err?.httpStatus === 404 || err?.httpStatus === 405)
          ) {
            return { models: suggested, resolvedBaseUrl: null, endpointMode: 'official' };
          }
          throw err;
        }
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

