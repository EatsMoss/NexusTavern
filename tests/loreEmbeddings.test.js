import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeVector, cosineSimilarityNormalized, packEmbeddingBatches, rankChunksByEmbedding } from '../src/core/lore/embeddings.js';
import { estimateLoreTokens } from '../src/core/worlds/worldInfoModel.js';
import { buildLoreActivationIndex } from '../src/core/lore/activation.js';

test('normalization returns independent Float32 unit vectors without mutating inputs', () => {
  const source = [3, 4]; const result = normalizeVector(source);
  assert.ok(result instanceof Float32Array);
  assert.ok(Math.abs(result[0] - 0.6) < 1e-6);
  assert.ok(Math.abs(result[1] - 0.8) < 1e-6);
  assert.deepEqual(source, [3, 4]);
  const typed = new Float64Array([0, -2]);
  assert.deepEqual([...normalizeVector(typed)], [0, -1]);
  assert.deepEqual([...typed], [0, -2]);
});

test('normalization is stable for huge and tiny magnitudes', () => {
  for (const magnitude of [1e308, 1e-308]) {
    const vector = normalizeVector([magnitude, magnitude]);
    assert.ok(Math.abs(vector[0] - Math.SQRT1_2) < 1e-6);
    assert.ok(Math.abs(cosineSimilarityNormalized(vector, vector) - 1) < 1e-6);
  }
});

test('zero, invalid, empty and nonnumeric vectors never produce a direction', () => {
  for (const input of [null, {}, [], [0, 0], [NaN, 1], [Infinity, 1], ['1', 1], new DataView(new ArrayBuffer(8))]) {
    assert.ok([...normalizeVector(input)].every((value) => value === 0));
  }
});

