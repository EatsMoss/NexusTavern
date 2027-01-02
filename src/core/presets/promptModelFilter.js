/**
 * NexusTavern — Isomorphic Prompt Model & Model Family Filter Engine.
 *
 * Shared across server-side prompt compilation (`promptCompiler.js`,
 * `promptCompilationRules.js`, `presetStore.js`) and client-side UI
 * (`PromptManager`, `PromptEditorSheet`, `promptGroupsModel.js`) so model-scoped
 * prompts and XML groups evaluate identically during live token accounting,
 * UI badge rendering, and LLM context assembly.
 */

export const MODEL_FAMILY_CATALOG = Object.freeze([
  { id: 'claude', label: 'Claude', icon: 'claude', keywords: ['claude', 'anthropic'] },
  {
    id: 'gemini',
    label: 'Gemini',
    icon: 'makersuite',
    keywords: ['gemini', 'gemma', 'learnlm', 'google-ai', 'makersuite', 'vertex'],
  },
  { id: 'deepseek', label: 'DeepSeek', icon: 'deepseek', keywords: ['deepseek'] },
  {
    id: 'gpt',
    label: 'GPT / OpenAI',
    icon: 'openai',
    keywords: ['gpt-', 'gpt4', 'chatgpt', 'openai/'],
  },
  { id: 'grok', label: 'Grok', icon: 'xai', keywords: ['grok', 'x-ai/', 'xai/'] },
  {
    id: 'mistral',
    label: 'Mistral',
    icon: 'mistralai',
    keywords: ['mistral', 'mixtral', 'pixtral', 'codestral', 'ministral', 'magistral', 'devstral'],
  },
  { id: 'llama', label: 'Llama', icon: 'llamacpp', keywords: ['llama'] },
  { id: 'qwen', label: 'Qwen', icon: 'qwen', keywords: ['qwen', 'qwq'] },
  { id: 'moonshot', label: 'Kimi / Moonshot', icon: 'moonshot', keywords: ['kimi', 'moonshot'] },
  {
    id: 'glm',
    label: 'GLM / Zhipu',
    icon: 'zai',
    keywords: ['glm', 'chatglm', 'zhipu', 'z-ai/', 'zai/'],
  },
  { id: 'phi', label: 'Phi (Microsoft)', icon: 'generic', keywords: ['phi-3', 'phi-4', 'phi3', 'phi4'] },
  { id: 'minimax', label: 'MiniMax', icon: 'minimax', keywords: ['minimax'] },
  { id: 'cohere', label: 'Cohere', icon: 'cohere', keywords: ['command', 'cohere', 'aya-'] },
  {
    id: 'perplexity',
    label: 'Perplexity',
    icon: 'perplexity',
    keywords: ['sonar', 'perplexity', 'r1-1776'],
  },
  { id: 'yi', label: 'Yi / 01.AI', icon: '01ai', keywords: ['yi-', '01-ai/'] },
  {
    id: 'novelai',
    label: 'NovelAI',
    icon: 'novel',
    keywords: ['kayra', 'erato', 'clio', 'novelai'],
  },
]);

export const MODEL_FAMILY_BY_ID = new Map(
  MODEL_FAMILY_CATALOG.map((entry) => [entry.id, entry]),
);

const FAMILY_ID_ALIASES = Object.freeze({
  anthropic: 'claude',
  google: 'gemini',
  'google-ai': 'gemini',
  makersuite: 'gemini',
  vertexai: 'gemini',
  'vertex-ai': 'gemini',
  openai: 'gpt',
  xai: 'grok',
  'x-ai': 'grok',
  mistralai: 'mistral',
  llamacpp: 'llama',
  meta: 'llama',
  kimi: 'moonshot',
  zhipu: 'glm',
  zai: 'glm',
  '01ai': 'yi',
  novel: 'novelai',
});

