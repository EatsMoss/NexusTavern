import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createLoreIndexStore, resolveLoreIndexFilePath, resolveLoreEmbeddingIndexFilePath } from '../server/services/loreIndexStore.js';
import { hashLoreEmbeddingChunk, LORE_VECTOR_INDEX_VERSION } from '../server/services/loreVectorStore.js';

const chunks = [{ id: 0, entryUid: 0, title: 'River', text: 'The river flows.' },
  { id: 1, entryUid: 1, title: 'Tower', text: 'The tower stands.' }];
const config = { name: 'Book', model: 'embedding-model', dimensions: 2, scope: 'openai:https://example.test/v1:connection' };
async function fixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-lore-vectors-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const directory = path.join(root, 'lore-index');
  const store = createLoreIndexStore({ directory, ...options });
  return { root, directory, store, target: resolveLoreEmbeddingIndexFilePath('Book', directory) };
}
const prepare = (store, passages = chunks, overrides = {}) => store.prepareEmbeddingIndex({ ...config, chunks: passages, ...overrides });
const updates = (plan, vector = [3, 4]) => plan.missingChunks.map(({ chunkHash }) => ({ chunkHash, vector }));

test('embedding hash is full SHA1 of title newline text, independent of ids and facets', () => {
  assert.match(hashLoreEmbeddingChunk(chunks[0]), /^[a-f0-9]{40}$/);
  assert.equal(hashLoreEmbeddingChunk(chunks[0]), hashLoreEmbeddingChunk({ ...chunks[0], id: 99, entryUid: 88, facets: { facts: 1 } }));
  assert.notEqual(hashLoreEmbeddingChunk(chunks[0]), hashLoreEmbeddingChunk({ ...chunks[0], title: 'Different' }));
  assert.notEqual(hashLoreEmbeddingChunk(chunks[0]), hashLoreEmbeddingChunk({ ...chunks[0], text: 'Different' }));
});

test('vectors persist separately, normalize and survive a fresh store', async (t) => {
  const { store, directory, target } = await fixture(t);
  const plan = await prepare(store);
  assert.equal(plan.missingChunks.length, 2);
  assert.equal(await store.commitEmbeddingVectors({ token: plan.token, vectors: updates(plan) }), true);
  const doc = JSON.parse(await fs.readFile(target, 'utf8'));
  assert.equal(doc.version, LORE_VECTOR_INDEX_VERSION);
  assert.equal(doc.model, config.model); assert.equal(doc.dimensions, 2); assert.equal(doc.scope, config.scope);
  assert.equal(Object.keys(doc.vectors).length, 2);
  await assert.rejects(fs.stat(resolveLoreIndexFilePath('Book', directory)), { code: 'ENOENT' });
  const cold = await prepare(createLoreIndexStore({ directory }));
  assert.equal(cold.missingChunks.length, 0); assert.equal(cold.chunkVectors.length, 2);
  assert.ok(cold.chunkVectors.every((row) => row.vector instanceof Float32Array && Math.abs(row.vector[0] - 0.6) < 1e-6));
});

test('only changed/new passages need indexing; ids, facets and ordering reuse unchanged vectors', async (t) => {
  const { store, target } = await fixture(t);
  const initial = await prepare(store);
  await store.commitEmbeddingVectors({ token: initial.token, vectors: updates(initial) });
  store.invalidate('Book');
  const revised = [{ ...chunks[1], id: 9, facets: { voice: 1 } }, { ...chunks[0], text: 'Changed river.' },
    { id: 2, entryUid: 2, title: 'Forest', text: 'The trees whisper.' }];
  const plan = await prepare(store, revised);
  assert.deepEqual(plan.chunkVectors.map((row) => row.chunk.id), [9]);
  assert.deepEqual(plan.missingChunks.map((row) => row.chunk.id), [0, 2]);
  await store.commitEmbeddingVectors({ token: plan.token, vectors: updates(plan, [1, 0]) });
  const doc = JSON.parse(await fs.readFile(target, 'utf8'));
  assert.equal(Object.keys(doc.vectors).length, 3);
  assert.equal(doc.vectors[hashLoreEmbeddingChunk(chunks[0])], undefined);
});

test('duplicate content is embedded once but returned for every source passage', async (t) => {
  const { store } = await fixture(t);
  const passages = [chunks[0], { ...chunks[0], id: 8, entryUid: 8 }];
  const plan = await prepare(store, passages); assert.equal(plan.missingChunks.length, 1);
  await store.commitEmbeddingVectors({ token: plan.token, vectors: updates(plan) });
  const ready = await prepare(store, passages); assert.equal(ready.chunkVectors.length, 2);
  ready.chunkVectors[0].vector[0] = 99;
  assert.ok((await prepare(store, passages)).chunkVectors[0].vector[0] < 1);
});

