import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LOCAL_LLM_PRESETS,
  OFFICIAL_API_PROVIDERS,
  OFFICIAL_BY_ID,
  isLocalEndpointUrl,
  ensureEndpointProtocol,
  deriveConnectionNameFromUrl,
  inferReasoningFlag,
  inferModelFamily,
} from '../server/services/apiHubProviders.js';
import {
  detectAndFetchCustomEndpointModels,
  fetchModelsForProtocolUrl,
  scanLocalLlmServers,
} from '../server/services/modelFetcher.js';
import {
  buildOpenAiPayload,
  parseProtocolSseDataPayload,
} from '../server/services/llmProviderAdapters.js';
import {
  createInlineThinkSplitter,
  isSyntheticThinkPrefill,
  normalizeCustomThinkingTags,
} from '../server/services/llmReasoningParser.js';
import {
  normalizeStoredConnection,
  resolveGenerationTargetFromConnection,
} from '../server/services/apiHubStore.js';
import { resolveModelCapabilities } from '../server/services/modelCapabilities.js';
import { resolveModelCapabilities as resolveClientCaps } from '../src/core/models/modelCapabilities.js';
import { resolveCanonicalModelFamily } from '../src/core/presets/promptModelFilter.js';

function makeMockFetch(routesMap, capturedRequests = null) {
  return async (url, options = {}) => {
    if (capturedRequests) {
      capturedRequests.push({ url: String(url), headers: options.headers || {} });
    }
    const key = String(url).split('?')[0];
    const handler = routesMap[url] || routesMap[key];
    if (!handler) {
      return {
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ error: { message: 'Not Found' } }),
      };
    }
    const res = typeof handler === 'function' ? await handler(url, options) : handler;
    return {
      ok: (res.status ?? 200) >= 200 && (res.status ?? 200) < 300,
      status: res.status ?? 200,
      text: async () =>
        typeof res.body === 'string' ? res.body : JSON.stringify(res.body ?? {}),
    };
  };
}

