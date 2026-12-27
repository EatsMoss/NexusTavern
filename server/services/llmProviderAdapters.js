import { executeWithConnectionKeyFailover } from './apiHubStore.js';
import { DecisionError } from '../../src/core/api/decisionContract.js';
import { isSyntheticThinkPrefill } from './llmReasoningParser.js';
import {
  DEFAULT_GEMINI_SAFETY_SETTINGS,
  applyAdditionalBodyParameters,
  applyAdditionalRequestHeaders,
} from '../../src/core/presets/additionalParameters.js';
import { detectGeminiFilterRefusal } from '../../src/core/refusal/refusalEngine.js';

export const CONNECT_TIMEOUT_MS = 45000;
export const NON_STREAM_CONNECT_TIMEOUT_MS = 300000;
export const FLEX_CONNECT_TIMEOUT_MS = 600000;

export function resolveUpstreamStreamEnabled(samplers = {}) {
  return !(samplers?.stream === false && samplers?.upstream_non_streaming === true);
}

export function resolveRequestUrlForTarget(target, payload) {
  const baseUrl = String(target?.endpointUrl || '');
  if (!baseUrl || target?.protocol !== 'gemini') return baseUrl;
  const isNonStreamGemini =
    payload && payload._upstreamStream === false;
  if (!isNonStreamGemini) return baseUrl;
  return baseUrl.replace(/:streamGenerateContent(?:\?alt=sse)?/i, ':generateContent');
}

export function formatOpenAiTurnContent(text, images = []) {
  if (!Array.isArray(images) || images.length === 0) {
    return text;
  }
  const parts = [];
  if (text) {
    parts.push({ type: 'text', text });
  }
  for (const img of images) {
    if (img?.mimeType && img?.base64Data) {
      const detail =
        img.detail === 'low' || img.detail === 'high' ? img.detail : undefined;
      parts.push({
        type: 'image_url',
        image_url: {
          url: `data:${img.mimeType};base64,${img.base64Data}`,
          ...(detail ? { detail } : {}),
        },
      });
    }
  }
  return parts.length > 0 ? parts : text;
}

export function formatAnthropicTurnContent(text, images = []) {
  if (!Array.isArray(images) || images.length === 0) {
    return text;
  }
  const blocks = [];
  for (const img of images) {
    if (img?.mimeType && img?.base64Data) {
      blocks.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: img.mimeType,
          data: img.base64Data,
        },
      });
    }
  }
  if (text) {
    blocks.push({ type: 'text', text });
  }
  return blocks.length > 0 ? blocks : text;
}

export function sanitizeMessagesForCapabilities(
  rawMessages,
  caps,
  { continueMode, allowContinuePrefill = false },
) {
  const list = Array.isArray(rawMessages)
    ? rawMessages.map((m) => ({
        ...m,
        role: m.role === 'assistant' ? 'assistant' : m.role === 'user' ? 'user' : 'system',
        content: String(m.content ?? ''),
        images: Array.isArray(m.images) ? m.images : [],
      }))
    : [];

  const allowTrailing = Boolean(
    caps.allowTrailingAssistant || (continueMode && allowContinuePrefill),
  );

  if (!allowTrailing) {
    while (list.length > 0 && isSyntheticThinkPrefill(list[list.length - 1])) {
      list.pop();
    }
    if (list.length > 0 && list[list.length - 1].source === 'continueNudge') {
      list[list.length - 1].role = 'user';
    }
    if (list.length > 0 && list[list.length - 1].role === 'assistant') {
      list.push({
        role: 'user',
        content: continueMode
          ? '[Continue your previous message seamlessly from where it left off without repeating yourself.]'
          : '[Continue the roleplay naturally.]',
        source: 'trailingAssistantGuard',
      });
    }
  }

  return list;
}

export function resolveOpenAiReasoningEffort(effortRaw, target, showThoughts = true) {
  const effort = String(effortRaw || 'auto')
    .trim()
    .toLowerCase();
  const routeLower = String(target?.routeId || '').toLowerCase();
  const endpointLower = String(target?.endpointUrl || '').toLowerCase();
  const isOpenRouter =
    routeLower.includes('openrouter') || endpointLower.includes('openrouter.ai');
  const modelLower = String(target?.upstreamModelId || '').toLowerCase();
  const isGpt5 = modelLower.startsWith('gpt-5') || modelLower.includes('/gpt-5');
  const isClaude = modelLower.includes('claude') || routeLower.includes('claude');
  const isGemini = modelLower.includes('gemini') || routeLower.includes('gemini');
  const isOpenAiReasoning =
    /^(?:o1|o3|o4)(?:[-_]|$)/i.test(modelLower) ||
    modelLower.includes('/o1') ||
    modelLower.includes('/o3') ||
    modelLower.includes('/o4');
  const isGrok = routeLower === 'xai' || modelLower.includes('grok');

  if (!showThoughts) {
    if (isOpenRouter) {
      return isGemini && modelLower.includes('pro') ? 'low' : 'none';
    }
    if (isGpt5) return 'minimal';
    if (isGemini) return modelLower.includes('pro') ? 'low' : 'minimal';
    if (isClaude) return undefined;
    if (isOpenAiReasoning || isGrok) return 'low';
    return undefined;
  }

  if (!effort || effort === 'auto') return undefined;

  if (effort === 'min') {
    if (isOpenRouter || isGpt5) return 'minimal';
    return 'low';
  }
  if (effort === 'max') {
    return 'high';
  }
  if (['low', 'medium', 'high', 'minimal', 'none'].includes(effort)) {
    return effort;
  }
  return undefined;
}

export function calculateClaudeThinkingConfig(
  maxTokens,
  effortRaw,
  caps,
  showThoughts = true,
) {
  if (!showThoughts) return null;
  const effort = String(effortRaw || 'auto')
    .trim()
    .toLowerCase();
  if (!effort || effort === 'auto' || !caps.isClaudeThinkingCapable) {
    return null;
  }

  if (caps.isClaudeAdaptive) {
    const mapped = effort === 'min' ? 'low' : effort;
    if (['low', 'medium', 'high', 'max'].includes(mapped)) {
      return { mode: 'adaptive', effort: mapped };
    }
    return null;
  }

  let budget;
  switch (effort) {
    case 'min':
      budget = 1024;
      break;
    case 'low':
      budget = Math.floor(maxTokens * 0.1);
      break;
    case 'medium':
      budget = Math.floor(maxTokens * 0.25);
      break;
    case 'high':
      budget = Math.floor(maxTokens * 0.5);
      break;
    case 'max':
      budget = Math.floor(maxTokens * 0.95);
      break;
    default:
      return null;
  }
  budget = Math.max(1024, budget);
  return { mode: 'budget', budgetTokens: budget };
}

