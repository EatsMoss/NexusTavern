import { resolveFacetPresetId } from './facetPresets.js';

/**
 * Retrieval settings contract for Smart Lore Retrieval (`world_info.retrieval`).
 *
 * Lives in the same `settings.json` group as the existing SillyTavern `world_info_*`
 * keys, is read through `normalizeWorldScanSettings` and written through
 * `saveWorldScanSettingsPatch`, so no new persistence path is introduced.
 *
 * Every value is bounded here: a hand-edited `settings.json` must never be able to
 * produce a zero budget, a negative reserve or an unbounded `topK`.
 */

export const DEFAULT_LORE_RETRIEVAL_SETTINGS = Object.freeze({
  enabled: true,
  chunkTargetTokens: 300,
  chunkMaxTokens: 600,
  topK: 20,
  // 0 = auto: retain 50% of activated lore (with a 12,000 token floor and a 70% context
  // safety ceiling), independent of how large the model's context window is.
  loreBudgetPercent: 0,
  loreBudgetCapTokens: 0,
  constantReservePercent: 35,
  // Share of an entry's passages that must be relevant before the whole entry is
  // injected instead of only the matching passages (hybrid granularity).
  wholeEntryThresholdPercent: 50,
  legacyConstantUnlimited: false,
  bm25Weight: 1,
  routerWeight: 1,
  embeddingWeight: 1,
  facets: Object.freeze({
    preset: 'balanced', facts: 0, voice: 0, psychology: 0, detail: 0,
    compressKeepPercent: 50, respectStructuralBreaks: true, twoPass: false, twoPassTopK: 6,
  }),
  router: Object.freeze({
    enabled: false,
    useMainModel: true,
    connectionId: '',
    modelId: '',
  }),
  embeddings: Object.freeze({
    enabled: false,
    connectionId: '',
    modelId: 'gemini-embedding-001',
    dimensions: 768,
    minScore: 0.35,
    requestIntervalMs: 2000,
    rateLimitMode: 'rpm',
    requestsPerMinute: 30,
    maxItemsPerBatch: 100,
    maxTokensPerBatch: 24000,
  }),
});

function toBoundedInt(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

/** Merge a partial retrieval patch without replacing neighboring nested settings. */
export function mergeLoreRetrievalSettings(current = {}, patch = {}) {
  return normalizeLoreRetrievalSettings({
    ...current,
    ...patch,
    ...Object.fromEntries(['facets', 'router', 'embeddings'].map((key) => [key, {
      ...current?.[key], ...patch?.[key],
    }])),
  });
}

function toBoundedWeight(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.min(10, parsed);
}

function toBool(value, fallback) {
  if (typeof value === 'boolean') return value;
  // Only explicit booleans (or their JSON string form) are accepted; anything else
  // falls back to the default instead of being coerced by truthiness.
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

function toId(value) {
  return String(value ?? '').trim();
}

function normalizeRouter(raw, defaults) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: toBool(src.enabled, defaults.enabled),
    useMainModel: toBool(src.useMainModel, defaults.useMainModel),
    connectionId: toId(src.connectionId),
    modelId: toId(src.modelId),
  };
}

function normalizeEmbeddings(raw, defaults) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: toBool(src.enabled, defaults.enabled),
    connectionId: toId(src.connectionId),
    modelId: toId(src.modelId) || defaults.modelId,
    dimensions: toBoundedInt(src.dimensions, defaults.dimensions, 128, 3072),
    minScore: normalizeEmbeddingMinScore(src.minScore),
    requestIntervalMs: toBoundedInt(src.requestIntervalMs, defaults.requestIntervalMs, 0, 60000),
    rateLimitMode: src.rateLimitMode === 'interval' ? 'interval' : defaults.rateLimitMode,
    requestsPerMinute: toBoundedInt(src.requestsPerMinute, defaults.requestsPerMinute, 1, 600),
    ...normalizeLoreEmbeddingBatchSettings(src),
  };
}