export function normalizeFamilyId(rawFamily = '') {
  const clean = String(rawFamily || '').trim().toLowerCase();
  if (!clean) return '';
  return FAMILY_ID_ALIASES[clean] || clean;
}

export function stripRoutePrefixFromModelId(rawModelId = '') {
  const str = String(rawModelId || '').trim();
  if (!str) return '';
  return str.includes('::') ? str.split('::').pop().trim() : str;
}

/**
 * Infers the canonical model family ID (`claude`, `gemini`, `deepseek`, `gpt`,
 * `grok`, `mistral`, `llama`, `qwen`, `moonshot`, `glm`, `cohere`, `perplexity`,
 * `yi`, `novelai`, or a custom family ID) from a model ID, route ID, or explicit family.
 */
export function resolveCanonicalModelFamily(
  modelId = '',
  routeId = '',
  explicitFamily = '',
  customFamilies = [],
) {
  const normExplicit = normalizeFamilyId(explicitFamily);
  if (normExplicit && normExplicit !== 'other' && normExplicit !== 'generic') {
    if (MODEL_FAMILY_BY_ID.has(normExplicit)) {
      return normExplicit;
    }
    if (
      Array.isArray(customFamilies) &&
      customFamilies.some((cf) => String(cf?.id || '').toLowerCase() === normExplicit)
    ) {
      return normExplicit;
    }
  }

  const cleanModel = stripRoutePrefixFromModelId(modelId).toLowerCase();
  const cleanRoute = String(routeId || '').trim().toLowerCase();

  if (Array.isArray(customFamilies) && cleanModel) {
    for (const cf of customFamilies) {
      const kw = String(cf?.keyword || '').trim().toLowerCase();
      if (kw && cleanModel.includes(kw)) {
        return String(cf.id || kw).trim().toLowerCase();
      }
    }
  }

  if (cleanModel) {
    if (cleanModel.includes('claude') || cleanModel.includes('anthropic')) return 'claude';
    if (
      cleanModel.includes('gemini') ||
      cleanModel.includes('gemma') ||
      cleanModel.includes('learnlm')
    ) {
      return 'gemini';
    }
    if (cleanModel.includes('deepseek')) return 'deepseek';
    if (
      cleanModel.includes('gpt-') ||
      cleanModel.includes('gpt4') ||
      cleanModel.includes('chatgpt') ||
      /(?:^|\/|:)o[134](?:[-/]|$)/.test(cleanModel) ||
      cleanModel.startsWith('openai/')
    ) {
      return 'gpt';
    }
    if (
      cleanModel.includes('grok') ||
      cleanModel.includes('x-ai/') ||
      cleanModel.startsWith('xai/')
    ) {
      return 'grok';
    }
    if (
      cleanModel.includes('mistral') ||
      cleanModel.includes('mixtral') ||
      cleanModel.includes('pixtral') ||
      cleanModel.includes('codestral') ||
      cleanModel.includes('ministral') ||
      cleanModel.includes('magistral') ||
      cleanModel.includes('devstral')
    ) {
      return 'mistral';
    }
    if (cleanModel.includes('llama')) return 'llama';
    if (cleanModel.includes('qwen') || cleanModel.includes('qwq')) return 'qwen';
    if (cleanModel.includes('kimi') || cleanModel.includes('moonshot')) return 'moonshot';
    if (
      cleanModel.includes('glm') ||
      cleanModel.includes('chatglm') ||
      cleanModel.includes('zhipu') ||
      cleanModel.startsWith('z-ai/') ||
      cleanModel.startsWith('zai/')
    ) {
      return 'glm';
    }
    if (/(?:^|\/|-)phi[-_]?[34]/i.test(cleanModel)) return 'phi';
    if (cleanModel.includes('minimax')) return 'minimax';
    if (
      cleanModel.includes('command') ||
      cleanModel.includes('cohere') ||
      cleanModel.includes('aya-')
    ) {
      return 'cohere';
    }
    if (
      cleanModel.includes('sonar') ||
      cleanModel.includes('perplexity') ||
      cleanModel.includes('r1-1776')
    ) {
      return 'perplexity';
    }
    if (cleanModel.includes('yi-') || cleanModel.includes('01-ai/')) return 'yi';
    if (
      cleanModel.includes('kayra') ||
      cleanModel.includes('erato') ||
      cleanModel.includes('clio')
    ) {
      return 'novelai';
    }
  }

  if (cleanRoute) {
    if (cleanRoute.includes('anthropic') || cleanRoute.includes('claude')) return 'claude';
    if (
      cleanRoute.includes('google') ||
      cleanRoute.includes('vertex') ||
      cleanRoute.includes('gemini')
    ) {
      return 'gemini';
    }
    if (cleanRoute.includes('deepseek')) return 'deepseek';
    if (cleanRoute.includes('openai')) return 'gpt';
    if (cleanRoute.includes('xai') || cleanRoute.includes('grok')) return 'grok';
    if (cleanRoute.includes('mistral')) return 'mistral';
    if (cleanRoute.includes('moonshot') || cleanRoute.includes('kimi')) return 'moonshot';
    if (
      cleanRoute.includes('zai') ||
      cleanRoute.includes('zhipu') ||
      cleanRoute.includes('glm')
    ) {
      return 'glm';
    }
    if (cleanRoute.includes('cohere')) return 'cohere';
    if (cleanRoute.includes('perplexity')) return 'perplexity';
  }

  return normExplicit || 'other';
}