export function calculateGeminiThinkingConfig(
  maxTokens,
  effortRaw,
  modelId = '',
  includeThoughts = true,
) {
  const m = String(modelId || '').toLowerCase();
  const effort = String(effortRaw || 'auto')
    .trim()
    .toLowerCase();
  const isGemini3 = m.includes('gemini-3') || m.includes('/gemini-3') || m.startsWith('3.');
  const isPro = m.includes('pro');

  const cfg = { includeThoughts: Boolean(includeThoughts) };

  if (!includeThoughts) {
    if (isGemini3) {
      cfg.thinkingLevel = isPro ? 'LOW' : 'MINIMAL';
      return cfg;
    }
    cfg.thinkingBudget = isPro ? 128 : 0;
    return cfg;
  }

  if (isGemini3) {
    if (effort === 'min') cfg.thinkingLevel = isPro ? 'LOW' : 'MINIMAL';
    else if (effort === 'low') cfg.thinkingLevel = 'LOW';
    else if (effort === 'medium') cfg.thinkingLevel = isPro ? 'HIGH' : 'MEDIUM';
    else if (effort === 'high' || effort === 'max') cfg.thinkingLevel = 'HIGH';
    return cfg;
  }

  if (!effort || effort === 'auto') {
    return cfg;
  }

  let budget = -1;
  if (effort === 'min') {
    budget = isPro ? 128 : 0;
  } else if (effort === 'low') {
    budget = Math.max(isPro ? 128 : 0, Math.floor(maxTokens * 0.1));
  } else if (effort === 'medium') {
    budget = Math.max(isPro ? 128 : 0, Math.floor(maxTokens * 0.25));
  } else if (effort === 'high') {
    budget = Math.max(isPro ? 128 : 0, Math.floor(maxTokens * 0.5));
  } else if (effort === 'max') {
    budget = isPro ? 32768 : 24576;
  }

  if (budget >= 0) {
    cfg.thinkingBudget = Math.min(budget, isPro ? 32768 : 24576);
  }
  return cfg;
}

export function buildOpenAiPayload(target, compiled, caps, continueMode = false) {
  const { samplers } = compiled;
  const isClaudeProfile =
    caps.profileId === 'claude_45_plus' || caps.profileId === 'claude_legacy';
  const isGeminiProfile = caps.profileId === 'gemini';
  const useSysPrompt =
    typeof samplers.use_sysprompt === 'boolean'
      ? samplers.use_sysprompt
      : isClaudeProfile
        ? samplers.claude_use_sysprompt !== false
        : isGeminiProfile
          ? samplers.use_makersuite_sysprompt !== false
          : true;
  const allowContinuePrefill = Boolean(continueMode && samplers.continue_prefill);
  const sanitized = sanitizeMessagesForCapabilities(compiled.messages, caps, {
    charName: compiled.charName,
    continueMode,
    allowContinuePrefill,
  });

  let messages = [];
  if (caps.strictAlternation) {
    const systemLead = [];
    const dialogue = [];
    let seenDialogue = false;
    for (const m of sanitized) {
      const text = m.content.trim();
      const imgs = Array.isArray(m.images) ? m.images : [];
      if (!text && imgs.length === 0) continue;
      const isLeadingSystem =
        m.role === 'system' &&
        useSysPrompt &&
        !seenDialogue &&
        imgs.length === 0 &&
        m.source !== 'newChatPrompt' &&
        m.source !== 'dialogueExamples';
      if (isLeadingSystem) {
        systemLead.push(text);
      } else {
        seenDialogue = true;
        const role =
          m.role === 'assistant' ||
          (m.source === 'dialogueExamples' && m.name === 'example_assistant')
            ? 'assistant'
            : 'user';
        if (dialogue.length > 0 && dialogue[dialogue.length - 1].role === role) {
          const prev = dialogue[dialogue.length - 1];
          prev.text = prev.text && text ? `${prev.text}\n\n${text}` : prev.text || text;
          prev.images.push(...imgs);
        } else {
          dialogue.push({ role, text, images: [...imgs] });
        }
      }
    }
    if (dialogue.length === 0 || dialogue[0].role !== 'user') {
      dialogue.unshift({ role: 'user', text: '[Start roleplay]', images: [] });
    }
    if (
      !caps.allowTrailingAssistant &&
      !allowContinuePrefill &&
      dialogue[dialogue.length - 1]?.role === 'assistant'
    ) {
      dialogue.push({
        role: 'user',
        text: continueMode
          ? '[Continue your previous message seamlessly without repeating yourself.]'
          : '[Continue the roleplay naturally.]',
        images: [],
      });
    }
    if (systemLead.length > 0) {
      messages.push({ role: 'system', content: systemLead.join('\n\n') });
    }
    messages.push(
      ...dialogue.map((d) => ({
        role: d.role,
        content: formatOpenAiTurnContent(d.text, d.images),
      })),
    );
  } else {
    messages = sanitized
      .filter((m) => m.content.trim().length > 0 || (m.images && m.images.length > 0))
      .map((m) => ({
        role: !useSysPrompt && m.role === 'system' ? 'user' : m.role,
        ...(m.name ? { name: m.name } : {}),
        content: formatOpenAiTurnContent(m.content, m.images),
      }));
  }

  const upstreamStream = resolveUpstreamStreamEnabled(samplers);

  const body = {
    model: target.upstreamModelId,
    messages,
    stream: upstreamStream,
    max_tokens: samplers.max_tokens,
  };

  if (caps.samplers.temperature) {
    body.temperature = Number(
      Math.min(caps.maxTemperature, Math.max(0, samplers.temperature)).toFixed(2),
    );
  }
  if (caps.samplers.top_p) {
    body.top_p = samplers.top_p;
  }
  if (caps.samplers.top_k && samplers.top_k > 0) {
    body.top_k = samplers.top_k;
  }
  if (caps.samplers.min_p && samplers.min_p > 0) {
    body.min_p = samplers.min_p;
  }
  if (caps.samplers.top_a && samplers.top_a > 0) {
    body.top_a = samplers.top_a;
  }
  if (caps.samplers.frequency_penalty && samplers.frequency_penalty) {
    body.frequency_penalty = samplers.frequency_penalty;
  }
  if (caps.samplers.presence_penalty && samplers.presence_penalty) {
    body.presence_penalty = samplers.presence_penalty;
  }
  if (caps.samplers.repetition_penalty && samplers.repetition_penalty > 1) {
    body.repetition_penalty = samplers.repetition_penalty;
  }
  if (caps.samplers.seed && Number.isInteger(samplers.seed) && samplers.seed >= 0) {
    body.seed = samplers.seed;
  }
  if (caps.samplers.reasoning_effort) {
    const resolvedEffort = resolveOpenAiReasoningEffort(
      samplers.reasoning_effort,
      target,
      samplers.show_thoughts !== false,
    );
    if (resolvedEffort) {
      body.reasoning_effort = resolvedEffort;
    }
  }
  if (
    caps.samplers.verbosity &&
    ['low', 'medium', 'high'].includes(samplers.verbosity)
  ) {
    body.verbosity = samplers.verbosity;
  }
  const isOpenRouterTarget =
    String(target?.routeId || '').toLowerCase().includes('openrouter') ||
    String(target?.endpointUrl || '').toLowerCase().includes('openrouter.ai');

  if (samplers.enable_web_search && isOpenRouterTarget) {
    body.plugins = [{ id: 'web' }];
  }
  if (isOpenRouterTarget && caps.profileId === 'gemini') {
    body.safety_settings = DEFAULT_GEMINI_SAFETY_SETTINGS.map((s) => ({ ...s }));
  }

  const endpointLower = String(target?.endpointUrl || '').toLowerCase();
  const routeLower = String(target?.routeId || '').toLowerCase();
  const supportsStreamUsageOption =
    isOpenRouterTarget ||
    routeLower === 'openai' ||
    routeLower === 'deepseek' ||
    routeLower === 'xai' ||
    routeLower === 'moonshot' ||
    routeLower === 'zai' ||
    routeLower === 'vertex' ||
    routeLower === 'vertex-ai' ||
    endpointLower.includes('api.openai.com') ||
    endpointLower.includes('api.deepseek.com') ||
    endpointLower.includes('api.x.ai') ||
    endpointLower.includes('api.moonshot');

  if (body.stream !== false && supportsStreamUsageOption) {
    body.stream_options = { include_usage: true };
  }

  return body;
}

