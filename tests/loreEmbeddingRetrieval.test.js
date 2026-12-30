import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createLoreEmbeddingRetrieval, loreEmbeddingRetrieval } from '../server/services/loreEmbeddingRetrieval.js';
import { createLoreIndexStore } from '../server/services/loreIndexStore.js';
import { loreEmbeddingTargetScope } from '../server/services/loreEmbeddings.js';
import { prepareLoreRetrievalContext, scanWorldInfoForPrompt } from '../server/services/worldInfoScanner.js';
import { retrieveLoreEntries } from '../src/core/lore/retriever.js';
import { createApp } from '../server/app.js';
import { loreEmbeddingsTransport } from '../server/services/loreEmbeddings.js';
import { API_HUB_FILE_PATH } from '../server/services/apiHubStore.js';
import { readUserSettings, writeUserSettings } from '../server/services/cardStore.js';
import { prepareChatPrompt } from '../server/services/promptPreparation.js';
import { createWorldBookFile, resolveWorldFilePath } from '../server/services/worldStore.js';

const target = { connectionId: 'embedding', protocol: 'openai', upstreamModelId: 'synthetic', endpointUrl: 'http://127.0.0.1:1/v1/chat/completions' };
const settings = { world_info: { retrieval: { embeddings: { enabled: true, connectionId: 'embedding', modelId: 'synthetic', dimensions: 128 },
  topK: 1, bm25Weight: 0, embeddingWeight: 1 } } };
const card = { name: 'Fixture', character_book: { name: 'Book', entries: [
  { uid: 0, key: [], content: 'Noelle lives near the river.' },
  { uid: 1, key: [], content: 'Susie guards a hidden tower.' },
  { uid: 2, key: [], content: 'Disabled tower.', disable: true },
  { uid: 3, key: [], content: 'A constant fact.', constant: true },
] } };
const context = (overrides = {}) => prepareLoreRetrievalContext({ card, settings, messages: ['Noelle'], ...overrides });
const vec = (dimension) => { const value = new Float32Array(128); value[dimension] = 1; return value; };
const result = (chunks) => ({ target, scope: loreEmbeddingTargetScope(target), vectors: chunks.map((chunk) => ({ chunk, vector: vec(chunk.entryUid === 0 ? 0 : 1) })) });

test('R7 Outlet extension name reaches prompt outlet without rawExtra lookup', () => {
  const result = scanWorldInfoForPrompt({ card: { name: 'Fixture', character_book: { entries: [
    { uid: 0, constant: true, content: 'Outlet lore', extensions: { position: 7, outlet_name: 'scene' } },
  ] } }, settings: { world_info: { retrieval: { enabled: false } } } });
  assert.equal(result.outlets.scene, 'Outlet lore');
  assert.equal(result.beforeText, '');
  assert.equal(result.afterText, '');
});
async function setup(t, overrides = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-lore-background-'));
  const store = createLoreIndexStore({ directory });
  const calls = { documents: 0, queries: 0, router: 0 };
  const transport = {
    async embedChunks(_settings, chunks) { calls.documents += 1; return result(chunks); },
    async embedQuery() { calls.queries += 1; return { target, scope: loreEmbeddingTargetScope(target), vector: vec(1) }; },
    ...overrides.transport,
  };
  const router = { async retrieve() { calls.router += 1; return null; }, ...overrides.router };
  const service = createLoreEmbeddingRetrieval({ store, resolveTarget: () => target, warn() {}, ...overrides,
    transport, router });
  t.after(async () => { service.clear(); await service.flush(); await store.flush(); await fs.rm(directory, { recursive: true, force: true }); });
  return { store, service, calls, transport };
}

