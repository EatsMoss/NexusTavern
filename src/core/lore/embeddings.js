import { estimateLoreTokens } from '../worlds/worldInfoModel.js';
import { loreActivationKeyOf } from './activation.js';
import { CHARS_PER_TOKEN } from './chunker.js';
import { normalizeEmbeddingMinScore } from './retrievalSettings.js';

export const EMBEDDING_INPUT_MAX_TOKENS = 2048;
const SIMILARITY_EPSILON = 1e-7; // Float32 normalization must not reject an exact threshold boundary.

function isVector(value) {
  return Array.isArray(value) || ArrayBuffer.isView(value) && !(value instanceof DataView);
}

/** Invalid and zero vectors have no direction; never fabricate a semantic match. */
export function normalizeVector(vec) {
  if (!isVector(vec)) return new Float32Array();
  const result = new Float32Array(vec.length);
  let scale = 0;
  for (const value of vec) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return result;
    scale = Math.max(scale, Math.abs(value));
  }
  if (!scale) return result;
  let squared = 0;
  for (const value of vec) squared += (value / scale) ** 2;
  const norm = Math.sqrt(squared);
  for (let index = 0; index < vec.length; index += 1) result[index] = (vec[index] / scale) / norm;
  return result;
}

/** Both inputs must already be normalized, finite and dimension-compatible. */
export function cosineSimilarityNormalized(a, b) {
  if (!isVector(a) || !isVector(b) || !a.length || a.length !== b.length) return 0;
  let dot = 0;
  for (let index = 0; index < a.length; index += 1) {
    if (typeof a[index] !== 'number' || typeof b[index] !== 'number'
      || !Number.isFinite(a[index]) || !Number.isFinite(b[index])) return 0;
    dot += a[index] * b[index];
  }
  return Math.max(-1, Math.min(1, dot));
}

function positiveInt(value, fallback) {
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

/**
 * Arrays of request items: { chunk, input, tokens, segmentIndex, segmentCount }.
 * Input is title + newline + text. Oversized passages are segmented rather than
 * rejected or truncated; joining their inputs reconstructs the entire input.
 * The server can aggregate segment vectors for the same original chunk.
 */
export function packEmbeddingBatches(chunks = [], { maxTokensPerBatch = 1800, maxItemsPerBatch = 32,
  maxTokensPerInput = EMBEDDING_INPUT_MAX_TOKENS } = {}) {
  const tokenLimit = positiveInt(maxTokensPerBatch, 1800);
  const inputLimit = Math.min(tokenLimit, positiveInt(maxTokensPerInput, EMBEDDING_INPUT_MAX_TOKENS));
  const itemLimit = positiveInt(maxItemsPerBatch, 32);
  const batches = [];
  let batch = [];
  let tokens = 0;
  for (const chunk of Array.isArray(chunks) ? chunks : []) {
    if (!chunk || typeof chunk.text !== 'string' || !chunk.text.trim()) continue;
    const input = chunk.title ? `${chunk.title}\n${chunk.text}` : chunk.text;
    const parts = [];
    let offset = 0;
    while (offset < input.length) {
      let end = Math.min(input.length, offset + Math.max(1, Math.floor(inputLimit * CHARS_PER_TOKEN)));
      // Do not split a UTF-16 surrogate pair. Token estimation remains canonical.
      if (end < input.length && /[\uD800-\uDBFF]/u.test(input[end - 1])) end -= 1;
      while (estimateLoreTokens(input.slice(offset, end)) > inputLimit) end -= 1;
      const part = input.slice(offset, end);
      parts.push(part);
      offset = end;
    }
    parts.forEach((part, segmentIndex) => {
      const cost = estimateLoreTokens(part);
      if (batch.length && (tokens + cost > tokenLimit || batch.length >= itemLimit)) {
        batches.push(batch); batch = []; tokens = 0;
      }
      batch.push({ chunk, input: part, tokens: cost, segmentIndex, segmentCount: parts.length });
      tokens += cost;
    });
  }
  if (batch.length) batches.push(batch);
  return batches;
}

/**
 * Rows: { chunk, vector, bookName }. Missing activation metadata fails closed.
 * Vectors are normalized here so callers may pass stored/provider vectors.
 * Only positive finite similarities compete, with stable input-order ties.
 */
export function rankChunksByEmbedding(queryVector, chunkVectors = [], {
  topK = 12, activationIndex = null, minScore, diagnostics = null,
} = {}) {
  const threshold = normalizeEmbeddingMinScore(minScore);
  const stats = { bestEmbeddingScore: null, embeddingMinScore: threshold,
    filteredBelowMinScore: 0, filteredByAdaptiveTail: 0, embeddingAdaptiveCutoff: 0 };
  const finish = (rows) => { if (diagnostics) Object.assign(diagnostics, stats); return rows; };
  const query = normalizeVector(queryVector);
  if (!query.some((value) => value !== 0) || !(activationIndex instanceof Map)) return finish([]);
  const ranked = [];
  const seen = new Set();
  for (const row of Array.isArray(chunkVectors) ? chunkVectors : []) {
    if (!row?.chunk) continue;
    const chunk = row.chunk;
    const bookName = String(row.bookName || chunk.bookName || 'World').trim() || 'World';
    const key = loreActivationKeyOf(bookName, chunk.entryUid);
    if (!activationIndex.get(key)?.allowed) continue;
    const vector = normalizeVector(row.vector);
    const score = cosineSimilarityNormalized(query, vector);
    if (score <= 0) continue;
    const id = JSON.stringify([key, chunk.id]);
    if (seen.has(id)) continue;
    seen.add(id);
    stats.bestEmbeddingScore = Math.max(stats.bestEmbeddingScore ?? 0, score);
    if (score + SIMILARITY_EPSILON < threshold) { stats.filteredBelowMinScore += 1; continue; }
    ranked.push({ chunk, bookName, key, passageId: String(chunk.id ?? ''), entryUid: chunk.entryUid,
      score, embeddingScore: score, mechanism: 'embedding' });
  }
  // Only a strong leader justifies dropping a relative tail; weak queries use the
  // author's absolute threshold alone. This never changes stored vectors.
  stats.embeddingAdaptiveCutoff = stats.bestEmbeddingScore >= 0.70 ? stats.bestEmbeddingScore * 0.75 : 0;
  const filtered = ranked.filter((row) => {
    if (row.score + SIMILARITY_EPSILON >= stats.embeddingAdaptiveCutoff) return true;
    stats.filteredByAdaptiveTail += 1;
    return false;
  });
  return finish(filtered.sort((a, b) => b.score - a.score).slice(0, positiveInt(topK, 12)));
}