export function buildAnthropicPayload(target, compiled, caps, continueMode = false) {
  const { samplers } = compiled;
  const useSysPrompt =
    typeof samplers.use_sysprompt === 'boolean'
      ? samplers.use_sysprompt
      : samplers.claude_use_sysprompt !== false;
  const claudeThinking = calculateClaudeThinkingConfig(
    samplers.max_tokens,
    samplers.reasoning_effort,
    caps,
    samplers.show_thoughts !== false,
  );
  const allowContinuePrefill = Boolean(
    continueMode && samplers.continue_prefill && !claudeThinking && !caps.isClaudeAdaptive,
  );

  const sanitized = sanitizeMessagesForCapabilities(compiled.messages, caps, {
    charName: compiled.charName,
    continueMode,
    allowContinuePrefill,
  });

  const systemParts = [];
  const rawTurns = [];
  let seenDialogue = false;

  for (const m of sanitized) {
    const text = String(m.content ?? '').trim();
    const imgs = Array.isArray(m.images) ? m.images : [];
    if (!text && imgs.length === 0) continue;
    const isLeadingSystem =
      m.role === 'system' &&
      useSysPrompt &&
      !seenDialogue &&
      imgs.length === 0 &&
      m.source !== 'newChatPrompt' &&
      m.source !== 'dialogueExamples';
    if (isLeadingSystem) {
      systemParts.push(text);
    } else {
      seenDialogue = true;
      const role =
        m.role === 'assistant' ||
        (m.source === 'dialogueExamples' && m.name === 'example_assistant')
          ? 'assistant'
          : 'user';
      if (rawTurns.length > 0 && rawTurns[rawTurns.length - 1].role === role) {
        const prev = rawTurns[rawTurns.length - 1];
        prev.text = prev.text && text ? `${prev.text}\n\n${text}` : prev.text || text;
        prev.images.push(...imgs);
      } else {
        rawTurns.push({ role, text, images: [...imgs] });
      }
    }
  }

  if (rawTurns.length === 0 || rawTurns[0].role !== 'user') {
    rawTurns.unshift({ role: 'user', text: '[Start roleplay]', images: [] });
  }
  const forbidTrailingAssistant =
    Boolean(claudeThinking) || (!caps.allowTrailingAssistant && !allowContinuePrefill);
  if (forbidTrailingAssistant && rawTurns[rawTurns.length - 1]?.role === 'assistant') {
    rawTurns.push({
      role: 'user',
      text: continueMode
        ? '[Continue your previous message seamlessly without repeating yourself.]'
        : '[Continue the roleplay naturally.]',
      images: [],
    });
  }

  const upstreamStream = resolveUpstreamStreamEnabled(samplers);

  const body = {
    model: target.upstreamModelId,
    max_tokens: samplers.max_tokens,
    stream: upstreamStream,
    messages: rawTurns.map((t) => ({
      role: t.role,
      content: formatAnthropicTurnContent(t.text, t.images),
    })),
  };

  if (caps.samplers.temperature) {
    body.temperature = Number(Math.min(1, Math.max(0, samplers.temperature)).toFixed(2));
  }
  if (systemParts.length > 0) {
    body.system = systemParts.join('\n\n');
  }
  if (caps.samplers.top_k && samplers.top_k > 0) {
    body.top_k = samplers.top_k;
  }

  const anthropicBetas = [];
  if (claudeThinking?.mode === 'adaptive') {
    body.thinking = { type: 'adaptive' };
    body.output_config = { ...(body.output_config || {}), effort: claudeThinking.effort };
    delete body.top_k;
  } else if (claudeThinking?.mode === 'budget') {
    const budgetTokens = claudeThinking.budgetTokens;
    if (body.max_tokens <= budgetTokens) {
      body.max_tokens = budgetTokens + Math.max(1024, samplers.max_tokens);
    }
    body.thinking = {
      type: 'enabled',
      budget_tokens: budgetTokens,
    };
    delete body.temperature;
    delete body.top_p;
    delete body.top_k;
  }

  if (
    caps.samplers.verbosity &&
    ['low', 'medium', 'high'].includes(samplers.verbosity) &&
    !body.output_config?.effort
  ) {
    anthropicBetas.push('effort-2025-11-24');
    body.output_config = { ...(body.output_config || {}), effort: samplers.verbosity };
  }

  if (caps.samplers.web_search && samplers.enable_web_search) {
    body.tools = [{ type: 'web_search_20250305', name: 'web_search' }];
  }

  if (anthropicBetas.length > 0) {
    Object.defineProperty(body, '_anthropicBetas', {
      value: anthropicBetas,
      enumerable: false,
    });
  }

  return body;
}

export function buildGeminiPayload(target, compiled, caps, continueMode = false) {
  const { samplers } = compiled;
  const useSysPrompt =
    typeof samplers.use_sysprompt === 'boolean'
      ? samplers.use_sysprompt
      : samplers.use_makersuite_sysprompt !== false;
  const sanitized = sanitizeMessagesForCapabilities(compiled.messages, caps, {
    charName: compiled.charName,
    continueMode,
  });

  const systemParts = [];
  const contents = [];
  let seenDialogue = false;

  for (const m of sanitized) {
    const text = String(m.content ?? '').trim();
    const imgs = Array.isArray(m.images) ? m.images : [];
    if (!text && imgs.length === 0) continue;
    const isLeadingSystem =
      m.role === 'system' &&
      useSysPrompt &&
      !seenDialogue &&
      imgs.length === 0 &&
      m.source !== 'newChatPrompt' &&
      m.source !== 'dialogueExamples';
    if (isLeadingSystem) {
      systemParts.push({ text });
    } else {
      seenDialogue = true;
      const role =
        m.role === 'assistant' ||
        (m.source === 'dialogueExamples' && m.name === 'example_assistant')
          ? 'model'
          : 'user';
      const turnParts = [];
      for (const img of imgs) {
        if (img?.mimeType && img?.base64Data) {
          turnParts.push({
            inlineData: {
              mimeType: img.mimeType,
              data: img.base64Data,
            },
          });
        }
      }
      if (text) {
        turnParts.push({ text });
      }
      if (turnParts.length === 0) continue;
      if (contents.length > 0 && contents[contents.length - 1].role === role) {
        contents[contents.length - 1].parts.push(...turnParts);
      } else {
        contents.push({ role, parts: turnParts });
      }
    }
  }

  if (contents.length === 0 || contents[0].role !== 'user') {
    contents.unshift({ role: 'user', parts: [{ text: '[Start roleplay]' }] });
  }
  if (!caps.allowTrailingAssistant && contents[contents.length - 1]?.role === 'model') {
    contents.push({
      role: 'user',
      parts: [
        {
          text: continueMode
            ? '[Continue your previous message seamlessly without repeating yourself.]'
            : '[Continue the roleplay naturally.]',
        },
      ],
    });
  }

  const generationConfig = {
    maxOutputTokens: samplers.max_tokens,
  };
  if (caps.samplers.temperature) {
    generationConfig.temperature = Number(
      Math.min(caps.maxTemperature, Math.max(0, samplers.temperature)).toFixed(2),
    );
  }
  if (caps.samplers.top_p) {
    generationConfig.topP = samplers.top_p;
  }
  if (caps.samplers.top_k && samplers.top_k > 0) {
    generationConfig.topK = samplers.top_k;
  }
  if (caps.samplers.seed && Number.isInteger(samplers.seed) && samplers.seed >= 0) {
    generationConfig.seed = samplers.seed;
  }
  if (
    caps.samplers.reasoning_effort &&
    (target.supportsReasoning ||
      samplers.show_thoughts === false ||
      (samplers.reasoning_effort && samplers.reasoning_effort !== 'auto'))
  ) {
    generationConfig.thinkingConfig = calculateGeminiThinkingConfig(
      samplers.max_tokens,
      samplers.reasoning_effort,
      target.upstreamModelId,
      samplers.show_thoughts !== false,
    );
  } else if (samplers.show_thoughts !== false && target.supportsReasoning) {
    generationConfig.thinkingConfig = { includeThoughts: true };
  }

  const body = {
    contents,
    generationConfig,
    safetySettings: DEFAULT_GEMINI_SAFETY_SETTINGS.map((s) => ({ ...s })),
  };

  if (caps.samplers.web_search && samplers.enable_web_search) {
    body.tools = [{ google_search: {} }];
  }

  if (systemParts.length > 0) {
    body.systemInstruction = { parts: systemParts };
  }

  if (caps.samplers?.service_tier && samplers.gemini_service_tier === 'flex') {
    const isVertexGcpGeminiRoute =
      String(target?.routeId || '').trim().toLowerCase() === 'gcp/gemini';
    if (isVertexGcpGeminiRoute) {
      body.serviceTier = 'SERVICE_TIER_FLEX';
    } else {
      body.service_tier = 'flex';
    }
  }

  return body;
}

