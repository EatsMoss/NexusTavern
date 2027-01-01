import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLoreRetrievalDiagnostics, loreMechanismLabel } from '../src/core/lore/retrievalDiagnostics.js';
import { compileChatPrompt } from '../server/services/promptCompiler.js';

test('real compiler includes detached diagnostics even when message metadata has no entries', () => {
  const compiled = compileChatPrompt({ cardOverride: { name: 'Diagnostic Fixture', description: 'Synthetic character.' },
    presetOverride: { data: { openai_max_context: 4096, openai_max_tokens: 500 }, orderedPrompts: [] } });
  assert.ok(compiled.loreRetrievalDiagnostics);
  assert.equal(compiled.loreRetrievalDiagnostics.totalTokens, compiled.stats.worldInfoTokens);
  assert.deepEqual(compiled.loreRetrievalDiagnostics.activatedEntries, compiled.worldInfoInfo?.entries || []);
});

test('diagnostics retain empty activation with real budget rejection and zero usage', () => {
  const skippedEntries = [{ uid: 1, reason: 'budget', tokens: 12 }];
  const result = buildLoreRetrievalDiagnostics({ activatedEntries: [], totalTokens: 0, budgetTokens: 0,
    constantTokens: 0, skippedEntries, retrievalStats: { gated: 2, facetConflict: 'no-trim' } });
  assert.equal(result.totalTokens, 0);
  assert.equal(result.budgetTokens, 0);
  assert.equal(result.skippedEntries, skippedEntries);
  assert.equal(result.facetConflict, 'no-trim');
  assert.equal(result.mode, 'retrieval');
});

test('missing diagnostics are unknown rather than invented zero counts', () => {
  const result = buildLoreRetrievalDiagnostics();
  assert.equal(result.budgetTokens, null);
  assert.equal(result.totalTokens, null);
  assert.equal(result.constantTokens, null);
  assert.equal(result.mode, 'classic');
});

test('mechanism labels cover real and future mechanisms without fabricating unknown ones', () => {
  for (const [key, label] of Object.entries({ bm25: 'BM25', 'keyword+bm25': 'Keyword+BM25',
    constant: 'Constant', keyword: 'Key', router: 'Router', embedding: 'Embedding', sticky: 'sticky' })) {
    assert.equal(loreMechanismLabel(key), label);
  }
});