import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { scanWorldInfoForPrompt } from '../server/services/worldInfoScanner.js';
import { loreIndexStore, resolveLoreIndexFilePath } from '../server/services/loreIndexStore.js';
import { WORLDS_DIR } from '../server/services/worldBindingsStore.js';
import { saveWorldBookFile } from '../server/services/worldStore.js';
import { renameWorldBookFile, deleteWorldBookFile, importWorldBookPayloads, transferEntriesBetweenWorldFiles } from '../server/services/worldMutations.js';

const settings = { world_info: { retrieval: { chunkTargetTokens: 32, chunkMaxTokens: 64, topK: 12 } } };

function entries() {
  return [0, 1, 4, 7].map((position, uid) => ({
    uid, key: [], comment: `Section ${uid}`, position, depth: 2, outletName: 'scene',
    content: [`Noelle visits {{char}} and {{user}} in section ${uid}.`,
      ...Array.from({ length: 25 }, (_, i) => `History ${i}. ${'Unrelated chronicle. '.repeat(20)}`)].join('\n\n'),
  }));
}

function scan(card, extra = {}) {
  return scanWorldInfoForPrompt({ card, settings, messages: ['Ноэль'],
    macroCtx: { charName: 'Hero', userName: 'Reader' }, includeContent: true, ...extra });
}

test('classic scanner exposes real diagnostics without changing its selected lore', () => {
  const card = { name: 'Hero', character_book: { name: 'Classic', entries: [
    { uid: 1, constant: true, content: 'Short constant.' },
  ] } };
  const result = scan(card, { settings: { world_info: { retrieval: { enabled: false } } } });
  assert.equal(result.activatedCount, 1);
  assert.ok(Number.isFinite(result.budgetTokens));
  assert.ok(Number.isFinite(result.constantTokens));
  assert.deepEqual(result.skippedEntries, []);
  assert.equal(result.retrievalStats, undefined);
});

test('embedded retrieval resolves only selected passages into every injection destination', () => {
  const card = { name: 'Hero', character_book: { name: 'Embedded', entries: entries() } };
  const before = JSON.stringify(card);
  const result = scan(card);
  assert.equal(result.activatedCount, 4);
  for (const text of [result.beforeText, result.afterText, result.depthEntries[0].content, result.outlets.scene]) {
    assert.match(text, /Noelle visits Hero and Reader/);
    assert.doesNotMatch(text, /History 24/);
  }
  assert.ok(result.activatedEntries.every((item) => item.mechanism === 'bm25' && !item.wholeEntry && item.score > 0));
  assert.ok(result.totalTokens < 300);
  assert.equal(result.retrievalStats.entries, 4);
  assert.equal(JSON.stringify(card), before);
  assert.deepEqual(scan(card), result, 'warm embedded index keeps the same output');
  card.character_book.entries[0].content = card.character_book.entries[0].content.replace('visits', 'greets');
  assert.match(scan(card).beforeText, /greets/);
});

test('server injects compressed sentences and exposes honest compression and conflict diagnostics', () => {
  const content = 'Noelle lived with {{char}}. Soft shadows filled the quiet room. She worked there. Warm velvet covered the walls.\n### Other\nUnrelated history.';
  const card = { name: 'Hero', character_book: { name: 'Compression', entries: [{ uid: 1, key: [], content }] } };
  const before = JSON.stringify(card);
  const scanWith = (facets) => scan(card, { settings: { world_info: { retrieval: {
    topK: 1, wholeEntryThresholdPercent: 100, facets,
  } } } });
  const compressed = scanWith({ facts: 100, compressKeepPercent: 50 });
  assert.equal(compressed.beforeText, 'Noelle lived with Hero. She worked there.');
  assert.equal(compressed.activatedEntries[0].compressed, true);
  assert.equal(compressed.retrievalStats.compressed, 1);
  const conflict = scanWith({ facts: 80, detail: 80 });
  assert.match(conflict.beforeText, /Soft shadows/);
  assert.equal(conflict.activatedEntries[0].facetConflict, 'no-trim');
  assert.equal(conflict.activatedEntries[0].compressed, false);
  assert.equal(conflict.retrievalStats.facetConflict, 'no-trim');
  assert.ok(compressed.totalTokens < conflict.totalTokens);
  assert.equal(JSON.stringify(card), before);
});

test('server forwards two-pass settings and reports selection diagnostics without mutating the card', () => {
  const card = { name: 'Hero', character_book: { name: 'TwoPass', entries: [
    { uid: 1, key: [], content: 'Noelle lived here.' },
    { uid: 2, key: [], content: '"Noelle, hello!"' },
    { uid: 3, key: [], content: 'Noelle worked there.' },
  ] } };
  const before = JSON.stringify(card);
  const result = scan(card, { settings: { world_info: { retrieval: {
    topK: 2, facets: { voice: 85, twoPass: true, twoPassTopK: 1 },
  } } } });
  assert.equal(result.retrievalStats.twoPass, true);
  assert.equal(result.retrievalStats.dominantFacet, 'voice');
  assert.equal(result.retrievalStats.widePassages, 3);
  assert.equal(result.retrievalStats.narrowPassages, 1);
  assert.equal(result.retrievalStats.keptPassages, 2);
  assert.equal(result.activatedCount, 2);
  assert.equal(JSON.stringify(card), before);
});