test('model, dimension and connection scope mismatches do not reuse incompatible vectors', async (t) => {
  const { store } = await fixture(t);
  const plan = await prepare(store); await store.commitEmbeddingVectors({ token: plan.token, vectors: updates(plan) });
  for (const override of [{ model: 'other' }, { dimensions: 3 }, { scope: 'different-endpoint' }]) {
    const mismatch = await prepare(store, chunks, override);
    assert.equal(mismatch.chunkVectors.length, 0); assert.equal(mismatch.missingChunks.length, 2);
  }
});

test('stale jobs cannot commit after content change or explicit invalidation', async (t) => {
  const { store, target } = await fixture(t);
  const original = await prepare(store);
  await prepare(store, [{ ...chunks[0], text: 'Changed.' }]);
  assert.equal(await store.commitEmbeddingVectors({ token: original.token, vectors: updates(original) }), false);
  const current = await prepare(store); store.invalidate('Book');
  assert.equal(await store.commitEmbeddingVectors({ token: current.token, vectors: updates(current) }), false);
  await assert.rejects(fs.stat(target), { code: 'ENOENT' });
});

test('concurrent partial commits merge rather than dropping another batch', async (t) => {
  const { store } = await fixture(t);
  const plan = await prepare(store); const rows = updates(plan);
  assert.deepEqual(await Promise.all(rows.map((row) => store.commitEmbeddingVectors({ token: plan.token, vectors: [row] }))), [true, true]);
  assert.equal((await prepare(store)).missingChunks.length, 0);
});

test('corrupt documents and individual malformed vectors degrade to missing chunks', async (t) => {
  const { directory, target } = await fixture(t);
  await fs.mkdir(directory, { recursive: true });
  for (const text of ['broken JSON', JSON.stringify({ version: 999 }), JSON.stringify({ version: 1, ...config,
    vectors: { [hashLoreEmbeddingChunk(chunks[0])]: [1, 0], [hashLoreEmbeddingChunk(chunks[1])]: [0, 0], invalid: [1, 0] } })]) {
    await fs.writeFile(target, text);
    const plan = await prepare(createLoreIndexStore({ directory }));
    assert.ok(plan.missingChunks.length >= 1);
    if (text.includes('invalid')) assert.equal(plan.chunkVectors.length, 1);
  }
});

test('invalid updates reject atomically without damaging previously indexed vectors', async (t) => {
  const { store, target } = await fixture(t);
  const plan = await prepare(store); await store.commitEmbeddingVectors({ token: plan.token, vectors: updates(plan) });
  const before = await fs.readFile(target, 'utf8');
  for (const vector of [[0, 0], [1], [NaN, 0], [Infinity, 0], ['1', 0]]) {
    await assert.rejects(store.commitEmbeddingVectors({ token: plan.token,
      vectors: [{ chunkHash: hashLoreEmbeddingChunk(chunks[0]), vector }] }), /Invalid embedding vector/);
  }
  await assert.rejects(store.commitEmbeddingVectors({ token: plan.token, vectors: [{ chunkHash: 'unknown', vector: [1, 0] }] }), /Invalid/);
  assert.equal(await fs.readFile(target, 'utf8'), before);
});

test('disk failures remain observable and retries preserve successful batches', async (t) => {
  let fail = true;
  const { store } = await fixture(t, { writeFile: async (target, text) => {
    if (fail) throw new Error('Synthetic disk failure'); await fs.writeFile(target, text);
  } });
  const plan = await prepare(store);
  await assert.rejects(store.commitEmbeddingVectors({ token: plan.token, vectors: updates(plan) }), /disk failure/);
  assert.equal(store.getEmbeddingStats().writeErrors, 1);
  assert.equal((await prepare(store)).missingChunks.length, 2);
  fail = false;
  assert.equal(await store.commitEmbeddingVectors({ token: plan.token, vectors: updates(plan) }), true);
});

test('removal drains in-flight writers and rejects late provider results', async (t) => {
  let release; const gate = new Promise((resolve) => { release = resolve; });
  let started; const start = new Promise((resolve) => { started = resolve; });
  const { store, target } = await fixture(t, { writeFile: async (target, text) => {
    started(); await gate; await fs.writeFile(target, text);
  } });
  const plan = await prepare(store);
  const committing = store.commitEmbeddingVectors({ token: plan.token, vectors: updates(plan) });
  await start;
  const removal = store.removeIndex('Book'); release();
  assert.equal(await committing, false); await removal; await store.flush();
  await assert.rejects(fs.stat(target), { code: 'ENOENT' });
  assert.equal(await store.commitEmbeddingVectors({ token: plan.token, vectors: updates(plan) }), false);
});

