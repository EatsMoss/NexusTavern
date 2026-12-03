import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPromptCachingBreakpoints,
  buildOpenAiPayload,
  buildAnthropicPayload,
  buildGeminiPayload,
  buildProviderRequestPayload,
  buildHeadersForProtocol,
  extractInBandProxyError,
  isGeminiFlexPayload,
  isServiceTierRejectionError,
  parseProtocolSseDataPayload,
  resolveRequestUrlForTarget,
  resolveUpstreamStreamEnabled,
  createUsageAccumulator,
  ingestChunkUsage,
  finalizeUsageAccumulator,
} from '../server/services/llmProviderAdapters.js';
import { resolveModelCapabilities } from '../server/services/modelCapabilities.js';
import { resolvePromptCacheStatus } from '../src/ui/organisms/PromptManager/promptGroupsModel.js';

test('promptCaching — Anthropic & OpenRouter Claude ephemeral breakpoint injection', async (t) => {
  const defaultCacheCfg = {
    enabled: true,
    cacheSystemPrompt: true,
    cacheHistoryAtDepth: true,
    historyDepth: 2,
    ttl: '5m',
    enableOnProxies: true,
  };

  await t.test('injects system & history breakpoints + 1h beta header on Anthropic protocol', () => {
    const payload = {
      model: 'claude-sonnet-4-20250514',
      system: 'You are Elowen.',
      messages: [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Greetings.' },
        { role: 'user', content: 'Tell me more.' },
      ],
    };
    applyPromptCachingBreakpoints(
      payload,
      { protocol: 'anthropic', upstreamModelId: 'claude-sonnet-4-20250514' },
      { ...defaultCacheCfg, ttl: '1h' },
    );

    assert.deepEqual(payload.system, [
      { type: 'text', text: 'You are Elowen.', cache_control: { type: 'ephemeral', ttl: '1h' } },
    ]);
    assert.deepEqual(payload.messages[0].content, [
      { type: 'text', text: 'Hello', cache_control: { type: 'ephemeral', ttl: '1h' } },
    ]);
    assert.equal(payload.messages[2].content, 'Tell me more.');
    assert.ok(payload._anthropicBetas.includes('extended-cache-ttl-2025-04-11'));
  });

  await t.test('injects cache_control for Claude on OpenRouter while leaving non-Claude OpenAI models untouched', () => {
    const claudeOrPayload = {
      model: 'anthropic/claude-3.7-sonnet',
      messages: [
        { role: 'system', content: 'System rules' },
        { role: 'user', content: 'Turn 1' },
        { role: 'assistant', content: 'Turn 2' },
        { role: 'user', content: 'Turn 3' },
      ],
    };
    applyPromptCachingBreakpoints(
      claudeOrPayload,
      {
        protocol: 'openai',
        endpointUrl: 'https://openrouter.ai/api/v1/chat/completions',
        upstreamModelId: 'anthropic/claude-3.7-sonnet',
      },
      defaultCacheCfg,
    );
    assert.ok(Array.isArray(claudeOrPayload.messages[0].content));
    assert.deepEqual(claudeOrPayload.messages[0].content[0].cache_control, { type: 'ephemeral' });
    assert.ok(Array.isArray(claudeOrPayload.messages[1].content));

    const deepseekPayload = {
      model: 'deepseek-chat',
      messages: [
        { role: 'system', content: 'System rules' },
        { role: 'user', content: 'Turn 1' },
      ],
    };
    applyPromptCachingBreakpoints(
      deepseekPayload,
      {
        protocol: 'openai',
        endpointUrl: 'https://api.deepseek.com/v1/chat/completions',
        upstreamModelId: 'deepseek-chat',
      },
      defaultCacheCfg,
    );
    assert.equal(deepseekPayload.messages[0].content, 'System rules');
  });

  await t.test('injects service_tier: "flex" and X-Server-Timeout: 600 on Gemini 2.5/3/4 models when Flex is selected', () => {
    const caps = resolveModelCapabilities({
      modelId: 'gemini-2.5-pro',
      protocol: 'gemini',
      routeId: 'google-ai',
      connectionType: 'official_api',
    });
    assert.equal(caps.samplers.service_tier, true);

    const target = {
      protocol: 'gemini',
      upstreamModelId: 'gemini-2.5-pro',
      supportsReasoning: true,
    };
    const compiledFlex = {
      charName: 'Elowen',
      messages: [
        { role: 'system', content: 'System prompt' },
        { role: 'user', content: 'Hello there' },
      ],
      samplers: {
        max_tokens: 1024,
        temperature: 1.0,
        top_p: 0.95,
        top_k: 40,
        seed: -1,
        use_makersuite_sysprompt: true,
        reasoning_effort: 'medium',
        show_thoughts: true,
        enable_web_search: false,
        gemini_service_tier: 'flex',
      },
    };

    const flexPayload = buildGeminiPayload(target, compiledFlex, caps, false);
    assert.equal(flexPayload.service_tier, 'flex');
    assert.equal(isGeminiFlexPayload(flexPayload), true);

    const flexHeaders = buildHeadersForProtocol(target, 'test-key', flexPayload, '');
    assert.equal(flexHeaders['X-Server-Timeout'], '600');

    // Vertex AI GCP Gemini route uses serviceTier: "SERVICE_TIER_FLEX"
    const gcpTarget = {
      protocol: 'gemini',
      routeId: 'gcp/gemini',
      upstreamModelId: 'gemini-3.8-flash',
      supportsReasoning: true,
    };
    const gcpFlexPayload = buildGeminiPayload(gcpTarget, compiledFlex, caps, false);
    assert.equal(gcpFlexPayload.serviceTier, 'SERVICE_TIER_FLEX');
    assert.equal(gcpFlexPayload.service_tier, undefined);
    assert.equal(isGeminiFlexPayload(gcpFlexPayload), true);
    const gcpFlexHeaders = buildHeadersForProtocol(gcpTarget, 'test-key', gcpFlexPayload, '');
    assert.equal(gcpFlexHeaders['X-Server-Timeout'], '600');

    // In-band proxy error detection & service_tier rejection recognition
    const proxyErrSse =
      'data: {"candidates":[{"content":{"parts":[{"text":"### **Proxy error (HTTP 400 Bad Request)**\\n\\n*Request is not valid. (Google AI rejected the request: Invalid value at \'generate_content_request.service_tier\' (type.googleapis.com/google.ai.generativelanguage.v1beta.ServiceTier), \\"SERVICE_TIER_FLEX\\")*\\n\\n```\\n{\\n  \\"error\\": {\\n    \\"message\\": \\"Request is not valid. (Google AI rejected the request: Invalid value at \'generate_content_request.service_tier\' (type.googleapis.com/google.ai.generativelanguage.v1beta.ServiceTier), \\\\\\"SERVICE_TIER_FLEX\\\\\\")\\",\\n    \\"type\\": \\"proxy_bad_request\\"\\n  }\\n}\\n```\\n\\n<!-- oai-proxy-error -->"}],"role":"model"},"finishReason":"Proxy error (HTTP 400 Bad Request)","index":0}]}';
    const inBand = extractInBandProxyError({
      errorHeader: 'Proxy error (HTTP 400 Bad Request)',
      statusHeader: '400',
      rawText: proxyErrSse,
    });
    assert.ok(inBand);
    assert.equal(inBand.status, 400);
    assert.match(inBand.message, /service_tier/i);
    assert.equal(isServiceTierRejectionError(inBand.status, inBand.message, proxyErrSse), true);

    // Usage accumulator captures actual serviceTier reported by Gemini
    const gemAcc = createUsageAccumulator('gemini');
    ingestChunkUsage(gemAcc, {
      usageMetadata: {
        promptTokenCount: 120,
        candidatesTokenCount: 40,
        serviceTier: 'flex',
      },
    });
    const gemUsage = finalizeUsageAccumulator(gemAcc);
    assert.equal(gemUsage.serviceTier, 'flex');

    const stdPayload = buildGeminiPayload(
      target,
      {
        ...compiledFlex,
        samplers: { ...compiledFlex.samplers, gemini_service_tier: 'standard' },
      },
      caps,
      false,
    );
    assert.equal(stdPayload.service_tier, undefined);

    const latestAliasCaps = resolveModelCapabilities({
      modelId: 'gemini-flash-latest',
      protocol: 'gemini',
      routeId: 'google-ai',
      connectionType: 'official_api',
    });
    assert.equal(latestAliasCaps.samplers.service_tier, true);

    const legacyCaps = resolveModelCapabilities({
      modelId: 'gemini-2.0-flash',
      protocol: 'gemini',
      routeId: 'google-ai',
      connectionType: 'official_api',
    });
    assert.equal(legacyCaps.samplers.service_tier, false);
  });

  await t.test('appends neutral "[Continue the roleplay naturally.]" trailing assistant guard when required', () => {
    const compiledTrailingAi = {
      charName: 'Elowen',
      messages: [
        { role: 'system', content: 'System prompt' },
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Greeting from AI.' },
      ],
      samplers: {
        max_tokens: 512,
        temperature: 1.0,
        top_p: 1.0,
        top_k: 0,
        seed: -1,
        use_sysprompt: true,
        claude_use_sysprompt: true,
        use_makersuite_sysprompt: true,
      },
    };

    const oaiCaps = resolveModelCapabilities({ modelId: 'gpt-4o', protocol: 'openai' });
    const oaiBody = buildOpenAiPayload(
      { protocol: 'openai', upstreamModelId: 'gpt-4o' },
      compiledTrailingAi,
      oaiCaps,
      false,
    );
    assert.equal(oaiBody.messages.at(-1).role, 'user');
    assert.equal(oaiBody.messages.at(-1).content, '[Continue the roleplay naturally.]');

    const claudeCaps = resolveModelCapabilities({ modelId: 'claude-sonnet-4-5', protocol: 'anthropic' });
    const claudeBody = buildAnthropicPayload(
      { protocol: 'anthropic', upstreamModelId: 'claude-sonnet-4-5' },
      compiledTrailingAi,
      claudeCaps,
      false,
    );
    assert.equal(claudeBody.messages.at(-1).role, 'user');
    assert.equal(claudeBody.messages.at(-1).content, '[Continue the roleplay naturally.]');

    const geminiCaps = resolveModelCapabilities({ modelId: 'gemini-2.5-pro', protocol: 'gemini' });
    const geminiBody = buildGeminiPayload(
      { protocol: 'gemini', upstreamModelId: 'gemini-2.5-pro' },
      compiledTrailingAi,
      geminiCaps,
      false,
    );
    assert.equal(geminiBody.contents.at(-1).role, 'user');
    assert.equal(geminiBody.contents.at(-1).parts[0].text, '[Continue the roleplay naturally.]');
  });

  await t.test('extracts exact prompt cache hit & write telemetry across Anthropic, OpenRouter/OpenAI/DeepSeek, and Gemini', () => {
    // 1. Anthropic SSE (`message_start` + `message_delta`)
    const anthAcc = createUsageAccumulator('anthropic');
    ingestChunkUsage(anthAcc, {
      type: 'message_start',
      message: {
        usage: {
          input_tokens: 420,
          cache_creation_input_tokens: 1800,
          cache_read_input_tokens: 14200,
          output_tokens: 1,
        },
      },
    });
    ingestChunkUsage(anthAcc, {
      type: 'message_delta',
      usage: { output_tokens: 312 },
    });
    const anthFinal = finalizeUsageAccumulator(anthAcc, 2);
    assert.deepEqual(anthFinal, {
      promptTokens: 16420,
      cachedTokens: 14200,
      cacheWriteTokens: 1800,
      completionTokens: 312,
      breakpointsInjected: 2,
      reportedByProvider: true,
    });

    // 2. OpenRouter / OpenAI (`prompt_tokens_details.cached_tokens` + `cache_write_tokens`)
    const oaiAcc = createUsageAccumulator('openai');
    ingestChunkUsage(oaiAcc, {
      choices: [],
      usage: {
        prompt_tokens: 18500,
        completion_tokens: 245,
        prompt_tokens_details: {
          cached_tokens: 15100,
          cache_write_tokens: 0,
        },
      },
    });
    assert.deepEqual(finalizeUsageAccumulator(oaiAcc, 2), {
      promptTokens: 18500,
      cachedTokens: 15100,
      cacheWriteTokens: 0,
      completionTokens: 245,
      breakpointsInjected: 2,
      reportedByProvider: true,
    });

    // 3. DeepSeek (`prompt_cache_hit_tokens`)
    const dsAcc = createUsageAccumulator('openai');
    ingestChunkUsage(dsAcc, {
      usage: {
        prompt_tokens: 9600,
        completion_tokens: 190,
        prompt_cache_hit_tokens: 8192,
      },
    });
    assert.deepEqual(finalizeUsageAccumulator(dsAcc, 0), {
      promptTokens: 9600,
      cachedTokens: 8192,
      cacheWriteTokens: 0,
      completionTokens: 190,
      breakpointsInjected: 0,
      reportedByProvider: true,
    });

    // 4. Google Gemini (`usageMetadata.cachedContentTokenCount`)
    const gemAcc = createUsageAccumulator('gemini');
    ingestChunkUsage(gemAcc, {
      usageMetadata: {
        promptTokenCount: 24000,
        cachedContentTokenCount: 19500,
        candidatesTokenCount: 280,
        thoughtsTokenCount: 120,
      },
    });
    assert.deepEqual(finalizeUsageAccumulator(gemAcc, 0), {
      promptTokens: 24000,
      cachedTokens: 19500,
      cacheWriteTokens: 0,
      completionTokens: 400,
      breakpointsInjected: 0,
      reportedByProvider: true,
    });
  });

  await t.test('resolves contextual M3 PromptManager cache chip only when cache hit or write is active', () => {
    const hitStatus = resolvePromptCacheStatus({
      config: { enabled: true, cacheSystemPrompt: true, cacheHistoryAtDepth: true, historyDepth: 2, ttl: '5m' },
      activeModelMeta: { protocol: 'anthropic', modelId: 'claude-sonnet-4-5', modelName: 'Claude Sonnet 4.5' },
      latestReplyMeta: {
        model: 'Claude Sonnet 4.5',
        tokenUsage: {
          promptTokens: 16800,
          cachedTokens: 14200,
          cacheWriteTokens: 1800,
          completionTokens: 300,
          breakpointsInjected: 2,
          reportedByProvider: true,
        },
      },
    });
    assert.equal(hitStatus.state, 'hit');
    assert.equal(hitStatus.tone, 'hit');
    assert.equal(hitStatus.label, '14.2k (85%)');
    assert.equal(hitStatus.uncachedTokens, 800);

    const writeStatus = resolvePromptCacheStatus({
      config: { enabled: true, cacheSystemPrompt: true, cacheHistoryAtDepth: false, ttl: '1h' },
      activeModelMeta: { protocol: 'anthropic', modelId: 'claude-opus-4', modelName: 'Claude Opus 4' },
      latestReplyMeta: {
        model: 'Claude Opus 4',
        tokenUsage: {
          promptTokens: 12400,
          cachedTokens: 0,
          cacheWriteTokens: 12000,
          completionTokens: 210,
          breakpointsInjected: 1,
          reportedByProvider: true,
        },
      },
    });
    assert.equal(writeStatus.state, 'write');
    assert.equal(writeStatus.tone, 'write');
    assert.equal(writeStatus.label, 'Write 12k');

    // Contextual suppression: returns null when 0 tokens cached, idle, or disabled
    assert.equal(
      resolvePromptCacheStatus({
        config: { enabled: true },
        activeModelMeta: { protocol: 'gemini', modelId: 'gemini-4-argon' },
        latestReplyMeta: {
          model: 'Gemini 4 Argon',
          tokenUsage: {
            promptTokens: 39457,
            cachedTokens: 0,
            cacheWriteTokens: 0,
            completionTokens: 1151,
            breakpointsInjected: 0,
            reportedByProvider: true,
          },
        },
      }),
      null,
    );

    assert.equal(
      resolvePromptCacheStatus({
        config: { enabled: false },
        activeModelMeta: { protocol: 'anthropic', modelId: 'claude-sonnet-4' },
        latestReplyMeta: null,
      }),
      null,
    );
  });

  await t.test('supports 3-state streaming modes: On, Off (SSE), and Off (No SSE) across OpenAI, Anthropic & Gemini', () => {
    assert.equal(resolveUpstreamStreamEnabled({ stream: true, upstream_non_streaming: false }), true);
    assert.equal(resolveUpstreamStreamEnabled({ stream: false, upstream_non_streaming: false }), true);
    assert.equal(resolveUpstreamStreamEnabled({ stream: false, upstream_non_streaming: true }), false);

    const baseCompiled = {
      charName: 'Elowen',
      messages: [
        { role: 'system', content: 'System rules' },
        { role: 'user', content: 'Hello' },
      ],
      samplers: {
        max_tokens: 512,
        temperature: 1.0,
        top_p: 1.0,
        top_k: 0,
        seed: -1,
        use_sysprompt: true,
        claude_use_sysprompt: true,
        use_makersuite_sysprompt: true,
        stream: false,
        upstream_non_streaming: true,
      },
    };

    const oaiTarget = {
      protocol: 'openai',
      routeId: 'openai',
      upstreamModelId: 'gpt-4o',
      endpointUrl: 'https://api.openai.com/v1/chat/completions',
    };
    const oaiCaps = resolveModelCapabilities({ modelId: 'gpt-4o', protocol: 'openai' });
    const oaiNoSse = buildProviderRequestPayload(oaiTarget, baseCompiled, oaiCaps, false);
    assert.equal(oaiNoSse.stream, false);
    assert.equal('stream_options' in oaiNoSse, false);
    assert.equal(
      buildHeadersForProtocol(oaiTarget, 'sk-test', oaiNoSse).Accept,
      'application/json',
    );

    const oaiBufferedSse = buildProviderRequestPayload(
      oaiTarget,
      { ...baseCompiled, samplers: { ...baseCompiled.samplers, upstream_non_streaming: false } },
      oaiCaps,
      false,
    );
    assert.equal(oaiBufferedSse.stream, true);
    assert.deepEqual(oaiBufferedSse.stream_options, { include_usage: true });
    assert.equal(
      buildHeadersForProtocol(oaiTarget, 'sk-test', oaiBufferedSse).Accept,
      'text/event-stream, application/json',
    );

    const claudeTarget = {
      protocol: 'anthropic',
      upstreamModelId: 'claude-sonnet-4-5',
      endpointUrl: 'https://api.anthropic.com/v1/messages',
    };
    const claudeCaps = resolveModelCapabilities({ modelId: 'claude-sonnet-4-5', protocol: 'anthropic' });
    const claudeNoSse = buildProviderRequestPayload(claudeTarget, baseCompiled, claudeCaps, false);
    assert.equal(claudeNoSse.stream, false);

    // Non-streaming Anthropic JSON (`type: 'message'`, `content: [...]`) parsing
    const anthReasoning = [];
    const anthText = [];
    parseProtocolSseDataPayload(
      'anthropic',
      {
        id: 'msg_123',
        type: 'message',
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'Let me think...' },
          { type: 'text', text: 'Hello from Anthropic JSON!' },
        ],
      },
      (r) => anthReasoning.push(r),
      (t) => anthText.push(t),
    );
    assert.deepEqual(anthReasoning, ['Let me think...']);
    assert.deepEqual(anthText, ['Hello from Anthropic JSON!']);

    const geminiTarget = {
      protocol: 'gemini',
      upstreamModelId: 'gemini-2.5-pro',
      endpointUrl:
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse',
    };
    const geminiCaps = resolveModelCapabilities({ modelId: 'gemini-2.5-pro', protocol: 'gemini' });
    const geminiNoSse = buildProviderRequestPayload(geminiTarget, baseCompiled, geminiCaps, false);
    assert.equal(
      resolveRequestUrlForTarget(geminiTarget, geminiNoSse),
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent',
    );
  });
});