export function isGeminiFlexPayload(payload) {
  if (!payload || typeof payload !== 'object') return false;
  const rawTier = String(payload.service_tier ?? payload.serviceTier ?? '')
    .trim()
    .toLowerCase();
  return rawTier === 'flex' || rawTier === 'service_tier_flex';
}

export function normalizeGeminiServiceTierValue(raw) {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  if (!clean) return null;
  if (clean === 'flex' || clean === 'service_tier_flex') return 'flex';
  if (clean === 'standard' || clean === 'service_tier_standard') return 'standard';
  if (clean === 'priority' || clean === 'service_tier_priority') return 'priority';
  if (clean === 'unspecified' || clean === 'service_tier_unspecified') return 'unspecified';
  return clean;
}

function attachCacheControlToTurnContent(content, cacheCtrl) {
  if (typeof content === 'string') {
    if (!content) return content;
    return [{ type: 'text', text: content, cache_control: cacheCtrl }];
  }
  if (Array.isArray(content) && content.length > 0) {
    const cloned = content.map((part) => (part && typeof part === 'object' ? { ...part } : part));
    for (let i = cloned.length - 1; i >= 0; i -= 1) {
      if (cloned[i] && typeof cloned[i] === 'object') {
        cloned[i] = { ...cloned[i], cache_control: cacheCtrl };
        break;
      }
    }
    return cloned;
  }
  return content;
}

/**
 * Injects real provider-supported Prompt Caching (`cache_control: { type: 'ephemeral' }`)
 * breakpoints into Anthropic and Claude-on-OpenRouter / Proxy payloads.
 * Leaves non-Claude OpenAI-compatible endpoints untouched to avoid HTTP 400 schema errors.
 */
export function applyPromptCachingBreakpoints(payload, target, promptCaching) {
  if (!payload || !promptCaching?.enabled) return payload;

  const isOneHour = promptCaching.ttl === '1h';
  const cacheCtrl = isOneHour ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' };
  const depth = Math.max(1, Math.min(12, Number(promptCaching.historyDepth) || 2));
  let breakpointsCount = 0;

  const recordBreakpointsCount = (count) => {
    if (count > 0) {
      Object.defineProperty(payload, '_cacheBreakpointsCount', {
        value: count,
        enumerable: false,
        configurable: true,
      });
    }
  };

  if (target?.protocol === 'anthropic') {
    if (promptCaching.cacheSystemPrompt && typeof payload.system === 'string' && payload.system) {
      payload.system = [{ type: 'text', text: payload.system, cache_control: cacheCtrl }];
      breakpointsCount += 1;
    }
    if (
      promptCaching.cacheHistoryAtDepth &&
      Array.isArray(payload.messages) &&
      payload.messages.length >= 2
    ) {
      const targetIdx = Math.max(0, payload.messages.length - 1 - depth);
      const turn = payload.messages[targetIdx];
      if (turn) {
        payload.messages[targetIdx] = {
          ...turn,
          content: attachCacheControlToTurnContent(turn.content, cacheCtrl),
        };
        breakpointsCount += 1;
      }
    }
    if (isOneHour) {
      const prevBetas = Array.isArray(payload._anthropicBetas) ? payload._anthropicBetas : [];
      if (!prevBetas.includes('extended-cache-ttl-2025-04-11')) {
        Object.defineProperty(payload, '_anthropicBetas', {
          value: [...prevBetas, 'extended-cache-ttl-2025-04-11'],
          enumerable: false,
          configurable: true,
        });
      }
    }
    recordBreakpointsCount(breakpointsCount);
    return payload;
  }

  // OpenAI-compatible route: apply `cache_control` only when routing to a Claude model
  // on OpenRouter or an opt-in Reverse/Custom Proxy.
  if (target?.protocol === 'openai' && Array.isArray(payload.messages)) {
    const modelLower = String(target?.upstreamModelId || '').toLowerCase();
    const isClaudeModel = modelLower.includes('claude');
    if (!isClaudeModel) return payload;

    const endpointLower = String(target?.endpointUrl || '').toLowerCase();
    const routeLower = String(target?.routeId || '').toLowerCase();
    const isOpenRouter =
      endpointLower.includes('openrouter.ai') || routeLower.includes('openrouter');
    const isProxy =
      target?.connectionType === 'custom_endpoint' ||
      target?.connectionType === 'oai_proxy' ||
      target?.connectionType === 'rp_proxy' ||
      target?.connectionType === 'custom';

    if (!isOpenRouter && !(isProxy && promptCaching.enableOnProxies)) {
      return payload;
    }

    const oaiCacheCtrl = { type: 'ephemeral' };
    if (promptCaching.cacheSystemPrompt) {
      const sysIdx = payload.messages.findIndex((m) => m?.role === 'system');
      if (sysIdx !== -1) {
        payload.messages[sysIdx] = {
          ...payload.messages[sysIdx],
          content: attachCacheControlToTurnContent(payload.messages[sysIdx].content, oaiCacheCtrl),
        };
        breakpointsCount += 1;
      }
    }
    if (promptCaching.cacheHistoryAtDepth && payload.messages.length >= 3) {
      const targetIdx = Math.max(1, payload.messages.length - 1 - depth);
      if (payload.messages[targetIdx] && payload.messages[targetIdx].role !== 'system') {
        payload.messages[targetIdx] = {
          ...payload.messages[targetIdx],
          content: attachCacheControlToTurnContent(
            payload.messages[targetIdx].content,
            oaiCacheCtrl,
          ),
        };
        breakpointsCount += 1;
      }
    }
    recordBreakpointsCount(breakpointsCount);
  }

  return payload;
}