test('BM25-only paths neither load nor parse embedding files; removal still cleans them', async (t) => {
  const { root, store, directory, target } = await fixture(t);
  await fs.mkdir(directory, { recursive: true }); await fs.writeFile(target, 'invalid embedding JSON');
  const filePath = path.join(root, 'Book.json');
  await fs.writeFile(filePath, JSON.stringify({ entries: { 0: { uid: 0, content: 'River flows.', key: ['river'] } } }));
  const index = store.ensureIndex({ name: 'Book', filePath }); await store.flush();
  assert.equal(index.chunks.length, 1); assert.equal(store.getEmbeddingStats().diskReads, 0);
  assert.equal(await fs.readFile(target, 'utf8'), 'invalid embedding JSON');
  const base = JSON.parse(await fs.readFile(resolveLoreIndexFilePath('Book', directory), 'utf8'));
  assert.equal('vectors' in base, false);
  await store.removeIndex('Book'); await assert.rejects(fs.stat(target), { code: 'ENOENT' });
});

test('embedding memory cache respects the book LRU limit and empty books prune vectors', async (t) => {
  const { store } = await fixture(t, { maxEntries: 1 });
  const plan = await prepare(store); await store.commitEmbeddingVectors({ token: plan.token, vectors: updates(plan) });
  await prepare(store, [], { name: 'Other' }); assert.equal(store.getEmbeddingStats().entries, 1);
  assert.equal(store.isEmbeddingPlanCurrent(plan.token), true, 'vector cache eviction must not invalidate a live plan');
  assert.equal(await store.commitEmbeddingVectors({ token: plan.token, vectors: updates(plan) }), true);
  const empty = await prepare(store, []); await store.commitEmbeddingVectors({ token: empty.token, vectors: [] });
  assert.equal((await prepare(store)).missingChunks.length, 2);
});

test('BM25 rebuild after saving content retains vectors for unchanged passages', async (t) => {
  const { root, store, target } = await fixture(t);
  const filePath = path.join(root, 'Book.json');
  const write = (content) => fs.writeFile(filePath, JSON.stringify({ entries: {
    0: { uid: 0, comment: 'River', content, key: ['river'] },
    1: { uid: 1, comment: 'Tower', content: 'The tower stands.', key: ['tower'] },
  } }));
  await write('The river flows.');
  const first = store.ensureIndex({ name: 'Book', filePath }); await store.flush();
  const plan = await prepare(store, first.chunks);
  await store.commitEmbeddingVectors({ token: plan.token, vectors: updates(plan) });
  const before = await fs.readFile(target, 'utf8');
  await write('The river changes its course.'); store.invalidate('Book');
  const second = store.ensureIndex({ name: 'Book', filePath }); await store.flush();
  assert.equal(await fs.readFile(target, 'utf8'), before);
  const next = await prepare(store, second.chunks);
  assert.equal(next.chunkVectors.length, 1); assert.equal(next.chunkVectors[0].chunk.title, 'Tower');
  assert.equal(next.missingChunks.length, 1); assert.equal(next.missingChunks[0].chunk.title, 'River');
});

test('configuration validation rejects invalid dimensions, missing ids and malformed chunks', async (t) => {
  const { store } = await fixture(t);
  for (const override of [{ name: '' }, { model: '' }, { dimensions: 0 }, { dimensions: 1.5 },
    { dimensions: Infinity }, { scope: {} }, { chunks: null }, { chunks: [null] },
    { chunks: [{ text: 1 }] }, { chunks: [{ text: 'Passage', title: {} }] }]) {
    assert.throws(() => store.prepareEmbeddingIndex({ ...config, chunks, ...override }), /Invalid embedding index configuration/);
  }
  assert.equal(await store.commitEmbeddingVectors({}), false);
});

test('superseded queued preparation is marked stale before returning cached vectors', async (t) => {
  const { store } = await fixture(t);
  const original = prepare(store);
  const latest = prepare(store, [{ ...chunks[0], text: 'New version.' }]);
  assert.equal((await original).stale, true);
  assert.equal((await latest).stale, false);
});

