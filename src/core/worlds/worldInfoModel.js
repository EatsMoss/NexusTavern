/**
 * Isomorphic SillyTavern World Info (Lorebook) schema, lossless serializer,
 * Unicode-aware keyword/regex matcher, recursion/group/timed-effects scanner,
 * and human-readable UI metadata helpers.
 *
 * Shared between client (`src/`) and Node.js server (`server/`).
 */

import { normalizeLoreRetrievalSettings } from '../lore/retrievalSettings.js';

export const WI_SELECTIVE_LOGIC = Object.freeze({
  AND_ANY: 0,
  NOT_ALL: 1,
  NOT_ANY: 2,
  AND_ALL: 3,
});

export const WI_SELECTIVE_LOGIC_OPTIONS = Object.freeze([
  { value: 0, label: 'Also match ANY of', shortLabel: 'AND ANY' },
  { value: 3, label: 'Also match ALL of', shortLabel: 'AND ALL' },
  { value: 2, label: 'Unless ANY match', shortLabel: 'NOT ANY' },
  { value: 1, label: 'Unless ALL match', shortLabel: 'NOT ALL' },
]);

export const WI_POSITION = Object.freeze({
  BEFORE_CHAR: 0,
  AFTER_CHAR: 1,
  AN_TOP: 2,
  AN_BOTTOM: 3,
  AT_DEPTH: 4,
  EM_TOP: 5,
  EM_BOTTOM: 6,
  OUTLET: 7,
});

export const WI_POSITION_OPTIONS = Object.freeze([
  { value: 0, label: 'Before Character Info', shortLabel: 'Before Char' },
  { value: 1, label: 'After Character Info', shortLabel: 'After Char' },
  { value: 4, label: 'In Chat @ Depth', shortLabel: '@Depth' },
  { value: 5, label: 'Before Example Dialogues', shortLabel: 'Before Examples' },
  { value: 6, label: 'After Example Dialogues', shortLabel: 'After Examples' },
  { value: 2, label: "Before Author's Note", shortLabel: 'Before AN' },
  { value: 3, label: "After Author's Note", shortLabel: 'After AN' },
  { value: 7, label: 'Outlet (Macro / Template)', shortLabel: 'Outlet' },
]);

export const WI_ROLE_OPTIONS = Object.freeze([
  { value: 0, role: 'system', label: 'System', shortLabel: 'sys' },
  { value: 1, role: 'user', label: 'User', shortLabel: 'user' },
  { value: 2, role: 'assistant', label: 'Assistant', shortLabel: 'asst' },
]);

export const DEFAULT_WORLD_SCAN_SETTINGS = Object.freeze({
  globalSelect: [],
  scanDepth: 4,
  contextBudgetPercent: 25,
  budgetCapTokens: 0,
  minActivations: 0,
  maxDepth: 0,
  recursive: true,
  maxRecursionSteps: 3,
  includeNames: true,
  caseSensitive: false,
  matchWholeWords: false,
  useGroupScoring: false,
  overflowAlert: false,
});

export function estimateLoreTokens(text = '') {
  const clean = String(text || '');
  if (!clean.trim()) return 0;
  return Math.max(1, Math.ceil(clean.length / 3.8));
}

function toInt(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

/**
 * Normalizes global `settings.world_info` + top-level SillyTavern `world_info_*` keys.
 * The Smart Retrieval block lives inside the same `world_info` object, so both the
 * classic scanner and the retriever read one canonical settings shape.
 */
export function normalizeWorldScanSettings(settingsObj = {}) {
  const wi = settingsObj?.world_info && typeof settingsObj.world_info === 'object'
    ? settingsObj.world_info
    : {};

  const globalSelect = Array.isArray(wi.globalSelect)
    ? Array.from(new Set(wi.globalSelect.map((x) => String(x || '').trim()).filter(Boolean)))
    : [];

  return {
    globalSelect,
    scanDepth: Math.max(
      0,
      toInt(settingsObj?.world_info_depth ?? wi.scanDepth, DEFAULT_WORLD_SCAN_SETTINGS.scanDepth),
    ),
    contextBudgetPercent: Math.max(
      1,
      Math.min(
        100,
        toInt(
          settingsObj?.world_info_budget ?? wi.contextBudgetPercent,
          DEFAULT_WORLD_SCAN_SETTINGS.contextBudgetPercent,
        ),
      ),
    ),
    budgetCapTokens: Math.max(
      0,
      toInt(
        settingsObj?.world_info_budget_cap ?? wi.budgetCapTokens,
        DEFAULT_WORLD_SCAN_SETTINGS.budgetCapTokens,
      ),
    ),
    minActivations: Math.max(
      0,
      toInt(
        settingsObj?.world_info_min_activations ?? wi.minActivations,
        DEFAULT_WORLD_SCAN_SETTINGS.minActivations,
      ),
    ),
    maxDepth: Math.max(
      0,
      toInt(
        settingsObj?.world_info_min_activations_depth_max ?? wi.maxDepth,
        DEFAULT_WORLD_SCAN_SETTINGS.maxDepth,
      ),
    ),
    recursive:
      settingsObj?.world_info_recursive !== undefined
        ? Boolean(settingsObj.world_info_recursive)
        : wi.recursive !== undefined
          ? Boolean(wi.recursive)
          : DEFAULT_WORLD_SCAN_SETTINGS.recursive,
    maxRecursionSteps: Math.max(
      0,
      Math.min(
        20,
        toInt(
          settingsObj?.world_info_max_recursion_steps ?? wi.maxRecursionSteps,
          DEFAULT_WORLD_SCAN_SETTINGS.maxRecursionSteps,
        ),
      ),
    ),
    includeNames:
      settingsObj?.world_info_include_names !== undefined
        ? Boolean(settingsObj.world_info_include_names)
        : wi.includeNames !== undefined
          ? Boolean(wi.includeNames)
          : DEFAULT_WORLD_SCAN_SETTINGS.includeNames,
    caseSensitive:
      settingsObj?.world_info_case_sensitive !== undefined
        ? Boolean(settingsObj.world_info_case_sensitive)
        : Boolean(wi.caseSensitive),
    matchWholeWords:
      settingsObj?.world_info_match_whole_words !== undefined
        ? Boolean(settingsObj.world_info_match_whole_words)
        : Boolean(wi.matchWholeWords),
    useGroupScoring:
      settingsObj?.world_info_use_group_scoring !== undefined
        ? Boolean(settingsObj.world_info_use_group_scoring)
        : Boolean(wi.useGroupScoring),
    overflowAlert: Boolean(settingsObj?.world_info_overflow_alert ?? wi.overflowAlert),
    retrieval: normalizeLoreRetrievalSettings(wi.retrieval),
  };
}