test('more than six active books and manual jobs never evict or abort each other', async (t) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const { service } = await setup(t, { transport: { async embedChunks(_settings, chunks, options) {
    await gate;
    options.signal.throwIfAborted();
    return result(chunks);
  } } });
  t.after(() => release());
  const ctx = context();
  ctx.chunkSets = Array.from({ length: 9 }, (_, i) => ({ ...ctx.chunkSets[0], name: `Book ${i}` }));
  service.startBookIndex({ name: 'Manual', chunks: ctx.chunkSets[0].chunks,
    settings: settings.world_info.retrieval.embeddings });
  await service.retrieve(ctx);
  assert.equal(service.getStatus().books.length, 10);
  await service.retrieve({ ...context(), retrievalSettings: { ...ctx.retrievalSettings, enabled: false } });
  release();
  await service.flush();
  assert.equal(service.getStatus().books.filter((row) => row.state === 'ready').length, 10);
  await service.retrieve(ctx);
  assert.equal(service.getStatus().books.filter((row) => row.name.startsWith('Book ')).length, 9);
});

test('concurrent retrieval keeps settled books owned by another pending request', async (t) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const first = context();
  const { service: concurrent } = await setup(t, { router: { async retrieve(ctx) {
    if (ctx.queryText === 'hold') await gate;
    return null;
  } } });
  await concurrent.retrieve(first); await concurrent.flush();
  const pending = concurrent.retrieve({ ...first, queryText: 'hold' });
  t.after(() => release());
  const other = context();
  other.chunkSets = other.chunkSets.map((set) => ({ ...set, name: 'Other' }));
  await concurrent.retrieve(other);
  assert.ok(concurrent.getStatus('Book').books.length);
  release(); await pending; await concurrent.flush();
});

test('cold indexing does not block retrieval, ready embeddings pass scanner budget and activation gates', async (t) => {
  let release; const gate = new Promise((resolve) => { release = resolve; });
  const { service } = await setup(t, { transport: { async embedChunks(_settings, chunks) { await gate; return result(chunks); } } });
  assert.equal(await service.retrieve(context()), null);
  assert.equal(service.getStatus().state, 'indexing');
  release(); await service.flush(); assert.equal(service.getStatus().state, 'ready');
  const retrieval = await service.retrieve(context());
  assert.equal(retrieval.entries.length, 1); assert.equal(retrieval.entries[0].entryUid, 1);
  assert.equal(retrieval.entries[0].mechanism, 'embedding');
  const scan = scanWorldInfoForPrompt({ card, settings, messages: ['Noelle'], maxContextTokens: 2048, precomputedLoreRetrieval: retrieval });
  assert.match(scan.beforeText, /hidden tower/); assert.doesNotMatch(scan.beforeText, /Disabled/);
  assert.ok(scan.totalTokens <= scan.budgetTokens);
});

test('manual book indexing reuses cache, avoids Router/query and inspect never changes job ownership', async (t) => {
  const { service, calls } = await setup(t);
  const cfg = { name: 'Manual book', chunks: context().chunkSets[0].chunks, settings: settings.world_info.retrieval.embeddings };
  assert.equal((await service.inspectBookIndex(cfg)).state, 'idle');
  assert.equal(calls.documents, 0);
  service.startBookIndex(cfg); service.startBookIndex(cfg);
  await service.flush();
  assert.equal((await service.inspectBookIndex(cfg)).state, 'ready');
  assert.equal((await service.inspectBookIndex(cfg)).indexedBatches, 1);
  assert.equal((await service.inspectBookIndex(cfg)).totalBatches, 1);
  const firstRun = service.getStatus(cfg.name).books[0];
  assert.equal(typeof firstRun.runId, 'string');
  assert.ok(firstRun.startedAt > 0);
  assert.equal(calls.documents, 1); assert.equal(calls.queries, 0); assert.equal(calls.router, 0);
  service.clear();
  assert.equal((await service.inspectBookIndex(cfg)).state, 'ready');
  assert.equal((await service.inspectBookIndex(cfg)).indexedBatches, null);
  service.startBookIndex(cfg); await service.flush(); assert.equal(calls.documents, 1);
  assert.equal((await service.inspectBookIndex(cfg)).totalBatches, 0);
  const changed = { ...cfg, chunks: cfg.chunks.map((chunk, index) => index ? chunk : { ...chunk, text: chunk.text + ' Changed.' }) };
  assert.equal((await service.inspectBookIndex(changed)).state, 'idle');
  assert.equal(service.getStatus(cfg.name).state, 'ready');
  service.startBookIndex(changed); await service.flush();
  assert.notEqual(service.getStatus(cfg.name).books[0].runId, firstRun.runId);
  assert.equal((await service.inspectBookIndex(changed)).state, 'ready'); assert.equal(calls.documents, 2);
});