function toolParts(protocol, blocks) {
  return blocks.map(({ type, text, value, mimeType, data }) => {
    if (type === 'text' || type === 'json') {
      const content = type === 'json' ? JSON.stringify(value) : text;
      return protocol === 'gemini' ? { text: content } : { type: 'text', text: content };
    }
    if (protocol === 'gemini') return { inlineData: { mimeType, data } };
    const format = protocol === 'anthropic'
      ? formatAnthropicTurnContent : formatOpenAiTurnContent;
    return format('', [{ mimeType, base64Data: data }])[0];
  });
}

export function readToolArguments(protocol, result, name) {
  if (protocol === 'gemini') {
    const parts = result?.candidates?.[0]?.content?.parts ?? [];
    const calls = parts.filter((part) => part.functionCall);
    if (calls.length === 1 && calls[0].functionCall.name === name) {
      return calls[0].functionCall.args;
    }
  } else if (protocol === 'anthropic') {
    const calls = result?.content?.filter((part) => part.type === 'tool_use') ?? [];
    if (calls.length === 1 && calls[0].name === name) return calls[0].input;
  } else {
    const calls = result?.choices?.[0]?.message?.tool_calls;
    if (calls?.length === 1 && calls[0].type === 'function' &&
        calls[0].function?.name === name) {
      try {
        return JSON.parse(calls[0].function.arguments);
      } catch (cause) {
        throw new DecisionError('Invalid JSON in tool response arguments.', 502, { cause });
      }
    }
  }
  throw new DecisionError(`Expected one ${name} call in the response.`, 502);
}

export function buildProviderRequestPayload(target, compiled, caps, continueMode = false) {
  const payload =
    target.protocol === 'anthropic'
      ? buildAnthropicPayload(target, compiled, caps, continueMode)
      : target.protocol === 'gemini'
        ? buildGeminiPayload(target, compiled, caps, continueMode)
        : buildOpenAiPayload(target, compiled, caps, continueMode);

  if (compiled.tool) {
    const { name, description, parameters } = compiled.tool;
    const blocks = compiled.messages.at(-1).blocks;
    if (target.protocol === 'gemini') {
      if (blocks) payload.contents.at(-1).parts = toolParts('gemini', blocks);
      payload.tools = [{ functionDeclarations: [
        { name, description, parametersJsonSchema: parameters },
      ] }];
      payload.toolConfig = { functionCallingConfig: {
        mode: 'ANY', allowedFunctionNames: [name],
      } };
    } else {
      if (blocks) payload.messages.at(-1).content = toolParts(target.protocol, blocks);
      if (target.protocol === 'anthropic') {
        payload.tools = [{ name, description, input_schema: parameters }];
        payload.tool_choice = { type: 'tool', name, disable_parallel_tool_use: true };
      } else {
        payload.tools = [{ type: 'function', function: compiled.tool }];
        payload.tool_choice = { type: 'function', function: { name } };
      }
    }
  }

  const upstreamStream = resolveUpstreamStreamEnabled(compiled?.samplers);
  Object.defineProperty(payload, '_upstreamStream', {
    value: upstreamStream,
    enumerable: false,
    configurable: true,
  });

  applyPromptCachingBreakpoints(payload, target, compiled.promptCaching);

  applyAdditionalBodyParameters(payload, {
    includeRaw: compiled.samplers.custom_include_body,
    excludeRaw: compiled.samplers.custom_exclude_body,
    protocol: target.protocol,
  });

  if (target.protocol === 'openai' && payload.stream === false && 'stream_options' in payload) {
    delete payload.stream_options;
  }

  return payload;
}

export function buildHeadersForProtocol(
  target,
  apiKey,
  payload = null,
  customIncludeHeadersRaw = '',
) {
  const isNonStreamRequest =
    payload?._upstreamStream === false || payload?.stream === false;
  const headers = {
    'Content-Type': 'application/json',
    Accept: isNonStreamRequest
      ? 'application/json'
      : 'text/event-stream, application/json',
  };

  if (target.protocol === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
    if (Array.isArray(payload?._anthropicBetas) && payload._anthropicBetas.length > 0) {
      headers['anthropic-beta'] = payload._anthropicBetas.join(',');
    }
    if (apiKey) {
      headers['x-api-key'] = apiKey;
      if (target.connectionType !== 'official_api') {
        headers.Authorization = `Bearer ${apiKey}`;
      }
    }
  } else if (target.protocol === 'gemini') {
    if (isGeminiFlexPayload(payload)) {
      headers['X-Server-Timeout'] = '600';
    }
    if (apiKey) {
      headers['x-goog-api-key'] = apiKey;
      if (target.connectionType !== 'official_api') {
        headers.Authorization = `Bearer ${apiKey}`;
      }
    }
  } else {
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    headers['HTTP-Referer'] = 'https://nexustavern.local';
    headers['X-Title'] = 'NexusTavern';
  }

  applyAdditionalRequestHeaders(headers, customIncludeHeadersRaw);

  return headers;
}

function extractEmbeddedProxyErrorDetails(text = '') {
  const str = String(text || '');
  if (!str) return null;

  let bodyJson = null;
  const codeBlockMatch = str.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/i);
  if (codeBlockMatch?.[1]) {
    try {
      bodyJson = JSON.parse(codeBlockMatch[1]);
    } catch {
      bodyJson = null;
    }
  }

  const italicMatch = str.match(/\n\*([^*\r\n]+)\*\s*(?:\r?\n|$)/);
  const statusFromHeading = str.match(/Proxy error\s*\(HTTP\s*(\d{3})[^)]*\)/i);
  const status = statusFromHeading ? Number(statusFromHeading[1]) || 400 : 400;
  const message =
    bodyJson?.error?.message ||
    (typeof bodyJson?.error === 'string' ? bodyJson.error : '') ||
    bodyJson?.proxy_note ||
    italicMatch?.[1]?.trim() ||
    statusFromHeading?.[0] ||
    'Proxy error';

  return {
    status,
    message,
    bodyJson,
  };
}

export function extractInBandProxyError({
  errorHeader = '',
  statusHeader = '',
  rawText = '',
  parsedJson = null,
} = {}) {
  const cleanHeader = String(errorHeader || '').trim();
  const cleanStatusHeader = Number(statusHeader) || 0;

  let jsonObj = parsedJson;
  const trimmedText = String(rawText || '').trim();
  if (!jsonObj && trimmedText) {
    const sseDataMatch = trimmedText.match(/(?:^|\r?\n)\s*data:\s*(\{[\s\S]*\})\s*$/);
    const jsonCandidate = sseDataMatch?.[1] || (trimmedText.startsWith('{') ? trimmedText : '');
    if (jsonCandidate) {
      try {
        jsonObj = JSON.parse(jsonCandidate);
      } catch {
        jsonObj = null;
      }
    }
  }

  const candidate = Array.isArray(jsonObj?.candidates) ? jsonObj.candidates[0] : null;
  const choice = Array.isArray(jsonObj?.choices) ? jsonObj.choices[0] : null;
  const finishReason = String(
    candidate?.finishReason || choice?.finish_reason || '',
  ).trim();
  const candidateText = Array.isArray(candidate?.content?.parts)
    ? candidate.content.parts.map((p) => p?.text || '').join('\n')
    : String(choice?.message?.content || choice?.delta?.content || '');

  const hasInBandMarker =
    Boolean(cleanHeader) ||
    cleanStatusHeader >= 400 ||
    /^Proxy error\b/i.test(finishReason) ||
    candidateText.includes('<!-- oai-proxy-error -->') ||
    trimmedText.includes('<!-- oai-proxy-error -->');

  if (!hasInBandMarker) return null;

  const embedded = extractEmbeddedProxyErrorDetails(candidateText || trimmedText);
  const headerStatusMatch = (cleanHeader || finishReason).match(/HTTP\s*(\d{3})/i);
  const status =
    cleanStatusHeader >= 400
      ? cleanStatusHeader
      : headerStatusMatch
        ? Number(headerStatusMatch[1]) || 400
        : embedded?.status || 400;

  const message =
    embedded?.message ||
    jsonObj?.error?.message ||
    cleanHeader ||
    finishReason ||
    `Proxy error (HTTP ${status})`;

  return {
    status,
    message,
    bodyJson: embedded?.bodyJson || jsonObj || null,
  };
}