/**
 * Resolves the display metadata (`id`, `label`, `icon`) for a canonical or custom family ID.
 */
export function resolveFamilyDisplayMeta(familyId = '', customFamilies = []) {
  const norm = normalizeFamilyId(familyId);
  const catalogHit = MODEL_FAMILY_BY_ID.get(norm);
  if (catalogHit) {
    return catalogHit;
  }
  if (Array.isArray(customFamilies)) {
    const customHit = customFamilies.find(
      (cf) => String(cf?.id || '').trim().toLowerCase() === norm,
    );
    if (customHit) {
      const inferredFamily = resolveCanonicalModelFamily(
        customHit.keyword || customHit.label || '',
      );
      const inferredMeta = MODEL_FAMILY_BY_ID.get(inferredFamily);
      return {
        id: norm,
        label: String(customHit.label || customHit.keyword || norm).trim(),
        icon: inferredMeta?.icon || 'generic',
      };
    }
  }
  const fallbackLabel = norm ? norm.charAt(0).toUpperCase() + norm.slice(1) : 'Model';
  return {
    id: norm || 'other',
    label: fallbackLabel,
    icon: 'generic',
  };
}

/**
 * Normalizes a raw `bb_model_filter` value into `{ families: string[], models: string[] }`.
 */
export function normalizePromptModelFilter(rawFilter) {
  if (!rawFilter || typeof rawFilter !== 'object' || Array.isArray(rawFilter)) {
    return { families: [], models: [] };
  }

  const seenFamilies = new Set();
  const families = [];
  if (Array.isArray(rawFilter.families)) {
    for (const item of rawFilter.families) {
      const clean = normalizeFamilyId(item);
      if (clean && !seenFamilies.has(clean)) {
        seenFamilies.add(clean);
        families.push(clean);
      }
    }
  }

  const seenModels = new Set();
  const models = [];
  if (Array.isArray(rawFilter.models)) {
    for (const item of rawFilter.models) {
      const clean = stripRoutePrefixFromModelId(item);
      const key = clean.toLowerCase();
      if (clean && !seenModels.has(key)) {
        seenModels.add(key);
        models.push(clean);
      }
    }
  }

  return { families, models };
}

/**
 * Returns `true` when the normalized or raw filter specifies at least one family or model.
 */
export function hasActivePromptModelFilter(rawFilter) {
  const norm = normalizePromptModelFilter(rawFilter);
  return norm.families.length > 0 || norm.models.length > 0;
}