test('book status reports committed batches during a multi-batch run', async (t) => {
  let calls = 0; let release; let started;
  const secondStarted = new Promise((resolve) => { started = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const { service } = await setup(t, { transport: { async embedChunks(_settings, chunks) {
    calls += 1;
    if (calls === 2) { started(); await gate; }
    return result(chunks);
  } } });
  t.after(() => release());
  const chunks = [0, 1, 2].map((id) => ({ id, entryUid: id, title: '', text: `${id} ` + 'river '.repeat(1000) }));
  const cfg = { name: 'Batch book', chunks, settings: { ...settings.world_info.retrieval.embeddings,
    maxItemsPerBatch: 1, maxTokensPerBatch: 1800 } };
  service.startBookIndex(cfg);
  await secondStarted;
  try {
    const progress = await service.inspectBookIndex(cfg);
    assert.equal(progress.state, 'indexing');
    assert.equal(progress.indexedBatches, 1);
    assert.equal(progress.totalBatches, 3);
    assert.equal(progress.indexedChunks, 1);
  } finally { release(); }
  await service.flush();
  const ready = await service.inspectBookIndex(cfg);
  assert.equal(ready.indexedBatches, 3);
  assert.equal(ready.state, 'ready');
});

test('manual index respects disabled settings and degraded retry deadline', async (t) => {
  let requests = 0;
  const retryAt = Date.now() + 120000;
  const { service } = await setup(t, { transport: { async embedChunks() {
    requests += 1; throw Object.assign(new Error('private'), { retryAt });
  } } });
  const cfg = { name: 'Manual book', chunks: context().chunkSets[0].chunks, settings: settings.world_info.retrieval.embeddings };
  assert.throws(() => service.startBookIndex({ ...cfg, settings: { enabled: false } }), /Enable Embeddings/);
  assert.equal((await service.inspectBookIndex({ ...cfg, settings: { enabled: false } })).state, 'disabled');
  service.startBookIndex(cfg); await service.flush();
  const status = await service.inspectBookIndex(cfg);
  assert.equal(status.state, 'degraded'); assert.ok(status.retryAt >= retryAt);
  service.startBookIndex(cfg); await service.flush(); assert.equal(requests, 1);
});

test('index planning uses the same default count boundary as ordinary transport', async (t) => {
  const sizes = [];
  const { service } = await setup(t, { transport: { async embedChunks(_settings, chunks) {
    sizes.push(chunks.length);
    return result(chunks);
  } } });
  const cfg = { name: 'Large batches', settings: settings.world_info.retrieval.embeddings,
    chunks: Array.from({ length: 101 }, (_, id) => ({ id, entryUid: id, text: `Passage ${id}` })) };
  service.startBookIndex(cfg); await service.flush();
  assert.deepEqual(sizes, [100, 1]);
  const status = await service.inspectBookIndex(cfg);
  assert.equal(status.state, 'ready');
  assert.equal(status.indexedChunks, 101);
  assert.equal(status.totalBatches, 2);
});

test('warm retrieval reuses query cache while content edit indexes only changed chunks', async (t) => {
  const { service, calls } = await setup(t);
  await service.retrieve(context()); await service.flush();
  await service.retrieve(context()); await service.retrieve(context());
  assert.equal(calls.documents, 1); assert.equal(calls.queries, 1);
  const edited = structuredClone(card); edited.character_book.entries[0].content += ' New tail.';
  await service.retrieve(context({ card: edited })); await service.flush();
  assert.equal(calls.documents, 2);
  await service.retrieve(context({ card: edited })); assert.equal(calls.queries, 1);
  await service.retrieve(context({ messages: ['Susie tower'] })); await service.flush();
  await service.retrieve(context({ messages: ['Susie tower'] })); assert.equal(calls.queries, 2);
});

test('similarity changes rerank warm vectors without restarting jobs, writing disk or embedding queries', async (t) => {
  const { service, store, calls } = await setup(t, { transport: { async embedQuery() {
    calls.queries += 1;
    const vector = vec(1); vector[0] = Math.sqrt(1 - 0.6 ** 2); vector[1] = 0.6;
    return { target, scope: loreEmbeddingTargetScope(target), vector };
  } } });
  const ctx = context();
  await service.retrieve(ctx); await service.flush();
  const first = await service.retrieve(ctx);
  assert.equal(first.entries[0].key, 'Book::0');
  assert.ok(Math.abs(first.entries[0].passages[0].embeddingScore - 0.8) < 1e-6);
  assert.equal(first.stats.filteredByAdaptiveTail, 0);
  const runId = service.getStatus('Book').books[0].runId;
  const disk = store.getEmbeddingStats();
  const strict = { ...ctx, retrievalSettings: { ...ctx.retrievalSettings,
    embeddings: { ...ctx.retrievalSettings.embeddings, minScore: 0.9 } } };
  const filtered = await service.retrieve(strict);
  assert.equal(filtered.entries.length, 0);
  assert.equal(filtered.stats.filteredBelowMinScore, 2);
  assert.ok(Math.abs(filtered.stats.bestEmbeddingScore - 0.8) < 1e-6);
  assert.equal(service.getStatus('Book').books[0].runId, runId);
  assert.equal(calls.documents, 1);
  assert.equal(calls.queries, 1);
  assert.equal(store.getEmbeddingStats().writes, disk.writes);
  const off = await service.retrieve({ ...strict, retrievalSettings: { ...strict.retrievalSettings,
    embeddings: { ...strict.retrievalSettings.embeddings, minScore: 0 } } });
  assert.equal(off.entries.length, 1);
  assert.equal(off.stats.filteredBelowMinScore, 0);
  const snapshot = scanWorldInfoForPrompt({ card, settings, messages: ['Noelle'], precomputedLoreRetrieval: first });
  assert.ok(Math.abs(snapshot.activatedEntries.find((entry) => entry.uid === 0).passages[0].embeddingScore - 0.8) < 1e-6);
  assert.equal(snapshot.retrievalStats.embeddingMinScore, 0.35);
});

test('background errors degrade, preserve successful batches and retry incrementally', async (t) => {
  let requests = 0; let fail = true;
  const { service } = await setup(t, { retryMs: 0, transport: { async embedChunks(_settings, chunks) {
    requests += 1; if (requests === 2 && fail) throw new Error('synthetic 429 secret-body'); return result(chunks);
  } } });
  const many = structuredClone(card);
  many.character_book.entries = Array.from({ length: 40 }, (_, uid) => ({ uid, key: [], content: `Passage ${uid}.` }));
  const ctx = context({ card: many, settings: { world_info: { retrieval: {
    ...settings.world_info.retrieval, embeddings: { ...settings.world_info.retrieval.embeddings, maxItemsPerBatch: 32 },
  } } } });
  await service.retrieve(ctx); await service.flush();
  assert.equal(service.getStatus().state, 'degraded'); assert.equal(service.getStatus().indexedChunks, 32);
  assert.doesNotMatch(service.getStatus().lastError, /secret-body/);
  fail = false; await service.retrieve(ctx); await service.flush();
  assert.equal(service.getStatus().state, 'ready'); assert.equal(requests, 3);
});

test('provider retry deadline prevents repeated swipes from restarting a degraded book', async (t) => {
  let requests = 0;
  const retryAt = Date.now() + 120000;
  const { service } = await setup(t, { retryMs: 0, transport: { async embedChunks() {
    requests += 1;
    throw Object.assign(new Error('private provider body'), { httpStatus: 429, retryAt });
  } } });
  await service.retrieve(context()); await service.flush();
  assert.equal(service.getStatus().state, 'degraded');
  assert.match(service.getStatus().lastError, /rate limited; retry after/);
  assert.doesNotMatch(service.getStatus().lastError, /private provider body/);
  await service.retrieve(context()); await service.retrieve(context()); await service.flush();
  assert.equal(requests, 1);
});

test('invalidation rejects a stalled background job and a subsequent request restarts it', async (t) => {
  let release; let started; const start = new Promise((resolve) => { started = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const { service, store } = await setup(t, { transport: { async embedChunks(_settings, chunks, options) {
    started(); await gate; options.assertCurrent(); return result(chunks);
  } } });
  await service.retrieve(context()); await start; store.invalidate('Book'); release(); await service.flush();
  assert.equal(service.getStatus().state, 'idle');
  await service.retrieve(context()); await service.flush(); assert.equal(service.getStatus().state, 'ready');
});

test('query errors fall back to Router, unsuccessful query is not cached', async (t) => {
  let queries = 0;
  const routed = { ...retrieveLoreEntries(context()), routerEntries: ['Book::0'] };
  const { service } = await setup(t, { router: { async retrieve() { return routed; } }, transport: {
    async embedQuery() { queries += 1; throw new Error('synthetic'); },
  } });
  await service.retrieve(context()); await service.flush();
  assert.equal(await service.retrieve(context()), routed); assert.equal(await service.retrieve(context()), routed);
  assert.equal(queries, 2);
  assert.equal(service.getStatus().state, 'degraded');
});

test('cancellation and staleness propagate rather than becoming BM25 fallback', async (t) => {
  const { service } = await setup(t);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(service.retrieve(context(), { signal: controller.signal }), { name: 'AbortError' });
  await assert.rejects(service.retrieve(context(), { assertCurrent() { throw new Error('stale'); } }), /stale/);
});

test('disabled retrieval/embeddings/zero weight do not resolve providers or read vector cache', async (t) => {
  const { service, store } = await setup(t, { resolveTarget() { assert.fail('no provider resolution'); } });
  for (const retrieval of [{ enabled: false, embeddings: { enabled: true } }, { embeddings: { enabled: false } },
    { embeddings: { enabled: true }, embeddingWeight: 0 }]) {
    assert.equal(await service.retrieve(context({ settings: { world_info: { retrieval } } })), null);
  }
  assert.equal(store.getEmbeddingStats().diskReads, 0); assert.equal(service.getStatus().state, 'idle');
});

test('three-way RRF merges passage identities, applies weights and rejects forged semantic content', () => {
  const ctx = context(); const picks = [{ key: 'Book::1', bookName: 'Book', passageId: ctx.chunkSets[0].chunks.find((chunk) => chunk.entryUid === 1).id, score: 1,
    text: 'FORGED' }, { key: 'Book::2', bookName: 'Book', passageId: 'fake', score: 10 }];
  const fused = retrieveLoreEntries({ ...ctx, topK: 2, routerEntries: ['Book::1'], embeddingPassages: picks,
    bm25Weight: 1, routerWeight: 1, embeddingWeight: 1 });
  assert.equal(fused.entries[0].entryUid, 1); assert.equal(fused.entries[0].mechanism, 'router+embedding');
  assert.ok(!JSON.stringify(fused).includes('FORGED')); assert.ok(fused.entries.every((entry) => entry.entryUid !== 2));
  const lexical = retrieveLoreEntries({ ...ctx, routerEntries: ['Book::0'], embeddingPassages: [{ ...picks[0], key: 'Book::0',
    passageId: ctx.chunkSets[0].chunks.find((chunk) => chunk.entryUid === 0).id }], bm25Weight: 1, routerWeight: 1, embeddingWeight: 1 });
  assert.equal(lexical.entries[0].mechanism, 'bm25+router+embedding');
});

test('retrieval-status is a read-only HTTP endpoint, not intercepted by book-name route', async (t) => {
  loreEmbeddingRetrieval.clear();
  const server = http.createServer(createApp()); await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/worlds/retrieval-status?name=Unknown`);
  assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json(); assert.equal(body.ok, true); assert.equal(body.state, 'idle');
  assert.equal(body.indexedChunks, 0); assert.equal(body.totalChunks, 0); assert.deepEqual(body.books, []);
});

test('book HTTP status inspects saved passages and explicit POST alone starts indexing', async (t) => {
  const previousSettings = readUserSettings();
  const name = `Manual index HTTP ${Date.now()}`;
  const book = await createWorldBookFile({ name, entries: [{ uid: 0, content: 'Synthetic river passage.', key: [] }] });
  const inspect = loreEmbeddingRetrieval.inspectBookIndex;
  const start = loreEmbeddingRetrieval.startBookIndex;
  let reads = 0; let starts = 0;
  loreEmbeddingRetrieval.inspectBookIndex = async (config) => {
    reads += 1; assert.equal(config.name, book.name); assert.ok(config.chunks.length > 0);
    return { name: config.name, state: 'idle', indexedChunks: 0, totalChunks: config.chunks.length };
  };
  loreEmbeddingRetrieval.startBookIndex = (config) => {
    starts += 1; assert.equal(config.name, book.name); assert.equal(config.settings.enabled, true);
    return { name: config.name, state: 'indexing', indexedChunks: 0, totalChunks: config.chunks.length };
  };
  const server = http.createServer(createApp()); await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections(); server.close();
    loreEmbeddingRetrieval.inspectBookIndex = inspect; loreEmbeddingRetrieval.startBookIndex = start;
    await writeUserSettings(previousSettings); await fs.rm(resolveWorldFilePath(name).filePath, { force: true });
  });
  const url = `http://127.0.0.1:${server.address().port}/api/worlds/${encodeURIComponent(name)}`;
  const status = await fetch(`${url}/embedding-status`);
  assert.equal(status.status, 200); assert.equal(status.headers.get('cache-control'), 'no-store');
  assert.equal((await status.json()).state, 'idle'); assert.equal(reads, 1); assert.equal(starts, 0);
  await writeUserSettings({ ...previousSettings, world_info: { ...previousSettings.world_info,
    retrieval: { ...previousSettings.world_info?.retrieval, embeddings: { enabled: false } } } });
  assert.equal((await fetch(`${url}/embedding-index`, { method: 'POST' })).status, 400); assert.equal(starts, 0);
  await writeUserSettings({ ...previousSettings, world_info: { ...previousSettings.world_info,
    retrieval: { ...previousSettings.world_info?.retrieval, embeddings: { enabled: true } } } });
  const started = await fetch(`${url}/embedding-index`, { method: 'POST' });
  assert.equal(started.status, 202); assert.equal((await started.json()).state, 'indexing'); assert.equal(starts, 1);
});

test('actual HTTP dry-run and send share warm embedding/query cache and strict prompt budget', async (t) => {
  const previousSettings = readUserSettings();
  let hub = null; try { hub = await fs.readFile(API_HUB_FILE_PATH); } catch { /* private fixture may not exist */ }
  const server = http.createServer(createApp()); await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    loreEmbeddingRetrieval.clear(); await loreEmbeddingRetrieval.flush();
    server.closeAllConnections(); server.close(); await writeUserSettings(previousSettings);
    if (hub) await fs.writeFile(API_HUB_FILE_PATH, hub); else await fs.rm(API_HUB_FILE_PATH, { force: true });
  });
  await writeUserSettings({ ...previousSettings, ...settings });
  await fs.writeFile(API_HUB_FILE_PATH, JSON.stringify({ version: 3, activeConnectionId: 'embedding', activeModelId: 'synthetic',
    connections: [{ id: 'embedding', name: 'Local fixture', type: 'custom_endpoint', endpointMode: 'oai_compatible',
      baseUrl: 'http://127.0.0.1:1/v1', keys: [], manualModels: [{ id: 'synthetic' }] }] }));
  loreEmbeddingRetrieval.clear(); let documents = 0; let queries = 0;
  t.mock.method(loreEmbeddingsTransport, 'embedChunks', async (_settings, chunks) => { documents += 1; return result(chunks); });
  t.mock.method(loreEmbeddingsTransport, 'embedQuery', async () => { queries += 1; return { target, scope: loreEmbeddingTargetScope(target), vector: vec(1) }; });
  const args = { cardOverride: card, messagesOverride: [{ is_user: true, mes: 'Noelle' }], targetModel: target,
    presetOverride: { data: { openai_max_context: 2048, openai_max_tokens: 32 }, orderedPrompts: [
      { identifier: 'main', content: 'Instructions', role: 'system', enabled: true },
      { identifier: 'worldInfoBefore', marker: true, enabled: true }, { identifier: 'chatHistory', marker: true, enabled: true },
    ] } };
  const cold = await prepareChatPrompt(args); assert.ok(cold.stats.totalTokens <= cold.stats.tokenBudget);
  await loreEmbeddingRetrieval.flush();
  const base = `http://127.0.0.1:${server.address().port}`;
  const status = await (await fetch(`${base}/api/worlds/retrieval-status`)).json();
  assert.equal(status.state, 'ready', JSON.stringify({ status, internal: loreEmbeddingRetrieval.getStatus(), documents,
    retrieval: readUserSettings().world_info?.retrieval }));
  const res = await fetch(`${base}/api/hub/dry-run`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...args, precomputedLoreRetrieval: { entries: [{ text: 'UNTRUSTED' }] } }) });
  assert.equal(res.status, 200); const preview = await res.json();
  assert.equal(preview.worldInfoInfo.entries.find((entry) => entry.uid === 1).mechanism, 'embedding');
  const send = await prepareChatPrompt(args);
  assert.deepEqual(send.messages, preview.messages); assert.ok(send.stats.totalTokens <= send.stats.tokenBudget);
  assert.equal(documents, 1); assert.equal(queries, 1); assert.doesNotMatch(JSON.stringify(send.messages), /UNTRUSTED/);
});

