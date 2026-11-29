import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inferCustomEndpointSpecFromUrl,
  resolveConnectionEndpointMode,
  isCustomEndpointType,
  buildRouteDescriptorFromSuffix,
  formatRpRouteDisplayLabel,
  normalizeCustomRpRouteInput,
} from '../server/services/apiHubProviders.js';
import {
  normalizeStoredConnection,
  buildConnectionModelsList,
  getConnectionRoutes,
  resolveGenerationTargetFromConnection,
} from '../server/services/apiHubStore.js';
import { detectAndFetchCustomEndpointModels } from '../server/services/modelFetcher.js';
import {
  applyPromptCachingBreakpoints,
  buildHeadersForProtocol,
} from '../server/services/llmProviderAdapters.js';
import { resolveModelCapabilities as resolveServerCaps } from '../server/services/modelCapabilities.js';
import { resolveModelCapabilities as resolveClientCaps } from '../src/core/models/modelCapabilities.js';
import { resolvePromptCacheStatus } from '../src/ui/organisms/PromptManager/promptGroupsModel.js';

function makeMockFetch(routesMap) {
  return async (url) => {
    const key = String(url).split('?')[0];
    const handler = routesMap[url] || routesMap[key];
    if (!handler) {
      return {
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ error: { message: 'Not Found' } }),
      };
    }
    const res = typeof handler === 'function' ? await handler(url) : handler;
    return {
      ok: (res.status ?? 200) >= 200 && (res.status ?? 200) < 300,
      status: res.status ?? 200,
      text: async () =>
        typeof res.body === 'string' ? res.body : JSON.stringify(res.body ?? {}),
    };
  };
}

