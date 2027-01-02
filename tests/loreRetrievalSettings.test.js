import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeLoreRetrievalSettings } from '../src/core/lore/retrievalSettings.js';
import { normalizeWorldScanSettings } from '../src/core/worlds/worldInfoModel.js';
import { readFileSync } from 'node:fs';
import { saveWorldScanSettingsPatch } from '../server/services/worldMutations.js';
import { migrateLoreRetrievalSettings, CURRENT_LORE_SETTINGS_VERSION } from '../server/services/loreSettingsMigration.js';
import { readUserSettings, writeUserSettings } from '../server/services/userSettingsStore.js';
import { FACET_PRESETS } from '../src/core/lore/facets.js';

test('retrieval settings default to enabled with a bounded chunker pair', () => {
  const cfg = normalizeLoreRetrievalSettings();
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.chunkTargetTokens, 300);
  assert.equal(cfg.chunkMaxTokens, 600);
  assert.equal(cfg.topK, 20);
  // 0 = auto: the percent is derived from the context size by the budget ladder.
  assert.equal(cfg.loreBudgetPercent, 0);
  assert.equal(cfg.loreBudgetCapTokens, 0);
  assert.equal(cfg.constantReservePercent, 35);
  assert.equal(cfg.wholeEntryThresholdPercent, 50);
  assert.equal(cfg.legacyConstantUnlimited, false);
  assert.equal(cfg.router.useMainModel, true);
  assert.equal(cfg.embeddings.modelId, 'gemini-embedding-001');
  assert.equal(cfg.embeddings.dimensions, 768);
  assert.equal(cfg.embeddings.requestIntervalMs, 2000);
  assert.equal(cfg.embeddings.rateLimitMode, 'rpm');
  assert.equal(cfg.embeddings.requestsPerMinute, 30);
  assert.equal(cfg.embeddings.maxItemsPerBatch, 100);
  assert.equal(cfg.embeddings.maxTokensPerBatch, 24000);
});

test('embedding request interval is bounded and accepts explicit zero', () => {
  const interval = (value) => normalizeLoreRetrievalSettings({ embeddings: { requestIntervalMs: value } }).embeddings.requestIntervalMs;
  assert.equal(interval(0), 0);
  assert.equal(interval(-1), 0);
  assert.equal(interval(90000), 60000);
  assert.equal(interval('bad'), 2000);
  assert.equal(interval(12500), 12500);
});

test('embedding similarity defaults and bounds preserve explicit zero and fractional values', () => {
  const value = (minScore) => normalizeLoreRetrievalSettings({ embeddings: { minScore } }).embeddings.minScore;
  assert.equal(value(undefined), 0.35);
  for (const invalid of [null, '', 'bad', Infinity, NaN]) assert.equal(value(invalid), 0.35);
  assert.equal(value(0), 0);
  assert.equal(value(-1), 0);
  assert.equal(value(1), 0.95);
  assert.equal(value('0.42'), 0.42);
});