test('missing embedding connection reports degraded status without disabling settings', async (t) => {
  const { service } = await setup(t, { resolveTarget() { throw new Error('Unavailable secret endpoint'); } });
  const ctx = context(); const before = JSON.stringify(ctx.retrievalSettings);
  assert.equal(await service.retrieve(ctx), null); assert.equal(service.getStatus().state, 'degraded');
  assert.doesNotMatch(service.getStatus().lastError, /secret endpoint/);
  assert.equal(JSON.stringify(ctx.retrievalSettings), before);
});

test('same passage content with new entry identities rebinds vectors without provider indexing', async (t) => {
  const { service, calls } = await setup(t);
  await service.retrieve(context()); await service.flush();
  const changed = structuredClone(card);
  changed.character_book.entries[1].uid = 9;
  await service.retrieve(context({ card: changed })); await service.flush();
  const retrieval = await service.retrieve(context({ card: changed }));
  assert.equal(retrieval.entries[0].entryUid, 9); assert.equal(calls.documents, 1);
});

test('disabling embeddings stops an existing background job without resolving another provider', async (t) => {
  let started; let release;
  const start = new Promise((resolve) => { started = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const { service } = await setup(t, { transport: { async embedChunks(_settings, chunks, options) {
    started(); await gate; options.signal.throwIfAborted(); return result(chunks);
  } } });
  await service.retrieve(context()); await start;
  await service.retrieve(context({ settings: { world_info: { retrieval: { embeddings: { enabled: false } } } } }));
  release(); await service.flush(); assert.equal(service.getStatus().state, 'idle');
});

test('query deadline bounds noncooperative transport and cancellation still propagates', async (t) => {
  let querySignal;
  const { service } = await setup(t, { queryTimeoutMs: 25, transport: {
    embedQuery(_settings, _query, options) { querySignal = options.signal; return new Promise(() => {}); },
  } });
  await service.retrieve(context()); await service.flush();
  const start = Date.now(); assert.equal(await service.retrieve(context()), null);
  assert.ok(Date.now() - start < 1000); assert.equal(querySignal.aborted, true);
  const controller = new AbortController();
  const pending = service.retrieve(context(), { signal: controller.signal });
  setTimeout(() => controller.abort(), 5);
  await assert.rejects(pending, { name: 'AbortError' });
});