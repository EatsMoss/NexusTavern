/**
 * Lore retriever: the "search" half of Smart Lore Retrieval.
 *
 * Pipeline: recent chat -> retrieval query -> BM25 ranking over cached passages ->
 * overlap deduplication -> grouping back into entries with hybrid granularity.
 *
 * The module is pure and isomorphic. It never touches the disk: callers pass chunk
 * sets in the exact shape `loreIndexStore.ensureIndex()` returns
 * (`{ name, chunks, bm25 }`), so the server can reuse its memory cache and tests can
 * build sets inline.
 */

import {
  LORE_ACTIVATION_REASON,
  buildLoreActivationIndex,
} from './activation.js';
import { DEFAULT_LORE_ALIASES, buildLoreAliasMap, expandLoreQueryTokens } from './aliases.js';
import { searchBm25 } from './bm25.js';
import { tokenizeLoreText } from './tokenizer.js';
import { estimateLoreTokens } from '../worlds/worldInfoModel.js';

export const DEFAULT_RETRIEVAL_QUERY = Object.freeze({ scanDepth: 4, includeNames: true });

/**
 * How many passages are pulled per lorebook before global ranking. A single book can
 * contribute at most `topK` passages to the prompt; the surplus only exists so
 * deduplication cannot empty the result set.
 */
export const PASSAGE_POOL_FACTOR = 2;

const DEFAULT_ALIAS_MAP = buildLoreAliasMap(DEFAULT_LORE_ALIASES);

