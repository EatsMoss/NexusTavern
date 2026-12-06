import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createChatSwipeContinuationStore } from '../server/services/chatSwipeContinuationStore.js';

async function fixture(t, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-swipe-tail-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return { directory, store: createChatSwipeContinuationStore({ directory, ...options }) };
}

it('stores three independent tails and restores them after a restart without a shared prefix', async (t) => {
  const { directory, store } = await fixture(t);
  const tails = [0, 1, 2].map((index) => [{ is_user: false, mes: `Reply ${index}` }]);
  const references = await Promise.all(tails.map((tail) => store.save(tail)));
  const restarted = createChatSwipeContinuationStore({ directory });
  assert.deepEqual(restarted.getCacheStats(), { entries: 0, bytes: 0 });
  for (let index = 0; index < references.length; index += 1) {
    assert.deepEqual(await restarted.load(references[index]), tails[index]);
  }
  assert.equal((await fs.readdir(directory)).length, 3);
});

it('preserves nested swipe references, attachments and unknown message metadata without mutable aliases', async (t) => {
  const { store } = await fixture(t);
  const nestedReference = await store.save([{ mes: 'Nested reply', is_user: false }]);
  const messages = [{
    mes: 'User variant', is_user: true, swipes: ['User variant', 'Other'], swipe_id: 0,
    swipe_info: [{ extra: { continuation: nestedReference } }],
    extra: { file: { url: '/file/test.txt' }, unknown: { value: 123 } },
  }];
  const reference = await store.save(messages);
  messages[0].mes = 'Changed after saving';
  const first = await store.load(reference);
  first[0].extra.unknown.value = 999;
  const second = await store.load(reference);
  assert.equal(second[0].mes, 'User variant');
  assert.equal(second[0].extra.unknown.value, 123);
  assert.equal(second[0].extra.file.url, '/file/test.txt');
  assert.deepEqual(await store.load(second[0].swipe_info[0].extra.continuation),
    [{ mes: 'Nested reply', is_user: false }]);
});

it('deduplicates identical content and creates no files for an empty continuation', async (t) => {
  const { directory, store } = await fixture(t);
  assert.equal(await store.save([]), null);
  assert.deepEqual(await store.load(null), []);
  assert.deepEqual(await fs.readdir(directory), []);
  const reference = await store.save([{ mes: 'Same' }]);
  assert.equal(await store.save([{ mes: 'Same' }]), reference);
  assert.equal((await fs.readdir(directory)).length, 1);
});

it('enforces entry and byte limits and skips caching oversized tails', async (t) => {
  const { store } = await fixture(t, { maxEntries: 2, maxBytes: 150 });
  for (let index = 0; index < 5; index += 1) {
    await store.save([{ mes: `${index}` }]);
    assert.ok(store.getCacheStats().entries <= 2);
    assert.ok(store.getCacheStats().bytes <= 150);
  }
  const reference = await store.save([{ mes: 'x'.repeat(1000) }]);
  const before = store.getCacheStats();
  assert.equal((await store.load(reference))[0].mes.length, 1000);
  assert.deepEqual(store.getCacheStats(), before);
  store.clearCache();
  assert.deepEqual(store.getCacheStats(), { entries: 0, bytes: 0 });
});

it('rejects unsafe references, missing files and corrupted content rather than returning an empty tail', async (t) => {
  const { directory, store } = await fixture(t);
  await assert.rejects(store.load('../outside'), /Invalid swipe continuation reference/);
  await assert.rejects(store.load('a'.repeat(64)), { code: 'ENOENT' });
  const reference = await store.save([{ mes: 'Original' }]);
  store.clearCache();
  await fs.writeFile(path.join(directory, `${reference}.json`), '{"version":1,"messages":[]}');
  await assert.rejects(store.load(reference), /integrity check failed/);
});

it('rejects unsupported versions and invalid messages without overwriting their files', async (t) => {
  const { directory, store } = await fixture(t);
  await assert.rejects(store.save([null]), /message objects/);
  await assert.rejects(store.save({}), /message objects/);
  for (const document of [{ version: 2, messages: [] }, { version: 1, messages: [null] }]) {
    const serialized = JSON.stringify(document);
    const reference = crypto.createHash('sha256').update(serialized).digest('hex');
    const filePath = path.join(directory, `${reference}.json`);
    await fs.writeFile(filePath, serialized);
    await assert.rejects(store.load(reference), /Unsupported|message objects/);
    assert.equal(await fs.readFile(filePath, 'utf8'), serialized);
  }
});