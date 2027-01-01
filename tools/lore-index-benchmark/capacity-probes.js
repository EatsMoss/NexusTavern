/** Explicit live capacity probes. No reset, no retries, shared provider cooldown. */
import fs from 'node:fs/promises';
import { readUserSettings } from '../../server/services/cardStore.js';
import { getWorldBookByName } from '../../server/services/worldStore.js';
import { normalizeWorldScanSettings, estimateLoreTokens } from '../../src/core/worlds/worldInfoModel.js';
import { chunkWorldBook } from '../../src/core/lore/chunker.js';
import { packEmbeddingBatches } from '../../src/core/lore/embeddings.js';
import { loreIndexStore } from '../../server/services/loreIndexStore.js';
import { hashLoreEmbeddingChunk } from '../../server/services/loreVectorStore.js';
import { createLoreEmbeddingsTransport, resolveLoreEmbeddingTarget, resolveLoreEmbeddingUrl,
  loreEmbeddingTargetScope } from '../../server/services/loreEmbeddings.js';

const name = 'biguss_Deltarune_Mine';
const retrieval = normalizeWorldScanSettings(readUserSettings()).retrieval;
const settings = retrieval.embeddings;
const target = resolveLoreEmbeddingTarget(settings);
const results = [];
let current; let calls; let stopped = false;
const synthetic = (count, tokensEach) => Array.from({ length: count }, (_, id) => {
  let text = `River forest tower ${id}. `.repeat(500);
  text = text.slice(0, Math.floor(text.length * tokensEach / estimateLoreTokens(text)));
  while (estimateLoreTokens(text) > tokensEach) text = text.slice(0, -1);
  return { id, title: '', text };
});
const probes = [48, 64, 96, 100, 101, 128].map((count) => ({ kind: 'input-count',
  requested: count, chunks: synthetic(count, 20) }));
for (const tokens of [10000, 15000, 20000, 25000, 40000]) {
  probes.push({ kind: 'token-volume', requested: tokens, chunks: synthetic(32, Math.floor(tokens / 32)) });
}
console.log(JSON.stringify({ name, protocol: target.protocol, endpoint: resolveLoreEmbeddingUrl(target, true),
  plannedSyntheticRequests: probes.length, maxRealRequests: 3, settings: {
    rateLimitMode: settings.rateLimitMode, requestsPerMinute: settings.requestsPerMinute } }));
if (process.argv.includes('--run')) {
  if (!settings.enabled) throw new Error('Embeddings must be enabled');
  const transport = createLoreEmbeddingsTransport({ fetchImpl: async (url, options) => {
    if (calls) throw new Error('Probe forbids retry');
    calls += 1;
    current.payloadBytes = Buffer.byteLength(options.body);
    const started = Date.now();
    const response = await fetch(url, options);
    current.httpStatus = response.status;
    try {
      const json = await response.clone().json();
      current.responseShape = { keys: Object.keys(json || {}), embeddings: json?.embeddings?.length ?? null };
    } catch { current.responseShape = { json: false }; }
    current.httpMs = Date.now() - started;
    return response;
  }, diagnose(details) { console.log(JSON.stringify({ diagnostic: details })); } });
  async function probe({ kind, requested, chunks }, commit) {
    current = { kind, requested, inputs: chunks.length, estimatedTokens: chunks.reduce((sum, chunk) => sum
      + estimateLoreTokens(chunk.title ? `${chunk.title}\n${chunk.text}` : chunk.text), 0) };
    calls = 0;
    const started = Date.now();
    try {
      const result = await transport.embedChunks(settings, chunks,
        { singleRequest: true, timeoutMs: 60000, signal: AbortSignal.timeout(60000) });
      if (commit) await commit(result);
      current.success = true;
      current.vectors = result.vectors.length;
    } catch (error) {
      current.success = false;
      current.error = error.safeDiagnostic || (/^Invalid embedding/.test(error.message) ? error.message : error.name);
      current.retryAt = error.retryAt || null;
    }
    current.requests = calls;
    current.elapsedMs = Date.now() - started;
    results.push(current);
    console.log(JSON.stringify(current));
    stopped ||= Boolean(current.retryAt || [401, 403, 429].includes(current.httpStatus) || !calls);
  }
  for (const input of probes) { if (stopped) break; await probe(input); }
  const maxInputs = Math.max(0, ...results.filter((row) => row.kind === 'input-count' && row.success).map((row) => row.requested));
  const maxTokens = Math.max(0, ...results.filter((row) => row.kind === 'token-volume' && row.success).map((row) => row.estimatedTokens));
  const chunks = chunkWorldBook(getWorldBookByName(name), { targetTokens: retrieval.chunkTargetTokens,
    maxTokens: retrieval.chunkMaxTokens, respectStructuralBreaks: retrieval.facets.respectStructuralBreaks });
  const config = { name, chunks, model: target.upstreamModelId, dimensions: settings.dimensions,
    scope: loreEmbeddingTargetScope(target) };
  const plan = await loreIndexStore.prepareEmbeddingIndex(config);
  const before = plan.chunkVectors.length;
  let plannedRealBatches = null;
  if (!stopped && maxInputs && maxTokens) {
    const batches = packEmbeddingBatches(plan.missingChunks.map((item) => item.chunk), {
      maxItemsPerBatch: maxInputs, maxTokensPerBatch: maxTokens });
    plannedRealBatches = batches.length;
    for (const batch of batches.slice(0, 3)) {
      if (stopped) break;
      await probe({ kind: 'real-book', requested: maxTokens, chunks: batch.map((item) => item.chunk) }, async (result) => {
        if (!await loreIndexStore.commitEmbeddingVectors({ token: plan.token, vectors: result.vectors.map(({ chunk, vector }) => ({
          chunkHash: hashLoreEmbeddingChunk(chunk), vector })) })) throw new Error('Commit rejected');
      });
      if (!current.success) break;
    }
  }
  await loreIndexStore.flush();
  const report = { name, endpoint: resolveLoreEmbeddingUrl(target, true), results, maxInputs, maxTokens,
    plannedRealBatches, before, status: await loreIndexStore.inspectEmbeddingIndex(config), stopped };
  await fs.writeFile(new URL('../../test-results/embedding-capacity-probes.json', import.meta.url), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}