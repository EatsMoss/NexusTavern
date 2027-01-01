import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import { validateApiRequest } from '../server/utils/requestValidation.js';
import { httpErrorHandler } from '../server/utils/httpErrorHandler.js';
import { chatsRouter } from '../server/routes/chats.js';
import { DEFAULT_USER_DIR } from '../server/utils/paths.js';
import { writeParsedJsonlChat, readParsedJsonlChat, invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';
import { BACKUPS_DIR, clearChatBackupTimestamp } from '../server/services/chatAttachmentsAndBackups.js';

function validate(pathname, method = 'POST', body = { file: 'main.jsonl', indices: [0, 2] }) {
  let result;
  validateApiRequest({ path: pathname, method, body, query: {}, headers: {} }, {}, (error) => { result = error; });
  return result;
}

test('request validation admits the batch deletion route and still validates indices', () => {
  for (const pathname of ['/chats/Character/messages/delete-batch', '/CHATS/Character/MESSAGES/DELETE-BATCH/']) {
    assert.equal(validate(pathname), undefined);
  }
  for (const indices of [[-1], [1.5], ['1'], Array(1001).fill(0)]) {
    assert.equal(validate('/chats/Character/messages/delete-batch', 'POST', { file: 'main.jsonl', indices })?.message, 'Invalid indices.');
  }
  for (const index of ['-1', '1.5', 'NaN', '1000001', 'unknown']) {
    assert.equal(validate(`/chats/Character/messages/${index}`, 'DELETE')?.message, 'Invalid message index.');
  }
  assert.equal(validate('/chats/Character/messages/delete-batch', 'DELETE')?.status, 400);
  assert.equal(validate('/chats/Character/messages/delete-batch/extra')?.status, 400);
  for (const index of [0, 1, 1000000]) {
    assert.equal(validate(`/chats/Character/messages/${index}`, 'DELETE'), undefined);
  }
});

test('HTTP deletes selected messages, a single message and the tail with request validation enabled', async (t) => {
  const folder = `nt_delete_http_${crypto.randomUUID()}`;
  const directory = path.join(DEFAULT_USER_DIR, 'chats', folder);
  const filePath = path.join(directory, 'main.jsonl');
  t.after(async () => {
    invalidateChatFileCache(filePath);
    clearChatBackupTimestamp(filePath);
    await fs.rm(directory, { recursive: true, force: true });
    const backupFiles = await fs.readdir(BACKUPS_DIR).catch((error) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const file of backupFiles.filter((name) => name.startsWith(`chat_${folder}_`))) {
      await fs.unlink(path.join(BACKUPS_DIR, file));
    }
  });
  await fs.mkdir(directory, { recursive: true });
  await writeParsedJsonlChat(filePath, { chat_metadata: {} },
    Array.from({ length: 6 }, (_, index) => ({ is_user: index % 2 === 1, mes: `Message ${index}` })));
  const app = express();
  app.use(express.json());
  app.use('/api', validateApiRequest);
  app.use('/api/chats', chatsRouter);
  app.use(httpErrorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/chats/${folder}/messages`;

  const before = await fs.readFile(filePath, 'utf8');
  const invalid = await fetch(`${base}/delete-batch`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ file: 'main.jsonl', indices: [-1] }),
  });
  assert.equal(invalid.status, 400);
  assert.equal(await fs.readFile(filePath, 'utf8'), before);

  const batch = await fetch(`${base}/delete-batch`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ file: 'main.jsonl', indices: [1, 3] }),
  });
  const result = await batch.json();
  assert.equal(batch.status, 200, JSON.stringify(result));
  assert.equal(result.ok, true);
  assert.equal(result.deletedCount, 2);
  assert.equal(result.totalMessages, 4);
  assert.deepEqual(readParsedJsonlChat(filePath).messages.map((message) => message.mes), ['Message 0', 'Message 2', 'Message 4', 'Message 5']);

  const single = await fetch(`${base}/0?file=main.jsonl`, { method: 'DELETE' });
  assert.equal(single.status, 200);
  assert.equal((await single.json()).totalMessages, 3);
  assert.deepEqual(readParsedJsonlChat(filePath).messages.map((message) => message.mes), ['Message 2', 'Message 4', 'Message 5']);

  const tail = await fetch(`${base}/1?file=main.jsonl&truncateTail=true`, { method: 'DELETE' });
  assert.equal(tail.status, 200);
  assert.equal((await tail.json()).totalMessages, 1);
  assert.deepEqual(readParsedJsonlChat(filePath).messages.map((message) => message.mes), ['Message 2']);
});