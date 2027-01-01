/** Synthetic provider, production background/cache/RRF. User book is read-only. */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createLoreIndexStore } from '../../server/services/loreIndexStore.js';
import { parseWorldBookDocument } from '../../src/core/worlds/worldInfoSerializer.js';
import { createLoreEmbeddingRetrieval } from '../../server/services/loreEmbeddingRetrieval.js';
import { loreEmbeddingTargetScope } from '../../server/services/loreEmbeddings.js';
import { safeWriteFileAtomic } from '../../server/utils/safeWriteFile.js';

const filePath = path.resolve(import.meta.dirname, '../../data/default-user/worlds/biguss_Deltarune_Mine.json');
const entries = parseWorldBookDocument(JSON.parse(await fs.readFile(filePath, 'utf8'))).entries;
const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-embedding-benchmark-'));
let bytesWritten = 0;
const store = createLoreIndexStore({ directory, writeFile: async (target, text) => {
  bytesWritten += Buffer.byteLength(text); await safeWriteFileAtomic(target, text);
}, appendEmbeddingFile: async (target, text) => {
  bytesWritten += Buffer.byteLength(text); await fs.appendFile(target, text);
} });
const target = { connectionId: 'synthetic', protocol: 'openai', upstreamModelId: 'synthetic',
  endpointUrl: 'http://127.0.0.1:1/v1/chat/completions' };
const scope = loreEmbeddingTargetScope(target);
let batches = 0; let queries = 0; let peakRss = 0;
const unit = () => { const vector = new Float32Array(768); vector[0] = 1; return vector; };
const service = createLoreEmbeddingRetrieval({ store, resolveTarget: () => target,
  router: { async retrieve() { return null; } }, warn() {}, transport: {
    async embedChunks(_settings, chunks) {
      batches += 1;
      return { scope, vectors: chunks.map((chunk) => ({ chunk, vector: unit() })) };
    },
    async embedQuery() { queries += 1; return { scope, vector: unit() }; },
  } });
let sampler;
try {
  const set = store.ensureIndex({ name: 'biguss_Deltarune_Mine', filePath, entries }); await store.flush();
  bytesWritten = 0;
  const context = { chunkSets: [set], entries: [{ name: set.name, entries }], activationContext: {}, queryText: 'Noelle', topK: 12,
    retrievalSettings: { enabled: true, embeddings: { enabled: true, dimensions: 768 },
      embeddingWeight: 1, routerWeight: 1, bm25Weight: 1 } };
  globalThis.gc?.();
  const rss = process.memoryUsage().rss; peakRss = rss;
  sampler = setInterval(() => { peakRss = Math.max(peakRss, process.memoryUsage().rss); }, 5);
  const start = performance.now(); await service.retrieve(context);
  const coldReturnMs = performance.now() - start;
  await service.flush(); const indexingMs = performance.now() - start;
  clearInterval(sampler); peakRss = Math.max(peakRss, process.memoryUsage().rss);
  const warm = performance.now(); const result = await service.retrieve(context); const warmMs = performance.now() - warm;
  const repeat = performance.now(); await service.retrieve(context); const repeatMs = performance.now() - repeat;
  const warmRssDeltaMB = (process.memoryUsage().rss - rss) / 1048576;
  const cold = createLoreIndexStore({ directory }); const diskStart = performance.now();
  const plan = await cold.prepareEmbeddingIndex({ name: set.name, chunks: set.chunks, model: 'synthetic', dimensions: 768, scope });
  const coldVectorReadMs = performance.now() - diskStart;
  const files = await fs.readdir(directory);
  const vectorFile = files.find((name) => name.endsWith('.emb.json'));
  const size = (await fs.stat(path.join(directory, vectorFile))).size;
  let journalSize = 0; try { journalSize = (await fs.stat(path.join(directory, `${vectorFile}.journal`))).size; } catch { /* no journal */ }
  console.log(JSON.stringify({ scope: 'Synthetic in-process 768D vectors; no provider latency/quality. Real atomic snapshot writer and incremental journal.',
    chunks: set.chunks.length, coldReturnMs, indexingMs, warmMs, repeatMs, coldVectorReadMs,
    warmRssDeltaMB, rssWithSecondColdStoreDeltaMB: (process.memoryUsage().rss - rss) / 1048576,
    peakIndexingRssDeltaMB: (peakRss - rss) / 1048576,
    cacheMB: (size + journalSize) / 1048576, writtenMB: bytesWritten / 1048576, batches, queries,
    coldMissingChunks: plan.missingChunks.length, status: service.getStatus(), selectedEntries: result?.entries.length,
    cache: store.getEmbeddingStats() }, null, 2));
} finally {
  clearInterval(sampler);
  service.clear(); await service.flush(); await store.flush(); await fs.rm(directory, { recursive: true, force: true });
}