export function isServiceTierRejectionError(_status = 0, message = '', rawText = '') {
  const combined = `${message || ''} ${rawText || ''}`.toLowerCase();
  if (!combined) return false;
  return (
    combined.includes('service_tier') ||
    combined.includes('servicetier') ||
    combined.includes('service tier') ||
    combined.includes('service_tier_flex')
  );
}

export function parseProtocolSseDataPayload(protocol, json, emitNativeReasoning, pushRawText) {
  if (!json || typeof json !== 'object') return;

  if (json.error) {
    const msg =
      typeof json.error === 'string'
        ? json.error
        : json.error.message || JSON.stringify(json.error);
    const err = new Error(msg);
    const filterHit = detectGeminiFilterRefusal({ error: json.error, message: msg });
    if (filterHit) {
      err.filterBlock = filterHit.matchedFilter;
    }
    throw err;
  }

  const inBandErr = extractInBandProxyError({ parsedJson: json });
  if (inBandErr) {
    const err = new Error(inBandErr.message);
    err.httpStatus = inBandErr.status;
    err.bodyJson = inBandErr.bodyJson;
    throw err;
  }

  if (protocol === 'anthropic') {
    if (json.type === 'error' && json.error) {
      throw new Error(json.error.message || 'Anthropic stream error');
    }
    if (json.type === 'content_block_start' && json.content_block) {
      if (json.content_block.type === 'thinking' && json.content_block.thinking) {
        emitNativeReasoning(String(json.content_block.thinking));
      } else if (json.content_block.type === 'text' && json.content_block.text) {
        pushRawText(String(json.content_block.text));
      }
    } else if (json.type === 'content_block_delta' && json.delta) {
      if (json.delta.type === 'thinking_delta' && json.delta.thinking) {
        emitNativeReasoning(String(json.delta.thinking));
      } else if (json.delta.type === 'text_delta' && json.delta.text) {
        pushRawText(String(json.delta.text));
      }
    } else if (Array.isArray(json.content)) {
      for (const block of json.content) {
        if (!block || typeof block !== 'object') continue;
        if (block.type === 'thinking' && block.thinking) {
          emitNativeReasoning(String(block.thinking));
        } else if (block.type === 'text' && block.text) {
          pushRawText(String(block.text));
        }
      }
    }
    return;
  }

  if (protocol === 'gemini') {
    const geminiFilterHit = detectGeminiFilterRefusal(json);
    if (geminiFilterHit) {
      const err = new Error(
        `Gemini blocked generation (${geminiFilterHit.matchedFilter})`,
      );
      err.filterBlock = geminiFilterHit.matchedFilter;
      throw err;
    }
    if (json.promptFeedback?.blockReason) {
      throw new Error(`Gemini blocked prompt: ${json.promptFeedback.blockReason}`);
    }
    const candidate = Array.isArray(json.candidates) ? json.candidates[0] : null;
    if (!candidate) return;
    const parts = Array.isArray(candidate.content?.parts) ? candidate.content.parts : [];
    let hasBodyText = false;
    for (const part of parts) {
      if (!part || typeof part.text !== 'string' || !part.text) continue;
      if (part.thought === true) {
        emitNativeReasoning(part.text);
      } else {
        hasBodyText = true;
        pushRawText(part.text);
      }
    }
    if (
      !hasBodyText &&
      candidate.finishReason &&
      !['STOP', 'MAX_TOKENS', 'FINISH_REASON_UNSPECIFIED'].includes(candidate.finishReason)
    ) {
      throw new Error(`Gemini stopped generation (${candidate.finishReason})`);
    }
    return;
  }

  // OpenAI-compatible & TextGen SSE (`choices[0].delta`, `choices[0].message`, or `choices[0].text`)
  const oaiFilterHit = detectGeminiFilterRefusal(json);
  if (oaiFilterHit) {
    const err = new Error(`Generation blocked (${oaiFilterHit.matchedFilter})`);
    err.filterBlock = oaiFilterHit.matchedFilter;
    throw err;
  }

  const choice = Array.isArray(json.choices) ? json.choices[0] : null;
  if (!choice) return;
  const delta = choice.delta || choice.message || {};

  const nativeReason =
    delta.reasoning_content ?? delta.reasoning ?? delta.thought ?? null;
  if (typeof nativeReason === 'string' && nativeReason.length > 0) {
    emitNativeReasoning(nativeReason);
  }

  if (typeof delta.content === 'string' && delta.content.length > 0) {
    pushRawText(delta.content);
  } else if (Array.isArray(delta.content)) {
    for (const block of delta.content) {
      if (!block) continue;
      if ((block.type === 'thinking' || block.type === 'reasoning') && block.text) {
        emitNativeReasoning(String(block.text));
      } else if (typeof block.text === 'string' && block.text) {
        pushRawText(block.text);
      }
    }
  } else if (typeof choice.text === 'string' && choice.text.length > 0) {
    pushRawText(choice.text);
  }
}