/** Query-time only; never part of an embedding index or transport signature. */
export function normalizeEmbeddingMinScore(value) {
  const parsed = value === null || value === '' ? NaN : Number(value);
  return Number.isFinite(parsed) ? Math.min(0.95, Math.max(0, parsed))
    : DEFAULT_LORE_RETRIEVAL_SETTINGS.embeddings.minScore;
}

/** Shared by index planning and transport, including callers with legacy settings. */
export function normalizeLoreEmbeddingBatchSettings(settings = {}) {
  const defaults = DEFAULT_LORE_RETRIEVAL_SETTINGS.embeddings;
  return {
    maxItemsPerBatch: toBoundedInt(settings.maxItemsPerBatch, defaults.maxItemsPerBatch, 1, 2048),
    maxTokensPerBatch: toBoundedInt(settings.maxTokensPerBatch, defaults.maxTokensPerBatch, 1, 300000),
  };
}

/**
 * Normalizes raw `world_info.retrieval` settings into the canonical bounded shape.
 * Distance between `chunkTargetTokens` and `chunkMaxTokens` is repaired the same way
 * `normalizeChunkerConfig` does it, so the index cache and the retriever agree.
 */
export function normalizeLoreRetrievalSettings(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const defaults = DEFAULT_LORE_RETRIEVAL_SETTINGS;
  const rawFacets = src.facets || {};
  const facets = {
    facts: toBoundedInt(rawFacets.facts, 0, 0, 100),
    voice: toBoundedInt(rawFacets.voice, 0, 0, 100),
    psychology: toBoundedInt(rawFacets.psychology, 0, 0, 100),
    detail: toBoundedInt(rawFacets.detail, 0, 0, 100),
    compressKeepPercent: toBoundedInt(rawFacets.compressKeepPercent, 50, 20, 100),
    respectStructuralBreaks: toBool(rawFacets.respectStructuralBreaks, true),
    twoPass: toBool(rawFacets.twoPass, false),
    twoPassTopK: toBoundedInt(rawFacets.twoPassTopK, 6, 1, 50),
  };
  facets.preset = resolveFacetPresetId(facets);
  const chunkTargetTokens = toBoundedInt(src.chunkTargetTokens, defaults.chunkTargetTokens, 32, 4000);
  const chunkMaxTokens = Math.max(
    chunkTargetTokens,
    toBoundedInt(
      src.chunkMaxTokens,
      Math.max(defaults.chunkMaxTokens, chunkTargetTokens),
      32,
      8000,
    ),
  );

  return {
    enabled: toBool(src.enabled, defaults.enabled),
    chunkTargetTokens,
    chunkMaxTokens,
    topK: toBoundedInt(src.topK, defaults.topK, 1, 100),
    loreBudgetPercent: toBoundedInt(src.loreBudgetPercent, defaults.loreBudgetPercent, 0, 100),
    loreBudgetCapTokens: Math.max(
      0,
      toBoundedInt(src.loreBudgetCapTokens, defaults.loreBudgetCapTokens, 0, 2000000),
    ),
    constantReservePercent: toBoundedInt(
      src.constantReservePercent,
      defaults.constantReservePercent,
      0,
      100,
    ),
    wholeEntryThresholdPercent: toBoundedInt(
      src.wholeEntryThresholdPercent,
      defaults.wholeEntryThresholdPercent,
      0,
      100,
    ),
    legacyConstantUnlimited: toBool(src.legacyConstantUnlimited, defaults.legacyConstantUnlimited),
    bm25Weight: toBoundedWeight(src.bm25Weight, defaults.bm25Weight),
    routerWeight: toBoundedWeight(src.routerWeight, defaults.routerWeight),
    embeddingWeight: toBoundedWeight(src.embeddingWeight, defaults.embeddingWeight),
    facets,
    router: normalizeRouter(src.router, defaults.router),
    embeddings: normalizeEmbeddings(src.embeddings, defaults.embeddings),
  };
}