import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createComfyJobStore } from '../server/services/comfyJobStore.js';
import { createComfyExecution } from '../server/services/comfyExecution.js';
import { recoverComfyJobs, captureComfyJobTarget, inspectComfyJobTarget } from '../server/services/comfyJobRecovery.js';
import { saveComfyChatMessage } from '../server/services/comfyChatMessages.js';
import { saveComfyImageSwipe } from '../server/services/comfyImageSwipes.js';
import { readParsedJsonlChat, writeParsedJsonlChat, toCompactClientMessage, invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';
import { buildSillyTavernAttachmentExtra } from '../server/services/chatAttachmentsAndBackups.js';

const jobId = '00000000-0000-4000-8000-000000000001';
const promptId = '00000000-0000-4000-8000-000000000002';
const clientId = '00000000-0000-4000-8000-000000000003';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const snapshot = { save: { class_type: 'SaveImage', inputs: {} } };

async function fixture() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-comfy-recovery-'));
  const filePath = path.join(directory, 'chat.jsonl');
  const dependencies = { resolve: () => ({ filePath, chatFolder: directory }), read: readParsedJsonlChat,
    write: writeParsedJsonlChat, backup: async () => {} };
  await writeParsedJsonlChat(filePath, { character_name: 'Fixture', chat_metadata: {} }, [{ is_user: true, mes: 'Draw a forest' }]);
  const store = createComfyJobStore(path.join(directory, 'jobs'));
  const target = captureComfyJobTarget({ characterAvatar: 'fixture.png', chatFileName: 'chat.jsonl', requestId: 'request' }, dependencies);
  const record = { version: 1, jobId, promptId, clientId, createdAt: Date.now(), expiresAt: Date.now() + 60000,
    address: 'http://comfy.test', avatarOrFolder: 'fixture.png', snapshot, prompts: { positive: 'Reviewed forest', negative: '' }, target };
  const calls = [];
  const execution = createComfyExecution({ observeProgress: async () => () => {}, pollIntervalMs: 1,
    fetchImpl: async (url, options) => {
      const route = new URL(url).pathname.slice(1);
      calls.push({ route, method: options.method });
      if (route === `history/${promptId}`) return Response.json({ [promptId]: {
        prompt: [0, promptId], outputs: { save: { images: [{ filename: 'forest.png', subfolder: '', type: 'output' }] } },
        status: { completed: true, status_str: 'success' } } });
      if (route === 'view') return new Response(png);
      throw new Error(`Unexpected recovery request: ${route}`);
    }, saveAttachments: async (_avatar, attachments) => attachments.map(({ dataUrl: _dataUrl, ...item }) => ({ ...item, kind: 'image', url: `/user/images/${item.name}` })) });
  const saveMessage = (input) => saveComfyChatMessage(input, { ...dependencies,
    append: async (_avatar, _chat, payload) => {
      const parsed = readParsedJsonlChat(filePath);
      const message = { ...payload, extra: { ...buildSillyTavernAttachmentExtra(payload.attachments), ...payload.extra } };
      await writeParsedJsonlChat(filePath, parsed.header, [...parsed.messages, message]);
      return { message: toCompactClientMessage(message, parsed.messages.length) };
    } });
  const reports = [];
  const options = { store, execution, saveMessage, inspect: (value) => inspectComfyJobTarget(value, dependencies),
    onReport: (status) => reports.push(status), retryIntervalMs: 1 };
  return { directory, filePath, dependencies, store, record, calls, reports, options,
    cleanup: async () => { invalidateChatFileCache(filePath); await fs.rm(directory, { recursive: true, force: true }); } };
}

test('restart recovers only the acknowledged image in its original JSONL and removes the checkpoint', async () => {
  const f = await fixture();
  try {
    await f.store.write(f.record);
    await recoverComfyJobs({ ...f.options, store: createComfyJobStore(path.join(f.directory, 'jobs')) });
    const parsed = readParsedJsonlChat(f.filePath);
    assert.equal(parsed.messages.length, 2);
    assert.equal(parsed.messages[1].mes, '');
    assert.equal(parsed.messages[1].extra.nexustavern.plugin.jobId, jobId);
    assert.equal(parsed.messages[1].extra.nexustavern.plugin.prompts.positive, 'Reviewed forest');
    assert.deepEqual(f.calls.map((call) => call.route), [`history/${promptId}`, 'view']);
    assert.ok(f.calls.every((call) => call.method === 'GET'));
    assert.deepEqual(await f.store.list(), []);
    await f.store.write(f.record);
    await recoverComfyJobs(f.options);
    assert.equal(readParsedJsonlChat(f.filePath).messages.length, 2);
    assert.equal(f.calls.length, 2);
    assert.ok(f.reports.includes('already_saved'));
  } finally { await f.cleanup(); }
});

test('downloaded checkpoint retries JSONL persistence without downloading or running ComfyUI again', async () => {
  const f = await fixture();
  try {
    await f.store.write(f.record);
    let attempts = 0;
    await recoverComfyJobs({ ...f.options, saveMessage: async (input) => {
      if (++attempts === 1) throw new Error('Disk temporarily busy');
      return f.options.saveMessage(input);
    } });
    assert.equal(attempts, 2);
    assert.equal(f.calls.length, 2);
    assert.equal(readParsedJsonlChat(f.filePath).messages.length, 2);
    assert.deepEqual(await f.store.list(), []);
  } finally { await f.cleanup(); }
});