/**
 * Returns a clean serializable `{ families, models }` object for disk/draft storage,
 * or `null` when empty so default prompts stay clean without redundant fields.
 */
export function serializePromptModelFilterForStorage(rawFilter) {
  const norm = normalizePromptModelFilter(rawFilter);
  if (norm.families.length === 0 && norm.models.length === 0) {
    return null;
  }
  return norm;
}

/**
 * Checks whether an active model ID matches a target model rule.
 * Supports exact matches (ignoring `route::` or `provider/` prefixes)
 * as well as case-insensitive model ID equality.
 */
export function doesModelIdMatchTarget(activeModelContext, targetModelId = '') {
  const targetClean = stripRoutePrefixFromModelId(targetModelId).toLowerCase();
  if (!targetClean) return false;

  const candidates = [
    activeModelContext?.modelId,
    activeModelContext?.rawModelId,
    activeModelContext?.upstreamModelId,
    activeModelContext?.modelName,
  ]
    .map((v) => stripRoutePrefixFromModelId(v).toLowerCase())
    .filter(Boolean);

  if (candidates.length === 0) return false;

  const targetBare = targetClean.includes('/') ? targetClean.split('/').pop() : targetClean;

  for (const cand of candidates) {
    if (cand === targetClean) return true;
    const candBare = cand.includes('/') ? cand.split('/').pop() : cand;
    if (candBare && targetBare && candBare === targetBare) return true;
  }

  return false;
}

/**
 * Evaluates a prompt's `bb_model_filter` against the currently selected chat model.
 */
export function evaluatePromptModelFilter(
  rawFilter,
  activeModelContext = null,
  customFamilies = [],
) {
  const filter = normalizePromptModelFilter(rawFilter);
  const hasFilter = filter.families.length > 0 || filter.models.length > 0;

  if (!hasFilter) {
    return {
      hasFilter: false,
      isMatch: true,
      matchedBy: null,
      matchedTarget: null,
      filter,
    };
  }

  if (!activeModelContext || typeof activeModelContext !== 'object') {
    return {
      hasFilter: true,
      isMatch: false,
      matchedBy: null,
      matchedTarget: null,
      filter,
    };
  }

  const activeModelId =
    activeModelContext.modelId ||
    activeModelContext.upstreamModelId ||
    activeModelContext.rawModelId ||
    '';
  const activeRouteId = activeModelContext.routeId || '';
  const activeExplicitFamily = activeModelContext.family || '';
  const resolvedCustomFamilies =
    Array.isArray(customFamilies) && customFamilies.length > 0
      ? customFamilies
      : Array.isArray(activeModelContext.customFamilies)
        ? activeModelContext.customFamilies
        : [];

  for (const targetModel of filter.models) {
    if (doesModelIdMatchTarget(activeModelContext, targetModel)) {
      return {
        hasFilter: true,
        isMatch: true,
        matchedBy: 'model',
        matchedTarget: targetModel,
        filter,
      };
    }
  }

  if (filter.families.length > 0 && (activeModelId || activeExplicitFamily || activeRouteId)) {
    const activeFamily = resolveCanonicalModelFamily(
      activeModelId,
      activeRouteId,
      activeExplicitFamily,
      resolvedCustomFamilies,
    );
    for (const targetFamily of filter.families) {
      if (activeFamily && activeFamily === normalizeFamilyId(targetFamily)) {
        return {
          hasFilter: true,
          isMatch: true,
          matchedBy: 'family',
          matchedTarget: targetFamily,
          filter,
        };
      }
      const customEntry = resolvedCustomFamilies.find(
        (cf) => String(cf?.id || '').trim().toLowerCase() === targetFamily,
      );
      if (customEntry?.keyword) {
        const kw = String(customEntry.keyword).trim().toLowerCase();
        if (kw && String(activeModelId).toLowerCase().includes(kw)) {
          return {
            hasFilter: true,
            isMatch: true,
            matchedBy: 'family',
            matchedTarget: targetFamily,
            filter,
          };
        }
      }
    }
  }

  return {
    hasFilter: true,
    isMatch: false,
    matchedBy: null,
    matchedTarget: null,
    filter,
  };
}

