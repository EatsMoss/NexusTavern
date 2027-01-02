/**
 * Canonical provider, proxy-route, model-matching, and key-health rules for API Hub v2.
 * Hierarchy:
 *   1. `custom_endpoint` — Unified Custom Endpoint (auto-detects multi-route RP Reverse Proxy vs direct OpenAI-compatible / custom endpoint)
 *   2. `official_api`    — Direct Official Provider API (Fixed endpoint + Keychain)
 *   (Legacy `rp_proxy` and `oai_proxy` records are transparently normalized to `custom_endpoint`.)
 */

export const DEFAULT_RP_PROXY_ROUTES = [
  {
    id: 'anthropic',
    label: 'Anthropic',
    family: 'claude',
    suffix: '/proxy/anthropic',
    modelsPath: '/v1/models',
    protocol: 'anthropic',
    stSource: 'claude',
    stModelField: 'claude_model',
    fallbackModels: [
      { id: 'claude-opus-4-20250514', name: 'Claude Opus 4', contextLength: 200000, reasoning: true },
      { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', contextLength: 200000, reasoning: true },
      { id: 'claude-3-7-sonnet-20250219', name: 'Claude 3.7 Sonnet', contextLength: 200000, reasoning: true },
      { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet', contextLength: 200000, reasoning: false },
    ],
  },
  {
    id: 'gcp/claude',
    label: 'GCP Claude',
    family: 'claude',
    suffix: '/proxy/gcp/claude',
    modelsPath: '/v1/models',
    protocol: 'anthropic',
    stSource: 'claude',
    stModelField: 'claude_model',
    fallbackModels: [],
  },
  {
    id: 'aws/claude',
    label: 'AWS Claude',
    family: 'claude',
    suffix: '/proxy/aws/claude',
    modelsPath: '/v1/models',
    protocol: 'anthropic',
    stSource: 'claude',
    stModelField: 'claude_model',
    fallbackModels: [],
  },
  {
    id: 'aws',
    label: 'AWS Bedrock',
    family: 'claude',
    suffix: '/proxy/aws',
    modelsPath: '/v1/models',
    protocol: 'anthropic',
    stSource: 'claude',
    stModelField: 'claude_model',
    fallbackModels: [],
  },
  {
    id: 'google-ai',
    label: 'Google AI',
    family: 'gemini',
    suffix: '/proxy/google-ai',
    modelsPath: '/v1beta/models',
    protocol: 'gemini',
    stSource: 'makersuite',
    stModelField: 'google_model',
    fallbackModels: [
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', contextLength: 1048576, reasoning: true },
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', contextLength: 1048576, reasoning: true },
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', contextLength: 1048576, reasoning: false },
    ],
  },
  {
    id: 'gcp/gemini',
    label: 'GCP Gemini',
    family: 'gemini',
    suffix: '/proxy/gcp/gemini',
    modelsPath: '/v1beta/models',
    protocol: 'gemini',
    stSource: 'makersuite',
    stModelField: 'google_model',
    fallbackModels: [],
  },
  {
    id: 'vertex-ai',
    label: 'Vertex AI',
    family: 'gemini',
    suffix: '/proxy/vertex-ai',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'vertexai',
    stModelField: 'vertexai_model',
    fallbackModels: [],
  },
  {
    id: 'vertex',
    label: 'Vertex Gemini',
    family: 'gemini',
    suffix: '/proxy/vertex',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'vertexai',
    stModelField: 'vertexai_model',
    fallbackModels: [],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    family: 'gpt',
    suffix: '/proxy/openai',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'openai',
    stModelField: 'openai_model',
    fallbackModels: [
      { id: 'gpt-4.1', name: 'GPT-4.1', contextLength: 1047576, reasoning: false },
      { id: 'gpt-4o', name: 'GPT-4o', contextLength: 128000, reasoning: false },
      { id: 'o3-mini', name: 'o3-mini', contextLength: 200000, reasoning: true },
    ],
  },
  {
    id: 'azure/openai',
    label: 'Azure OpenAI',
    family: 'gpt',
    suffix: '/proxy/azure/openai',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'openai',
    stModelField: 'openai_model',
    fallbackModels: [],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    family: 'other',
    suffix: '/proxy/openrouter',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'openrouter',
    stModelField: 'openrouter_model',
    fallbackModels: [],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    family: 'deepseek',
    suffix: '/proxy/deepseek',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'deepseek',
    stModelField: 'deepseek_model',
    fallbackModels: [
      { id: 'deepseek-reasoner', name: 'DeepSeek R1', contextLength: 65536, reasoning: true },
      { id: 'deepseek-chat', name: 'DeepSeek V3', contextLength: 65536, reasoning: false },
    ],
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    family: 'grok',
    suffix: '/proxy/xai',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'xai',
    stModelField: 'xai_model',
    fallbackModels: [
      { id: 'grok-3-beta', name: 'Grok 3', contextLength: 131072, reasoning: false },
      { id: 'grok-3-mini-beta', name: 'Grok 3 Mini', contextLength: 131072, reasoning: true },
    ],
  },
  {
    id: 'mistral',
    label: 'Mistral',
    family: 'mistral',
    suffix: '/proxy/mistral',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'mistralai',
    stModelField: 'mistralai_model',
    fallbackModels: [
      { id: 'mistral-large-latest', name: 'Mistral Large', contextLength: 131072, reasoning: false },
    ],
  },
  {
    id: 'mistral-ai',
    label: 'Mistral AI',
    family: 'mistral',
    suffix: '/proxy/mistral-ai',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'mistralai',
    stModelField: 'mistralai_model',
    fallbackModels: [],
  },
  {
    id: 'glm',
    label: 'GLM (Z.AI)',
    family: 'other',
    suffix: '/proxy/glm',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'zai',
    stModelField: 'zai_model',
    fallbackModels: [],
  },
  {
    id: 'zai',
    label: 'Z.AI (GLM)',
    family: 'other',
    suffix: '/proxy/zai',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'zai',
    stModelField: 'zai_model',
    fallbackModels: [],
  },
  {
    id: 'moonshot',
    label: 'Moonshot (Kimi)',
    family: 'other',
    suffix: '/proxy/moonshot',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'moonshot',
    stModelField: 'moonshot_model',
    fallbackModels: [],
  },
  {
    id: 'qwen',
    label: 'Qwen',
    family: 'qwen',
    suffix: '/proxy/qwen',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'custom',
    stModelField: 'custom_model',
    fallbackModels: [],
  },
  {
    id: 'groq',
    label: 'Groq',
    family: 'other',
    suffix: '/proxy/groq',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'groq',
    stModelField: 'groq_model',
    fallbackModels: [],
  },
  {
    id: 'nvidia',
    label: 'NVIDIA',
    family: 'other',
    suffix: '/proxy/nvidia',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'custom',
    stModelField: 'custom_model',
    fallbackModels: [],
  },
  {
    id: 'cohere',
    label: 'Cohere',
    family: 'other',
    suffix: '/proxy/cohere',
    modelsPath: '/v1/models',
    protocol: 'openai',
    stSource: 'custom',
    stModelField: 'custom_model',
    fallbackModels: [],
  },
];

export const RP_ROUTE_BY_ID = new Map(DEFAULT_RP_PROXY_ROUTES.map((r) => [r.id, r]));

export const LOCAL_LLM_PRESETS = [
  {
    id: 'ollama',
    name: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
    defaultPort: 11434,
    iconKey: 'ollama',
    keyPlaceholder: 'Optional API key',
    requiresApiKey: false,
    meta: ':11434',
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    baseUrl: 'http://localhost:1234/v1',
    defaultPort: 1234,
    iconKey: 'llamacpp',
    keyPlaceholder: 'Optional API key',
    requiresApiKey: false,
    meta: ':1234',
  },
  {
    id: 'llamacpp',
    name: 'llama.cpp',
    baseUrl: 'http://localhost:8080/v1',
    defaultPort: 8080,
    iconKey: 'llamacpp',
    keyPlaceholder: 'Optional API key',
    requiresApiKey: false,
    meta: ':8080',
  },
  {
    id: 'vllm',
    name: 'vLLM',
    baseUrl: 'http://localhost:8000/v1',
    defaultPort: 8000,
    iconKey: 'vllm',
    keyPlaceholder: 'Optional API key',
    requiresApiKey: false,
    meta: ':8000',
  },
  {
    id: 'koboldcpp',
    name: 'KoboldCpp',
    baseUrl: 'http://localhost:5001/v1',
    defaultPort: 5001,
    iconKey: 'koboldcpp',
    keyPlaceholder: 'Optional API key',
    requiresApiKey: false,
    meta: ':5001',
  },
  {
    id: 'tabby',
    name: 'TabbyAPI',
    baseUrl: 'http://localhost:5000/v1',
    defaultPort: 5000,
    iconKey: 'tabby',
    keyPlaceholder: 'Optional API key',
    requiresApiKey: false,
    meta: ':5000',
  },
];

export const OAI_COMPATIBLE_PRESETS = [
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyPlaceholder: 'sk-or-v1-...',
    requiresApiKey: true,
    stSource: 'openrouter',
    stModelField: 'openrouter_model',
    secretKeyHint: 'api_key_openrouter',
  },
  {
    id: 'featherless',
    name: 'Featherless AI',
    baseUrl: 'https://api.featherless.ai/v1',
    keyPlaceholder: 'rc_...',
    requiresApiKey: true,
  },
  {
    id: 'nanogpt',
    name: 'NanoGPT',
    baseUrl: 'https://nano-gpt.com/api/v1',
    keyPlaceholder: '...',
    requiresApiKey: true,
  },
  {
    id: 'chutes',
    name: 'Chutes AI',
    baseUrl: 'https://llm.chutes.ai/v1',
    keyPlaceholder: 'cpk_...',
    requiresApiKey: true,
  },
  {
    id: 'electronhub',
    name: 'ElectronHub',
    baseUrl: 'https://api.electronhub.top/v1',
    keyPlaceholder: 'ek-...',
    requiresApiKey: true,
  },
];

export const OFFICIAL_API_PROVIDERS = [
  {
    id: 'openai',
    name: 'OpenAI',
    iconKey: 'openai',
    meta: 'GPT / o3 / o4',
    stSource: 'openai',
    stModelField: 'openai_model',
    secretKey: 'api_key_openai',
    keyPlaceholder: 'sk-proj-...',
    defaultBaseUrl: 'https://api.openai.com/v1',
    protocol: 'openai',
    requiresApiKey: true,
    suggestedModels: [
      { id: 'gpt-5', name: 'GPT-5', contextLength: 400000, reasoning: true },
      { id: 'gpt-4.1', name: 'GPT-4.1', contextLength: 1047576, reasoning: false },
      { id: 'gpt-4.1-mini', name: 'GPT-4.1 Mini', contextLength: 1047576, reasoning: false },
      { id: 'o4-mini', name: 'o4-mini', contextLength: 200000, reasoning: true },
      { id: 'o3', name: 'o3', contextLength: 200000, reasoning: true },
    ],
  },
  {
    id: 'claude',
    name: 'Anthropic Claude',
    iconKey: 'claude',
    meta: 'Claude',
    stSource: 'claude',
    stModelField: 'claude_model',
    secretKey: 'api_key_claude',
    keyPlaceholder: 'sk-ant-...',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    protocol: 'anthropic',
    requiresApiKey: true,
    suggestedModels: [
      { id: 'claude-sonnet-4-5-20250929', name: 'Claude Sonnet 4.5', contextLength: 200000, reasoning: true },
      { id: 'claude-opus-4-5-20251101', name: 'Claude Opus 4.5', contextLength: 200000, reasoning: true },
      { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', contextLength: 200000, reasoning: true },
      { id: 'claude-haiku-4-5-20251001', name: 'Claude Haiku 4.5', contextLength: 200000, reasoning: true },
    ],
  },
  {
    id: 'makersuite',
    name: 'Google AI Studio',
    iconKey: 'makersuite',
    meta: 'Gemini',
    stSource: 'makersuite',
    stModelField: 'google_model',
    secretKey: 'api_key_makersuite',
    keyPlaceholder: 'AIzaSy...',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    protocol: 'gemini',
    requiresApiKey: true,
    suggestedModels: [
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', contextLength: 1048576, reasoning: true },
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', contextLength: 1048576, reasoning: true },
      { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash-Lite', contextLength: 1048576, reasoning: true },
    ],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    iconKey: 'deepseek',
    meta: 'V3 / R1',
    stSource: 'deepseek',
    stModelField: 'deepseek_model',
    secretKey: 'api_key_deepseek',
    keyPlaceholder: 'sk-...',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    protocol: 'openai',
    requiresApiKey: true,
    suggestedModels: [
      { id: 'deepseek-chat', name: 'DeepSeek V3', contextLength: 131072, reasoning: false },
      { id: 'deepseek-reasoner', name: 'DeepSeek R1', contextLength: 131072, reasoning: true },
    ],
  },
  {
    id: 'xai',
    name: 'xAI (Grok)',
    iconKey: 'xai',
    meta: 'Grok',
    stSource: 'xai',
    stModelField: 'xai_model',
    secretKey: 'api_key_xai',
    keyPlaceholder: 'xai-...',
    defaultBaseUrl: 'https://api.x.ai/v1',
    protocol: 'openai',
    requiresApiKey: true,
    suggestedModels: [
      { id: 'grok-4', name: 'Grok 4', contextLength: 256000, reasoning: true },
      { id: 'grok-3', name: 'Grok 3', contextLength: 131072, reasoning: false },
      { id: 'grok-3-mini', name: 'Grok 3 Mini', contextLength: 131072, reasoning: true },
    ],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    iconKey: 'openrouter',
    meta: 'Multi-model',
    stSource: 'openrouter',
    stModelField: 'openrouter_model',
    secretKey: 'api_key_openrouter',
    keyPlaceholder: 'sk-or-v1-...',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    protocol: 'openai',
    requiresApiKey: true,
    suggestedModels: [],
  },
  {
    id: 'mistralai',
    name: 'Mistral AI',
    iconKey: 'mistralai',
    meta: 'Mistral / Magistral',
    stSource: 'mistralai',
    stModelField: 'mistralai_model',
    secretKey: 'api_key_mistralai',
    keyPlaceholder: '...',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    protocol: 'openai',
    requiresApiKey: true,
    suggestedModels: [
      { id: 'mistral-large-latest', name: 'Mistral Large', contextLength: 131072, reasoning: false },
      { id: 'magistral-medium-latest', name: 'Magistral Medium', contextLength: 131072, reasoning: true },
    ],
  },
  {
    id: 'groq',
    name: 'Groq',
    iconKey: 'groq',
    meta: 'Fast LPU',
    stSource: 'groq',
    stModelField: 'groq_model',
    secretKey: 'api_key_groq',
    keyPlaceholder: 'gsk_...',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    protocol: 'openai',
    requiresApiKey: true,
    suggestedModels: [
      { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B', contextLength: 131072, reasoning: false },
      { id: 'qwen/qwen3-32b', name: 'Qwen 3 32B', contextLength: 131072, reasoning: true },
    ],
  },
  {
    id: 'moonshot',
    name: 'Moonshot AI (Kimi)',
    iconKey: 'moonshot',
    meta: 'Kimi K2',
    stSource: 'moonshot',
    stModelField: 'moonshot_model',
    secretKey: 'api_key_moonshot',
    keyPlaceholder: 'sk-...',
    defaultBaseUrl: 'https://api.moonshot.ai/v1',
    protocol: 'openai',
    requiresApiKey: true,
    suggestedModels: [
      { id: 'kimi-k2-0905-preview', name: 'Kimi K2', contextLength: 262144, reasoning: false },
      { id: 'kimi-k2-thinking', name: 'Kimi K2 Thinking', contextLength: 262144, reasoning: true },
    ],
  },
  {
    id: 'zai',
    name: 'Z.AI (GLM)',
    iconKey: 'zai',
    meta: 'GLM-4.5',
    stSource: 'zai',
    stModelField: 'zai_model',
    secretKey: 'api_key_zai',
    keyPlaceholder: '...',
    defaultBaseUrl: 'https://api.z.ai/api/paas/v4',
    protocol: 'openai',
    requiresApiKey: true,
    suggestedModels: [
      { id: 'glm-4.5', name: 'GLM-4.5', contextLength: 131072, reasoning: true },
      { id: 'glm-4.5-air', name: 'GLM-4.5 Air', contextLength: 131072, reasoning: true },
    ],
  },
  {
    id: 'togetherai',
    name: 'Together AI',
    iconKey: 'togetherai',
    meta: 'Open weights',
    stSource: 'custom',
    stModelField: 'custom_model',
    secretKey: 'api_key_togetherai',
    keyPlaceholder: '...',
    defaultBaseUrl: 'https://api.together.xyz/v1',
    protocol: 'openai',
    requiresApiKey: true,
    suggestedModels: [],
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    iconKey: 'fireworks',
    meta: 'Fast inference',
    stSource: 'custom',
    stModelField: 'custom_model',
    secretKey: 'api_key_fireworks',
    keyPlaceholder: 'fw_...',
    defaultBaseUrl: 'https://api.fireworks.ai/inference/v1',
    protocol: 'openai',
    requiresApiKey: true,
    suggestedModels: [],
  },
  {
    id: 'cohere',
    name: 'Cohere',
    iconKey: 'cohere',
    meta: 'Command',
    stSource: 'cohere',
    stModelField: 'cohere_model',
    secretKey: 'api_key_cohere',
    keyPlaceholder: '...',
    defaultBaseUrl: 'https://api.cohere.ai/compatibility/v1',
    protocol: 'openai',
    requiresApiKey: true,
    suggestedModels: [
      { id: 'command-a-03-2025', name: 'Command A', contextLength: 256000, reasoning: false },
      { id: 'command-a-reasoning-08-2025', name: 'Command A Reasoning', contextLength: 256000, reasoning: true },
    ],
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    iconKey: 'perplexity',
    meta: 'Sonar Search',
    stSource: 'perplexity',
    stModelField: 'perplexity_model',
    secretKey: 'api_key_perplexity',
    keyPlaceholder: 'pplx-...',
    defaultBaseUrl: 'https://api.perplexity.ai',
    protocol: 'openai',
    requiresApiKey: true,
    supportsModelsEndpoint: false,
    suggestedModels: [
      { id: 'sonar-pro', name: 'Sonar Pro', contextLength: 200000, reasoning: false },
      { id: 'sonar-reasoning-pro', name: 'Sonar Reasoning Pro', contextLength: 128000, reasoning: true },
      { id: 'sonar', name: 'Sonar', contextLength: 128000, reasoning: false },
    ],
  },
];

export const OFFICIAL_BY_ID = new Map(OFFICIAL_API_PROVIDERS.map((p) => [p.id, p]));


export function normalizeRpProxyBaseUrl(rawUrl = '', customRoutes = []) {
  let clean = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return '';

  clean = clean
    .replace(/\/(?:v1|v1beta)\/(?:chat\/completions|completions|messages|models)$/i, '')
    .replace(/\/(?:chat\/completions|completions|messages|models)$/i, '')
    .replace(/\/(?:v1|v1beta)$/i, '')
    .replace(/\/+$/, '');

  const suffixes = [
    ...DEFAULT_RP_PROXY_ROUTES.map((r) => r.suffix),
    ...(Array.isArray(customRoutes) ? customRoutes.map((r) => r?.suffix).filter(Boolean) : []),
    '/proxy/claude',
    '/proxy/gemini',
    '/proxy/google',
    '/proxy/mistralai',
  ]
    .map((s) => String(s || '').trim().replace(/\/+$/, ''))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  const lower = clean.toLowerCase();
  for (const sfx of suffixes) {
    if (lower.endsWith(sfx.toLowerCase())) {
      clean = clean.slice(0, clean.length - sfx.length).replace(/\/+$/, '');
      break;
    }
  }

  clean = clean.replace(/\/proxy\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i, '').replace(/\/+$/, '');
  return clean;
}

const ROUTE_ACRONYMS = new Map([
  ['gcp', 'GCP'],
  ['aws', 'AWS'],
  ['ai', 'AI'],
  ['oai', 'OAI'],
  ['openai', 'OpenAI'],
  ['openrouter', 'OpenRouter'],
  ['deepseek', 'DeepSeek'],
  ['xai', 'xAI'],
  ['glm', 'GLM'],
  ['zai', 'Z.AI'],
  ['nvidia', 'NVIDIA'],
  ['groq', 'Groq'],
  ['qwen', 'Qwen'],
]);

export function formatRpRouteDisplayLabel(routeId = '') {
  const clean = String(routeId || '')
    .trim()
    .replace(/^\/?(?:proxy\/)?/i, '')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
  if (!clean) return 'Endpoint';
  const known = RP_ROUTE_BY_ID.get(clean);
  if (known?.label) return known.label;

  return clean
    .split(/[/_-]+/)
    .filter(Boolean)
    .map((part) => ROUTE_ACRONYMS.get(part) || part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Normalizes any user-entered endpoint path or full URL (e.g. `"gcp/gemini"`,
 * `"/proxy/gcp/gemini"`, `"https://vip.jewproxy.tech/proxy/gcp/gemini/v1beta/models"`)
 * into a canonical RP proxy route `{ id, suffix, label, family, protocol, modelsPath, ... }`.
 */
export function normalizeCustomRpRouteInput({ path = '', label = '' } = {}) {
  let raw = String(path || '').trim();
  if (!raw) return null;

  if (/^https?:\/\//i.test(raw)) {
    try {
      raw = new URL(raw).pathname || '';
    } catch {
      // fall through with raw string
    }
  }

  raw = raw
    .replace(/[?#].*$/, '')
    .replace(/\/(?:v1|v1beta)\/(?:chat\/completions|completions|messages|models)(?:\/.*)?$/i, '')
    .replace(/\/(?:chat\/completions|completions|messages|models)(?:\/.*)?$/i, '')
    .replace(/\/(?:v1|v1beta)$/i, '')
    .replace(/^\/+|\/+$/g, '');

  if (!raw || raw.toLowerCase() === 'proxy') return null;

  const routeId = raw.replace(/^proxy\//i, '').replace(/^\/+|\/+$/g, '').toLowerCase();
  if (!routeId) return null;

  const baseDesc = buildRouteDescriptorFromSuffix(`/proxy/${routeId}`);
  if (!baseDesc) return null;

  const cleanLabel = String(label || '').trim() || formatRpRouteDisplayLabel(routeId);
  return {
    ...baseDesc,
    id: routeId,
    label: cleanLabel,
    suffix: `/proxy/${routeId}`,
    isCustom: true,
    enabled: true,
  };
}

/**
 * Builds a complete route descriptor for any dynamically discovered `/proxy/...` suffix
 * scraped from an `oai-reverse-proxy` status/info page (e.g. `/proxy/gcp/gemini`, `/proxy/gcp/claude`, `/proxy/azure/openai`).
 */
export function buildRouteDescriptorFromSuffix(rawSuffix = '') {
  const cleanSuffix = `/${String(rawSuffix || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')}`;
  const id = cleanSuffix.replace(/^\/proxy\//i, '').toLowerCase();
  if (!id) return null;

  const known = RP_ROUTE_BY_ID.get(id);
  if (known) return { ...known };

  const lower = id.toLowerCase();
  const isAnthropic =
    lower.includes('anthropic') || lower.includes('claude') || lower === 'aws';
  const isGemini =
    lower === 'google-ai' ||
    lower.endsWith('/google-ai') ||
    lower.includes('gemini') ||
    lower === 'google' ||
    lower.endsWith('/google');
  const isGpt = lower.includes('openai') || lower.includes('gpt');
  const isDeepseek = lower.includes('deepseek');
  const isMistral = lower.includes('mistral');
  const isGrok = lower === 'xai' || lower.includes('grok');
  const isQwen = lower.includes('qwen');

  let family = 'other';
  if (isAnthropic) family = 'claude';
  else if (isGemini || lower.includes('vertex')) family = 'gemini';
  else if (isGpt) family = 'gpt';
  else if (isDeepseek) family = 'deepseek';
  else if (isMistral) family = 'mistral';
  else if (isGrok) family = 'grok';
  else if (isQwen) family = 'qwen';

  return {
    id,
    label: formatRpRouteDisplayLabel(id),
    family,
    suffix: cleanSuffix.toLowerCase().startsWith('/proxy/') ? cleanSuffix : `/proxy/${id}`,
    modelsPath: isGemini ? '/v1beta/models' : '/v1/models',
    protocol: isAnthropic ? 'anthropic' : isGemini ? 'gemini' : 'openai',
    stSource: isAnthropic ? 'claude' : isGemini ? 'makersuite' : 'custom',
    stModelField: isAnthropic ? 'claude_model' : isGemini ? 'google_model' : 'custom_model',
    fallbackModels: [],
  };
}

export function normalizeOaiBaseUrl(rawUrl = '') {
  let clean = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  clean = clean
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/completions$/i, '')
    .replace(/\/messages$/i, '')
    .replace(/\/models$/i, '')
    .replace(/\/+$/, '');
  return clean;
}

export function isCustomEndpointType(type = '') {
  const norm = String(type || '').trim().toLowerCase();
  return (
    norm === 'custom_endpoint' ||
    norm === 'rp_proxy' ||
    norm === 'oai_proxy' ||
    norm === 'custom'
  );
}

export function isLocalHostName(rawHost = '') {
  const host = String(rawHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === 'host.docker.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.lan') ||
    host.endsWith('.home.arpa')
  ) {
    return true;
  }
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  return false;
}

export function isLocalEndpointUrl(rawUrl = '') {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    const u = new URL(withProto);
    return isLocalHostName(u.hostname);
  } catch {
    return false;
  }
}

export function ensureEndpointProtocol(rawUrl = '') {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (isLocalEndpointUrl(trimmed)) {
    return `http://${trimmed}`;
  }
  return `https://${trimmed}`;
}

export function hasExplicitRpProxySuffix(rawUrl = '') {
  return /\/proxy\/[a-z0-9_-]+/i.test(String(rawUrl || '').trim());
}

export function extractRpRouteIdFromProxyUrl(rawUrl = '') {
  const match = String(rawUrl || '')
    .trim()
    .match(/\/proxy\/([a-z0-9_-]+(?:\/[a-z0-9_-]+)*)/i);
  if (!match) return '';
  let routePart = match[1]
    .replace(/\/(?:v1|v1beta)(?:\/.*)?$/i, '')
    .replace(/\/(?:chat|completions|messages|models)(?:\/.*)?$/i, '')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
  if (routePart === 'claude') routePart = 'anthropic';
  else if (routePart === 'gemini' || routePart === 'google') routePart = 'google-ai';
  else if (routePart === 'mistralai') routePart = 'mistral-ai';
  return routePart;
}

/**
 * Normalizes any user-supplied Custom Endpoint URL while preserving subpaths for direct
 * endpoints (e.g. `/v1`, `/api/v1`, `/anthropic`) and stripping `/proxy/...` only when
 * an explicit RP reverse-proxy route suffix is present.
 */
export function inferCustomEndpointSpecFromUrl(rawUrl = '', customRoutes = []) {
  const withProto = ensureEndpointProtocol(rawUrl);
  if (!withProto) {
    return { baseUrl: '', endpointMode: 'direct', initialRouteId: '', explicitRpProxy: false };
  }

  if (hasExplicitRpProxySuffix(withProto)) {
    const initialRouteId = extractRpRouteIdFromProxyUrl(withProto) || 'anthropic';
    const baseUrl = normalizeRpProxyBaseUrl(withProto, customRoutes);
    return {
      baseUrl: ensureEndpointProtocol(baseUrl),
      endpointMode: 'rp_proxy',
      initialRouteId,
      explicitRpProxy: true,
    };
  }

  const baseUrl = normalizeOaiBaseUrl(withProto);
  return {
    baseUrl: ensureEndpointProtocol(baseUrl),
    endpointMode: 'direct',
    initialRouteId: '',
    explicitRpProxy: false,
  };
}

/**
 * Resolves the effective routing mode (`'rp_proxy'` | `'direct'` | `'official'`) for any stored
 * or legacy connection object with 100% backward compatibility.
 */
export function resolveConnectionEndpointMode(conn) {
  if (!conn) return 'direct';
  if (conn.type === 'official_api') return 'official';
  if (conn.endpointMode === 'rp_proxy' || conn.endpointMode === 'direct') {
    return conn.endpointMode;
  }
  if (conn.type === 'rp_proxy') return 'rp_proxy';
  if (conn.type === 'oai_proxy') return 'direct';
  if (Array.isArray(conn.discoveredRoutes) && conn.discoveredRoutes.length > 0) {
    return 'rp_proxy';
  }
  if (Array.isArray(conn.catalogModels) && conn.catalogModels.some((m) => Boolean(m?.routeId))) {
    return 'rp_proxy';
  }
  if (hasExplicitRpProxySuffix(conn.baseUrl)) return 'rp_proxy';
  return 'direct';
}

export function deriveConnectionNameFromUrl(rawUrl = '', fallback = 'Proxy') {
  const str = String(rawUrl || '').trim();
  if (!str) return fallback;
  const matchedPreset = OAI_COMPATIBLE_PRESETS.find((p) =>
    str.toLowerCase().startsWith(p.baseUrl.replace(/\/v1$/i, '').toLowerCase()),
  );
  if (matchedPreset) return matchedPreset.name;

  try {
    const withProto = ensureEndpointProtocol(str);
    const u = new URL(withProto);
    if (isLocalHostName(u.hostname)) {
      const port = Number(u.port) || 0;
      const localPreset = port
        ? LOCAL_LLM_PRESETS.find((p) => p.defaultPort === port)
        : null;
      if (localPreset) return localPreset.name;
      if (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1') {
        return u.port ? `Local :${u.port}` : 'Local Server';
      }
      return u.port ? `${u.hostname}:${u.port}` : u.hostname;
    }
    return u.hostname.replace(/^www\./i, '') || fallback;
  } catch {
    return fallback;
  }
}

export function inferReasoningFlag(modelId = '') {
  const s = String(modelId || '').toLowerCase();
  return (
    s.includes('reasoner') ||
    s.includes('reasoning') ||
    s.includes('deepseek-r1') ||
    s.includes('/r1') ||
    s.includes('thinking') ||
    s.includes('qwq') ||
    /qwen[-_]?(?:[3-9]|\d{2,})/i.test(s) ||
    /gemma[-_]?(?:[4-9]|\d{2,})/i.test(s) ||
    s.includes('gpt-oss') ||
    s.includes('magistral') ||
    s.includes('glm-z1') ||
    /glm[-_]?(?:4\.[5-9]|[5-9]|\d{2,})/i.test(s) ||
    s.includes('minimax-m1') ||
    s.includes('minimax-m2') ||
    s.includes('nemotron') ||
    s.includes('cogito') ||
    s.includes('exaone-deep') ||
    s.startsWith('o1') ||
    s.startsWith('o3') ||
    s.startsWith('o4') ||
    s.startsWith('gpt-5') ||
    s.includes('/o1') ||
    s.includes('/o3') ||
    s.includes('/o4') ||
    s.includes('/gpt-5') ||
    s.includes('claude-3-7') ||
    s.includes('claude-sonnet-4') ||
    s.includes('claude-opus-4') ||
    s.includes('claude-haiku-4') ||
    s.includes('gemini-2.5') ||
    s.includes('gemini-3')
  );
}

export function inferModelFamily(modelId = '', routeId = '') {
  const s = String(modelId || '').toLowerCase();
  const r = String(routeId || '').toLowerCase();
  if (s.includes('claude') || r === 'anthropic' || r.includes('claude')) return 'claude';
  if (
    s.includes('gemini') ||
    s.includes('gemma') ||
    r === 'google-ai' ||
    r.includes('gemini') ||
    r.includes('vertex')
  ) {
    return 'gemini';
  }
  if (s.includes('deepseek') || r === 'deepseek') return 'deepseek';
  if (
    s.includes('gpt-') ||
    s.includes('chatgpt') ||
    /^o[134](?:[-/]|$)/.test(s) ||
    s.includes('/o1') ||
    s.includes('/o3') ||
    s.includes('/o4') ||
    r === 'openai' ||
    r.includes('/openai')
  ) {
    return 'gpt';
  }
  if (s.includes('grok') || r === 'xai') return 'grok';
  if (
    s.includes('mistral') ||
    s.includes('mixtral') ||
    s.includes('ministral') ||
    s.includes('magistral') ||
    s.includes('devstral') ||
    s.includes('pixtral') ||
    s.includes('codestral') ||
    r.includes('mistral')
  ) {
    return 'mistral';
  }
  if (s.includes('llama')) return 'llama';
  if (s.includes('qwen') || s.includes('qwq') || r.includes('qwen')) return 'qwen';
  if (s.includes('glm') || s.includes('chatglm') || s.includes('zhipu') || r === 'glm' || r === 'zai') {
    return 'glm';
  }
  if (s.includes('kimi') || s.includes('moonshot') || r === 'moonshot') return 'moonshot';
  if (/(?:^|\/|-)phi[-_]?[34]/i.test(s)) return 'phi';
  if (s.includes('minimax')) return 'minimax';
  return 'other';
}

export function inferRpRouteIdForModel(modelId = '') {
  const fam = inferModelFamily(modelId);
  if (fam === 'claude') return 'anthropic';
  if (fam === 'gemini') return 'google-ai';
  if (fam === 'deepseek') return 'deepseek';
  if (fam === 'grok') return 'xai';
  if (fam === 'mistral') return 'mistral';
  return 'openai';
}

export function canonicalModelSlug(modelId = '') {
  let s = String(modelId || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^models\//, '');
  if (s.includes('/')) {
    s = s.split('/').pop() || s;
  }
  s = s.replace(/:[a-z0-9_-]+$/i, '');
  return s;
}

export function findEquivalentModelInCatalog(desiredModelId = '', targetModels = []) {
  const cleanDesired = String(desiredModelId || '').trim();
  if (!cleanDesired || !Array.isArray(targetModels) || targetModels.length === 0) return null;

  const exact = targetModels.find((m) => m.id === cleanDesired);
  if (exact) return exact;

  const lower = cleanDesired.toLowerCase();
  const ci = targetModels.find((m) => String(m.id || '').toLowerCase() === lower);
  if (ci) return ci;

  const desiredSlug = canonicalModelSlug(cleanDesired);
  if (!desiredSlug) return null;

  const slugMatch = targetModels.find((m) => canonicalModelSlug(m.id) === desiredSlug);
  if (slugMatch) return slugMatch;

  const desiredWithoutDate = desiredSlug.replace(/-\d{8}$/, '').replace(/-latest$/, '');
  if (desiredWithoutDate && desiredWithoutDate.length >= 5) {
    const baseMatch = targetModels.find((m) => {
      const mBase = canonicalModelSlug(m.id).replace(/-\d{8}$/, '').replace(/-latest$/, '');
      return mBase === desiredWithoutDate;
    });
    if (baseMatch) return baseMatch;
  }

  return null;
}


/**
 * Classifies an HTTP / network error during key execution so we strictly distinguish:
 *  - `'dead'`          -> Key itself is permanently invalid, revoked, banned, expired, or out of balance/quota.
 *  - `'rate_limit'`    -> Temporary per-key rate limit (`429`); rotate to next key now, do NOT mark dead.
 *  - `'proxy_down'`    -> Proxy / upstream server error (`500/502/503/504`, DNS, timeout); key is NOT at fault!
 *  - `'request_error'` -> Bad request payload (`400`, unsupported parameter/turn); neither key nor proxy is dead.
 */
export function classifyKeyFailure({ status = 0, message = '', bodyJson = null } = {}) {
  const code = Number(status) || 0;
  const rawErrType = String(
    bodyJson?.error?.type || bodyJson?.error?.code || bodyJson?.code || '',
  ).toLowerCase();
  const text = `${message || ''} ${bodyJson?.error?.message || ''} ${rawErrType}`.toLowerCase();

  if (
    code >= 500 ||
    code === 0 ||
    text.includes('timed out') ||
    text.includes('econnrefused') ||
    text.includes('enotfound') ||
    text.includes('bad gateway') ||
    text.includes('service unavailable') ||
    text.includes('cloudflare')
  ) {
    return {
      kind: 'proxy_down',
      markDead: false,
      shouldTryNextKey: false,
      reason: message || `Proxy error (${code || 'network'})`,
    };
  }

  if (
    code === 401 ||
    rawErrType.includes('invalid_api_key') ||
    rawErrType.includes('authentication_error') ||
    rawErrType.includes('permission_denied') ||
    text.includes('invalid api key') ||
    text.includes('incorrect api key') ||
    text.includes('api key not valid') ||
    text.includes('invalid proxy key') ||
    text.includes('invalid password') ||
    text.includes('unauthorized') ||
    text.includes('key has been disabled') ||
    text.includes('key revoked') ||
    text.includes('user not found') ||
    text.includes('account deactivated') ||
    text.includes('banned') ||
    text.includes('key expired')
  ) {
    return {
      kind: 'dead',
      markDead: true,
      shouldTryNextKey: true,
      reason: code === 401 ? 'Invalid or revoked key (401)' : 'Key rejected or disabled',
    };
  }

  if (
    code === 402 ||
    rawErrType === 'insufficient_quota' ||
    rawErrType === 'billing_hard_limit_reached' ||
    text.includes('insufficient_quota') ||
    text.includes('exceeded your current quota') ||
    text.includes('insufficient balance') ||
    text.includes('out of credits') ||
    text.includes('credits exhausted') ||
    text.includes('quota exhausted') ||
    text.includes('token quota exhausted') ||
    text.includes('key limit reached') ||
    text.includes('payment required')
  ) {
    return {
      kind: 'dead',
      markDead: true,
      shouldTryNextKey: true,
      reason: 'Quota / balance exhausted',
    };
  }

  if (code === 403) {
    if (
      text.includes('key') ||
      text.includes('banned') ||
      text.includes('suspended') ||
      text.includes('disabled') ||
      text.includes('revoked') ||
      text.includes('quota')
    ) {
      return {
        kind: 'dead',
        markDead: true,
        shouldTryNextKey: true,
        reason: 'Key forbidden / suspended (403)',
      };
    }
    return {
      kind: 'rate_limit',
      markDead: false,
      shouldTryNextKey: true,
      reason: 'Access denied on this key (403)',
    };
  }

  if (code === 429 || rawErrType.includes('rate_limit') || text.includes('rate limit')) {
    return {
      kind: 'rate_limit',
      markDead: false,
      shouldTryNextKey: true,
      reason: 'Rate limited (429)',
    };
  }

  return {
    kind: 'request_error',
    markDead: false,
    shouldTryNextKey: false,
    reason: message || `HTTP ${code}`,
  };
}

