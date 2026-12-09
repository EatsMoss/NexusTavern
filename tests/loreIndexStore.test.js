import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  LORE_INDEX_VERSION,
  MAX_LORE_INDEX_CACHE_ENTRIES,
  createLoreIndexStore,
  resolveLoreIndexFilePath,
} from '../server/services/loreIndexStore.js';
import { searchBm25 } from '../src/core/lore/bm25.js';
import { tokenizeLoreText } from '../src/core/lore/tokenizer.js';

function worldDocument(entries) {
  const dict = {};
  entries.forEach((entry, index) => {
    dict[String(index)] = {
      uid: index,
      comment: entry.comment ?? `Entry ${index}`,
      key: entry.key ?? ['noelle'],
      content: entry.content,
      constant: Boolean(entry.constant),
      disable: Boolean(entry.disable),
    };
  });
  return { entries: dict };
}

async function writeWorld(filePath, document) {
  await fs.writeFile(filePath, JSON.stringify(document, null, 2), 'utf8');
}

async function makeTempDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-lore-index-'));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

test('builds an index, persists it and serves memory + disk hits', async (t) => {
  const dir = await makeTempDir(t);
  const directory = path.join(dir, 'lore-index');
  const filePath = path.join(dir, 'Deltarune.json');
  await writeWorld(filePath, worldDocument([
    { comment: 'Noelle', content: 'Noelle is kind and quiet.', constant: true },
    { comment: 'Susie', content: 'Susie eats chalk.', key: ['susie'] },
  ]));

  const store = createLoreIndexStore({ directory });
  const first = store.ensureIndex({ name: 'Deltarune', filePath });

  assert.equal(first.chunks.length, 2);
  assert.equal(first.chunker.targetTokens, 300);
  assert.equal(store.getStats().builds, 1);
  await store.flush();

  const cachePath = resolveLoreIndexFilePath('Deltarune', directory);
  const document = JSON.parse(await fs.readFile(cachePath, 'utf8'));
  assert.equal(LORE_INDEX_VERSION, 2);
  assert.equal(document.version, LORE_INDEX_VERSION);
  assert.equal(document.sourceName, 'Deltarune');
  assert.equal(document.chunks.length, 2);
  assert.equal(document.bm25.docCount, 2);
  assert.ok(document.bm25.df.noelle >= 1);
  assert.equal('postings' in document.bm25, false);
  assert.equal(store.getStats().writes, 1);

  const memoryHit = store.ensureIndex({ name: 'Deltarune', filePath });
  assert.equal(memoryHit, first);
  assert.equal(store.getStats().hits, 1);

  // A fresh store must reuse the persisted document instead of rebuilding.
  const coldStore = createLoreIndexStore({ directory });
  const fromDisk = coldStore.ensureIndex({ name: 'Deltarune', filePath });
  assert.equal(coldStore.getStats().diskHits, 1);
  assert.equal(coldStore.getStats().builds, 0);
  assert.deepEqual(fromDisk.chunks, first.chunks);
  assert.deepEqual(
    searchBm25(fromDisk.bm25, tokenizeLoreText('Noelle')),
    searchBm25(first.bm25, tokenizeLoreText('Noelle')),
  );
});

test('invalidates the cache when the lorebook size, mtime or chunker change', async (t) => {
  const dir = await makeTempDir(t);
  const directory = path.join(dir, 'lore-index');
  const filePath = path.join(dir, 'Book.json');
  await writeWorld(filePath, worldDocument([{ content: 'Noelle is quiet.' }]));

  const store = createLoreIndexStore({ directory });
  store.ensureIndex({ name: 'Book', filePath });
  await store.flush();

  await writeWorld(filePath, worldDocument([
    { content: 'Noelle is quiet.' },
    { content: 'Susie eats chalk.', key: ['susie'] },
  ]));
  const grown = store.ensureIndex({ name: 'Book', filePath });
  assert.equal(grown.chunks.length, 2);
  assert.equal(store.getStats().builds, 2);

  const rechunked = store.ensureIndex({
    name: 'Book',
    filePath,
    chunker: { targetTokens: 64, maxTokens: 128 },
  });
  assert.deepEqual(rechunked.chunker, { targetTokens: 64, maxTokens: 128 });
  assert.equal(store.getStats().builds, 3);
  await store.flush();
});

test('explicit entries skip the file read and forced rebuild bypasses memory', async (t) => {
  const dir = await makeTempDir(t);
  const directory = path.join(dir, 'lore-index');
  const filePath = path.join(dir, 'Injected.json');
  await writeWorld(filePath, worldDocument([{ content: 'Noelle is quiet.' }]));

  const store = createLoreIndexStore({ directory });
  const injected = store.ensureIndex({
    name: 'Injected',
    filePath,
    entries: [{ uid: 5, comment: 'Noelle', content: 'Injected passage.', disable: false }],
  });
  assert.equal(injected.chunks.length, 1);
  assert.equal(injected.chunks[0].entryUid, 5);
  assert.equal(injected.chunks[0].title, 'Noelle');

  const forced = store.ensureIndex({ name: 'Injected', filePath, force: true });
  assert.equal(forced.chunks[0].text, 'Noelle is quiet.');
  assert.equal(store.getStats().builds, 2);
  await store.flush();
});

