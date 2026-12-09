/**
 * Name alias dictionary for cross-language exact matches.
 *
 * A Russian message on an English lorebook never matches "Noelle" by tokens alone,
 * so a curated dictionary of known name spellings is used to expand query terms.
 * Entries are plain token groups; every group goes through `normalizeLoreTerm`, so
 * diacritics, case and inflections never have to be repeated here — the dictionary
 * always speaks the exact terms the BM25 index and the query tokenizer produce.
 */

import { normalizeLoreTerm, normalizeLoreTokens } from './tokenizer.js';

/**
 * Alias groups are written in plain human spelling; `normalizeLoreTokens` turns them into
 * the same canonical index terms BM25 stores and queries are expanded with.
 */

export const DEFAULT_LORE_ALIASES = Object.freeze([
  Object.freeze(['noelle', 'ноэль']),
  Object.freeze(['kris', 'крис']),
  Object.freeze(['susie', 'сьюзи', 'сюзи']),
  Object.freeze(['ralsei', 'ральзей', 'ральсей']),
  Object.freeze(['berdly', 'бердли']),
  Object.freeze(['lancer', 'лансер', 'ланцер']),
  Object.freeze(['toriel', 'ториэль']),
  Object.freeze(['asgore', 'асгор']),
  Object.freeze(['asriel', 'азриэль']),
  Object.freeze(['undyne', 'андайн']),
  Object.freeze(['alphys', 'альфис']),
  Object.freeze(['mettaton', 'меттатон']),
  Object.freeze(['spamton', 'спамтон']),
  Object.freeze(['jevil', 'джевил']),
  Object.freeze(['deltarune', 'дельтарун']),
  Object.freeze(['hometown', 'хоумтаун']),
]);

/**
 * Validates and normalizes raw alias groups. Groups smaller than two distinct
 * normalized tokens are dropped, because a single-token group cannot expand anything.
 */
export function normalizeAliasGroups(rawGroups = DEFAULT_LORE_ALIASES) {
  const list = Array.isArray(rawGroups) ? rawGroups : [];
  const groups = [];
  for (const raw of list) {
    const tokens = Array.from(new Set(normalizeLoreTokens(raw)));
    if (tokens.length < 2) continue;
    groups.push(tokens);
  }
  return groups;
}

/**
 * Builds a lookup from every alias token to the full variant list of its group.
 * Groups sharing a token are merged transitively, so `['kris', 'крис']` and
 * `['крис', 'крис2']` both resolve to all three spellings.
 */
export function buildLoreAliasMap(rawGroups = DEFAULT_LORE_ALIASES) {
  const merged = [];
  for (const group of normalizeAliasGroups(rawGroups)) {
    const overlapping = merged.filter((existing) => group.some((token) => existing.has(token)));
    if (overlapping.length === 0) {
      merged.push(new Set(group));
      continue;
    }
    const union = new Set(group);
    for (const existing of overlapping) {
      for (const token of existing) union.add(token);
      merged.splice(merged.indexOf(existing), 1);
    }
    merged.push(union);
  }

  const map = new Map();
  for (const union of merged) {
    const variants = Array.from(union);
    for (const token of variants) map.set(token, [...variants]);
  }
  return map;
}

/**
 * Expands query tokens with every known variant while keeping the original order
 * and reporting which tokens were resolved through the dictionary.
 */
export function expandLoreQueryTokens(tokens = [], aliasMap = null) {
  const list = Array.isArray(tokens) ? tokens : [];
  const map = aliasMap instanceof Map ? aliasMap : null;
  const terms = [];
  const seen = new Set();
  const expansions = [];

  const push = (term) => {
    if (!term || seen.has(term)) return;
    seen.add(term);
    terms.push(term);
  };

  for (const raw of list) {
    const token = normalizeLoreTerm(raw);
    if (!token) continue;
    const variants = map ? map.get(token) : null;
    if (variants && variants.length > 0) {
      expansions.push({ token, variants: [...variants] });
      push(token);
      for (const variant of variants) push(variant);
      continue;
    }
    push(token);
  }

  return { terms, expansions };
}