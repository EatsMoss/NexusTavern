/**
 * Isomorphic Okapi BM25 over lore passages.
 *
 * The index keeps postings in memory (term -> passage -> term frequency). Only the
 * compact document-frequency summary is persisted in the lore index cache, because
 * postings are deterministically rebuilt from the cached passage texts in well under
 * a second and a serialized postings map would be far larger than the passages.
 */

import { tokenizeLoreText } from './tokenizer.js';

export const DEFAULT_BM25_PARAMS = Object.freeze({ k1: 1.2, b: 0.75 });

function normalizeParams(raw = {}) {
  const k1 = Number(raw?.k1);
  const b = Number(raw?.b);
  return {
    k1: Number.isFinite(k1) && k1 >= 0 ? k1 : DEFAULT_BM25_PARAMS.k1,
    b: Number.isFinite(b) && b >= 0 && b <= 1 ? b : DEFAULT_BM25_PARAMS.b,
  };
}

function roundScore(value) {
  return Math.round(value * 1e6) / 1e6;
}

/**
 * Builds an in-memory BM25 index from document texts.
 */
export function buildBm25Index(documents = [], { params } = {}) {
  const cfg = normalizeParams(params);
  const texts = Array.isArray(documents) ? documents : [];
  const postings = new Map();
  const df = new Map();
  const lengths = new Array(texts.length).fill(0);
  let totalLength = 0;

  texts.forEach((text, docIndex) => {
    const tokens = tokenizeLoreText(text);
    lengths[docIndex] = tokens.length;
    totalLength += tokens.length;

    const termFrequency = new Map();
    for (const token of tokens) {
      termFrequency.set(token, (termFrequency.get(token) || 0) + 1);
    }
    for (const [term, frequency] of termFrequency) {
      let docs = postings.get(term);
      if (!docs) {
        docs = new Map();
        postings.set(term, docs);
      }
      docs.set(docIndex, frequency);
      df.set(term, (df.get(term) || 0) + 1);
    }
  });

  const docCount = texts.length;
  return {
    params: cfg,
    docCount,
    avgdl: docCount > 0 ? totalLength / docCount : 0,
    lengths,
    df,
    postings,
  };
}

/**
 * Ranks documents against query terms (already normalized and alias-expanded upstream).
 */
export function searchBm25(index, queryTerms = [], { topK = 12, minScore = 0 } = {}) {
  if (!index || !index.docCount) return [];
  const terms = Array.isArray(queryTerms) ? queryTerms.filter(Boolean) : [];
  if (terms.length === 0) return [];

  const queryFrequency = new Map();
  for (const term of terms) {
    queryFrequency.set(term, (queryFrequency.get(term) || 0) + 1);
  }

  const { k1, b } = index.params;
  const scored = new Map();

  for (const [term, qtf] of queryFrequency) {
    const docs = index.postings.get(term);
    const termDf = index.df.get(term) || 0;
    if (!docs || termDf === 0) continue;

    const idf = Math.log(1 + (index.docCount - termDf + 0.5) / (termDf + 0.5));
    for (const [docIndex, frequency] of docs) {
      const docLength = index.lengths[docIndex] || 0;
      const normalization = 1 - b + (b * docLength) / (index.avgdl || 1);
      const contribution =
        qtf * idf * ((frequency * (k1 + 1)) / (frequency + k1 * normalization));
      const existing = scored.get(docIndex);
      if (existing) {
        existing.score += contribution;
        existing.matchedTerms.add(term);
      } else {
        scored.set(docIndex, { score: contribution, matchedTerms: new Set([term]) });
      }
    }
  }

  const results = [];
  for (const [docIndex, entry] of scored) {
    if (!(entry.score > minScore)) continue;
    results.push({
      index: docIndex,
      score: roundScore(entry.score),
      matchedTerms: Array.from(entry.matchedTerms).sort(),
    });
  }

  results.sort((a, b2) => b2.score - a.score || a.index - b.index);
  return topK > 0 ? results.slice(0, topK) : results;
}

/**
 * Compact persisted form of the index (`bm25: { df, avgdl, docCount }` in the cache).
 */
export function summarizeBm25Index(index) {
  const df = {};
  if (index?.df) {
    for (const term of Array.from(index.df.keys()).sort()) {
      df[term] = index.df.get(term);
    }
  }
  return {
    df,
    avgdl: roundScore(Number(index?.avgdl) || 0),
    docCount: Number(index?.docCount) || 0,
  };
}