export async function openUpstreamStreamWithFailover(
  target,
  payload,
  signal,
  customIncludeHeadersRaw = '',
) {
  const initiallyRequestedFlex = target?.protocol === 'gemini' && isGeminiFlexPayload(payload);
  if (initiallyRequestedFlex && payload && typeof payload === 'object') {
    Object.defineProperty(payload, '_requestedGeminiServiceTier', {
      value: 'flex',
      enumerable: false,
      configurable: true,
      writable: true,
    });
  }
  const isNonStreamRequest =
    payload?._upstreamStream === false || payload?.stream === false;

  return executeWithConnectionKeyFailover(target.connectionId, async ({ apiKey }) => {
    const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
    const resolvedBaseUrl = resolveRequestUrlForTarget(target, payload);
    const requestUrl =
      target.protocol === 'gemini' && cleanKey
        ? `${resolvedBaseUrl}${resolvedBaseUrl.includes('?') ? '&' : '?'}key=${encodeURIComponent(cleanKey)}`
        : resolvedBaseUrl;

    let flex503RetriesUsed = 0;

    while (true) {
      if (signal?.aborted) {
        const abErr = new Error('Generation stopped by user');
        abErr.name = 'AbortError';
        throw abErr;
      }

      const activeIsFlex = target?.protocol === 'gemini' && isGeminiFlexPayload(payload);
      const effectiveConnectTimeoutMs = activeIsFlex
        ? FLEX_CONNECT_TIMEOUT_MS
        : isNonStreamRequest
          ? NON_STREAM_CONNECT_TIMEOUT_MS
          : CONNECT_TIMEOUT_MS;

      const connectCtrl = new AbortController();
      const timeoutId = setTimeout(() => connectCtrl.abort(), effectiveConnectTimeoutMs);
      const onExternalAbort = () => connectCtrl.abort();
      if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });

      try {
        const res = await fetch(requestUrl, {
          method: 'POST',
          headers: buildHeadersForProtocol(
            target,
            cleanKey,
            payload,
            customIncludeHeadersRaw,
          ),
          body: JSON.stringify(payload),
          signal: connectCtrl.signal,
        });

        clearTimeout(timeoutId);

        const proxyErrHeader = res.headers?.get?.('x-oai-proxy-error') || '';
        const proxyStatusHeader = res.headers?.get?.('x-oai-proxy-error-status') || '';
        const hasInBandProxyErrorHeader =
          Boolean(String(proxyErrHeader).trim()) || Number(proxyStatusHeader) >= 400;

        if (!res.ok || hasInBandProxyErrorHeader) {
          if (signal) signal.removeEventListener('abort', onExternalAbort);
          const errText = await res.text().catch(() => '');
          let bodyJson = null;
          try {
            bodyJson = errText ? JSON.parse(errText) : null;
          } catch {
            bodyJson = null;
          }

          const inBand = extractInBandProxyError({
            errorHeader: proxyErrHeader,
            statusHeader: proxyStatusHeader,
            rawText: errText,
            parsedJson: bodyJson,
          });

          const effectiveStatus = !res.ok
            ? res.status
            : inBand?.status || Number(proxyStatusHeader) || 400;

          if (inBand?.bodyJson) {
            bodyJson = inBand.bodyJson;
          }

          const cleanMsg =
            inBand?.message ||
            bodyJson?.error?.message ||
            (typeof bodyJson?.error === 'string' ? bodyJson.error : '') ||
            bodyJson?.message ||
            errText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240) ||
            `HTTP ${effectiveStatus}`;

          if (activeIsFlex && effectiveStatus === 503 && flex503RetriesUsed < 1) {
            flex503RetriesUsed += 1;
            await new Promise((resolve) => {
              const retryTimer = setTimeout(resolve, 2500);
              if (signal) {
                signal.addEventListener(
                  'abort',
                  () => {
                    clearTimeout(retryTimer);
                    resolve();
                  },
                  { once: true },
                );
              }
            });
            continue;
          }

          if (
            activeIsFlex &&
            (effectiveStatus === 503 ||
              isServiceTierRejectionError(effectiveStatus, cleanMsg, errText))
          ) {
            delete payload.service_tier;
            delete payload.serviceTier;
            Object.defineProperty(payload, '_flexFallbackReason', {
              value: cleanMsg,
              enumerable: false,
              configurable: true,
              writable: true,
            });
            continue;
          }

          const err = new Error(`${target.connectionName} (${effectiveStatus}): ${cleanMsg}`);
          err.httpStatus = effectiveStatus;
          err.bodyJson = bodyJson;
          const filterHit = detectGeminiFilterRefusal({
            ...(bodyJson && typeof bodyJson === 'object' ? bodyJson : {}),
            httpErrorMessage: cleanMsg,
            errText,
          });
          if (filterHit) {
            err.filterBlock = filterHit.matchedFilter;
          }
          throw err;
        }

        return { res, onExternalAbort };
      } catch (err) {
        clearTimeout(timeoutId);
        if (signal) signal.removeEventListener('abort', onExternalAbort);
        if (err.name === 'AbortError' && !signal?.aborted) {
          const tErr = new Error(
            isNonStreamRequest
              ? `Upstream non-streaming response timed out (${Math.round(effectiveConnectTimeoutMs / 1000)}s)`
              : `Upstream timed out waiting for first byte (${Math.round(effectiveConnectTimeoutMs / 1000)}s)`,
          );
          tErr.httpStatus = 0;
          throw tErr;
        }
        throw err;
      }
    }
  });
}

export function createUsageAccumulator(protocol = 'openai') {
  return {
    protocol: String(protocol || 'openai').toLowerCase(),
    hasUsage: false,
    promptTokens: 0,
    uncachedInputTokens: 0,
    cachedTokens: 0,
    cacheWriteTokens: 0,
    completionTokens: 0,
    serviceTier: null,
  };
}

export function ingestChunkUsage(acc, json) {
  if (!acc || !json || typeof json !== 'object') return;

  if (acc.protocol === 'anthropic') {
    const u =
      json.type === 'message_start' && json.message?.usage
        ? json.message.usage
        : json.usage && typeof json.usage === 'object'
          ? json.usage
          : null;
    if (!u) return;
    if (
      u.input_tokens !== undefined ||
      u.cache_read_input_tokens !== undefined ||
      u.cache_creation_input_tokens !== undefined ||
      u.output_tokens !== undefined
    ) {
      acc.hasUsage = true;
    }
    if (Number.isFinite(Number(u.input_tokens))) {
      acc.uncachedInputTokens = Math.max(acc.uncachedInputTokens, Number(u.input_tokens));
    }
    if (Number.isFinite(Number(u.cache_read_input_tokens))) {
      acc.cachedTokens = Math.max(acc.cachedTokens, Number(u.cache_read_input_tokens));
    }
    if (Number.isFinite(Number(u.cache_creation_input_tokens))) {
      acc.cacheWriteTokens = Math.max(acc.cacheWriteTokens, Number(u.cache_creation_input_tokens));
    }
    if (Number.isFinite(Number(u.output_tokens))) {
      acc.completionTokens = Math.max(acc.completionTokens, Number(u.output_tokens));
    }
    acc.promptTokens = acc.uncachedInputTokens + acc.cachedTokens + acc.cacheWriteTokens;
    return;
  }

  if (acc.protocol === 'gemini') {
    const um =
      (json.usageMetadata && typeof json.usageMetadata === 'object' ? json.usageMetadata : null) ||
      (json.usage_metadata && typeof json.usage_metadata === 'object'
        ? json.usage_metadata
        : null);
    const proxyTokens =
      json.proxy?.tokens && typeof json.proxy.tokens === 'object' ? json.proxy.tokens : null;
    const rawTier =
      um?.serviceTier ??
      um?.service_tier ??
      proxyTokens?.google_ai_service_tier ??
      proxyTokens?.google_ai_usage?.serviceTier ??
      json.serviceTier ??
      json.service_tier;
    const normalizedTier = normalizeGeminiServiceTierValue(rawTier);
    if (normalizedTier) {
      acc.serviceTier = normalizedTier;
    }
    if (um) {
      const promptCnt = um.promptTokenCount ?? um.prompt_token_count;
      const cachedCnt = um.cachedContentTokenCount ?? um.cached_content_token_count;
      const candCnt = um.candidatesTokenCount ?? um.candidates_token_count;
      const thoughtCnt = um.thoughtsTokenCount ?? um.thoughts_token_count;
      if (promptCnt !== undefined || cachedCnt !== undefined || candCnt !== undefined) {
        acc.hasUsage = true;
      }
      if (Number.isFinite(Number(promptCnt))) {
        acc.promptTokens = Math.max(acc.promptTokens, Number(promptCnt));
      }
      if (Number.isFinite(Number(cachedCnt))) {
        acc.cachedTokens = Math.max(acc.cachedTokens, Number(cachedCnt));
      }
      const cand = Number(candCnt) || 0;
      const thoughts = Number(thoughtCnt) || 0;
      if (cand + thoughts > 0) {
        acc.completionTokens = Math.max(acc.completionTokens, cand + thoughts);
      }
      if (acc.cachedTokens > acc.promptTokens) {
        acc.promptTokens = acc.cachedTokens;
      }
      return;
    }
    // Fall through if an RP proxy injected an OpenAI-style `usage` object on a Gemini route
  }

  const u =
    json.usage && typeof json.usage === 'object'
      ? json.usage
      : json.x_groq?.usage && typeof json.x_groq.usage === 'object'
        ? json.x_groq.usage
        : null;
  if (!u) return;

  const rawCached =
    u.prompt_tokens_details?.cached_tokens ??
    u.prompt_cache_hit_tokens ??
    u.cache_read_input_tokens;
  const rawWrite =
    u.prompt_tokens_details?.cache_write_tokens ?? u.cache_creation_input_tokens;
  const rawComp = u.completion_tokens ?? u.output_tokens;

  if (
    u.prompt_tokens !== undefined ||
    u.input_tokens !== undefined ||
    rawCached !== undefined ||
    rawWrite !== undefined ||
    rawComp !== undefined
  ) {
    acc.hasUsage = true;
  }

  if (Number.isFinite(Number(rawCached))) {
    acc.cachedTokens = Math.max(acc.cachedTokens, Number(rawCached));
  }
  if (Number.isFinite(Number(rawWrite))) {
    acc.cacheWriteTokens = Math.max(acc.cacheWriteTokens, Number(rawWrite));
  }
  if (Number.isFinite(Number(rawComp))) {
    acc.completionTokens = Math.max(acc.completionTokens, Number(rawComp));
  }

  if (Number.isFinite(Number(u.prompt_tokens))) {
    acc.promptTokens = Math.max(
      acc.promptTokens,
      Number(u.prompt_tokens),
      acc.cachedTokens + acc.cacheWriteTokens,
    );
  } else if (Number.isFinite(Number(u.input_tokens))) {
    acc.uncachedInputTokens = Math.max(acc.uncachedInputTokens, Number(u.input_tokens));
    acc.promptTokens = Math.max(
      acc.promptTokens,
      acc.uncachedInputTokens + acc.cachedTokens + acc.cacheWriteTokens,
    );
  }
}