/**
 * Builds UI badge & tooltip metadata for a prompt or XML group's `bb_model_filter`.
 */
export function resolvePromptModelFilterBadgeMeta(
  rawFilter,
  activeModelContext = null,
  customFamilies = [],
) {
  const evalResult = evaluatePromptModelFilter(rawFilter, activeModelContext, customFamilies);
  if (!evalResult.hasFilter) return null;

  const { filter, isMatch } = evalResult;
  const resolvedCustomFamilies =
    Array.isArray(customFamilies) && customFamilies.length > 0
      ? customFamilies
      : Array.isArray(activeModelContext?.customFamilies)
        ? activeModelContext.customFamilies
        : [];

  const iconEntries = [];
  const seenIcons = new Set();
  const targetLabels = [];

  for (const famId of filter.families) {
    const meta = resolveFamilyDisplayMeta(famId, resolvedCustomFamilies);
    targetLabels.push(`${meta.label} family`);
    const iconKey = meta.icon || famId;
    if (!seenIcons.has(iconKey)) {
      seenIcons.add(iconKey);
      iconEntries.push({ key: iconKey, model: '', api: iconKey, label: meta.label });
    }
  }

  for (const modId of filter.models) {
    const famId = resolveCanonicalModelFamily(modId, '', '', resolvedCustomFamilies);
    const famMeta = resolveFamilyDisplayMeta(famId, resolvedCustomFamilies);
    const shortMod = modId.includes('/') ? modId.split('/').pop() : modId;
    targetLabels.push(shortMod);
    const iconKey = famMeta.icon && famMeta.icon !== 'generic' ? famMeta.icon : modId;
    if (!seenIcons.has(iconKey)) {
      seenIcons.add(iconKey);
      iconEntries.push({
        key: iconKey,
        model: modId,
        api: famMeta.icon !== 'generic' ? famMeta.icon : '',
        label: shortMod,
      });
    }
  }

  const totalTargets = filter.families.length + filter.models.length;
  let primaryLabel;
  if (filter.families.length === 1 && filter.models.length === 0) {
    primaryLabel = resolveFamilyDisplayMeta(filter.families[0], resolvedCustomFamilies).label;
  } else if (filter.families.length === 0 && filter.models.length === 1) {
    const rawMod = filter.models[0];
    primaryLabel = rawMod.includes('/') ? rawMod.split('/').pop() : rawMod;
  } else if (filter.families.length > 0) {
    const firstFam = resolveFamilyDisplayMeta(filter.families[0], resolvedCustomFamilies).label;
    primaryLabel = `${firstFam} +${totalTargets - 1}`;
  } else {
    const firstMod = filter.models[0].includes('/')
      ? filter.models[0].split('/').pop()
      : filter.models[0];
    primaryLabel = `${firstMod} +${totalTargets - 1}`;
  }

  const activeModelDisplay =
    activeModelContext?.modelName ||
    stripRoutePrefixFromModelId(activeModelContext?.modelId || '') ||
    'No model selected';

  const targetsSummary = targetLabels.join(', ');
  const tooltipText = isMatch
    ? `Active for current model (${activeModelDisplay}) • Sent only for: ${targetsSummary}`
    : `Standby for ${activeModelDisplay} • Only sent when model matches: ${targetsSummary}`;

  return {
    hasFilter: true,
    isMatch,
    primaryLabel,
    totalTargets,
    icons: iconEntries.slice(0, 3),
    extraIconsCount: Math.max(0, iconEntries.length - 3),
    targetsSummary,
    activeModelDisplay,
    tooltipText,
    filter,
  };
}