test('structural setting reaches file and embedded retrieval and toggling does not reuse stale chunks', async () => {
  const content = '### First\nNoelle lived here.\n### Second\nSusie worked there.';
  const book = { name: 'StructuralScanner', entries: [{ uid: 1, key: [], content }] };
  await saveWorldBookFile(book.name, book);
  const cards = [
    { name: 'Hero', character_book: book },
    { name: 'Hero', extensions: { world: book.name } },
  ];
  for (const card of cards) {
    const scanWith = (respectStructuralBreaks) => scan(card, {
      settings: { world_info: { retrieval: {
        wholeEntryThresholdPercent: 100, topK: 1, facets: { respectStructuralBreaks },
      } } },
    });
    const structured = scanWith(true);
    assert.equal(structured.retrievalStats.passages, 2);
    assert.match(structured.beforeText, /Noelle lived here/);
    assert.doesNotMatch(structured.beforeText, /Susie worked there/);
    assert.equal(structured.activatedEntries[0].wholeEntry, false);
    await loreIndexStore.flush();
    const legacy = scanWith(false);
    assert.equal(legacy.retrievalStats.passages, 1);
    assert.match(legacy.beforeText, /Susie worked there/);
    await loreIndexStore.flush();
    assert.deepEqual(scanWith(true), structured);
    await loreIndexStore.flush();
  }
});

test('file indexes rebuild corrupted cache and mutations invalidate or remove affected indexes', async () => {
  await fs.mkdir(WORLDS_DIR, { recursive: true });
  await saveWorldBookFile('FileBook', { entries: entries() });
  const filePath = path.join(WORLDS_DIR, 'FileBook.json');
  const source = await fs.readFile(filePath, 'utf8');
  const card = { name: 'Hero', extensions: { world: 'FileBook' } };
  const result = scan(card);
  assert.equal(result.activatedCount, 4);
  await loreIndexStore.flush();
  loreIndexStore.clearMemoryCache();
  await fs.writeFile(resolveLoreIndexFilePath('FileBook'), '{broken');
  assert.deepEqual(scan(card), result);
  assert.equal(await fs.readFile(filePath, 'utf8'), source);
  await loreIndexStore.flush();
  const rebuiltCache = await fs.readFile(resolveLoreIndexFilePath('FileBook'), 'utf8');
  assert.doesNotThrow(() => JSON.parse(rebuiltCache));

  const replacement = [{ uid: 1, key: [], content: 'Noelle changed.', position: 1 }];
  await importWorldBookPayloads([{ name: 'FileBook', data: { entries: replacement } }], { overwrite: true });
  assert.equal(loreIndexStore.getStats().entries, 0);
  assert.match(scan(card).afterText, /changed/);
  await saveWorldBookFile('Target', { entries: [] });
  await transferEntriesBetweenWorldFiles({ sourceWorld: 'FileBook', targetWorld: 'Target', entryUids: [1], mode: 'move' });
  assert.equal(scan(card).activatedCount, 0);
  assert.match(scan({ name: 'Hero', extensions: { world: 'Target' } }).afterText, /changed/);
  await renameWorldBookFile('Target', 'Renamed');
  await assert.rejects(fs.stat(resolveLoreIndexFilePath('Target')), { code: 'ENOENT' });
  assert.match(scan({ name: 'Hero', extensions: { world: 'Renamed' } }).afterText, /changed/);
  await deleteWorldBookFile('Renamed');
  await assert.rejects(fs.stat(resolveLoreIndexFilePath('Renamed')), { code: 'ENOENT' });
  await loreIndexStore.flush();
});

test('index failures degrade to classic scanning without changing disabled output', async () => {
  await saveWorldBookFile('Fallback', { entries: [{ uid: 1, key: ['Noelle'], content: 'Noelle fallback.' }] });
  const original = loreIndexStore.ensureIndex;
  loreIndexStore.ensureIndex = () => { throw new Error('Synthetic index failure'); };
  try {
    const card = { name: 'Hero', extensions: { world: 'Fallback' } };
    const options = { messages: ['Noelle'] };
    const classic = scan(card, { ...options, settings: { world_info: { retrieval: { enabled: false } } } });
    assert.deepEqual(scan(card, options), classic);
    assert.equal(classic.activatedCount, 1);
    assert.equal(Object.hasOwn(classic, 'retrievalStats'), false);
  } finally {
    loreIndexStore.ensureIndex = original;
  }
});