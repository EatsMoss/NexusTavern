/**
 * Author activation gates for Smart Lore Retrieval (LORE_RETRIEVAL.md §4.3).
 */

import { normalizeLoreEntry } from '../worlds/worldInfoEntryCodec.js';
import {
  evaluateSecondaryLogic,
  matchWorldInfoKey,
  passesCharacterAndTriggerFilters,
} from '../worlds/worldInfoMatchers.js';
import { tokenizeLoreText } from './tokenizer.js';

export const LORE_ACTIVATION_REASON = Object.freeze({
  DISABLED: 'disabled',
  EMPTY_CONTENT: 'empty-content',
  CONSTANT: 'constant',
  KEYWORDS_ONLY: 'keywords-only',
  PROBABILITY: 'probability-gate',
  DELAY: 'delay-until-recursion',
  FILTERED: 'filtered',
  PHRASE: 'phrase-required',
  SELECTIVE: 'selective-gate',
});

const REGEX_KEY_RE = /^\/.+\/[dgimsuvy]*$/;

export function loreActivationKeyOf(bookName, entryUid) {
  const cleanBook = String(bookName || 'World').trim() || 'World';
  return `${cleanBook}::${entryUid}`;
}

export function analyzeLoreEntryKeys(entry) {
  const rawKeys = Array.isArray(entry?.key)
    ? entry.key
    : normalizeLoreEntry(entry).key;
  const singleTerms = [];
  const phrases = [];

  for (const raw of rawKeys) {
    const key = String(raw ?? '').trim();
    if (!key) continue;
    if (REGEX_KEY_RE.test(key)) {
      singleTerms.push(key);
      continue;
    }
    const terms = tokenizeLoreText(key);
    if (terms.length === 0) continue;
    if (terms.length === 1) singleTerms.push(terms[0]);
    else phrases.push(terms);
  }

  return { singleTerms, phrases };
}

export function checkLorePhraseRequirement(entry, queryTerms = []) {
  const { singleTerms, phrases } = analyzeLoreEntryKeys(entry);
  if (singleTerms.length > 0 || phrases.length === 0) {
    return { blocked: false, matchedPhrase: [] };
  }
  const termSet = new Set(Array.isArray(queryTerms) ? queryTerms : []);
  for (const phrase of phrases) {
    if (phrase.every((term) => termSet.has(term))) {
      return { blocked: false, matchedPhrase: phrase };
    }
  }
  return { blocked: true, matchedPhrase: [] };
}
/**
 * Decides whether the retriever may activate one entry.
 * Returns `{ allowed, reason }` (`reason` is `''` when allowed).
 */
export function evaluateLoreActivation(
  rawEntry,
  {
    queryTerms = [],
    queryText = '',
    charName = '',
    cardAvatar = '',
    cardTags = [],
    generationType = 'normal',
    fallbackUid = 0,
  } = {},
) {
  if (!rawEntry || typeof rawEntry !== 'object') {
    return { allowed: false, reason: LORE_ACTIVATION_REASON.EMPTY_CONTENT };
  }

  const entry = normalizeLoreEntry(rawEntry, fallbackUid);

  if (entry.disable) {
    return { allowed: false, reason: LORE_ACTIVATION_REASON.DISABLED };
  }
  if (!entry.content.trim()) {
    return { allowed: false, reason: LORE_ACTIVATION_REASON.EMPTY_CONTENT };
  }
  if (entry.constant) {
    return { allowed: false, reason: LORE_ACTIVATION_REASON.CONSTANT };
  }
  if (entry.retrievalMode === 'keywords_only') {
    return { allowed: false, reason: LORE_ACTIVATION_REASON.KEYWORDS_ONLY };
  }
  if (entry.useProbability && entry.probability < 100) {
    return { allowed: false, reason: LORE_ACTIVATION_REASON.PROBABILITY };
  }
  if (
    entry.delayUntilRecursion === true ||
    (typeof entry.delayUntilRecursion === 'number' && entry.delayUntilRecursion > 0)
  ) {
    return { allowed: false, reason: LORE_ACTIVATION_REASON.DELAY };
  }
  if (!passesCharacterAndTriggerFilters(entry, { charName, cardAvatar, cardTags, generationType })) {
    return { allowed: false, reason: LORE_ACTIVATION_REASON.FILTERED };
  }
  if (entry.selective && entry.keysecondary.length > 0 && queryText) {
    const opts = {
      caseSensitive: entry.caseSensitive === true,
      matchWholeWords: entry.matchWholeWords === true,
    };
    const secOk = evaluateSecondaryLogic(entry.keysecondary, entry.selectiveLogic, (sk) =>
      matchWorldInfoKey(queryText, sk, opts),
    );
    if (!secOk) {
      return { allowed: false, reason: LORE_ACTIVATION_REASON.SELECTIVE };
    }
  }
  if (checkLorePhraseRequirement(entry, queryTerms).blocked) {
    return { allowed: false, reason: LORE_ACTIVATION_REASON.PHRASE };
  }

  return { allowed: true, reason: '' };
}

/**
 * Builds `Map<'<bookName>::<entryUid>', { allowed, reason }>` across books or entry rows.
 */
export function buildLoreActivationIndex(
  entries = [],
  { defaultBookName = 'World', ...context } = {},
) {
  const gates = new Map();
  if (entries instanceof Map) {
    for (const [key, rawEntry] of entries.entries()) {
      gates.set(String(key), evaluateLoreActivation(rawEntry, context));
    }
    return gates;
  }
  if (!Array.isArray(entries)) return gates;

  const fallbackBook = String(defaultBookName || 'World').trim() || 'World';

  const registerEntry = (bookName, rawEntry, idx) => {
    if (!rawEntry || typeof rawEntry !== 'object') return;
    const normalized = normalizeLoreEntry(rawEntry, idx);
    const key = loreActivationKeyOf(bookName, normalized.uid);
    if (gates.has(key)) return;
    gates.set(key, evaluateLoreActivation(normalized, { ...context, fallbackUid: normalized.uid }));
  };

  entries.forEach((row, index) => {
    if (!row || typeof row !== 'object') return;
    if (Array.isArray(row.entries)) {
      const bookName = String(row.name || row.bookName || fallbackBook).trim() || fallbackBook;
      row.entries.forEach((rawEntry, entryIdx) => registerEntry(bookName, rawEntry, entryIdx));
      return;
    }
    if (row.entry && typeof row.entry === 'object') {
      const bookName = String(row.bookName || row.book || row.name || fallbackBook).trim() || fallbackBook;
      const fallbackUid = Number.isFinite(Number(row.entryUid)) ? Math.trunc(Number(row.entryUid)) : index;
      registerEntry(bookName, row.entry, fallbackUid);
      return;
    }
    const bookName = String(row.bookName || row.book || fallbackBook).trim() || fallbackBook;
    registerEntry(bookName, row, index);
  });

  return gates;
}