export function finalizeUsageAccumulator(acc, breakpointsInjected = 0) {
  const bp = Math.max(0, Number(breakpointsInjected) || 0);
  if (!acc || (!acc.hasUsage && bp === 0)) {
    return null;
  }
  return {
    promptTokens: Math.max(0, Math.round(acc.promptTokens || 0)),
    cachedTokens: Math.max(0, Math.round(acc.cachedTokens || 0)),
    cacheWriteTokens: Math.max(0, Math.round(acc.cacheWriteTokens || 0)),
    completionTokens: Math.max(0, Math.round(acc.completionTokens || 0)),
    breakpointsInjected: bp,
    reportedByProvider: Boolean(acc.hasUsage),
    ...(acc.serviceTier ? { serviceTier: acc.serviceTier } : {}),
  };
}

export function extractRespondedModelFromPayload(json) {
  if (!json || typeof json !== 'object') return '';
  const candidates = [
    json.model,
    json.modelVersion,
    json.model_version,
    json.message?.model,
    json.message?.modelVersion,
    json.response?.model,
    json.response?.modelVersion,
    json.x_groq?.model,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      return c.trim();
    }
  }
  return '';
}

export async function readUpstreamSseBody({
  res,
  protocol,
  signal,
  emitReasoning,
  inlineSplitter,
  breakpointsInjected = 0,
  onModelDetected = null,
}) {
  let stoppedByUser = false;
  const usageAcc = createUsageAccumulator(protocol);
  const contentType = String(res?.headers?.get?.('content-type') || '').toLowerCase();
  let respondedModel =
    typeof res?.headers?.get === 'function'
      ? String(
          res.headers.get('openai-model') ||
            res.headers.get('x-model') ||
            res.headers.get('x-responded-model') ||
            res.headers.get('x-upstream-model') ||
            res.headers.get('anthropic-model') ||
            '',
        ).trim()
      : '';
  let lastNotifiedModel = '';
  const notifyModel = (candidate) => {
    const clean = typeof candidate === 'string' ? candidate.trim() : '';
    if (!clean) return;
    respondedModel = clean;
    if (typeof onModelDetected === 'function' && clean !== lastNotifiedModel) {
      lastNotifiedModel = clean;
      try {
        onModelDetected(clean);
      } catch {
        // never interrupt stream parsing on logger callback errors
      }
    }
  };
  if (respondedModel) {
    notifyModel(respondedModel);
  }

  if (!res.body || contentType.includes('application/json')) {
    const fullJson = await res.json().catch(() => null);
    if (fullJson) {
      const jsonModel = extractRespondedModelFromPayload(fullJson);
      if (jsonModel) notifyModel(jsonModel);
      ingestChunkUsage(usageAcc, fullJson);
      parseProtocolSseDataPayload(protocol, fullJson, emitReasoning, (raw) =>
        inlineSplitter.push(raw),
      );
    }
    return {
      stoppedByUser,
      tokenUsage: finalizeUsageAccumulator(usageAcc, breakpointsInjected),
      respondedModel: respondedModel || null,
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let lineBuf = '';

  const cancelReaderOnAbort = () => {
    stoppedByUser = true;
    reader.cancel().catch(() => {});
  };
  if (signal) {
    if (signal.aborted) {
      stoppedByUser = true;
      await reader.cancel().catch(() => {});
      return {
        stoppedByUser,
        tokenUsage: finalizeUsageAccumulator(usageAcc, breakpointsInjected),
        respondedModel: respondedModel || null,
      };
    }
    signal.addEventListener('abort', cancelReaderOnAbort, { once: true });
  }

  try {
    while (true) {
      if (signal?.aborted) {
        stoppedByUser = true;
        await reader.cancel().catch(() => {});
        break;
      }
      const { value, done } = await reader.read();
      if (done) break;

      lineBuf += decoder.decode(value, { stream: true });
      const lines = lineBuf.split(/\r?\n/);
      lineBuf = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        let parsedChunk = null;
        try {
          parsedChunk = JSON.parse(dataStr);
        } catch {
          parsedChunk = null;
        }
        if (parsedChunk) {
          const chunkModel = extractRespondedModelFromPayload(parsedChunk);
          if (chunkModel) notifyModel(chunkModel);
          ingestChunkUsage(usageAcc, parsedChunk);
          parseProtocolSseDataPayload(protocol, parsedChunk, emitReasoning, (raw) =>
            inlineSplitter.push(raw),
          );
        }
      }
    }
  } finally {
    if (signal) {
      signal.removeEventListener('abort', cancelReaderOnAbort);
    }
  }

  const tail = lineBuf.trim();
  if (tail.startsWith('data:')) {
    const dataStr = tail.slice(5).trim();
    if (dataStr && dataStr !== '[DONE]') {
      try {
        const parsedTail = JSON.parse(dataStr);
        const tailModel = extractRespondedModelFromPayload(parsedTail);
        if (tailModel) notifyModel(tailModel);
        ingestChunkUsage(usageAcc, parsedTail);
        parseProtocolSseDataPayload(protocol, parsedTail, emitReasoning, (raw) =>
          inlineSplitter.push(raw),
        );
      } catch {
        // ignore incomplete trailing fragment
      }
    }
  }

  return {
    stoppedByUser,
    tokenUsage: finalizeUsageAccumulator(usageAcc, breakpointsInjected),
    respondedModel: respondedModel || null,
  };
}






