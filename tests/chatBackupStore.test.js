import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createChatBackupStore } from '../server/services/chatBackupStore.js';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-chat-backup-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const filePath = path.join(root, 'source.jsonl');
  const directory = path.join(root, 'backups');
  await fs.writeFile(filePath, 'Original chat with reasoning and attachments');
  return { root, filePath, directory };
}

it('awaits asynchronous backup completion, coalesces callers and throttles only successful copies', async (t) => {
  const { filePath, directory } = await fixture(t);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let started;
  const entered = new Promise((resolve) => { started = resolve; });
  let copies = 0;
  const store = createChatBackupStore({ directory, io: {
    ...fs,
    async copyFile(...args) {
      copies += 1;
      started();
      await gate;
      return fs.copyFile(...args);
    },
  } });
  let completed = false;
  const first = store.ensure(filePath, 'Character');
  first.then(() => { completed = true; });
  assert.equal(store.ensure(filePath, 'Character'), first);
  await entered;
  assert.equal(completed, false);
  release();
  const name = await first;
  assert.equal(await fs.readFile(path.join(directory, name), 'utf8'), await fs.readFile(filePath, 'utf8'));
  assert.equal(await store.ensure(filePath, 'Character'), null);
  assert.equal(copies, 1);
  store.clearTimestamp(filePath);
  assert.ok(await store.ensure(filePath, 'Character'));
  store.clearTimestamps();
  assert.ok(await store.ensure(filePath, 'Character'));
});

it('propagates copy errors, removes partial files and permits a retry without throttling', async (t) => {
  const { filePath, directory } = await fixture(t);
  let fail = true;
  const store = createChatBackupStore({ directory, io: {
    ...fs,
    async copyFile(source, destination, flags) {
      if (fail) {
        await fs.writeFile(destination, 'Partial');
        throw Object.assign(new Error('Access denied'), { code: 'EACCES' });
      }
      return fs.copyFile(source, destination, flags);
    },
  } });
  await assert.rejects(store.ensure(filePath, 'Character'), (error) => /Failed to create chat backup/.test(error.message) && error.cause.code === 'EACCES');
  assert.deepEqual(await fs.readdir(directory), []);
  fail = false;
  assert.ok(await store.ensure(filePath, 'Character'));
});

it('rejects missing sources and directory failures rather than treating them as saved', async (t) => {
  const { root, filePath, directory } = await fixture(t);
  const store = createChatBackupStore({ directory });
  await assert.rejects(store.ensure(path.join(root, 'missing.jsonl'), 'Character'), /Chat was not changed/);
  const notDirectory = path.join(root, 'file');
  await fs.writeFile(notDirectory, 'Not a directory');
  await assert.rejects(createChatBackupStore({ directory: notDirectory }).ensure(filePath, 'Character'), /Chat was not changed/);
});

it('keeps unique forced snapshots and rotates only matching backup files', async (t) => {
  const { filePath, directory } = await fixture(t);
  await fs.mkdir(directory);
  await fs.writeFile(path.join(directory, 'preset_other.json'), 'Preserved preset');
  await fs.writeFile(path.join(directory, 'chat_other_original.jsonl'), 'Preserved other chat');
  const store = createChatBackupStore({ directory, now: () => 1800000000000 });
  const names = [];
  for (let index = 0; index < 12; index += 1) {
    await fs.writeFile(filePath, `Snapshot ${index}`);
    names.push(await store.ensure(filePath, 'Character', true));
  }
  assert.equal(new Set(names).size, 12);
  const entries = await fs.readdir(directory);
  assert.equal(entries.filter((name) => name.startsWith('chat_character_')).length, 10);
  assert.equal(await fs.readFile(path.join(directory, names.at(-1)), 'utf8'), 'Snapshot 11');
  assert.ok(entries.includes('preset_other.json'));
  assert.ok(entries.includes('chat_other_original.jsonl'));
});

it('retains a completed copy when optional rotation fails', async (t) => {
  const { filePath, directory } = await fixture(t);
  const store = createChatBackupStore({ directory, io: {
    ...fs,
    async readdir() { throw new Error('Rotation unavailable'); },
  } });
  const name = await store.ensure(filePath, 'Character');
  assert.equal(await fs.readFile(path.join(directory, name), 'utf8'), await fs.readFile(filePath, 'utf8'));
});

it('rejects a silently incomplete safety copy and allows the next attempt', async (t) => {
  const { filePath, directory } = await fixture(t);
  let fail = true;
  const store = createChatBackupStore({ directory, io: {
    ...fs,
    async copyFile(source, destination, flags) {
      if (fail) return fs.writeFile(destination, 'Truncated');
      return fs.copyFile(source, destination, flags);
    },
  } });
  await assert.rejects(store.ensure(filePath, 'Character'), (error) => /verification/.test(error.cause.message));
  assert.deepEqual(await fs.readdir(directory), []);
  fail = false;
  assert.ok(await store.ensure(filePath, 'Character'));
});

it('a forced snapshot is not swallowed by a pending throttled request', async (t) => {
  const { filePath, directory } = await fixture(t);
  const store = createChatBackupStore({ directory });
  await store.ensure(filePath, 'Character');
  const throttled = store.ensure(filePath, 'Character');
  const forced = store.ensure(filePath, 'Character', true);
  assert.notEqual(throttled, forced);
  assert.equal(await throttled, null);
  assert.ok(await forced);
});

it('rotates each chat independently even when their folders sanitize to the same prefix', async (t) => {
  const { root, filePath, directory } = await fixture(t);
  const other = path.join(root, 'other.jsonl');
  await fs.writeFile(other, 'Other original chat');
  const store = createChatBackupStore({ directory });
  const kept = await store.ensure(other, 'Character', true);
  for (let index = 0; index < 12; index++) await store.ensure(filePath, 'Character', true);
  assert.equal(await fs.readFile(path.join(directory, kept), 'utf8'), 'Other original chat');
  assert.equal((await fs.readdir(directory)).length, 11);
});

it('bounds the pending queue and processes backups serially without blocking the event loop', async (t) => {
  const { root, filePath, directory } = await fixture(t);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let copies = 0;
  const store = createChatBackupStore({ directory, io: {
    ...fs,
    async copyFile(...args) {
      copies += 1;
      await gate;
      return fs.copyFile(...args);
    },
  } });
  const operations = [store.ensure(filePath, 'Character')];
  for (let index = 1; index < 32; index += 1) {
    const source = path.join(root, `${index}.jsonl`);
    await fs.writeFile(source, `Chat ${index}`);
    operations.push(store.ensure(source, `Character${index}`));
  }
  await assert.rejects(store.ensure(path.join(root, 'overflow.jsonl'), 'Overflow'), /queue is full/);
  assert.equal(copies, 1);
  release();
  await Promise.all(operations);
  assert.equal(copies, 32);
});