test('cosine handles aligned, orthogonal, opposite and incompatible vectors defensively', () => {
  assert.equal(cosineSimilarityNormalized([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarityNormalized([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarityNormalized([1, 0], [-1, 0]), -1);
  for (const vector of [[], [1], [NaN, 0], ['1', 0], null]) {
    assert.equal(cosineSimilarityNormalized([1, 0], vector), 0);
  }
});

test('batches obey token and item limits including titles without changing chunks', () => {
  const chunks = Array.from({ length: 5 }, (_, id) => ({ id, title: 'Title', text: 'A sentence.' }));
  const before = JSON.stringify(chunks);
  const batches = packEmbeddingBatches(chunks, { maxTokensPerBatch: 20, maxItemsPerBatch: 2 });
  assert.equal(batches.length, 3);
  for (const batch of batches) {
    assert.ok(batch.length <= 2);
    assert.ok(batch.reduce((sum, item) => sum + item.tokens, 0) <= 20);
    for (const item of batch) assert.equal(item.tokens, estimateLoreTokens(item.input));
  }
  assert.equal(JSON.stringify(chunks), before);
  assert.deepEqual(batches.flat().map((item) => item.chunk.id), [0, 1, 2, 3, 4]);
});

test('oversized passages and titles are segmented losslessly within the provider ceiling', () => {
  const chunk = { id: 'large', title: 'Title '.repeat(2000), text: 'Ноэль 🌲 river '.repeat(4000) };
  const batches = packEmbeddingBatches([chunk], { maxTokensPerBatch: 100000 });
  assert.equal(batches.length, 1);
  const items = batches.flat();
  assert.ok(items.length > 1);
  assert.equal(items.map((item) => item.input).join(''), `${chunk.title}\n${chunk.text}`);
  items.forEach((item, index) => {
    assert.equal(item.segmentIndex, index); assert.equal(item.segmentCount, items.length);
    assert.equal(item.chunk, chunk); assert.ok(item.tokens <= 2048);
    assert.ok(!/[\uD800-\uDBFF]$/u.test(item.input));
  });
});

test('batch token ceiling is separate from the per-input ceiling', () => {
  const chunks = Array.from({ length: 100 }, (_, id) => ({ id, text: 'Lore '.repeat(100) }));
  const batches = packEmbeddingBatches(chunks, { maxTokensPerBatch: 100000, maxItemsPerBatch: 100 });
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 100);
  assert.ok(batches[0].reduce((sum, item) => sum + item.tokens, 0) > 2048);
  assert.ok(batches[0].every((item) => item.tokens <= 2048));
});

test('one-token batches retain unicode and invalid batch options use defaults', () => {
  const chunk = { id: 0, text: '🌲🌲abc' };
  const batches = packEmbeddingBatches([chunk], { maxTokensPerBatch: 1, maxItemsPerBatch: 1 });
  assert.equal(batches.flat().map((item) => item.input).join(''), chunk.text);
  assert.ok(batches.every((batch) => batch.length === 1 && batch[0].tokens <= 1));
  assert.equal(packEmbeddingBatches([chunk], { maxTokensPerBatch: -1, maxItemsPerBatch: Infinity }).length, 1);
  assert.deepEqual(packEmbeddingBatches([null, { text: '' }, { text: ' ' }]), []);
  assert.deepEqual(packEmbeddingBatches(null), []);
});

const books = [{ name: 'Book', entries: [
  { uid: 0, key: [], content: 'River.' },
  { uid: 1, key: [], content: 'Tower.' },
  { uid: 2, key: [], content: 'Disabled.', disable: true },
  { uid: 3, key: [], content: 'Constant.', constant: true },
  { uid: 4, key: [], content: 'Probability.', probability: 50, useProbability: true },
  { uid: 5, key: ['hidden tower'], content: 'Phrase.' },
] }];
const row = (uid, vector, id = `p${uid}`) => ({ bookName: 'Book', chunk: { id, entryUid: uid, text: 'Passage.' }, vector });

test('semantic ranking normalizes provider vectors and uses stable ties with topK', () => {
  const gates = buildLoreActivationIndex(books);
  const rows = [row(0, [10, 0]), row(1, [20, 0]), row(0, [1, 1], 'other')];
  const before = JSON.stringify(rows);
  const result = rankChunksByEmbedding([2, 0], rows, { activationIndex: gates, topK: 2 });
  assert.deepEqual(result.map((item) => item.entryUid), [0, 1]);
  assert.ok(result.every((item) => item.score === 1 && item.mechanism === 'embedding'));
  assert.equal(JSON.stringify(rows), before);
});

test('semantic ranking cannot bypass disabled, constant, probability, phrase or missing metadata gates', () => {
  const gates = buildLoreActivationIndex(books, { queryTerms: ['river'] });
  const rows = Array.from({ length: 7 }, (_, uid) => row(uid, [1, 0]));
  assert.deepEqual(rankChunksByEmbedding([1, 0], rows, { activationIndex: gates }).map((item) => item.entryUid), [0, 1]);
  assert.deepEqual(rankChunksByEmbedding([1, 0], rows), []);
});

test('semantic ranking ignores duplicate passages, invalid dimensions and nonpositive similarity', () => {
  const gates = buildLoreActivationIndex(books);
  const rows = [row(0, [1, 0]), row(0, [1, 0]), row(1, [0, 0]), row(1, [0, 1]),
    row(1, [-1, 0]), row(1, [1]), row(1, [Infinity, 0]), null];
  assert.equal(rankChunksByEmbedding([1, 0], rows, { activationIndex: gates }).length, 1);
  assert.deepEqual(rankChunksByEmbedding([0, 0], rows, { activationIndex: gates }), []);
});

const cosineRow = (score, id) => row(0, [score, Math.sqrt(1 - score ** 2)], id);

test('similarity threshold filters before topK with unique positive candidate diagnostics', () => {
  const diagnostics = {};
  const rows = [cosineRow(0.15, 'low'), cosineRow(0.35, 'edge'), cosineRow(0.6, 'best'),
    cosineRow(0.15, 'low'), row(2, [1, 0])];
  const picks = rankChunksByEmbedding([1, 0], rows, { activationIndex: buildLoreActivationIndex(books),
    minScore: 0.35, topK: 1, diagnostics });
  assert.equal(picks[0].passageId, 'best');
  assert.equal(picks[0].embeddingScore, picks[0].score);
  assert.equal(diagnostics.filteredBelowMinScore, 1);
  assert.equal(diagnostics.filteredByAdaptiveTail, 0);
  assert.ok(Math.abs(diagnostics.bestEmbeddingScore - 0.6) < 1e-6);
  const off = rankChunksByEmbedding([1, 0], rows, { activationIndex: buildLoreActivationIndex(books), minScore: 0 });
  assert.equal(off.length, 3);
});

test('strong embedding leader trims only relative tail and distinguishes absolute filtering', () => {
  const diagnostics = {};
  const picks = rankChunksByEmbedding([1, 0], [cosineRow(0.9, 'best'), cosineRow(0.8, 'close'),
    cosineRow(0.5, 'tail'), cosineRow(0.2, 'noise')], { activationIndex: buildLoreActivationIndex(books), diagnostics });
  assert.deepEqual(picks.map((pick) => pick.passageId), ['best', 'close']);
  assert.equal(diagnostics.filteredBelowMinScore, 1);
  assert.equal(diagnostics.filteredByAdaptiveTail, 1);
  assert.ok(Math.abs(diagnostics.embeddingAdaptiveCutoff - 0.675) < 1e-6);
  rankChunksByEmbedding([0, 0], [], { activationIndex: buildLoreActivationIndex(books), diagnostics });
  assert.equal(diagnostics.bestEmbeddingScore, null);
  assert.equal(diagnostics.filteredBelowMinScore, 0);
});