test('compact cache stores exact little-endian float32 vectors and upgrades legacy arrays without embedding', async (t) => {
  const { directory, target, store } = await fixture(t);
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(target, JSON.stringify({ version: 1, ...config,
    vectors: { [hashLoreEmbeddingChunk(chunks[0])]: [3, 4] } }));
  const legacy = await prepare(store);
  assert.equal(legacy.chunkVectors.length, 1); assert.equal(legacy.missingChunks.length, 1);
  await store.commitEmbeddingVectors({ token: legacy.token, vectors: updates(legacy, [0, 1]) });
  const doc = JSON.parse(await fs.readFile(target, 'utf8'));
  assert.equal(doc.version, 2);
  const bytes = Buffer.from(doc.vectors[hashLoreEmbeddingChunk(chunks[0])], 'base64');
  assert.equal(bytes.length, 8); assert.ok(Math.abs(bytes.readFloatLE(0) - 0.6) < 1e-6);
  const cold = await prepare(createLoreIndexStore({ directory }));
  assert.equal(cold.missingChunks.length, 0);
});

test('compact corrupt vectors are individually rejected, including nonfinite and zero data', async (t) => {
  const { directory, target } = await fixture(t);
  await fs.mkdir(directory, { recursive: true });
  const bad = Buffer.alloc(8); bad.writeFloatLE(Infinity, 0);
  for (const invalid of ['not-base64', Buffer.alloc(8).toString('base64'), bad.toString('base64'), Buffer.alloc(4).toString('base64')]) {
    const valid = Buffer.alloc(8); valid.writeFloatLE(1, 0);
    await fs.writeFile(target, JSON.stringify({ version: 2, ...config, vectors: {
      [hashLoreEmbeddingChunk(chunks[0])]: valid.toString('base64'), [hashLoreEmbeddingChunk(chunks[1])]: invalid,
    } }));
    const plan = await prepare(createLoreIndexStore({ directory }));
    assert.equal(plan.chunkVectors.length, 1); assert.equal(plan.missingChunks.length, 1);
  }
});

test('partial commits retain compact vectors without renormalizing all previous content or exposing mutable storage', async (t) => {
  const { store, target, directory } = await fixture(t);
  const plan = await prepare(store);
  const vector = new Float32Array([3, 4]);
  await store.commitEmbeddingVectors({ token: plan.token, vectors: [{ chunkHash: hashLoreEmbeddingChunk(chunks[0]), vector }] });
  vector.fill(0);
  const first = JSON.parse(await fs.readFile(target, 'utf8')).vectors[hashLoreEmbeddingChunk(chunks[0])];
  const snapshot = await prepare(store); snapshot.chunkVectors[0].vector.fill(0);
  await store.commitEmbeddingVectors({ token: plan.token, vectors: [{ chunkHash: hashLoreEmbeddingChunk(chunks[1]), vector: [1, 0] }] });
  assert.equal(JSON.parse(await fs.readFile(target, 'utf8')).vectors[hashLoreEmbeddingChunk(chunks[0])], first);
  assert.equal(store.getEmbeddingStats().diskReads, 1);
  assert.equal((await prepare(createLoreIndexStore({ directory }))).missingChunks.length, 0);
});

test('incremental journal persists each batch without rewriting snapshot and recovers in a fresh store', async (t) => {
  const { store, directory, target } = await fixture(t);
  const plan = await prepare(store); const rows = updates(plan);
  await store.commitEmbeddingVectors({ token: plan.token, vectors: [rows[0]] });
  const snapshot = await fs.readFile(target, 'utf8');
  await store.commitEmbeddingVectors({ token: plan.token, vectors: [rows[1]] });
  assert.equal(await fs.readFile(target, 'utf8'), snapshot);
  const journal = await fs.readFile(`${target}.journal`, 'utf8');
  assert.equal(Object.keys(JSON.parse(journal).vectors).length, 1);
  assert.equal((await prepare(createLoreIndexStore({ directory }))).missingChunks.length, 0);
  assert.equal(store.getEmbeddingStats().writes, 2);
});

test('journal ignores foreign generations and malformed records, repairs incomplete tail before another append', async (t) => {
  const { store, directory, target } = await fixture(t);
  const plan = await prepare(store); const rows = updates(plan);
  await store.commitEmbeddingVectors({ token: plan.token, vectors: [rows[0]] });
  await fs.writeFile(`${target}.journal`, `${JSON.stringify({ generation: 'old', vectors: { [rows[1].chunkHash]: 'AAAAAAAAgD8=' } })}\nbroken\n{"incomplete":`);
  const cold = createLoreIndexStore({ directory });
  const next = await prepare(cold); assert.equal(next.missingChunks.length, 1);
  assert.ok((await fs.readFile(`${target}.journal`, 'utf8')).endsWith('\n'));
  await cold.commitEmbeddingVectors({ token: next.token, vectors: updates(next) });
  assert.equal((await prepare(createLoreIndexStore({ directory }))).missingChunks.length, 0);
});