test('unconfirmed and expired jobs never make network requests; changed and deleted chats are not overwritten', async () => {
  for (const kind of ['unconfirmed', 'expired', 'changed', 'deleted', 'recreated']) {
    const f = await fixture();
    try {
      let record = f.record;
      if (kind === 'unconfirmed') record = { ...record, promptId: null };
      if (kind === 'expired') record = { ...record, createdAt: 1, expiresAt: 2 };
      if (kind === 'changed' || kind === 'recreated') {
        await writeParsedJsonlChat(f.filePath, { chat_metadata: { replacement: true } }, [{ is_user: true, mes: 'Different chat' }]);
      }
      if (kind === 'deleted') { await fs.rm(f.filePath); invalidateChatFileCache(f.filePath); }
      await f.store.write(record);
      await recoverComfyJobs(f.options);
      assert.equal(f.calls.length, 0, kind);
      if (kind !== 'deleted') assert.equal(readParsedJsonlChat(f.filePath).messages.length, 1, kind);
      assert.equal((await f.store.list()).length, ['unconfirmed', 'expired'].includes(kind) ? 0 : 1);
    } finally { await f.cleanup(); }
  }
});

test('recovery restores an image variant idempotently without changing text or trailing messages', async () => {
  const f = await fixture();
  try {
    const plugin = { id: 'comfyui', messageId: 'image', variantId: 'original', jobId: 'old-job',
      prompts: { positive: 'Forest', negative: '' }, variants: [{ variantId: 'original', attachments: [] }], activeVariant: 0 };
    await writeParsedJsonlChat(f.filePath, { chat_metadata: {} }, [{ is_user: true, mes: 'Draw' },
      { mes: 'Keep text', extra: { reasoning: 'Keep reasoning', nexustavern: { plugin } } }, { is_user: true, mes: 'Next' }]);
    const target = captureComfyJobTarget({ characterAvatar: 'fixture.png', chatFileName: 'chat.jsonl', requestId: 'swipe',
      imageSwipe: { messageId: 'image', plugin } }, f.dependencies);
    await f.store.write({ ...f.record, target });
    await recoverComfyJobs({ ...f.options, readSwipe: () => ({ filePath: f.filePath, messageId: 'image' }),
      acquireSwipe: () => () => {}, saveSwipe: (input) => saveComfyImageSwipe(input, f.dependencies) });
    const parsed = readParsedJsonlChat(f.filePath);
    assert.equal(parsed.messages[1].mes, 'Keep text');
    assert.equal(parsed.messages[1].extra.reasoning, 'Keep reasoning');
    assert.equal(parsed.messages[2].mes, 'Next');
    assert.equal(parsed.messages[1].extra.nexustavern.plugin.variants.length, 2);
    const result = parsed.messages[1].extra.nexustavern.plugin.variants[1];
    await saveComfyImageSwipe({ characterAvatar: 'fixture.png', chatFileName: 'chat.jsonl', context: target.imageSwipe,
      requestId: 'swipe', result }, f.dependencies);
    assert.equal(readParsedJsonlChat(f.filePath).messages[1].extra.nexustavern.plugin.variants.length, 2);
  } finally { await f.cleanup(); }
});

test('a corrupt checkpoint does not prevent valid jobs from recovering', async () => {
  const f = await fixture();
  try {
    await f.store.write(f.record);
    await fs.writeFile(path.join(f.directory, 'jobs', `${clientId}.json`), '{');
    await recoverComfyJobs(f.options);
    assert.ok(f.reports.includes('invalid_checkpoint'));
    assert.ok(f.reports.includes('completed'));
    assert.equal(readParsedJsonlChat(f.filePath).messages.length, 2);
  } finally { await f.cleanup(); }
});

test('temporary recovery transport failure retries only reads and never cancels or submits GPU work', async () => {
  const f = await fixture();
  try {
    await f.store.write(f.record);
    let attempts = 0;
    await recoverComfyJobs({ ...f.options, execution: { run: async (input) => {
      if (++attempts === 1) throw new Error('ComfyUI temporarily offline');
      return f.options.execution.run(input);
    } } });
    assert.equal(attempts, 2);
    assert.equal(f.calls.length, 2);
    assert.ok(f.reports.includes('waiting_to_retry'));
  } finally { await f.cleanup(); }
});

test('recovered continue preserves existing text and reasoning rather than replacing them with empty output', async () => {
  const parsed = { header: {}, messages: [{ mes: 'Existing text', extra: { reasoning: 'Existing reasoning' } }] };
  let received;
  await saveComfyChatMessage({ characterAvatar: 'fixture.png', chatFileName: 'chat.jsonl', requestId: 'request',
    reply: { index: 0, preserveText: true, reasoning: 'Partial new reasoning' },
    result: { jobId, promptId, attachments: [{ kind: 'image', url: '/user/images/forest.png' }] } }, {
    resolve: () => ({ filePath: 'fixture' }), read: () => parsed,
    patch: async (_avatar, _file, _index, payload) => { received = payload; return {}; },
  });
  assert.equal(received.mes, 'Existing text');
  assert.equal(received.reasoning, 'Existing reasoning');
});

test('a downloaded result can be persisted after its GPU deadline without contacting ComfyUI', async () => {
  const f = await fixture();
  try {
    await f.store.write({ ...f.record, createdAt: 1, expiresAt: 2, result: { jobId, promptId, snapshot,
      prompts: f.record.prompts, attachments: [{ kind: 'image', url: '/user/images/saved.png' }] } });
    await recoverComfyJobs(f.options);
    assert.equal(f.calls.length, 0);
    assert.equal(readParsedJsonlChat(f.filePath).messages.length, 2);
    assert.deepEqual(await f.store.list(), []);
  } finally { await f.cleanup(); }
});