/**
 * Isomorphic Okapi BM25 over lore passages.
 *
 * The index keeps postings in memory (term -> passage -> term frequency). Only the
 * compact document-frequency summary is persisted in the lore index cache, because
 * postings are deterministically rebuilt from the cached passage texts in well under
 * a second and a serialized postings map would be far larger than the passages.
 */

import { normalizeLoreTerm, tokenizeLoreText } from './tokenizer.js';

export const DEFAULT_BM25_PARAMS = Object.freeze({ k1: 1.2, b: 0.75 });

// High-frequency EN/RU function words that add BM25 noise in conversational RP queries.
// Filtered at query time whenever non-stopword terms are present.
const RAW_LORE_STOPWORDS = [
  // English
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'while', 'as', 'at', 'by',
  'for', 'from', 'in', 'into', 'of', 'off', 'on', 'onto', 'out', 'over', 'to', 'up', 'with',
  'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does',
  'did', 'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must', 'let',
  'i', 'me', 'my', 'mine', 'myself', 'you', 'your', 'yours', 'yourself', 'he', 'him', 'his',
  'himself', 'she', 'her', 'hers', 'herself', 'it', 'its', 'itself', 'we', 'us', 'our', 'ours',
  'they', 'them', 'their', 'theirs', 'this', 'that', 'these', 'those', 'here', 'there', 'where',
  'who', 'whom', 'whose', 'what', 'which', 'why', 'how', 'all', 'any', 'both', 'each', 'more',
  'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than',
  'too', 'very', 'just', 'now', 'also', 'about', 'just', 'like', 'well', 'oh', 'hey', 'uh',
  'um', 'hmm', 'yeah', 'yes', 'okay', 'ok', 'sure', 'get', 'got', 'go', 'going', 'went',
  'said', 'say', 'says', 'first', 'still', 'back', 'even', 'much', 'want', 'know', 'think',
  // Russian
  'и', 'в', 'во', 'не', 'что', 'он', 'на', 'я', 'с', 'со', 'как', 'а', 'то', 'все', 'она',
  'так', 'его', 'но', 'да', 'ты', 'к', 'у', 'же', 'вы', 'за', 'бы', 'по', 'только', 'ее',
  'мне', 'было', 'вот', 'от', 'меня', 'еще', 'нет', 'о', 'из', 'ему', 'теперь', 'когда',
  'даже', 'ну', 'вдруг', 'ли', 'если', 'уже', 'или', 'ни', 'быть', 'был', 'него', 'до', 'вас',
  'опять', 'уж', 'вам', 'ведь', 'там', 'потом', 'себя', 'ничего', 'ей', 'может', 'они', 'тут',
  'где', 'есть', 'надо', 'ней', 'для', 'мы', 'тебя', 'их', 'чем', 'была', 'сам', 'чтоб',
  'без', 'будто', 'чего', 'раз', 'тоже', 'себе', 'под', 'будет', 'тогда', 'кто', 'этот',
  'того', 'потому', 'этого', 'какой', 'совсем', 'ним', 'здесь', 'этом', 'один', 'почти', 'мой',
  'тем', 'чтобы', 'нее', 'сейчас', 'были', 'куда', 'зачем', 'сказать', 'всех', 'никогда',
  'можно', 'при', 'наконец', 'два', 'об', 'другой', 'хоть', 'после', 'над', 'больше', 'тот',
  'через', 'эти', 'нас', 'про', 'всего', 'них', 'какая', 'много', 'разве', 'три', 'эту', 'моя',
  'хорошо', 'свою', 'этой', 'перед', 'иногда', 'лучше', 'чуть', 'том', 'нельзя', 'такой', 'им',
  'более', 'всегда', 'конечно', 'всю', 'между', 'ой', 'эй', 'давай', 'просто', 'очень', 'это',
];

export const LORE_STOPWORDS = new Set(RAW_LORE_STOPWORDS.map(normalizeLoreTerm).filter(Boolean));

export function filterBm25QueryTerms(terms = []) {
  const list = Array.isArray(terms) ? terms.filter(Boolean) : [];
  if (list.length === 0) return [];
  const meaningful = list.filter((term) => !LORE_STOPWORDS.has(term));
  return meaningful.length > 0 ? meaningful : list;
}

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
  const terms = filterBm25QueryTerms(queryTerms);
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