test('modern local LLM support — presets, LAN detection, Ollama fallback, context metadata & scan', async (t) => {
  await t.test('recognizes localhost, LAN RFC1918, Tailscale, .local and derives friendly local server names', () => {
    assert.ok(LOCAL_LLM_PRESETS.some((p) => p.id === 'ollama' && p.defaultPort === 11434));
    assert.ok(LOCAL_LLM_PRESETS.some((p) => p.id === 'lmstudio' && p.defaultPort === 1234));
    assert.ok(LOCAL_LLM_PRESETS.some((p) => p.id === 'llamacpp' && p.defaultPort === 8080));
    assert.ok(LOCAL_LLM_PRESETS.some((p) => p.id === 'vllm' && p.defaultPort === 8000));
    assert.ok(LOCAL_LLM_PRESETS.some((p) => p.id === 'koboldcpp' && p.defaultPort === 5001));
    assert.ok(LOCAL_LLM_PRESETS.some((p) => p.id === 'tabby' && p.defaultPort === 5000));

    for (const url of [
      'localhost:11434',
      'http://127.0.0.1:1234/v1',
      '192.168.1.42:11434/v1',
      '10.0.0.8:8000/v1',
      '172.16.4.2:8080/v1',
      '100.88.12.5:11434/v1',
      'my-rig.local:1234/v1',
      'host.docker.internal:11434/v1',
    ]) {
      assert.equal(isLocalEndpointUrl(url), true, `Expected ${url} to be local`);
    }
    assert.equal(isLocalEndpointUrl('https://api.openai.com/v1'), false);
    assert.equal(ensureEndpointProtocol('192.168.1.42:11434/v1'), 'http://192.168.1.42:11434/v1');
    assert.equal(ensureEndpointProtocol('api.openai.com/v1'), 'https://api.openai.com/v1');

    assert.equal(deriveConnectionNameFromUrl('http://localhost:11434/v1'), 'Ollama');
    assert.equal(deriveConnectionNameFromUrl('http://localhost:1234/v1'), 'LM Studio');
    assert.equal(deriveConnectionNameFromUrl('http://192.168.1.50:8080/v1'), 'llama.cpp');
    assert.equal(deriveConnectionNameFromUrl('http://127.0.0.1:8000/v1'), 'vLLM');
    assert.equal(deriveConnectionNameFromUrl('http://localhost:5001/v1'), 'KoboldCpp');
    assert.equal(deriveConnectionNameFromUrl('http://localhost:5000/v1'), 'TabbyAPI');
  });

  await t.test('skips RP proxy scraping on local servers, parses LM Studio context lengths & supports Ollama /api/tags fallback', async () => {
    const requests = [];
    const mockLmStudio = makeMockFetch(
      {
        'http://localhost:1234/v1/models': {
          status: 200,
          body: {
            data: [
              {
                id: 'qwen3-32b-instruct',
                max_context_length: 131072,
                loaded_context_length: 32768,
              },
            ],
          },
        },
      },
      requests,
    );

    const lmRes = await detectAndFetchCustomEndpointModels({
      connection: { id: 'conn_lm', type: 'custom_endpoint', baseUrl: 'http://localhost:1234' },
      fetchFn: mockLmStudio,
    });
    assert.equal(lmRes.endpointMode, 'direct');
    assert.equal(lmRes.resolvedBaseUrl, 'http://localhost:1234/v1');
    assert.equal(lmRes.models.length, 1);
    assert.equal(lmRes.models[0].maxContextLength, 131072);
    assert.equal(lmRes.models[0].lockedContextLength, 32768);
    assert.equal(lmRes.models[0].reasoning, true);
    assert.ok(!requests.some((r) => r.url.endsWith('/status')), 'Should not scrape /status on local host');

    const mockOllamaTags = makeMockFetch({
      'http://localhost:11434/api/tags': {
        status: 200,
        body: {
          models: [{ name: 'gpt-oss:20b' }, { name: 'llama3.3:70b' }],
        },
      },
    });
    const ollamaRes = await detectAndFetchCustomEndpointModels({
      connection: { id: 'conn_ol', type: 'custom_endpoint', baseUrl: 'http://localhost:11434' },
      fetchFn: mockOllamaTags,
    });
    assert.equal(ollamaRes.endpointMode, 'direct');
    assert.equal(ollamaRes.resolvedBaseUrl, 'http://localhost:11434/v1');
    assert.equal(ollamaRes.models.length, 2);
    assert.equal(inferReasoningFlag('gpt-oss:20b'), true);
    assert.equal(inferReasoningFlag('kimi-k2-thinking'), true);
    assert.equal(inferReasoningFlag('magistral-medium-latest'), true);
  });

  await t.test('scanLocalLlmServers detects running servers, model counts, and auth-protected servers', async () => {
    const mockScanFetch = makeMockFetch({
      'http://localhost:11434/v1/models': {
        status: 200,
        body: { data: [{ id: 'qwen3:32b' }, { id: 'gemma3:27b' }] },
      },
      'http://localhost:5000/v1/models': {
        status: 401,
        body: { error: { message: 'API key required' } },
      },
    });

    const servers = await scanLocalLlmServers(mockScanFetch, 500);
    const ollama = servers.find((s) => s.id === 'ollama');
    const tabby = servers.find((s) => s.id === 'tabby');
    const lmStudio = servers.find((s) => s.id === 'lmstudio');

    assert.equal(ollama.online, true);
    assert.equal(ollama.modelCount, 2);
    assert.equal(ollama.requiresAuth, false);

    assert.equal(tabby.online, true);
    assert.equal(tabby.requiresAuth, true);

    assert.equal(lmStudio.online, false);
  });
});