function toBoundedInt(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function roundScore(value) {
  return Math.round(Number(value) * 1e6) / 1e6;
}

function collapseWhitespace(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

function entryKeyOf(bookName, entryUid) {
  return `${bookName}::${entryUid}`;
}

/**
 * Turns chat rows into scanner-identical text: the same `rawContent`/`text` fallback and
 * the same optional `Speaker:` prefix as `runWorldInfoEngine`, so BM25 sees exactly the
 * words the classic keyword scanner sees.
 */
export function normalizeLoreMessageTexts(messages = [], { includeNames = true } = {}) {
  return (Array.isArray(messages) ? messages : []).map((message) => {
    if (typeof message === 'string') return message;
    if (!message || typeof message !== 'object') return '';
    const text = String(message.rawContent ?? message.text ?? '');
    if (includeNames && message.speakerName && !text.startsWith(`${message.speakerName}:`)) {
      return `${message.speakerName}: ${text}`;
    }
    return text;
  });
}

/**
 * Builds the retrieval query from the last `scanDepth` messages.
 *
 * `include` mirrors the per-entry "match ..." flags of the classic scanner; nothing is
 * appended unless the caller explicitly asks for it, because long card fields dilute
 * BM25 term statistics.
 */
export function buildLoreRetrievalQuery({
  messages = [],
  scanDepth = DEFAULT_RETRIEVAL_QUERY.scanDepth,
  includeNames = DEFAULT_RETRIEVAL_QUERY.includeNames,
  extraContext = {},
  include = {},
} = {}) {
  const depth = Math.max(0, toBoundedInt(scanDepth, 0, 0, 1000));
  const texts = normalizeLoreMessageTexts(messages, { includeNames });
  const parts = depth > 0 ? texts.slice(-depth) : [];

  const optional = [
    ['personaDescription', extraContext.personaDescription],
    ['charDescription', extraContext.charDescription],
    ['scenario', extraContext.scenario],
    ['creatorNotes', extraContext.creatorNotes],
    ['depthPrompt', extraContext.depthPrompt],
  ];
  for (const [flag, value] of optional) {
    if (include?.[flag] && value) parts.push(String(value));
  }

  return {
    text: parts
      .map((part) => String(part ?? ''))
      .filter((part) => part.trim().length > 0)
      .join('\n')
      .trim(),
    messageCount: Math.min(depth, texts.length),
  };
}

/**
 * Total passage count per entry across every chunk set: the denominator of the
 * "matched share" that decides between the whole entry and the matched passages.
 */
export function countEntryPassages(chunkSets = []) {
  const totals = new Map();
  for (const set of Array.isArray(chunkSets) ? chunkSets : []) {
    const chunks = Array.isArray(set?.chunks) ? set.chunks : [];
    const bookName = String(set?.name || 'World').trim() || 'World';
    for (const chunk of chunks) {
      const key = entryKeyOf(bookName, chunk?.entryUid);
      totals.set(key, (totals.get(key) || 0) + 1);
    }
  }
  return totals;
}

/**
 * Ranks passages of every chunk set against already-expanded query terms.
 * Scores are per-lorebook BM25 values: a book that discusses the topic at all scores
 * higher, and a cross-book merge by raw score is the cheapest honest comparison before
 * a real cross-index fusion stage exists.
 */
export function collectLorePassageMatches({
  chunkSets = [],
  terms = [],
  topK = 12,
  minScore = 0,
  activationIndex = null,
  gatedEntries = null,
} = {}) {
  const queryTerms = (Array.isArray(terms) ? terms : []).filter(Boolean);
  if (queryTerms.length === 0) return [];

  const pool = Math.max(1, toBoundedInt(topK, 12, 1, 500) * PASSAGE_POOL_FACTOR);
  const gates = activationIndex instanceof Map ? activationIndex : null;
  const rejected = gatedEntries instanceof Map ? gatedEntries : null;
  const matches = [];

  for (const set of Array.isArray(chunkSets) ? chunkSets : []) {
    const chunks = Array.isArray(set?.chunks) ? set.chunks : [];
    if (chunks.length === 0 || !set?.bm25) continue;
    const bookName = String(set.name || 'World').trim() || 'World';
    const bm25Hits = searchBm25(set.bm25, queryTerms, { topK: gates ? 0 : pool, minScore });
    let keptForBook = 0;

    for (const hit of bm25Hits) {
      const chunk = chunks[hit.index];
      if (!chunk) continue;
      const key = entryKeyOf(bookName, chunk.entryUid);
      if (gates) {
        const decision = gates.get(key);
        if (decision && !decision.allowed) {
          if (rejected && !rejected.has(key)) rejected.set(key, decision.reason);
          continue;
        }
      }
      matches.push({
        key,
        bookName,
        entryUid: chunk.entryUid,
        title: String(chunk.title ?? ''),
        passageId: String(chunk.id ?? ''),
        position: toBoundedInt(chunk.position, 0, 0, 100000),
        text: String(chunk.text ?? ''),
        tokens: Number(chunk.tokens) > 0 ? Number(chunk.tokens) : estimateLoreTokens(chunk.text),
        score: hit.score,
        matchedTerms: hit.matchedTerms,
      });
      keptForBook += 1;
      if (keptForBook >= pool) break;
    }
  }

  return matches;
}

/**
 * Drops duplicate and overlapping passages inside one entry.
 *
 * The chunker slices entries sequentially, so overlapping windows can only appear after
 * the chunker parameters change. When that happens the higher-scoring passage wins, and
 * a passage that fully contains an already kept one replaces it, so no text is lost.
 */
export function dedupeLorePassages(matches = []) {
  const byEntry = new Map();
  for (const match of Array.isArray(matches) ? matches : []) {
    if (!match) continue;
    const key = String(match.key || entryKeyOf(match.bookName, match.entryUid));
    const bucket = byEntry.get(key);
    if (bucket) bucket.push(match);
    else byEntry.set(key, [match]);
  }

  const kept = [];
  for (const rows of byEntry.values()) {
    const ordered = rows
      .slice()
      .sort((a, b) => b.score - a.score || a.position - b.position);
    const chosen = [];
    const seenIds = new Set();

    for (const row of ordered) {
      const passageId = String(row.passageId || `p${row.position}`);
      if (seenIds.has(passageId)) continue;
      const collapsed = collapseWhitespace(row.text);
      if (!collapsed) continue;
      if (chosen.some((entry) => entry.collapsed.includes(collapsed))) continue;

      for (let i = chosen.length - 1; i >= 0; i -= 1) {
        if (collapsed.includes(chosen[i].collapsed)) chosen.splice(i, 1);
      }
      seenIds.add(passageId);
      chosen.push({ row, collapsed });
    }

    for (const entry of chosen) kept.push(entry.row);
  }

  return kept.sort(
    (a, b) => b.score - a.score || String(a.key).localeCompare(String(b.key)) || a.position - b.position,
  );
}

/**
 * Groups ranked passages back into entries and applies hybrid granularity:
 * an entry is injected whole when at least `wholeEntryThresholdPercent` of its passages
 * matched, otherwise only the matched passages are injected (`text` + `tokens`).
 */
export function groupPassagesByEntry(
  matches = [],
  { totalPassages = new Map(), wholeEntryThresholdPercent = 50 } = {},
) {
  const threshold = toBoundedInt(wholeEntryThresholdPercent, 50, 0, 100);
  const buckets = new Map();

  for (const match of Array.isArray(matches) ? matches : []) {
    if (!match) continue;
    const key = String(match.key || entryKeyOf(match.bookName, match.entryUid));
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        key,
        bookName: String(match.bookName || 'World'),
        entryUid: match.entryUid,
        title: String(match.title ?? ''),
        score: 0,
        passages: [],
      };
      buckets.set(key, bucket);
    }
    bucket.score += Number(match.score) || 0;
    if (!bucket.title && match.title) bucket.title = String(match.title);
    bucket.passages.push(match);
  }

  const entries = [];
  for (const bucket of buckets.values()) {
    const passages = bucket.passages
      .slice()
      .sort((a, b) => b.score - a.score || a.position - b.position);
    const total = Math.max(
      passages.length,
      toBoundedInt(totalPassages.get(bucket.key), 0, 0, 1000000),
    );
    const matchedShare = total > 0 ? (passages.length / total) * 100 : 100;
    const wholeEntry = matchedShare >= threshold;
    const text = wholeEntry ? '' : passages.map((passage) => passage.text).join('\n\n');

    entries.push({
      key: bucket.key,
      bookName: bucket.bookName,
      entryUid: bucket.entryUid,
      title: bucket.title,
      score: roundScore(bucket.score),
      bestScore: roundScore(passages[0]?.score ?? 0),
      matchedPassages: passages.length,
      totalPassages: total,
      matchedShare: Math.round(matchedShare * 10) / 10,
      wholeEntry,
      text,
      tokens: wholeEntry ? 0 : estimateLoreTokens(text),
      matchedTerms: Array.from(
        new Set(passages.flatMap((passage) => passage.matchedTerms || [])),
      ).sort(),
      passages: passages.map((passage) => ({
        passageId: passage.passageId,
        position: passage.position,
        tokens: passage.tokens,
        score: passage.score,
        matchedTerms: passage.matchedTerms,
      })),
    });
  }

  return entries.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
}