test('RPM settings normalize limits and old interval-only settings use the new default mode', () => {
  const cfg = (embeddings) => normalizeLoreRetrievalSettings({ embeddings }).embeddings;
  assert.equal(cfg({ requestIntervalMs: 6000 }).rateLimitMode, 'rpm');
  assert.equal(cfg({ rateLimitMode: 'invalid' }).rateLimitMode, 'rpm');
  assert.equal(cfg({ rateLimitMode: 'interval' }).rateLimitMode, 'interval');
  assert.equal(cfg({ requestsPerMinute: 0 }).requestsPerMinute, 1);
  assert.equal(cfg({ requestsPerMinute: 9999 }).requestsPerMinute, 600);
  assert.equal(cfg({ requestsPerMinute: 'bad' }).requestsPerMinute, 30);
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

test('embedding batch limits normalize legacy, hostile and numeric settings', () => {
  const cfg = (embeddings) => normalizeLoreRetrievalSettings({ embeddings }).embeddings;
  for (const value of [undefined, 'bad', Infinity]) {
    assert.equal(cfg({ maxItemsPerBatch: value }).maxItemsPerBatch, 100);
    assert.equal(cfg({ maxTokensPerBatch: value }).maxTokensPerBatch, 24000);
  }
  assert.equal(cfg({ maxItemsPerBatch: -1 }).maxItemsPerBatch, 1);
  assert.equal(cfg({ maxTokensPerBatch: 0 }).maxTokensPerBatch, 1);
  assert.equal(cfg({ maxItemsPerBatch: 9999 }).maxItemsPerBatch, 2048);
  assert.equal(cfg({ maxTokensPerBatch: 999999 }).maxTokensPerBatch, 300000);
  assert.equal(cfg({ maxItemsPerBatch: '64.9' }).maxItemsPerBatch, 64);
  assert.equal(cfg({ maxTokensPerBatch: '12000' }).maxTokensPerBatch, 12000);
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
  assert.match(source, /\.\.\.cur\.retrieval,/);
  assert.match(source, /settings\.world_info\.retrieval = \{/);
});

test('facet settings normalize bounds and derive preset labels from actual weights', () => {
  assert.deepEqual(normalizeLoreRetrievalSettings().facets, {
    preset: 'balanced', facts: 0, voice: 0, psychology: 0, detail: 0,
    compressKeepPercent: 50, respectStructuralBreaks: true, twoPass: false, twoPassTopK: 6,
  });
  const cfg = normalizeLoreRetrievalSettings({ facets: {
    preset: 'author', facts: 101, voice: -3, psychology: 'bad', detail: 13.7,
    compressKeepPercent: 0, respectStructuralBreaks: 'false', twoPass: 'true', twoPassTopK: 100,
  } }).facets;
  assert.deepEqual(cfg, { preset: 'custom', facts: 100, voice: 0, psychology: 0, detail: 13,
    compressKeepPercent: 20, respectStructuralBreaks: false, twoPass: true, twoPassTopK: 50 });
  assert.equal(normalizeLoreRetrievalSettings({ facets: FACET_PRESETS.author }).facets.preset, 'author');
});

test('persisted partial patches preserve neighboring router, embedding and facet fields', async () => {
  await saveWorldScanSettingsPatch({ retrieval: {
    router: { connectionId: 'router', modelId: 'model', enabled: true },
    embeddings: { connectionId: 'vectors', modelId: 'embedding', dimensions: 1024, requestIntervalMs: 12000,
      rateLimitMode: 'interval', requestsPerMinute: 45, maxItemsPerBatch: 64, maxTokensPerBatch: 12000 },
    facets: { facts: 80, voice: 10, detail: 10, compressKeepPercent: 70 },
  } });
  const next = await saveWorldScanSettingsPatch({ retrieval: {
    router: { useMainModel: false }, embeddings: { enabled: true }, facets: { psychology: 15 },
  } });
  assert.equal(next.retrieval.router.connectionId, 'router');
  assert.equal(next.retrieval.router.modelId, 'model');
  assert.equal(next.retrieval.router.enabled, true);
  assert.equal(next.retrieval.embeddings.dimensions, 1024);
  assert.equal(next.retrieval.embeddings.requestIntervalMs, 12000);
  assert.equal(next.retrieval.embeddings.rateLimitMode, 'interval');
  assert.equal(next.retrieval.embeddings.requestsPerMinute, 45);
  assert.equal(next.retrieval.embeddings.maxItemsPerBatch, 64);
  assert.equal(next.retrieval.embeddings.maxTokensPerBatch, 12000);
  assert.equal(next.retrieval.embeddings.modelId, 'embedding');
  assert.equal(next.retrieval.facets.facts, 80);
  assert.equal(next.retrieval.facets.compressKeepPercent, 70);
  assert.equal(next.retrieval.facets.preset, 'facts');
});

test('one-time lore settings migration resets legacy tuning to recommended defaults while preserving connections', async () => {
  const before = readUserSettings();
  try {
    await writeUserSettings({
      ...before,
      world_info_budget_cap: 2048,
      world_info: {
        ...(before.world_info || {}),
        globalSelect: ['MyWorld'],
        retrieval: {
          enabled: false,
          loreBudgetPercent: 10,
          loreBudgetCapTokens: 1500,
          constantReservePercent: 5,
          topK: 4,
          facets: { facts: 90, detail: 0, compressKeepPercent: 25 },
          router: { enabled: true, useMainModel: false, connectionId: 'conn-r', modelId: 'fast-model' },
          embeddings: { enabled: true, connectionId: 'conn-e', modelId: 'emb-model', dimensions: 1024, minScore: 0.8 },
        },
      },
    });

    const first = await migrateLoreRetrievalSettings();
    assert.deepEqual(first, { migrated: true, version: CURRENT_LORE_SETTINGS_VERSION });

    const migrated = readUserSettings();
    assert.equal(migrated.world_info_budget_cap, 0);
    assert.deepEqual(migrated.world_info.globalSelect, ['MyWorld']);
    assert.equal(migrated.world_info.retrieval.enabled, true);
    assert.equal(migrated.world_info.retrieval.loreBudgetPercent, 0);
    assert.equal(migrated.world_info.retrieval.loreBudgetCapTokens, 0);
    assert.equal(migrated.world_info.retrieval.constantReservePercent, 35);
    assert.equal(migrated.world_info.retrieval.topK, 20);
    assert.equal(migrated.world_info.retrieval.facets.preset, 'balanced');
    assert.equal(migrated.world_info.retrieval.router.connectionId, 'conn-r');
    assert.equal(migrated.world_info.retrieval.embeddings.connectionId, 'conn-e');
    assert.equal(migrated.world_info.retrieval.embeddings.minScore, 0.35);
    assert.equal(migrated.world_info.retrieval.settingsVersion, CURRENT_LORE_SETTINGS_VERSION);

    // Subsequent user edits and restarts do not overwrite the new user preferences.
    await saveWorldScanSettingsPatch({ retrieval: { loreBudgetPercent: 75, topK: 30 } });
    const second = await migrateLoreRetrievalSettings();
    assert.deepEqual(second, { migrated: false, version: CURRENT_LORE_SETTINGS_VERSION });
    const after = readUserSettings();
    assert.equal(after.world_info.retrieval.loreBudgetPercent, 75);
    assert.equal(after.world_info.retrieval.topK, 30);
  } finally {
    await writeUserSettings(before);
  }
});