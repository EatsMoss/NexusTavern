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
import { normalizeLoreEntry } from '../worlds/worldInfoEntryCodec.js';
import { computeFacetMultiplier, FACET_KEYS } from './facets.js';
import { compressPassage } from './facetCompress.js';
import { selectTwoPassPassages } from './passageSelection.js';
import { fuseRankedLists } from './rrf.js';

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
    ['charPersonality', extraContext.charPersonality],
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
  constantMatches = null,
  facets = null,
} = {}) {
  const queryTerms = (Array.isArray(terms) ? terms : []).filter(Boolean);
  if (queryTerms.length === 0) return [];

  const pool = Math.max(1, toBoundedInt(topK, 12, 1, 1000) * PASSAGE_POOL_FACTOR);
  const gates = activationIndex instanceof Map ? activationIndex : null;
  const rejected = gatedEntries instanceof Map ? gatedEntries : null;
  const constantsOut = Array.isArray(constantMatches) ? constantMatches : null;
  const matches = [];
  const weighted = FACET_KEYS.some((key) => (facets?.[key] ?? 0) > 0);

  for (const set of Array.isArray(chunkSets) ? chunkSets : []) {
    const chunks = Array.isArray(set?.chunks) ? set.chunks : [];
    if (chunks.length === 0 || !set?.bm25) continue;
    const bookName = String(set.name || 'World').trim() || 'World';
    const bm25Hits = searchBm25(set.bm25, queryTerms, { topK: gates || weighted ? 0 : pool, minScore });
    let keptForBook = 0;
    let keptConstantsForBook = 0;
    const bookMatches = [];
    const bookConstantMatches = [];

    for (const hit of bm25Hits) {
      const chunk = chunks[hit.index];
      if (!chunk) continue;
      const key = entryKeyOf(bookName, chunk.entryUid);
      let isConstantHit = false;
      if (gates) {
        const decision = gates.get(key);
        if (decision && !decision.allowed) {
          if (rejected && !rejected.has(key)) rejected.set(key, decision.reason);
          if (constantsOut && decision.reason === LORE_ACTIVATION_REASON.CONSTANT) {
            isConstantHit = true;
          } else {
            continue;
          }
        }
      }
      const facetMultiplier = computeFacetMultiplier(chunk.facets, facets);
      const row = {
        key,
        bookName,
        entryUid: chunk.entryUid,
        title: String(chunk.title ?? ''),
        passageId: String(chunk.id ?? ''),
        position: toBoundedInt(chunk.position, 0, 0, 100000),
        text: String(chunk.text ?? ''),
        tokens: Number(chunk.tokens) > 0 ? Number(chunk.tokens) : estimateLoreTokens(chunk.text),
        rawScore: hit.score,
        facetMultiplier,
        facets: chunk.facets,
        score: hit.score * facetMultiplier,
        matchedTerms: hit.matchedTerms,
      };
      if (isConstantHit) {
        if (weighted || keptConstantsForBook < pool) {
          bookConstantMatches.push(row);
          keptConstantsForBook += 1;
        }
        continue;
      }
      bookMatches.push(row);
      keptForBook += 1;
      if (!weighted && keptForBook >= pool && (!constantsOut || keptConstantsForBook >= pool)) break;
    }
    if (weighted) {
      bookMatches.sort((a, b) => b.score - a.score || a.position - b.position);
      bookConstantMatches.sort((a, b) => b.score - a.score || a.position - b.position);
    }
    matches.push(...bookMatches.slice(0, pool));
    if (constantsOut) constantsOut.push(...bookConstantMatches.slice(0, pool));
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

function assembleExcerptText(passages, compressedPassages, title) {
  let body = '';
  for (let i = 0; i < passages.length; i += 1) {
    const chunkText = String(compressedPassages[i]?.text ?? '').trim();
    if (!chunkText) continue;
    if (!body) {
      body = chunkText;
      continue;
    }
    const prevPos = passages[i - 1].position;
    const currPos = passages[i].position;
    const separator = currPos > prevPos + 1 ? '\n\n[...]\n\n' : '\n\n';
    body += `${separator}${chunkText}`;
  }
  const cleanTitle = String(title ?? '').trim();
  if (!cleanTitle || !body) return body;
  if (body.startsWith(cleanTitle) || body.startsWith(`[${cleanTitle}]`)) return body;
  const header = /^<[^>\n]+>$/.test(cleanTitle) ? cleanTitle : `[${cleanTitle}]`;
  return `${header}\n${body}`;
}

function selectDiversePassages(ranked = [], limit = 12) {
  if (ranked.length <= limit) return ranked.slice();
  const maxPerEntry = Math.max(3, Math.ceil(limit / 4));
  const counts = new Map();
  const selected = [];
  const deferred = [];
  for (const row of ranked) {
    const count = counts.get(row.key) || 0;
    if (count < maxPerEntry) {
      selected.push(row);
      counts.set(row.key, count + 1);
      if (selected.length >= limit) break;
    } else {
      deferred.push(row);
    }
  }
  if (selected.length < limit) {
    for (const row of deferred) {
      selected.push(row);
      if (selected.length >= limit) break;
    }
  }
  return selected;
}

/**
 * Groups ranked passages back into entries and applies hybrid granularity:
 * an entry is injected whole when at least `wholeEntryThresholdPercent` of its passages
 * matched, otherwise only the matched passages are injected in document order (`position`)
 * with gap markers (`[...]`) and a title anchor.
 */
export function groupPassagesByEntry(
  matches = [],
  { totalPassages = new Map(), wholeEntryThresholdPercent = 50, facets = null, keepWholeEntries = new Set() } = {},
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
        bestScore: 0,
        passages: [],
      };
      buckets.set(key, bucket);
    }
    const matchScore = Number(match.score) || 0;
    if (matchScore > bucket.bestScore) bucket.bestScore = matchScore;
    if (!bucket.title && match.title) bucket.title = String(match.title);
    bucket.passages.push(match);
  }

  const entries = [];
  for (const bucket of buckets.values()) {
    // Keep passages in source document order so excerpts read coherently instead of
    // jumping back and forth across scenes by raw BM25 score.
    const passages = bucket.passages
      .slice()
      .sort((a, b) => a.position - b.position || b.score - a.score);
    const total = Math.max(
      passages.length,
      toBoundedInt(totalPassages.get(bucket.key), 0, 0, 1000000),
    );
    const matchedShare = total > 0 ? (passages.length / total) * 100 : 100;
    const wholeEntry = keepWholeEntries.has(bucket.key) || matchedShare >= threshold;
    const compressedPassages = wholeEntry ? [] : passages.map((passage) =>
      compressPassage(passage.text, { facetsCfg: facets }));
    const text = wholeEntry ? '' : assembleExcerptText(passages, compressedPassages, bucket.title);
    const compressed = compressedPassages.some((passage) => passage.compressed);
    const facetConflict = compressedPassages.some((passage) => passage.facetConflict === 'no-trim') ? 'no-trim' : '';

    // MaxP + diminishing coverage bonus: prevents 200-chunk monoliths from drowning out
    // focused 1-chunk entries purely by summing passage counts.
    const extraPassages = Math.max(0, passages.length - 1);
    const coverageBonus = extraPassages > 0
      ? bucket.bestScore * Math.min(0.35, Math.log2(1 + extraPassages) * 0.15)
      : 0;
    const entryScore = roundScore(bucket.bestScore + coverageBonus);

    entries.push({
      key: bucket.key,
      bookName: bucket.bookName,
      entryUid: bucket.entryUid,
      title: bucket.title,
      score: entryScore,
      bestScore: roundScore(bucket.bestScore),
      matchedPassages: passages.length,
      totalPassages: total,
      matchedShare: Math.round(matchedShare * 10) / 10,
      wholeEntry,
      compressed,
      facetConflict,
      text,
      tokens: wholeEntry ? 0 : estimateLoreTokens(text),
      matchedTerms: Array.from(
        new Set(passages.flatMap((passage) => passage.matchedTerms || [])),
      ).sort(),
      passages: passages.map((passage, index) => ({
        passageId: passage.passageId,
        position: passage.position,
        tokens: compressedPassages[index]?.tokens ?? passage.tokens,
        originalTokens: compressedPassages[index]?.originalTokens ?? passage.tokens,
        compressed: compressedPassages[index]?.compressed ?? false,
        facetConflict: compressedPassages[index]?.facetConflict ?? '',
        score: passage.score,
        rawScore: passage.rawScore ?? passage.score,
        ...(Number.isFinite(passage.embeddingScore) ? { embeddingScore: passage.embeddingScore } : {}),
        ...(passage.mechanism ? { mechanism: passage.mechanism } : {}),
        facetMultiplier: passage.facetMultiplier ?? 1,
        facets: passage.facets,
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
  facets = null,
  routerEntries = [],
  embeddingPassages = [],
  embeddingDiagnostics = null,
  bm25Weight = 1,
  routerWeight = 1,
  embeddingWeight = 1,
} = {}) {
  const map = aliasMap instanceof Map ? aliasMap : DEFAULT_ALIAS_MAP;
  const { terms, expansions } = expandLoreQueryTokens(tokenizeLoreText(queryText), map);
  const limit = toBoundedInt(topK, 12, 1, 500);
  const twoPass = facets?.twoPass === true && FACET_KEYS.some((key) => (facets?.[key] ?? 0) > 0);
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
    compressed: 0,
    facetConflict: '',
    twoPass: false,
    widePassages: 0,
    narrowPassages: 0,
    dominantFacet: '',
    ...(embeddingDiagnostics || {}),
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
        queryText,
      })
    : null;
  const gatedEntries = activationIndex ? new Map() : null;
  const constantMatches = activationIndex ? [] : null;

  const matches = collectLorePassageMatches({
    chunkSets: sets,
    terms,
    topK: twoPass ? limit * 2 : limit,
    minScore,
    activationIndex,
    gatedEntries,
    constantMatches,
    facets,
  });
  stats.matches = matches.length;

  if (gatedEntries) {
    stats.gated = gatedEntries.size;
    for (const reason of gatedEntries.values()) {
      stats.gatedByReason[reason] = (stats.gatedByReason[reason] || 0) + 1;
    }
    stats.phraseBlocked = stats.gatedByReason[LORE_ACTIVATION_REASON.PHRASE] || 0;
  }

  let ranked = dedupeLorePassages(matches);
  if ((routerEntries.length && routerWeight > 0 || embeddingPassages.length && embeddingWeight > 0
    || embeddingDiagnostics) && activationIndex) {
    const routerPassages = [];
    for (const key of routerWeight > 0 ? routerEntries : []) {
      if (!activationIndex.get(key)?.allowed) continue;
      const local = ranked.filter((row) => row.key === key);
      // Semantic picks can have no lexical hit. In that case retain structural
      // order, with the same facet multiplier; never inject an unbounded entry.
      if (!local.length) {
        for (const set of sets) {
          for (const chunk of set.chunks) {
            if (entryKeyOf(set.name, chunk.entryUid) !== key) continue;
            const multiplier = computeFacetMultiplier(chunk.facets, facets);
            local.push({ key, bookName: set.name, entryUid: chunk.entryUid, title: chunk.title,
              passageId: String(chunk.id), position: chunk.position, text: chunk.text, tokens: chunk.tokens,
              rawScore: 0, score: multiplier, facetMultiplier: multiplier, facets: chunk.facets, matchedTerms: [] });
          }
        }
        local.sort((a, b) => b.score - a.score || a.position - b.position);
      }
      routerPassages.push(...local.slice(0, limit));
    }
    const idOf = (row) => JSON.stringify([row.key, row.passageId]);
    const embeddingRows = [];
    for (const pick of embeddingWeight > 0 ? embeddingPassages : []) {
      if (!activationIndex.get(pick?.key)?.allowed || !Number.isFinite(pick.score) || pick.score <= 0) continue;
      const set = sets.find((item) => item.name === pick.bookName);
      const chunk = set?.chunks.find((item) => String(item.id) === String(pick.passageId)
        && entryKeyOf(set.name, item.entryUid) === pick.key);
      if (!chunk) continue;
      const multiplier = computeFacetMultiplier(chunk.facets, facets);
      embeddingRows.push({ key: pick.key, bookName: set.name, entryUid: chunk.entryUid, title: chunk.title,
        passageId: String(chunk.id), position: chunk.position, text: chunk.text, tokens: chunk.tokens,
        rawScore: pick.score, score: pick.score, embeddingScore: pick.embeddingScore ?? pick.score,
        facetMultiplier: multiplier, facets: chunk.facets, matchedTerms: [] });
    }
    const rows = new Map([...embeddingRows, ...routerPassages, ...ranked].map((row) => [idOf(row), row]));
    for (const row of embeddingRows) rows.get(idOf(row)).embeddingScore = row.embeddingScore;
    const bm25Ids = new Set(ranked.map(idOf));
    const routerIds = new Set(routerPassages.map(idOf));
    const embeddingIds = new Set(embeddingRows.map(idOf));
    ranked = fuseRankedLists([
      { weight: bm25Weight, items: ranked.map((row) => ({ id: idOf(row) })) },
      { weight: routerWeight, items: routerPassages.map((row) => ({ id: idOf(row) })) },
      { weight: embeddingWeight, items: embeddingRows.map((row) => ({ id: idOf(row) })) },
    ]).map(({ id, score }) => ({ ...rows.get(id), score: score * rows.get(id).facetMultiplier,
      mechanism: [bm25Weight > 0 && bm25Ids.has(id) && 'bm25', routerWeight > 0 && routerIds.has(id) && 'router',
        embeddingWeight > 0 && embeddingIds.has(id) && 'embedding'].filter(Boolean).join('+') }))
      .sort((a, b) => b.score - a.score);
  }
  const wide = selectDiversePassages(ranked, twoPass ? limit * 2 : limit);
  let selected = wide;
  if (twoPass) {
    const selection = selectTwoPassPassages(wide, { topK: limit, facets });
    selected = selection.passages;
    stats.twoPass = true;
    stats.widePassages = wide.length;
    stats.narrowPassages = selection.narrowPassages;
    stats.dominantFacet = selection.dominantFacet;
  }
  stats.keptPassages = selected.length;

  const totalPassages = countEntryPassages(sets);
  const keepWholeEntries = collectKeepWholeEntries(entrySource, defaultBookName);
  const entries = groupPassagesByEntry(selected, {
    totalPassages,
    wholeEntryThresholdPercent,
    facets,
    keepWholeEntries,
  });
  const constantExcerpts = constantMatches && constantMatches.length > 0
    ? groupPassagesByEntry(selectDiversePassages(dedupeLorePassages(constantMatches), limit), {
        totalPassages,
        wholeEntryThresholdPercent: 100,
        facets,
        keepWholeEntries: new Set(),
      })
    : [];
  stats.entries = entries.length;
  for (const entry of entries) {
    const mechanisms = selected.filter((row) => row.key === entry.key).map((row) => row.mechanism).filter(Boolean);
    if (mechanisms.length) {
      const active = new Set(mechanisms.flatMap((mechanism) => mechanism.split('+')));
      entry.mechanism = ['bm25', 'router', 'embedding'].filter((mechanism) => active.has(mechanism)).join('+');
    }
  }
  stats.compressed = entries.filter((entry) => entry.compressed).length;
  stats.facetConflict = entries.some((entry) => entry.facetConflict === 'no-trim') ? 'no-trim' : '';

  return { entries, constantExcerpts, terms, expansions, stats };
}

function collectKeepWholeEntries(source, defaultBookName) {
  const keys = new Set();
  const add = (key, entry) => { if (normalizeLoreEntry(entry).keepWhole) keys.add(key); };
  if (source instanceof Map) {
    for (const [key, entry] of source) add(String(key), entry);
  } else if (Array.isArray(source)) {
    for (const [index, row] of source.entries()) {
      const name = row.bookName || row.book || (row.entries ? row.name : '') || defaultBookName;
      if (Array.isArray(row.entries)) {
        row.entries.forEach((entry, i) => add(entryKeyOf(name, normalizeLoreEntry(entry, i).uid), entry));
      } else {
        const entry = row.entry || row;
        add(entryKeyOf(name, normalizeLoreEntry(entry, row.entryUid ?? index).uid), entry);
      }
    }
  }
  return keys;
}