/**
 * Full retrieval pass for one message.
 *
 * `topK` counts ranked **passages**, not entries: a dozen passages of ~300 tokens is the
 * "3–8k tokens instead of 150k" target from LORE_RETRIEVAL.md, and passage-level
 * selection is what keeps a trimmed entry small enough for the entry-level hard budget.
 */
export function retrieveLoreEntries({
  chunkSets = [],
  entries: entrySource = null,
  activationContext = {},
  queryText = '',
  topK = 12,
  aliasMap = null,
  minScore = 0,
  wholeEntryThresholdPercent = 50,
} = {}) {
  const map = aliasMap instanceof Map ? aliasMap : DEFAULT_ALIAS_MAP;
  const { terms, expansions } = expandLoreQueryTokens(tokenizeLoreText(queryText), map);
  const limit = toBoundedInt(topK, 12, 1, 500);
  const sets = (Array.isArray(chunkSets) ? chunkSets : []).filter(
    (set) => set && Array.isArray(set.chunks) && set.chunks.length > 0 && set.bm25,
  );

  const stats = {
    books: sets.length,
    passages: sets.reduce((sum, set) => sum + set.chunks.length, 0),
    matches: 0,
    keptPassages: 0,
    entries: 0,
    gated: 0,
    gatedByReason: {},
    phraseBlocked: 0,
  };

  if (terms.length === 0 || sets.length === 0) {
    return { entries: [], terms, expansions, stats };
  }

  const defaultBookName = sets.length === 1 ? String(sets[0].name || 'World').trim() || 'World' : 'World';
  const activationIndex = entrySource
    ? buildLoreActivationIndex(entrySource, {
        ...(activationContext && typeof activationContext === 'object' ? activationContext : {}),
        defaultBookName,
        queryTerms: terms,
      })
    : null;
  const gatedEntries = activationIndex ? new Map() : null;

  const matches = collectLorePassageMatches({
    chunkSets: sets,
    terms,
    topK: limit,
    minScore,
    activationIndex,
    gatedEntries,
  });
  stats.matches = matches.length;

  if (gatedEntries) {
    stats.gated = gatedEntries.size;
    for (const reason of gatedEntries.values()) {
      stats.gatedByReason[reason] = (stats.gatedByReason[reason] || 0) + 1;
    }
    stats.phraseBlocked = stats.gatedByReason[LORE_ACTIVATION_REASON.PHRASE] || 0;
  }

  const selected = dedupeLorePassages(matches).slice(0, limit);
  stats.keptPassages = selected.length;

  const entries = groupPassagesByEntry(selected, {
    totalPassages: countEntryPassages(sets),
    wholeEntryThresholdPercent,
  });
  stats.entries = entries.length;

  return { entries, terms, expansions, stats };
}