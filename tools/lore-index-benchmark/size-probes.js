/** Five explicit live probes, shared rate limiting, no index reset or key retry. */
import fs from 'node:fs/promises';
import { readUserSettings } from '../../server/services/cardStore.js';
import { getWorldBookByName } from '../../server/services/worldStore.js';
import { normalizeWorldScanSettings } from '../../src/core/worlds/worldInfoModel.js';
import { chunkWorldBook } from '../../src/core/lore/chunker.js';
import { packEmbeddingBatches } from '../../src/core/lore/embeddings.js';
import { loreIndexStore } from '../../server/services/loreIndexStore.js';
import { hashLoreEmbeddingChunk } from '../../server/services/loreVectorStore.js';
import { createLoreEmbeddingsTransport, resolveLoreEmbeddingTarget, loreEmbeddingTargetScope } from '../../server/services/loreEmbeddings.js';

const name = 'biguss_Deltarune_Mine';
const retrieval = normalizeWorldScanSettings(readUserSettings()).retrieval;
const settings = retrieval.embeddings;
const target = resolveLoreEmbeddingTarget(settings);
const chunks = chunkWorldBook(getWorldBookByName(name), { targetTokens: retrieval.chunkTargetTokens,
  maxTokens: retrieval.chunkMaxTokens, respectStructuralBreaks: retrieval.facets.respectStructuralBreaks });
const unique = [...new Map(chunks.map((chunk) => [hashLoreEmbeddingChunk(chunk), chunk])).values()];
const sizes = [50000, 25000, 10000, 5000, 2000];
const probes = sizes.map((limit) => {
  const items = packEmbeddingBatches(unique, { maxTokensPerBatch: limit,
    maxItemsPerBatch: Number.MAX_SAFE_INTEGER })[0];
  if (!items?.length || items.some((item) => item.segmentCount !== 1)) throw new Error('Invalid probe passages');
  return { limit, items };
});
const endpoint = new URL(target.endpointUrl);
const targetSummary = { model: target.upstreamModelId, protocol: target.protocol,
  endpoint: `${endpoint.origin}${endpoint.pathname}` };
console.log(JSON.stringify({ name, target: targetSummary, probes: probes.map(({ limit, items }) => ({
  limit, inputs: items.length, estimatedTokens: items.reduce((sum, item) => sum + item.tokens, 0) })) }));
if (process.argv.includes('--run')) {
  if (!settings.enabled) throw new Error('Embeddings must be enabled');
  const config = { name, chunks, model: target.upstreamModelId, dimensions: settings.dimensions,
    scope: loreEmbeddingTargetScope(target) };
  const plan = await loreIndexStore.prepareEmbeddingIndex(config);
  const results = [];
  let current;
  let calls;
  const transport = createLoreEmbeddingsTransport({ fetchImpl: async (url, options) => {
    if (calls++) throw new Error('Probe forbids additional HTTP requests');
    current.payloadBytes = Buffer.byteLength(options.body);
    const response = await fetch(url, options);
    current.httpStatus = response.status;
    try {
      const json = await response.clone().json();
      current.responseShape = { keys: Object.keys(json || {}), embeddingsCount: json?.embeddings?.length ?? null,
        dataCount: json?.data?.length ?? null, dimensions: json?.embeddings?.[0]?.values?.length ?? null };
    } catch { current.responseShape = { json: false }; }
    return response;
  }, diagnose(details) { console.log(JSON.stringify({ diagnostic: details })); } });
  for (const { limit, items } of probes) {
    current = { limit, estimatedTokens: items.reduce((sum, item) => sum + item.tokens, 0), inputs: items.length };
    calls = 0;
    const started = Date.now();
    try {
      const result = await transport.embedChunks(settings, items.map((item) => item.chunk),
        { singleRequest: true, timeoutMs: 60000, signal: AbortSignal.timeout(60000) });
      current.success = await loreIndexStore.commitEmbeddingVectors({ token: plan.token,
        vectors: result.vectors.map(({ chunk, vector }) => ({ chunkHash: hashLoreEmbeddingChunk(chunk), vector })) });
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
    if (current.retryAt || current.httpStatus === 429 || current.httpStatus === 401 || current.httpStatus === 403) break;
  }
  await loreIndexStore.flush();
  const report = { name, target: targetSummary, results, status: await loreIndexStore.inspectEmbeddingIndex(config) };
  await fs.writeFile(new URL('../../test-results/embedding-size-probes.json', import.meta.url), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}