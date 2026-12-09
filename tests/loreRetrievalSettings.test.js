import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeLoreRetrievalSettings } from '../src/core/lore/retrievalSettings.js';
import { normalizeWorldScanSettings } from '../src/core/worlds/worldInfoModel.js';
import { readFileSync } from 'node:fs';

test('retrieval settings default to enabled with a bounded chunker pair', () => {
  const cfg = normalizeLoreRetrievalSettings();
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.chunkTargetTokens, 300);
  assert.equal(cfg.chunkMaxTokens, 600);
  assert.equal(cfg.topK, 12);
  // 0 = auto: the percent is derived from the context size by the budget ladder.
  assert.equal(cfg.loreBudgetPercent, 0);
  assert.equal(cfg.loreBudgetCapTokens, 0);
  assert.equal(cfg.constantReservePercent, 15);
  assert.equal(cfg.wholeEntryThresholdPercent, 50);
  assert.equal(cfg.legacyConstantUnlimited, false);
  assert.equal(cfg.router.useMainModel, true);
  assert.equal(cfg.embeddings.modelId, 'gemini-embedding-001');
  assert.equal(cfg.embeddings.dimensions, 768);
});

test('retrieval settings repair hostile input instead of trusting it', () => {
  const cfg = normalizeLoreRetrievalSettings({
    enabled: 'yes',
    chunkTargetTokens: 900,
    chunkMaxTokens: 100,
    topK: 0,
    loreBudgetPercent: 900,
    loreBudgetCapTokens: -5,
    constantReservePercent: -20,
    wholeEntryThresholdPercent: 'abc',
    bm25Weight: -1,
    routerWeight: '2.5',
    embeddingWeight: 999,
    router: { enabled: 'true', useMainModel: 'false', connectionId: '  conn-1  ', modelId: null },
    embeddings: { dimensions: 99999, connectionId: 'g1', modelId: '   ' },
  });

  assert.equal(cfg.enabled, true, 'non-boolean garbage falls back to the default (enabled)');
  assert.equal(cfg.chunkTargetTokens, 900);
  assert.equal(cfg.chunkMaxTokens, 900, 'max must never fall below target');
  assert.equal(cfg.topK, 1);
  assert.equal(cfg.loreBudgetPercent, 100);
  assert.equal(cfg.loreBudgetCapTokens, 0);
  assert.equal(cfg.constantReservePercent, 0);
  assert.equal(cfg.wholeEntryThresholdPercent, 50, 'non-numeric falls back to default');
  assert.equal(cfg.bm25Weight, 1, 'negative weight falls back to default');
  assert.equal(cfg.routerWeight, 2.5);
  assert.equal(cfg.embeddingWeight, 10, 'weight is capped');
  assert.deepEqual(cfg.router, {
    enabled: true,
    useMainModel: false,
    connectionId: 'conn-1',
    modelId: '',
  });
  assert.equal(cfg.embeddings.dimensions, 3072);
  assert.equal(cfg.embeddings.connectionId, 'g1');
  assert.equal(cfg.embeddings.modelId, 'gemini-embedding-001', 'blank model keeps the default');
  assert.equal(normalizeLoreRetrievalSettings({ loreBudgetPercent: 0 }).loreBudgetPercent, 0);
  assert.equal(normalizeLoreRetrievalSettings({ loreBudgetPercent: -10 }).loreBudgetPercent, 0);
});

test('world scan settings expose the retrieval block next to the ST keys', () => {
  const cfg = normalizeWorldScanSettings({
    world_info: { scanDepth: 6, retrieval: { topK: 8, router: { enabled: true } } },
  });
  assert.equal(cfg.scanDepth, 6);
  assert.equal(cfg.retrieval.topK, 8);
  assert.equal(cfg.retrieval.router.enabled, true);
  assert.equal(cfg.retrieval.router.useMainModel, true);
  assert.equal(cfg.retrieval.chunkTargetTokens, 300);
});

test('the settings patch route persists a partial retrieval patch without dropping the rest', () => {
  // Guard: a patch must merge into `world_info.retrieval`, not replace the block.
  const source = readFileSync(
    new URL('../server/services/worldMutations.js', import.meta.url),
    'utf8',
  );
  assert.match(source, /retrieval: \{ \.\.\.cur\.retrieval, \.\.\.\(patch\.retrieval \|\| \{\}\) \}/);
  assert.match(source, /settings\.world_info\.retrieval = next\.retrieval;/);
});