import {
  WI_SELECTIVE_LOGIC_OPTIONS,
  WI_POSITION,
  WI_POSITION_OPTIONS,
  WI_ROLE_OPTIONS,
  estimateLoreTokens,
} from './worldInfoModel.js';
import { normalizeLoreEntry } from './worldInfoEntryCodec.js';

export { normalizeLoreEntry, estimateLoreTokens };

export function createDefaultLoreEntry(overrides = {}, nextUid = 0) {
  return normalizeLoreEntry(
    {
      uid: nextUid,
      displayIndex: nextUid,
      comment: '',
      key: [],
      keysecondary: [],
      content: '',
      constant: false,
      vectorized: false,
      selective: true,
      selectiveLogic: 0,
      position: WI_POSITION.BEFORE_CHAR,
      depth: 4,
      order: 100,
      role: 0,
      disable: false,
      probability: 100,
      useProbability: true,
      ...overrides,
    },
    nextUid,
  );
}

/**
 * Serializes a normalized entry back into native SillyTavern `worlds/*.json` entry format,
 * preserving all unknown ST / third-party fields from `rawExtra`.
 */
export function serializeLoreEntryToSt(entry, fallbackIndex = 0) {
  const norm = normalizeLoreEntry(entry, fallbackIndex);
  const { rawExtra, retrievalMode, keepWhole, ...fields } = norm;
  const extensions = rawExtra?.extensions || {};

  return {
    ...(rawExtra || {}),
    ...fields,
    extensions: { ...extensions, bookbound: { ...extensions.bookbound, retrievalMode, keepWhole } },
    displayIndex: Number.isFinite(fields.displayIndex) ? fields.displayIndex : fallbackIndex,
  };
}

/**
 * Parses a raw SillyTavern world JSON document (`{ entries: { "0": {...} }, ... }`)
 * or Character Card `character_book` into `{ entries: NormalizedEntry[], rawBookExtra }`.
 */
export function parseWorldBookDocument(rawDoc = {}) {
  const doc = rawDoc && typeof rawDoc === 'object' ? rawDoc : {};
  const rawEntriesField = doc.entries;

  let rawList = [];
  if (Array.isArray(rawEntriesField)) {
    rawList = rawEntriesField;
  } else if (rawEntriesField && typeof rawEntriesField === 'object') {
    rawList = Object.entries(rawEntriesField)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([, val]) => val);
  }

  const usedUids = new Set();
  const entries = rawList
    .filter((item) => item && typeof item === 'object')
    .map((item, idx) => {
      const normalized = normalizeLoreEntry(item, idx);
      let safeUid = normalized.uid;
      if (usedUids.has(safeUid)) {
        safeUid = idx;
        while (usedUids.has(safeUid)) safeUid += 1;
      }
      usedUids.add(safeUid);
      return { ...normalized, uid: safeUid };
    });

  entries.sort((a, b) => (a.displayIndex ?? a.uid) - (b.displayIndex ?? b.uid));

  const rawBookExtra = {};
  for (const [k, v] of Object.entries(doc)) {
    if (k !== 'entries') rawBookExtra[k] = v;
  }

  return { entries, rawBookExtra };
}

/**
 * Serializes `{ entries, rawBookExtra }` back to SillyTavern's `{ entries: { "0": ... } }` JSON.
 */
export function serializeWorldBookDocument(entries = [], rawBookExtra = {}) {
  const entriesDict = {};
  (Array.isArray(entries) ? entries : []).forEach((entry, idx) => {
    const serialized = serializeLoreEntryToSt({ ...entry, displayIndex: idx }, idx);
    entriesDict[String(serialized.uid)] = serialized;
  });

  return {
    ...(rawBookExtra && typeof rawBookExtra === 'object' ? rawBookExtra : {}),
    entries: entriesDict,
  };
}

export function resolveEntryStrategy(entry) {
  if (entry?.constant) return 'constant';
  if (entry?.vectorized) return 'vector';
  return 'keyword';
}

export function formatEntryPlacementLabel(entry) {
  const pos = Number(entry?.position ?? WI_POSITION.BEFORE_CHAR);
  if (pos === WI_POSITION.AT_DEPTH) {
    const roleOpt =
      WI_ROLE_OPTIONS.find((r) => r.value === Number(entry?.role ?? 0)) || WI_ROLE_OPTIONS[0];
    return `@D${Number(entry?.depth ?? 4)} · ${roleOpt.shortLabel}`;
  }
  const found = WI_POSITION_OPTIONS.find((p) => p.value === pos);
  return found ? found.shortLabel : 'Before Char';
}

export function formatSecondaryLogicShort(logicValue) {
  const found = WI_SELECTIVE_LOGIC_OPTIONS.find((o) => o.value === Number(logicValue));
  return found ? found.shortLabel : 'AND ANY';
}

export function summarizeEntryAdvancedRules(entry) {
  if (!entry) return { count: 0, badge: '' };
  const tags = [];
  if (entry.useProbability !== false && Number(entry.probability ?? 100) < 100) {
    tags.push(`${entry.probability}%`);
  }
  if (Number(entry.sticky) > 0) tags.push(`Sticky ${entry.sticky}`);
  if (Number(entry.cooldown) > 0) tags.push(`CD ${entry.cooldown}`);
  if (Number(entry.delay) > 0) tags.push(`Delay ${entry.delay}`);
  if (entry.group) tags.push(`Grp:${entry.group}`);
  if (entry.excludeRecursion || entry.preventRecursion || entry.delayUntilRecursion) {
    tags.push('Rec');
  }
  if (entry.caseSensitive === true) tags.push('Aa');
  if (entry.matchWholeWords === true) tags.push('Word');
  if (entry.scanDepth !== null && entry.scanDepth !== undefined) {
    tags.push(`Scan ${entry.scanDepth}`);
  }
  if (
    entry.matchPersonaDescription ||
    entry.matchCharacterDescription ||
    entry.matchCharacterPersonality ||
    entry.matchScenario ||
    entry.matchCreatorNotes
  ) {
    tags.push('+Ctx');
  }
  return {
    count: tags.length,
    badge: tags.slice(0, 2).join(' · ') + (tags.length > 2 ? ` +${tags.length - 2}` : ''),
  };
}


export function resolveLoreEntryDisplayTitle({
  title = '',
  keys = [],
  fallbackIndex = 0,
} = {}) {
  const cleanTitle = String(title || '').trim();
  if (cleanTitle) return { text: cleanTitle, fromKeys: false };

  const cleanKeys = (Array.isArray(keys) ? keys : [])
    .map((k) => String(k || '').trim())
    .filter(Boolean);
  if (cleanKeys.length > 0) {
    const head = cleanKeys.slice(0, 2).join(', ');
    const more = cleanKeys.length > 2 ? ` +${cleanKeys.length - 2}` : '';
    return { text: `${head}${more}`, fromKeys: true };
  }

  return { text: `Untitled Entry #${fallbackIndex + 1}`, fromKeys: true };
}