test('disabled entries are excluded and missing lorebooks raise a clear error', async (t) => {
  const dir = await makeTempDir(t);
  const directory = path.join(dir, 'lore-index');
  const filePath = path.join(dir, 'Filtered.json');
  await writeWorld(filePath, worldDocument([
    { content: 'Visible passage.', key: ['noelle'] },
    { content: 'Hidden passage.', disable: true },
  ]));

  const store = createLoreIndexStore({ directory });
  const index = store.ensureIndex({ name: 'Filtered', filePath });
  assert.equal(index.chunks.length, 1);
  assert.equal(index.chunks[0].text, 'Visible passage.');

  assert.throws(
    () => store.ensureIndex({ name: 'Filtered', filePath: path.join(dir, 'missing.json') }),
    /Lorebook not found/,
  );
  assert.throws(() => store.ensureIndex({ name: '', filePath }), /name is required/);
  assert.throws(() => store.ensureIndex({ name: 'Filtered', filePath: '' }), /file path is required/);
  await store.flush();
});

test('cache stays bounded, supports invalidation and index removal', async (t) => {
  const dir = await makeTempDir(t);
  const directory = path.join(dir, 'lore-index');

  const store = createLoreIndexStore({ directory });
  for (let i = 0; i <= MAX_LORE_INDEX_CACHE_ENTRIES; i += 1) {
    const filePath = path.join(dir, `Book${i}.json`);
    await writeWorld(filePath, worldDocument([{ content: `Noelle passage ${i}.` }]));
    store.ensureIndex({ name: `Book${i}`, filePath });
  }
  assert.equal(store.getStats().entries, MAX_LORE_INDEX_CACHE_ENTRIES);

  const firstBook = path.join(dir, 'Book0.json');
  const beforeReuse = store.getStats().entries;
  store.ensureIndex({ name: 'Book0', filePath: firstBook });
  assert.equal(store.getStats().entries, beforeReuse);

  store.invalidate('Book0');
  assert.equal(store.getStats().entries, beforeReuse - 1);
  store.invalidate('Unknown book');
  assert.equal(store.getStats().entries, beforeReuse - 1);

  await store.flush();
  const removedPath = resolveLoreIndexFilePath('Book1', directory);
  assert.equal((await fs.stat(removedPath)).isFile(), true);
  await store.removeIndex('Book1');
  await assert.rejects(fs.stat(removedPath));

  store.clearMemoryCache();
  assert.equal(store.getStats().entries, 0);
});

test('index file names are sanitized, unique per name and require a name', () => {
  const directory = path.join(os.tmpdir(), 'nt-lore-index-names');
  const first = resolveLoreIndexFilePath('a/b:c*d', directory);
  const second = resolveLoreIndexFilePath('a?b<c>d', directory);
  assert.equal(path.dirname(first), directory);
  assert.equal(path.basename(first).includes(':'), false);
  assert.notEqual(first, second);
  assert.equal(
    resolveLoreIndexFilePath('Deltarune', directory),
    resolveLoreIndexFilePath('Deltarune', directory),
  );
  assert.throws(() => resolveLoreIndexFilePath('', directory), /name is required/);
  assert.throws(() => createLoreIndexStore({ maxEntries: 0 }), /Invalid lore index cache size/);
});

test('rebuilds persisted v1 index documents automatically when LORE_INDEX_VERSION advances', async (t) => {
  const dir = await makeTempDir(t);
  const directory = path.join(dir, 'lore-index');
  const filePath = path.join(dir, 'LegacyV1.json');
  await writeWorld(filePath, worldDocument([{ content: 'Hometowns and Hometownian lore.' }]));

  const firstStore = createLoreIndexStore({ directory });
  firstStore.ensureIndex({ name: 'LegacyV1', filePath });
  await firstStore.flush();

  const cachePath = resolveLoreIndexFilePath('LegacyV1', directory);
  const staleDoc = JSON.parse(await fs.readFile(cachePath, 'utf8'));
  staleDoc.version = 1;
  await fs.writeFile(cachePath, JSON.stringify(staleDoc), 'utf8');

  const upgradedStore = createLoreIndexStore({ directory });
  const rebuilt = upgradedStore.ensureIndex({ name: 'LegacyV1', filePath });
  assert.equal(upgradedStore.getStats().diskHits, 0);
  assert.equal(upgradedStore.getStats().builds, 1);
  assert.equal(searchBm25(rebuilt.bm25, tokenizeLoreText('Hometown')).length, 1);
  await upgradedStore.flush();

  const refreshedDoc = JSON.parse(await fs.readFile(cachePath, 'utf8'));
  assert.equal(refreshedDoc.version, 2);
});