test('failed partial journal append rolls back its tail and does not publish vectors', async (t) => {
  let fail = true;
  const { store, directory, target } = await fixture(t, { appendEmbeddingFile: async (file, text) => {
    if (fail) { await fs.appendFile(file, text.slice(0, 20)); throw new Error('Synthetic append failure'); }
    await fs.appendFile(file, text);
  } });
  const plan = await prepare(store); const rows = updates(plan);
  await store.commitEmbeddingVectors({ token: plan.token, vectors: [rows[0]] });
  await assert.rejects(store.commitEmbeddingVectors({ token: plan.token, vectors: [rows[1]] }), /append failure/);
  assert.equal((await fs.stat(`${target}.journal`)).size, 0);
  assert.equal((await prepare(store)).missingChunks.length, 1);
  assert.equal((await prepare(createLoreIndexStore({ directory }))).missingChunks.length, 1);
  fail = false; await store.commitEmbeddingVectors({ token: plan.token, vectors: [rows[1]] });
  assert.equal((await prepare(createLoreIndexStore({ directory }))).missingChunks.length, 0);
});

test('content pruning checkpoints journal and deletion removes it on enabled and untouched BM25-only stores', async (t) => {
  const { store, directory, target } = await fixture(t);
  const plan = await prepare(store); const rows = updates(plan);
  for (const row of rows) await store.commitEmbeddingVectors({ token: plan.token, vectors: [row] });
  const next = await prepare(store, [chunks[1]]);
  await store.commitEmbeddingVectors({ token: next.token, vectors: [] });
  await assert.rejects(fs.stat(`${target}.journal`), { code: 'ENOENT' });
  assert.equal(Object.keys(JSON.parse(await fs.readFile(target, 'utf8')).vectors).length, 1);
  await fs.writeFile(`${target}.journal`, 'orphan');
  await createLoreIndexStore({ directory }).removeIndex('Book');
  await assert.rejects(fs.stat(`${target}.journal`), { code: 'ENOENT' });
  await assert.rejects(fs.stat(target), { code: 'ENOENT' });
});

test('configuration changes checkpoint instead of appending to an incompatible snapshot generation', async (t) => {
  const { store, directory } = await fixture(t);
  const first = await prepare(store); await store.commitEmbeddingVectors({ token: first.token, vectors: updates(first) });
  for (const override of [{ model: 'changed' }, { scope: 'changed-endpoint' }, { dimensions: 3 }]) {
    const next = await prepare(store, chunks, override);
    const vector = override.dimensions === 3 ? [1, 0, 0] : [1, 0];
    await store.commitEmbeddingVectors({ token: next.token, vectors: updates(next, vector) });
    assert.equal((await prepare(createLoreIndexStore({ directory }), chunks, override)).missingChunks.length, 0);
  }
});

test('journal growth checkpoints automatically and retained vectors survive cold recovery', async (t) => {
  const { store, directory, target } = await fixture(t);
  const plan = await prepare(store); const rows = updates(plan);
  await store.commitEmbeddingVectors({ token: plan.token, vectors: rows });
  const original = JSON.parse(await fs.readFile(target, 'utf8')).generation;
  for (let index = 0; index < 400; index += 1) {
    await store.commitEmbeddingVectors({ token: plan.token, vectors: rows });
  }
  assert.notEqual(JSON.parse(await fs.readFile(target, 'utf8')).generation, original);
  assert.equal((await prepare(createLoreIndexStore({ directory }))).missingChunks.length, 0);
});

test('delete during a stalled journal append drains writer and forbids late memory publication', async (t) => {
  let release; let started;
  const gate = new Promise((resolve) => { release = resolve; });
  const start = new Promise((resolve) => { started = resolve; });
  const { store, target } = await fixture(t, { appendEmbeddingFile: async (file, text) => {
    started(); await gate; await fs.appendFile(file, text);
  } });
  const plan = await prepare(store); const rows = updates(plan);
  await store.commitEmbeddingVectors({ token: plan.token, vectors: [rows[0]] });
  const committing = store.commitEmbeddingVectors({ token: plan.token, vectors: [rows[1]] });
  await start; const removing = store.removeIndex('Book'); release();
  assert.equal(await committing, false); await removing;
  await assert.rejects(fs.stat(target), { code: 'ENOENT' });
  await assert.rejects(fs.stat(`${target}.journal`), { code: 'ENOENT' });
});