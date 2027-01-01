/** Explicit live experiment. Without --run, only inspect; never log keys or lore. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { readUserSettings } from '../../server/services/cardStore.js';
import { getWorldBookByName } from '../../server/services/worldStore.js';
import { normalizeWorldScanSettings, estimateLoreTokens } from '../../src/core/worlds/worldInfoModel.js';
import { chunkWorldBook } from '../../src/core/lore/chunker.js';
import { loreIndexStore, resolveLoreEmbeddingIndexFilePath } from '../../server/services/loreIndexStore.js';
import { createLoreEmbeddingsTransport, resolveLoreEmbeddingTarget, loreEmbeddingTargetScope } from '../../server/services/loreEmbeddings.js';
import { hashLoreEmbeddingChunk } from '../../server/services/loreVectorStore.js';
import { packEmbeddingBatches } from '../../src/core/lore/embeddings.js';

const name = process.argv.find((arg) => arg.startsWith('--name='))?.slice(7) || 'biguss_Deltarune_Mine';
const run = process.argv.includes('--run');
const batchTokensArg = process.argv.find((arg) => arg.startsWith('--batch-tokens='));
const batchTokens = batchTokensArg ? Number(batchTokensArg.slice(15)) : null;
if (batchTokensArg && (!Number.isSafeInteger(batchTokens) || batchTokens < 2048)) {
  throw new Error('Batch token limit must be an integer of at least 2048');
}
const retrieval = normalizeWorldScanSettings(readUserSettings()).retrieval;
const settings = retrieval.embeddings;
const target = resolveLoreEmbeddingTarget(settings);
const chunks = chunkWorldBook(getWorldBookByName(name), { targetTokens: retrieval.chunkTargetTokens,
  maxTokens: retrieval.chunkMaxTokens, respectStructuralBreaks: retrieval.facets.respectStructuralBreaks });
const unique = [...new Map(chunks.map((chunk) => [hashLoreEmbeddingChunk(chunk), chunk])).values()];
const summary = { name, model: target.upstreamModelId, protocol: target.protocol, chunks: chunks.length,
  uniqueChunks: unique.length, estimatedTokens: unique.reduce((sum, chunk) => sum
    + estimateLoreTokens(chunk.title ? `${chunk.title}\n${chunk.text}` : chunk.text), 0) };
console.log(JSON.stringify(summary));
if (run) {
  if (!settings.enabled || !chunks.length) throw new Error('Enabled embeddings and nonempty book required');
  const snapshot = resolveLoreEmbeddingIndexFilePath(name);
  const backup = path.resolve(import.meta.dirname, '../../test-results', `single-request-backup-${Date.now()}`);
  await fs.mkdir(backup, { recursive: true });
  for (const file of [snapshot, `${snapshot}.journal`]) {
    try { await fs.copyFile(file, path.join(backup, path.basename(file))); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  // Only the vector index of this exact book is reset. Source and BM25 stay intact.
  if (!batchTokens) for (const file of [snapshot, `${snapshot}.journal`]) await fs.rm(file, { force: true });
  loreIndexStore.invalidate(name);
  console.log(JSON.stringify({ reset: !batchTokens, backup }));
  const config = { name, chunks, model: target.upstreamModelId, dimensions: settings.dimensions,
    scope: loreEmbeddingTargetScope(target) };
  const plan = await loreIndexStore.prepareEmbeddingIndex(config);
  const missing = plan.missingChunks.map((item) => item.chunk);
  const batches = batchTokens ? packEmbeddingBatches(missing, { maxTokensPerBatch: batchTokens,
    maxItemsPerBatch: Number.MAX_SAFE_INTEGER }) : [missing.map((chunk) => ({ chunk }))];
  // This live experiment requires complete inputs to permit per-batch commits.
  if (batchTokens && batches.flat().some((item) => item.segmentCount > 1)) {
    throw new Error('Experiment requires passages within the per-input ceiling');
  }
  console.log(JSON.stringify({ batchTokens, plannedBatches: batches.length,
    batches: batches.map((batch) => ({ inputs: batch.length,
      estimatedTokens: batch.reduce((sum, item) => sum + (item.tokens || 0), 0) })) }));
  let requests = 0;
  let requestsInBatch = 0;
  let completedBatches = 0;
  const responses = [];
  let httpStatus = null;
  let payloadBytes = 0;
  let responseShape = null;
  const transport = createLoreEmbeddingsTransport({ fetchImpl: async (url, options) => {
    if (requestsInBatch) throw new Error('Experiment permits exactly one provider HTTP request per batch; no key retry');
    requestsInBatch += 1;
    requests += 1;
    payloadBytes = Buffer.byteLength(options.body);
    console.log(JSON.stringify({ sending: true, requests, payloadBytes }));
    const response = await fetch(url, options);
    httpStatus = response.status;
    try {
      const json = await response.clone().json();
      responseShape = { keys: Object.keys(json || {}), embeddingsCount: json?.embeddings?.length ?? null,
        dataCount: json?.data?.length ?? null, firstVectorDimensions: json?.embeddings?.[0]?.values?.length ?? null,
        errorCode: typeof json?.error?.code === 'number' ? json.error.code : null };
    } catch { responseShape = { json: false, contentType: response.headers.get('content-type') }; }
    console.log(JSON.stringify({ responseShape }));
    console.log(JSON.stringify({ received: true, httpStatus }));
    responses.push({ batch: completedBatches + 1, httpStatus, payloadBytes, responseShape });
    return response;
  }, diagnose(details) { console.log(JSON.stringify({ diagnostic: details })); } });
  const started = Date.now();
  let outcome;
  try {
    for (const batch of batches) {
      requestsInBatch = 0;
      const result = await transport.embedChunks(settings, batch.map((item) => item.chunk),
        { singleRequest: true, timeoutMs: 180000, signal: AbortSignal.timeout(180000) });
      const committed = await loreIndexStore.commitEmbeddingVectors({ token: plan.token,
        vectors: result.vectors.map(({ chunk, vector }) => ({ chunkHash: hashLoreEmbeddingChunk(chunk), vector })) });
      if (!committed) throw new Error('Index commit rejected');
      completedBatches += 1;
      console.log(JSON.stringify({ completedBatches }));
    }
    const status = await loreIndexStore.inspectEmbeddingIndex(config);
    outcome = { ...summary, success: status.indexedChunks === chunks.length, ...status,
      batchTokens, plannedBatches: batches.length, completedBatches, responses,
      requests, httpStatus, payloadBytes, responseShape, elapsedMs: Date.now() - started, backup };
  } catch (error) {
    const status = await loreIndexStore.inspectEmbeddingIndex(config);
    outcome = { ...summary, success: false, ...status, batchTokens,
      plannedBatches: batches.length, completedBatches, responses, requests, httpStatus, payloadBytes,
      responseShape, elapsedMs: Date.now() - started, error: error.safeDiagnostic
        || (/^(Invalid embedding|Experiment permits|Index commit)/.test(error.message) ? error.message : error.name),
      retryAt: error.retryAt || null, backup };
    process.exitCode = 1;
  } finally { await loreIndexStore.flush(); }
  await fs.writeFile(path.resolve(import.meta.dirname, batchTokens
    ? `../../test-results/batch-${batchTokens}-result.json` : '../../test-results/single-request-result.json'),
    JSON.stringify(outcome, null, 2));
  console.log(JSON.stringify(outcome, null, 2));
}