test('customEndpointUnified — auto-detection, legacy migration & preset compatibility', async (t) => {
  await t.test('transparently migrates legacy rp_proxy & oai_proxy records without breaking routing', () => {
    const legacyRp = normalizeStoredConnection({
      id: 'conn_rp_legacy',
      type: 'rp_proxy',
      name: 'vip.example.tech',
      baseUrl: 'https://vip.example.tech',
      activeRouteId: 'google-ai',
      discoveredRoutes: ['anthropic', 'google-ai'],
      catalogModels: [
        {
          id: 'gemini-2.5-pro',
          upstreamModelId: 'gemini-2.5-pro',
          name: 'Gemini 2.5 Pro',
          routeId: 'google-ai',
          protocol: 'gemini',
        },
        {
          id: 'claude-sonnet-4-20250514',
          upstreamModelId: 'claude-sonnet-4-20250514',
          name: 'Claude Sonnet 4',
          routeId: 'anthropic',
          protocol: 'anthropic',
        },
      ],
    });

    assert.equal(legacyRp.type, 'custom_endpoint');
    assert.equal(legacyRp.endpointMode, 'rp_proxy');
    assert.equal(resolveConnectionEndpointMode(legacyRp), 'rp_proxy');

    const rpModels = buildConnectionModelsList(legacyRp);
    const geminiTarget = resolveGenerationTargetFromConnection(
      legacyRp,
      rpModels,
      'gemini-2.5-pro',
    );
    assert.equal(geminiTarget.connectionType, 'custom_endpoint');
    assert.equal(geminiTarget.endpointMode, 'rp_proxy');
    assert.equal(geminiTarget.protocol, 'gemini');
    assert.equal(
      geminiTarget.endpointUrl,
      'https://vip.example.tech/proxy/google-ai/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse',
    );

    const claudeTarget = resolveGenerationTargetFromConnection(
      legacyRp,
      rpModels,
      'claude-sonnet-4-20250514',
    );
    assert.equal(claudeTarget.protocol, 'anthropic');
    assert.equal(
      claudeTarget.endpointUrl,
      'https://vip.example.tech/proxy/anthropic/v1/messages',
    );

    const legacyOaiSubpath = normalizeStoredConnection({
      id: 'conn_oai_subpath',
      type: 'oai_proxy',
      name: 'pestcore.org',
      baseUrl: 'https://pestcore.org/anthropic',
      catalogModels: [
        {
          id: 'claude-fable-5-1',
          upstreamModelId: 'claude-fable-5-1',
          name: 'claude-fable-5-1',
          routeId: '',
          protocol: 'openai',
        },
      ],
    });

    assert.equal(legacyOaiSubpath.type, 'custom_endpoint');
    assert.equal(legacyOaiSubpath.endpointMode, 'direct');
    const directModels = buildConnectionModelsList(legacyOaiSubpath);
    const directTarget = resolveGenerationTargetFromConnection(
      legacyOaiSubpath,
      directModels,
      'claude-fable-5-1',
    );
    assert.equal(directTarget.protocol, 'openai');
    assert.equal(
      directTarget.endpointUrl,
      'https://pestcore.org/anthropic/chat/completions',
    );
  });

  await t.test('normalizes URL specs accurately for proxy suffixes, subpaths, and localhost', () => {
    const rpSpec = inferCustomEndpointSpecFromUrl(
      'https://my-proxy.org/proxy/google-ai/v1',
    );
    assert.equal(rpSpec.baseUrl, 'https://my-proxy.org');
    assert.equal(rpSpec.endpointMode, 'rp_proxy');
    assert.equal(rpSpec.initialRouteId, 'google-ai');
    assert.equal(rpSpec.explicitRpProxy, true);

    const subpathSpec = inferCustomEndpointSpecFromUrl(
      'https://openrouter.ai/api/v1/chat/completions',
    );
    assert.equal(subpathSpec.baseUrl, 'https://openrouter.ai/api/v1');
    assert.equal(subpathSpec.endpointMode, 'direct');
    assert.equal(subpathSpec.explicitRpProxy, false);

    const localSpec = inferCustomEndpointSpecFromUrl('localhost:11434');
    assert.equal(localSpec.baseUrl, 'http://localhost:11434');
    assert.equal(localSpec.endpointMode, 'direct');
    assert.equal(isCustomEndpointType('custom_endpoint'), true);
  });

  await t.test('auto-detects multi-route RP reverse proxy & direct OpenAI-compatible endpoints', async () => {
    const mockRpFetch = makeMockFetch({
      'https://club-rp.example/': {
        status: 200,
        body: '<html><body>Endpoints: /proxy/anthropic and /proxy/google-ai<pre>{"anthropicKeys": 4, "googleKeys": 2}</pre></body></html>',
      },
      'https://club-rp.example/status': { status: 404, body: 'Not found' },
      'https://club-rp.example/proxy/anthropic/v1/models': {
        status: 200,
        body: { data: [{ id: 'claude-sonnet-4-20250514', display_name: 'Claude Sonnet 4' }] },
      },
      'https://club-rp.example/proxy/google-ai/v1beta/models': {
        status: 200,
        body: {
          models: [
            {
              name: 'models/gemini-2.5-pro',
              displayName: 'Gemini 2.5 Pro',
              supportedGenerationMethods: ['generateContent'],
            },
          ],
        },
      },
    });

    const detectedRoot = await detectAndFetchCustomEndpointModels({
      connection: { id: 'conn_test_rp', type: 'custom_endpoint', baseUrl: 'https://club-rp.example' },
      apiKey: 'proxy-secret',
      fetchFn: mockRpFetch,
    });
    assert.equal(detectedRoot.endpointMode, 'rp_proxy');
    assert.equal(detectedRoot.resolvedBaseUrl, 'https://club-rp.example');
    assert.ok(detectedRoot.discoveredRoutes.includes('anthropic'));
    assert.ok(detectedRoot.discoveredRoutes.includes('google-ai'));
    assert.equal(detectedRoot.models.length, 2);

    const detectedFromV1 = await detectAndFetchCustomEndpointModels({
      connection: {
        id: 'conn_test_rp_v1',
        type: 'custom_endpoint',
        baseUrl: 'https://club-rp.example/v1',
      },
      apiKey: 'proxy-secret',
      fetchFn: mockRpFetch,
    });
    assert.equal(detectedFromV1.endpointMode, 'rp_proxy');
    assert.equal(detectedFromV1.resolvedBaseUrl, 'https://club-rp.example');
    assert.equal(detectedFromV1.models.length, 2);

    const mockDirectFetch = makeMockFetch({
      'https://api.aggregator.example/': {
        status: 200,
        body: '<html>Welcome to Aggregator API</html>',
      },
      'https://api.aggregator.example/models': {
        status: 200,
        body: '<!doctype html><html><body>Not JSON</body></html>',
      },
      'https://api.aggregator.example/v1/models': {
        status: 200,
        body: {
          data: [
            { id: 'deepseek/deepseek-r1', context_length: 128000 },
            { id: 'anthropic/claude-3.7-sonnet', context_length: 200000 },
          ],
        },
      },
    });

    const detectedDirect = await detectAndFetchCustomEndpointModels({
      connection: {
        id: 'conn_test_direct',
        type: 'custom_endpoint',
        baseUrl: 'https://api.aggregator.example',
      },
      apiKey: 'sk-agg-123',
      fetchFn: mockDirectFetch,
    });
    assert.equal(detectedDirect.endpointMode, 'direct');
    assert.equal(detectedDirect.resolvedBaseUrl, 'https://api.aggregator.example/v1');
    assert.equal(detectedDirect.models.length, 2);
    assert.equal(detectedDirect.discoveredRoutes.length, 0);
  });

  await t.test('preserves 100% preset samplers, prompt caching & proxy auth headers on custom_endpoint', () => {
    const serverCaps = resolveServerCaps({
      modelId: 'deepseek-r1',
      protocol: 'openai',
      routeId: '',
      connectionType: 'custom_endpoint',
    });
    const clientCaps = resolveClientCaps({
      modelId: 'deepseek-r1',
      protocol: 'openai',
      routeId: '',
      connectionType: 'custom_endpoint',
    });
    assert.equal(serverCaps.samplers.reasoning_effort, true);
    assert.equal(clientCaps.samplers.reasoning_effort, true);

    const oaiCustomCaps = resolveServerCaps({
      modelId: 'llama-3.3-70b',
      protocol: 'openai',
      routeId: '',
      connectionType: 'custom_endpoint',
    });
    assert.equal(oaiCustomCaps.samplers.top_k, true);
    assert.equal(oaiCustomCaps.samplers.min_p, true);
    assert.equal(oaiCustomCaps.samplers.repetition_penalty, true);

    const claudeProxyPayload = {
      model: 'claude-sonnet-4-20250514',
      messages: [
        { role: 'system', content: 'System prompt from user preset' },
        { role: 'user', content: 'Hello' },
      ],
    };
    applyPromptCachingBreakpoints(
      claudeProxyPayload,
      {
        protocol: 'openai',
        connectionType: 'custom_endpoint',
        endpointUrl: 'https://my-gateway.org/v1/chat/completions',
        upstreamModelId: 'claude-sonnet-4-20250514',
      },
      {
        enabled: true,
        cacheSystemPrompt: true,
        cacheHistoryAtDepth: false,
        historyDepth: 2,
        ttl: '5m',
        enableOnProxies: true,
      },
    );
    assert.ok(Array.isArray(claudeProxyPayload.messages[0].content));
    assert.deepEqual(claudeProxyPayload.messages[0].content[0].cache_control, {
      type: 'ephemeral',
    });

    const anthropicHeaders = buildHeadersForProtocol(
      { protocol: 'anthropic', connectionType: 'custom_endpoint' },
      'proxy-token-xyz',
    );
    assert.equal(anthropicHeaders['x-api-key'], 'proxy-token-xyz');
    assert.equal(anthropicHeaders.Authorization, 'Bearer proxy-token-xyz');

    const geminiHeaders = buildHeadersForProtocol(
      { protocol: 'gemini', connectionType: 'custom_endpoint' },
      'proxy-token-xyz',
    );
    assert.equal(geminiHeaders['x-goog-api-key'], 'proxy-token-xyz');
    assert.equal(geminiHeaders.Authorization, 'Bearer proxy-token-xyz');

    const cacheBadge = resolvePromptCacheStatus({
      config: {
        enabled: true,
        cacheSystemPrompt: true,
        cacheHistoryAtDepth: false,
        enableOnProxies: true,
        ttl: '5m',
      },
      activeModelMeta: {
        protocol: 'openai',
        connectionType: 'custom_endpoint',
        modelId: 'claude-sonnet-4-20250514',
        modelName: 'Claude Sonnet 4',
      },
      latestReplyMeta: {
        model: 'Claude Sonnet 4',
        tokenUsage: {
          promptTokens: 10000,
          cachedTokens: 8000,
          cacheWriteTokens: 0,
          completionTokens: 200,
        },
      },
    });
    assert.ok(cacheBadge);
    assert.equal(cacheBadge.state, 'hit');
    assert.ok(cacheBadge.modeSummary.startsWith('Ephemeral'));
  });

  await t.test('auto-discovers non-khanon proxy routes (gcp/gemini, gcp/claude, azure/openai) & supports custom route definitions', async () => {
    const gcpGeminiDesc = buildRouteDescriptorFromSuffix('/proxy/gcp/gemini');
    assert.equal(gcpGeminiDesc.id, 'gcp/gemini');
    assert.equal(gcpGeminiDesc.label, 'GCP Gemini');
    assert.equal(gcpGeminiDesc.family, 'gemini');
    assert.equal(gcpGeminiDesc.protocol, 'gemini');
    assert.equal(gcpGeminiDesc.modelsPath, '/v1beta/models');

    const customRoute = normalizeCustomRpRouteInput({
      path: 'https://vip.jewproxy.tech/proxy/gcp/gemini/v1beta/models',
      label: 'GCP Gemini',
    });
    assert.equal(customRoute.id, 'gcp/gemini');
    assert.equal(customRoute.suffix, '/proxy/gcp/gemini');
    assert.equal(customRoute.label, 'GCP Gemini');
    assert.equal(customRoute.protocol, 'gemini');
    assert.equal(formatRpRouteDisplayLabel('azure/openai'), 'Azure OpenAI');
    assert.equal(formatRpRouteDisplayLabel('gcp/claude'), 'GCP Claude');

    const mockNonKhanonFetch = makeMockFetch({
      'https://vip.example.tech/': {
        status: 200,
        body: [
          '<main id="providers">',
          '<div class="p"><div class="head"><span class="n">gcp gemini</span><button data-copy="https://vip.example.tech/proxy/gcp/gemini"></button></div>',
          '<div class="m"><span class="tag" data-model-id="gemini-2.5-pro" data-tip="2 active keys — 1,048,576-token context — thinking"></span></div></div>',
          '<div class="p dead"><div class="head"><span class="n">gcp claude</span><button data-copy="https://vip.example.tech/proxy/gcp/claude"></button></div>',
          '<div class="m"><span class="tag dead" data-model-id="claude-opus-4-5" data-tip="0 active keys — 200,000-token context — reasoning"></span></div></div>',
          '<div class="p"><div class="head"><span class="n">google ai</span><button data-copy="https://vip.example.tech/proxy/google-ai"></button></div></div>',
          '<div class="p"><div class="head"><span class="n">azure openai</span><button data-copy="https://vip.example.tech/proxy/azure/openai"></button></div></div>',
          '</main>',
        ].join(''),
      },
      'https://vip.example.tech/status': { status: 403, body: 'Cloudflare challenge' },
      'https://vip.example.tech/proxy/google-ai/v1beta/models': {
        status: 200,
        body: {
          models: [
            {
              name: 'models/gemini-2.5-pro',
              displayName: 'Gemini 2.5 Pro',
              supportedGenerationMethods: ['generateContent'],
            },
          ],
        },
      },
      'https://vip.example.tech/proxy/gcp/gemini/v1beta/models': {
        status: 200,
        body: {
          models: [
            {
              name: 'models/gemini-2.5-pro',
              displayName: 'Gemini 2.5 Pro',
              supportedGenerationMethods: ['generateContent'],
            },
          ],
        },
      },
      'https://vip.example.tech/proxy/gcp/claude/v1/models': {
        status: 200,
        body: { object: 'list', data: [] },
      },
      'https://vip.example.tech/proxy/azure/openai/v1/models': {
        status: 200,
        body: { data: [{ id: 'gpt-4.1', context_length: 1047576 }] },
      },
    });

    const detected = await detectAndFetchCustomEndpointModels({
      connection: {
        id: 'conn_vip_test',
        type: 'custom_endpoint',
        baseUrl: 'https://vip.example.tech',
        customRoutes: [{ id: 'my-lab/gemini', label: 'Lab Gemini', suffix: '/proxy/my-lab/gemini' }],
      },
      apiKey: 'vip-key',
      fetchFn: mockNonKhanonFetch,
    });

    assert.equal(detected.endpointMode, 'rp_proxy');
    assert.ok(detected.discoveredRoutes.includes('google-ai'));
    assert.ok(detected.discoveredRoutes.includes('gcp/gemini'));
    assert.ok(detected.discoveredRoutes.includes('gcp/claude'));
    assert.ok(detected.discoveredRoutes.includes('azure/openai'));
    assert.ok(detected.discoveredRoutes.includes('my-lab/gemini'));

    const gcpGeminiModel = detected.models.find((m) => m.routeId === 'gcp/gemini');
    const googleAiModel = detected.models.find((m) => m.routeId === 'google-ai');
    const gcpClaudeModel = detected.models.find((m) => m.routeId === 'gcp/claude');
    assert.ok(gcpGeminiModel);
    assert.ok(googleAiModel);
    assert.ok(gcpClaudeModel);
    assert.notEqual(gcpGeminiModel.id, googleAiModel.id);
    assert.equal(gcpClaudeModel.id, 'claude-opus-4-5');

    const storedConn = normalizeStoredConnection({
      id: 'conn_vip_test',
      type: 'custom_endpoint',
      endpointMode: 'rp_proxy',
      name: 'vip.example.tech',
      baseUrl: 'https://vip.example.tech',
      discoveredRoutes: detected.discoveredRoutes,
      customRoutes: [{ id: 'my-lab/gemini', label: 'Lab Gemini', suffix: '/proxy/my-lab/gemini' }],
      catalogModels: detected.models,
    });
    const routes = getConnectionRoutes(storedConn);
    assert.ok(routes.some((r) => r.id === 'my-lab/gemini' && r.isCustom === true));

    const builtList = buildConnectionModelsList(storedConn);
    const targetGcpGemini = resolveGenerationTargetFromConnection(
      storedConn,
      builtList,
      gcpGeminiModel.id,
    );
    assert.equal(targetGcpGemini.routeId, 'gcp/gemini');
    assert.equal(targetGcpGemini.protocol, 'gemini');
    assert.equal(
      targetGcpGemini.endpointUrl,
      'https://vip.example.tech/proxy/gcp/gemini/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse',
    );
  });
});
