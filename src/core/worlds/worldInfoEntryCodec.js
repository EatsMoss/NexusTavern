import {
  WI_SELECTIVE_LOGIC,
  WI_POSITION,
} from './worldInfoModel.js';

function cleanKeysList(raw) {
  if (typeof raw === 'string') {
    return raw.split(',').map((k) => k.trim()).filter(Boolean);
  }
  if (!Array.isArray(raw)) return [];
  return raw.map((k) => String(k ?? '').trim()).filter(Boolean);
}

function toNullableBool(val) {
  return val === true || val === false ? val : null;
}

function toFiniteInt(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

const KNOWN_ENTRY_KEYS = new Set([
  'uid', 'id', 'key', 'keys', 'keysecondary', 'secondary_keys', 'comment', 'name',
  'content', 'constant', 'vectorized', 'selective', 'selectiveLogic', 'addMemo',
  'order', 'insertion_order', 'position', 'disable', 'enabled', 'excludeRecursion',
  'preventRecursion', 'delayUntilRecursion', 'probability', 'useProbability', 'depth',
  'group', 'groupOverride', 'groupWeight', 'scanDepth', 'caseSensitive', 'matchWholeWords',
  'useGroupScoring', 'automationId', 'role', 'sticky', 'cooldown', 'delay', 'displayIndex',
  'matchPersonaDescription', 'matchCharacterDescription', 'matchCharacterDepthPrompt',
  'matchScenario', 'matchCreatorNotes', 'matchCharacterPersonality', 'outletName',
  'ignoreBudget', 'retrievalMode', 'keepWhole', 'triggers', 'characterFilter', 'rawExtra',
]);

/**
 * Normalizes a single SillyTavern World Info / `character_book` entry into a clean
 * shape while retaining unknown extension fields in `rawExtra` for lossless round-trip.
 */
export function normalizeLoreEntry(raw = {}, fallbackUid = 0) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const ext = src.extensions && typeof src.extensions === 'object' ? src.extensions : {};
  const bookbound = ext.bookbound || src.rawExtra?.extensions?.bookbound || {};
  const characterFilter = src.characterFilter ?? ext.character_filter;

  const uid = toFiniteInt(src.uid ?? src.id, fallbackUid);
  const key = cleanKeysList(src.key ?? src.keys);
  const keysecondary = cleanKeysList(src.keysecondary ?? src.secondary_keys);
  const disable =
    src.disable !== undefined
      ? Boolean(src.disable)
      : src.enabled !== undefined
        ? !src.enabled
        : false;

  const selectiveLogic = [0, 1, 2, 3].includes(Number(src.selectiveLogic ?? ext.selective_logic))
    ? Number(src.selectiveLogic ?? ext.selective_logic)
    : WI_SELECTIVE_LOGIC.AND_ANY;

  const preserved = src.rawExtra && typeof src.rawExtra === 'object' ? { ...src.rawExtra } : {};
  for (const [k, v] of Object.entries(src)) {
    if (!KNOWN_ENTRY_KEYS.has(k)) preserved[k] = v;
  }

  return {
    uid,
    key,
    keysecondary,
    comment: String(src.comment ?? src.name ?? ''),
    content: String(src.content ?? ''),
    constant: Boolean(src.constant),
    vectorized: Boolean(src.vectorized ?? ext.vectorized),
    retrievalMode: (src.retrievalMode ?? bookbound.retrievalMode) === 'keywords_only' ? 'keywords_only' : 'auto',
    keepWhole: Boolean(src.keepWhole ?? bookbound.keepWhole),
    ignoreBudget: Boolean(src.ignoreBudget ?? ext.ignore_budget),
    outletName: String(src.outletName ?? ext.outlet_name ?? ext.outletName ?? ''),
    selective: src.selective !== undefined ? Boolean(src.selective) : true,
    selectiveLogic,
    addMemo: src.addMemo !== undefined ? Boolean(src.addMemo) : true,
    order: toFiniteInt(src.order ?? src.insertion_order, 100),
    position: toFiniteInt(src.position ?? ext.position, WI_POSITION.BEFORE_CHAR),
    disable,
    excludeRecursion: Boolean(src.excludeRecursion ?? ext.exclude_recursion),
    preventRecursion: Boolean(src.preventRecursion ?? ext.prevent_recursion),
    delayUntilRecursion: src.delayUntilRecursion ?? ext.delay_until_recursion ?? false,
    probability: Math.max(0, Math.min(100, toFiniteInt(src.probability ?? ext.probability, 100))),
    useProbability:
      src.useProbability !== undefined
        ? Boolean(src.useProbability)
        : ext.useProbability !== undefined
          ? Boolean(ext.useProbability)
          : true,
    depth: Math.max(0, toFiniteInt(src.depth ?? ext.depth, 4)),
    group: String(src.group ?? ext.group ?? ''),
    groupOverride: Boolean(src.groupOverride ?? ext.group_override),
    groupWeight: Math.max(1, toFiniteInt(src.groupWeight ?? ext.group_weight, 100)),
    scanDepth:
      src.scanDepth === null || src.scanDepth === undefined || src.scanDepth === ''
        ? null
        : Math.max(0, toFiniteInt(src.scanDepth, 4)),
    caseSensitive: toNullableBool(src.caseSensitive ?? ext.case_sensitive),
    matchWholeWords: toNullableBool(src.matchWholeWords ?? ext.match_whole_words),
    useGroupScoring: toNullableBool(src.useGroupScoring ?? ext.use_group_scoring),
    automationId: String(src.automationId ?? ext.automation_id ?? ''),
    role: [0, 1, 2].includes(Number(src.role ?? ext.role)) ? Number(src.role ?? ext.role) : 0,
    sticky: Math.max(0, toFiniteInt(src.sticky ?? ext.sticky, 0)),
    cooldown: Math.max(0, toFiniteInt(src.cooldown ?? ext.cooldown, 0)),
    delay: Math.max(0, toFiniteInt(src.delay ?? ext.delay, 0)),
    displayIndex: toFiniteInt(src.displayIndex, fallbackUid),
    matchPersonaDescription: Boolean(src.matchPersonaDescription ?? ext.match_persona_description),
    matchCharacterDescription: Boolean(src.matchCharacterDescription ?? ext.match_character_description),
    matchCharacterPersonality: Boolean(src.matchCharacterPersonality ?? ext.match_character_personality),
    matchCharacterDepthPrompt: Boolean(src.matchCharacterDepthPrompt ?? ext.match_character_depth_prompt),
    matchScenario: Boolean(src.matchScenario ?? ext.match_scenario),
    matchCreatorNotes: Boolean(src.matchCreatorNotes ?? ext.match_creator_notes),
    triggers: Array.isArray(src.triggers) ? src.triggers.map(String) : [],
    characterFilter:
      Array.isArray(characterFilter) ? characterFilter.map((item) => ({ ...item })) :
      characterFilter && typeof characterFilter === 'object'
        ? {
            isExclude: Boolean(characterFilter.isExclude),
            names: cleanKeysList(characterFilter.names),
            tags: cleanKeysList(characterFilter.tags),
          }
        : { isExclude: false, names: [], tags: [] },
    rawExtra: preserved,
  };
}
