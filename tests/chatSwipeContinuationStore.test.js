import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { safeWriteFileAtomic } from '../server/utils/safeWriteFile.js';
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
  assert.deepEqual(store.getSaveStats(), { writes: 1, reused: 1, coalesced: 0 });
});

it('reuses verified snapshots after cache eviction and store restart without writing again', async (t) => {
  const { directory, store } = await fixture(t, { maxEntries: 1 });
  const messages = [{ mes: 'Original', extra: { reasoning: 'Thought' } }];
  const reference = await store.save(messages);
  await store.save([{ mes: 'Evicts original' }]);
  assert.equal(await store.save(messages), reference);
  const restarted = createChatSwipeContinuationStore({ directory, maxEntries: 0 });
  assert.equal(await restarted.save(messages), reference);
  assert.deepEqual(restarted.getSaveStats(), { writes: 0, reused: 1, coalesced: 0 });
});

it('repairs missing and damaged snapshots from the outgoing data even with a cached copy', async (t) => {
  const { directory, store } = await fixture(t);
  const messages = [{ mes: 'Original', extra: { unknown: { value: 123 } } }];
  const reference = await store.save(messages);
  const file = path.join(directory, `${reference}.json`);
  await fs.unlink(file);
  assert.equal(await store.save(messages), reference);
  await fs.writeFile(file, 'Corrupted externally');
  assert.equal(await store.save(messages), reference);
  const restarted = createChatSwipeContinuationStore({ directory });
  assert.deepEqual(await restarted.load(reference), messages);
  assert.deepEqual(store.getSaveStats(), { writes: 3, reused: 0, coalesced: 0 });
});

it('coalesces identical pending writes, waits for commit and retries after a shared failure', async (t) => {
  let release;
  let entered;
  let fail = true;
  let calls = 0;
  const enteredWrite = new Promise((resolve) => { entered = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const { store } = await fixture(t, {
    writeFile: async (...args) => {
      calls += 1;
      entered();
      await gate;
      if (fail) throw new Error('Simulated disk failure');
      await safeWriteFileAtomic(...args);
    },
  });
  const messages = [{ mes: 'Same pending snapshot' }];
  let settled = false;
  const first = store.save(messages);
  const second = store.save(structuredClone(messages));
  const outcome = Promise.allSettled([first, second]).then((result) => { settled = true; return result; });
  await enteredWrite;
  assert.equal(calls, 1);
  assert.equal(settled, false, 'No caller may report success before the disk commit');
  release();
  const results = await outcome;
  assert.ok(results.every((result) => result.status === 'rejected' && /disk failure/.test(result.reason.message)));
  assert.deepEqual(store.getCacheStats(), { entries: 0, bytes: 0 });
  fail = false;
  const reference = await store.save(messages);
  assert.equal(calls, 2, 'Failed pending save must be removed so it can be retried');
  assert.deepEqual(await store.load(reference), messages);
  assert.deepEqual(store.getSaveStats(), { writes: 1, reused: 0, coalesced: 1 });
});

it('does not hide read errors or overwrite a non-file destination', async (t) => {
  const { directory, store } = await fixture(t);
  const messages = [{ mes: 'Blocked destination' }];
  const serialized = JSON.stringify({ version: 1, messages });
  const reference = crypto.createHash('sha256').update(serialized).digest('hex');
  await fs.mkdir(path.join(directory, `${reference}.json`));
  await assert.rejects(store.save(messages));
  assert.deepEqual(store.getSaveStats(), { writes: 0, reused: 0, coalesced: 0 });
  assert.deepEqual(store.getCacheStats(), { entries: 0, bytes: 0 });
});

it('saves new snapshots for same-length edits to text, reasoning, attachments and nested references', async (t) => {
  const { store } = await fixture(t);
  const original = [{
    mes: 'Text A',
    extra: { reasoning: 'Thought A', file: { url: '/a.txt' }, unknown: 'A' },
    swipe_info: [{ extra: { nexustavern: { continuation: 'a'.repeat(64) } } }],
  }];
  const originalReference = await store.save(original);
  const edits = [
    (message) => { message.mes = 'Text B'; },
    (message) => { message.extra.reasoning = 'Thought B'; },
    (message) => { message.extra.file.url = '/b.txt'; },
    (message) => { message.extra.unknown = 'B'; },
    (message) => { message.swipe_info[0].extra.nexustavern.continuation = 'b'.repeat(64); },
  ];
  const references = new Set([originalReference]);
  for (const edit of edits) {
    const changed = structuredClone(original);
    edit(changed[0]);
    const reference = await store.save(changed);
    assert.ok(!references.has(reference));
    references.add(reference);
    assert.deepEqual(await store.load(reference), changed);
  }
  assert.deepEqual(await store.load(originalReference), original);
  assert.equal(store.getSaveStats().writes, 6);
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