test('official API keys support — expanded providers, protocol auth headers & OpenAI max_completion_tokens', async (t) => {
  await t.test('includes modern official providers with key placeholders and icons', () => {
    for (const id of [
      'openai',
      'claude',
      'makersuite',
      'deepseek',
      'xai',
      'openrouter',
      'mistralai',
      'groq',
      'moonshot',
      'zai',
      'togetherai',
      'fireworks',
      'cohere',
      'perplexity',
    ]) {
      const p = OFFICIAL_BY_ID.get(id);
      assert.ok(p, `Missing official provider: ${id}`);
      assert.ok(p.defaultBaseUrl, `Missing defaultBaseUrl for ${id}`);
      assert.ok(p.keyPlaceholder, `Missing keyPlaceholder for ${id}`);
    }
    assert.equal(OFFICIAL_API_PROVIDERS.length >= 14, true);
  });

  await t.test('omits Authorization Bearer on official Gemini and Anthropic model catalog fetches', async () => {
    const captured = [];
    const mockFetch = makeMockFetch(
      {
        'https://generativelanguage.googleapis.com/v1beta/models': {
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
        'https://api.anthropic.com/v1/models': {
          status: 200,
          body: {
            data: [{ id: 'claude-sonnet-4-5-20250929', display_name: 'Claude Sonnet 4.5' }],
          },
        },
      },
      captured,
    );

    const gemModels = await fetchModelsForProtocolUrl({
      endpointUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
      protocol: 'gemini',
      apiKey: 'AIzaSy-test-key',
      isOfficialApi: true,
      fetchFn: mockFetch,
    });
    assert.equal(gemModels.length, 1);
    assert.equal(captured[0].headers['x-goog-api-key'], 'AIzaSy-test-key');
    assert.equal(captured[0].headers.Authorization, undefined);

    const claudeModels = await fetchModelsForProtocolUrl({
      endpointUrl: 'https://api.anthropic.com/v1/models',
      protocol: 'anthropic',
      apiKey: 'sk-ant-test-key',
      isOfficialApi: true,
      fetchFn: mockFetch,
    });
    assert.equal(claudeModels.length, 1);
    assert.equal(captured[1].headers['x-api-key'], 'sk-ant-test-key');
    assert.equal(captured[1].headers.Authorization, undefined);
  });

  await t.test('uses max_completion_tokens for official OpenAI reasoning & GPT-5 models', () => {
    const compiled = {
      messages: [{ role: 'user', content: 'Hello' }],
      samplers: { max_tokens: 2048, temperature: 0.7, stream: true },
    };

    const gpt5Caps = resolveModelCapabilities({
      modelId: 'gpt-5',
      protocol: 'openai',
      connectionType: 'official_api',
    });
    const gpt5Body = buildOpenAiPayload(
      {
        upstreamModelId: 'gpt-5',
        connectionType: 'official_api',
        endpointUrl: 'https://api.openai.com/v1/chat/completions',
      },
      compiled,
      gpt5Caps,
    );
    assert.equal(gpt5Body.max_completion_tokens, 2048);
    assert.equal('max_tokens' in gpt5Body, false);

    const gpt41Caps = resolveModelCapabilities({
      modelId: 'gpt-4.1',
      protocol: 'openai',
      connectionType: 'official_api',
    });
    const gpt41Body = buildOpenAiPayload(
      {
        upstreamModelId: 'gpt-4.1',
        connectionType: 'official_api',
        endpointUrl: 'https://api.openai.com/v1/chat/completions',
      },
      compiled,
      gpt41Caps,
    );
    assert.equal(gpt41Body.max_tokens, 2048);
    assert.equal('max_completion_tokens' in gpt41Body, false);
  });
});

test('ApiHubModal UI — flat layout without nested SettingsCard/SettingsGroup and 3 connection modes', () => {
  const modalSource = readFileSync(
    new URL('../src/features/api-hub/ApiHubModal.jsx', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(modalSource, /SettingsCard|SettingsGroup/);
  assert.match(modalSource, /value:\s*'official_api'/);
  assert.match(modalSource, /value:\s*'local_llm'/);
  assert.match(modalSource, /value:\s*'custom_endpoint'/);
  assert.match(modalSource, /scanLocalLlmServers/);
});

test('popular local LLMs — Qwen, Gemma 3/4, DeepSeek-R1, Magistral, GPT-OSS, GLM, Phi, MiniMax', async (t) => {
  await t.test('parses inline reasoning tags for Magistral, Gemma 4, and OpenThoughts + Ollama delta.thinking', () => {
    const cases = [
      { raw: '[THINK]Magistral plan.[/THINK]\nHello!', reasoning: 'Magistral plan.', text: 'Hello!' },
      { raw: '<thought>Gemma 4 thought.</thought>\nAnswer.', reasoning: 'Gemma 4 thought.', text: 'Answer.' },
      { raw: '<|thought|>Token thought.<|/thought|>Reply.', reasoning: 'Token thought.', text: 'Reply.' },
      { raw: '<|begin_of_thought|>Step 1.<|end_of_thought|>\nDone.', reasoning: 'Step 1.', text: 'Done.' },
    ];
    for (const c of cases) {
      let reasoning = '';
      let text = '';
      const splitter = createInlineThinkSplitter({
        onReasoning: (d) => { reasoning += d; },
        onText: (d) => { text += d; },
      });
      for (const ch of c.raw) splitter.push(ch);
      splitter.finish();
      assert.deepEqual({ reasoning, text }, { reasoning: c.reasoning, text: c.text });
    }

    assert.equal(isSyntheticThinkPrefill({ role: 'assistant', content: '[THINK]\n[/THINK]' }), true);
    assert.equal(isSyntheticThinkPrefill({ role: 'assistant', content: '<thought> </thought>' }), true);

    let ollamaReason = '';
    let ollamaText = '';
    parseProtocolSseDataPayload(
      'openai',
      { choices: [{ delta: { thinking: 'Step by step', content: 'Final answer' } }] },
      (r) => { ollamaReason += r; },
      (txt) => { ollamaText += txt; },
    );
    assert.equal(ollamaReason, 'Step by step');
    assert.equal(ollamaText, 'Final answer');
  });

  await t.test('enables local samplers & reasoning properly for Gemma, DeepSeek-R1, Magistral, GPT-OSS, Qwen', () => {
    // Gemma 4 local
    for (const resolveCaps of [resolveModelCapabilities, resolveClientCaps]) {
      const gemma4 = resolveCaps({ modelId: 'gemma4:26b', protocol: 'openai', connectionType: 'custom_endpoint' });
      assert.equal(gemma4.profileId, 'gemma');
      assert.equal(gemma4.samplers.min_p, true);
      assert.equal(gemma4.samplers.top_k, true);
      assert.equal(gemma4.samplers.repetition_penalty, true);
      assert.equal(gemma4.samplers.reasoning_effort, true);

      // Local DeepSeek-R1 distill gets temperature/top_p/min_p; official DeepSeek API keeps them off
      const localR1 = resolveCaps({ modelId: 'deepseek-r1:32b', protocol: 'openai', connectionType: 'custom_endpoint' });
      assert.equal(localR1.samplers.temperature, true);
      assert.equal(localR1.samplers.top_p, true);
      assert.equal(localR1.samplers.min_p, true);
      assert.equal(localR1.samplers.repetition_penalty, true);

      const officialR1 = resolveCaps({ modelId: 'deepseek-reasoner', protocol: 'openai', connectionType: 'official_api' });
      assert.equal(officialR1.samplers.temperature, false);
      assert.equal(officialR1.samplers.top_p, false);

      // Local Magistral gets Mistral profile + local samplers + reasoning_effort
      const localMagistral = resolveCaps({ modelId: 'magistral:24b', protocol: 'openai', connectionType: 'custom_endpoint' });
      assert.equal(localMagistral.profileId, 'mistral');
      assert.equal(localMagistral.samplers.min_p, true);
      assert.equal(localMagistral.samplers.top_k, true);
      assert.equal(localMagistral.samplers.reasoning_effort, true);

      // Local GPT-OSS gets extended local samplers despite starting with "gpt-"
      const gptOss = resolveCaps({ modelId: 'gpt-oss:20b', protocol: 'openai', connectionType: 'custom_endpoint' });
      assert.equal(gptOss.samplers.min_p, true);
      assert.equal(gptOss.samplers.top_k, true);
      assert.equal(gptOss.samplers.repetition_penalty, true);
    }

    assert.equal(inferModelFamily('magistral:24b'), 'mistral');
    assert.equal(inferModelFamily('qwen3.5:27b'), 'qwen');
    assert.equal(inferModelFamily('glm-4.5-air'), 'glm');
    assert.equal(inferModelFamily('phi-4-mini'), 'phi');
    assert.equal(inferModelFamily('minimax-m1'), 'minimax');
    assert.equal(inferReasoningFlag('gemma4:26b'), true);
    assert.equal(inferReasoningFlag('qwen3.8:27b'), true);
    assert.equal(inferReasoningFlag('glm-5'), true);
    assert.equal(resolveCanonicalModelFamily('magistral:24b'), 'mistral');
    assert.equal(resolveCanonicalModelFamily('phi-4-mini'), 'phi');
    assert.equal(resolveCanonicalModelFamily('minimax-m1'), 'minimax');
  });

  await t.test('future-proofs unknown/next-gen models with version ranges, universal_local mode & custom thinking tags', () => {
    // Future Gemma 5, Qwen 5, GLM 6 automatically recognized
    assert.equal(inferReasoningFlag('gemma-5-27b'), true);
    assert.equal(inferReasoningFlag('qwen5-32b'), true);
    assert.equal(inferReasoningFlag('glm-6-flash'), true);
    assert.equal(
      resolveModelCapabilities({ modelId: 'gemma-5-27b', protocol: 'openai', connectionType: 'custom_endpoint' })
        .samplers.reasoning_effort,
      true,
    );

    // Universal Local mode unlocks all samplers & reasoning for any arbitrary model name
    for (const resolveCaps of [resolveModelCapabilities, resolveClientCaps]) {
      const unlocked = resolveCaps({
        modelId: 'future-brand-x-99b',
        protocol: 'openai',
        connectionType: 'custom_endpoint',
        capabilityMode: 'universal_local',
      });
      assert.equal(unlocked.profileId, 'universal_local');
      assert.equal(unlocked.samplers.temperature, true);
      assert.equal(unlocked.samplers.top_p, true);
      assert.equal(unlocked.samplers.top_k, true);
      assert.equal(unlocked.samplers.min_p, true);
      assert.equal(unlocked.samplers.top_a, true);
      assert.equal(unlocked.samplers.repetition_penalty, true);
      assert.equal(unlocked.samplers.reasoning_effort, true);
    }

    // User-defined custom thinking tags split streaming output cleanly
    let customReason = '';
    let customText = '';
    const customSplitter = createInlineThinkSplitter({
      onReasoning: (d) => { customReason += d; },
      onText: (d) => { customText += d; },
      customTags: [{ open: '<|gemma5_think|>', close: '<|/gemma5_think|>' }],
    });
    for (const ch of '<|gemma5_think|>Future reasoning.<|/gemma5_think|>\nHello future!') {
      customSplitter.push(ch);
    }
    customSplitter.finish();
    assert.equal(customReason, 'Future reasoning.');
    assert.equal(customText, 'Hello future!');
    assert.equal(normalizeCustomThinkingTags({ open: '<x>', close: '' }), null);

    // Stored connection & generation target preserve capabilityMode and customThinkingTags
    const conn = normalizeStoredConnection({
      id: 'conn_future',
      type: 'custom_endpoint',
      name: 'My Rig',
      baseUrl: 'http://192.168.1.50:11434/v1',
      capabilityMode: 'universal_local',
      customThinkingTags: { open: '<|gemma5_think|>', close: '<|/gemma5_think|>' },
      catalogModels: [{ id: 'gemma5:27b', name: 'gemma5:27b' }],
    });
    assert.equal(conn.capabilityMode, 'universal_local');
    assert.deepEqual(conn.customThinkingTags, { open: '<|gemma5_think|>', close: '<|/gemma5_think|>' });

    const target = resolveGenerationTargetFromConnection(conn, conn.catalogModels, 'gemma5:27b');
    assert.equal(target.capabilityMode, 'universal_local');
    assert.deepEqual(target.customThinkingTags, { open: '<|gemma5_think|>', close: '<|/gemma5_think|>' });
  });
});
