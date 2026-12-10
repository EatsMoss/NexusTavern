import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createComfyExecution } from '../server/services/comfyExecution.js';
import { createComfyTransport } from '../server/services/comfyTransport.js';
import { prepareComfyPrompts } from '../src/core/comfyui/generation.js';

const promptId = '00000000-0000-4000-8000-000000000001';
const foreignId = '00000000-0000-4000-8000-000000000002';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const config = {
  enabled: true, useFunctionTool: true, address: 'http://comfy.test',
  imported: { prompt: {
    sampler: { class_type: 'KSampler', inputs: { positive: ['positive', 0], negative: ['negative', 0], seed: 1 } },
    positive: { class_type: 'CLIPTextEncode', inputs: { text: 'Imported positive' } },
    negative: { class_type: 'CLIPTextEncode', inputs: { text: 'Imported negative' } },
    save: { class_type: 'SaveImage', inputs: { images: ['sampler', 0], filename_prefix: 'ComfyUI' } },
  } },
};
const definitions = {
  KSampler: { input: { required: { seed: ['INT', { min: 0 }] } } },
  CLIPTextEncode: { input: { required: { text: ['STRING', { multiline: true }] } } },
  SaveImage: { input: { required: { filename_prefix: ['STRING'] } } },
};
const prompts = prepareComfyPrompts({ positive_prompt: 'Forest' }, { positive: 'detailed', negative: 'Blur' });
const image = { filename: 'generated.png', subfolder: 'nested/folder', type: 'output' };
const history = (images = [image]) => ({ prompt: [0, promptId], outputs: { save: { images } }, status: { completed: true, status_str: 'success' } });
const input = (extra = {}) => ({ config: structuredClone(config), definitions, prompts, avatarOrFolder: 'fixture.png', ...extra });

function mockComfy(overrides = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const route = new URL(url).pathname.slice(1);
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ route, body, options, url });
    if (overrides[route]) return overrides[route](body, options, url);
    if (route === 'prompt') return Response.json({ prompt_id: promptId, node_errors: {} });
    if (route === `history/${promptId}`) return Response.json({ [promptId]: history() });
    if (route === 'queue') return body ? new Response('') : Response.json({ queue_running: [], queue_pending: [[0, promptId]] });
    if (route === 'view') return new Response(png);
    if (route === `api/jobs/${promptId}/cancel`) return Response.json({ cancelled: true });
    throw new Error(`Unexpected route: ${route}`);
  };
  return { fetchImpl, calls };
}

const executor = (mock, options = {}) => createComfyExecution({ ...mock, pollIntervalMs: 1,
  observeProgress: async () => () => {},
  saveAttachments: async (_avatar, attachments) => attachments.map(({ dataUrl: _dataUrl, ...item }) => item), ...options });

test('execution submits a private snapshot once, recovers polling and stores only its own PNG locally', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-comfy-execution-'));
  let polls = 0;
  const statuses = [];
  const mock = mockComfy({ [`history/${promptId}`]: () => {
    polls += 1;
    if (polls === 1) throw new TypeError('Connection lost');
    return Response.json(polls === 2 ? { [foreignId]: history() } : { [promptId]: history() });
  }, queue: () => Response.json({ queue_running: [[0, promptId], [1, foreignId]], queue_pending: [] }) });
  const original = structuredClone(config);
  const saveAttachments = async (avatar, attachments) => {
    assert.equal(avatar, 'fixture.png');
    const saved = [];
    for (const item of attachments) {
      const file = path.join(directory, item.name);
      await fs.writeFile(file, Buffer.from(item.dataUrl.split(',')[1], 'base64'));
      saved.push({ name: item.name, url: `/user/images/fixture/${item.name}`, kind: 'image' });
    }
    return saved;
  };
  try {
    const result = await executor(mock, { saveAttachments }).run(input({ onStatus: (event) => statuses.push(event) }));
    assert.equal(result.promptId, promptId);
    assert.equal(result.attachments[0].width, 1);
    assert.equal(result.attachments[0].height, 1);
    assert.match(result.jobId, /^[a-f0-9-]{36}$/);
    assert.equal(result.snapshot.positive.inputs.text, 'detailed\nForest');
    assert.equal(result.snapshot.negative.inputs.text, 'Blur');
    assert.deepEqual(config, original);
    assert.deepEqual(await fs.readFile(path.join(directory, result.attachments[0].name)), png);
    assert.deepEqual(statuses.map((event) => event.status), ['submitting', 'queued', 'reconnecting', 'running', 'downloading', 'saving', 'completed']);
    assert.equal(mock.calls.filter((call) => call.route === 'prompt').length, 1);
    assert.equal(mock.calls.find((call) => call.route === 'prompt').body.prompt.positive.inputs.text, 'detailed\nForest');
    assert.equal(new URL(mock.calls.find((call) => call.route === 'view').url).searchParams.get('subfolder'), 'nested/folder');
    assert.ok(mock.calls.every((call) => call.options.redirect === 'error'));
    assert.ok(mock.calls.every((call) => !call.route.includes(foreignId)));
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});

test('execution forwards actual node progress and always disposes its observer', async () => {
  const mock = mockComfy();
  const events = [];
  let disposed = false;
  let observer;
  mock.fetchImpl = async (url) => {
    const route = new URL(url).pathname.slice(1);
    if (route === 'prompt') {
      assert.equal(observer.getPromptId(), null);
      return Response.json({ prompt_id: promptId });
    }
    if (route === `history/${promptId}`) {
      assert.equal(observer.getPromptId(), promptId);
      observer.onProgress(25);
      return Response.json({ [promptId]: history() });
    }
    if (route === 'view') return new Response(png);
    throw new Error('Unexpected request');
  };
  await executor(mock, { observeProgress: async (options) => {
    observer = options;
    return () => { disposed = true; };
  } }).run(input({ onStatus: (event) => events.push(event) }));
  assert.equal(events.find((event) => event.progress === 25).promptId, promptId);
  assert.equal(disposed, true);
});

test('abort before submit has no effects; abort while queued targets only the acknowledged job', async () => {
  const controller = new AbortController();
  controller.abort();
  const untouched = mockComfy();
  await assert.rejects(executor(untouched).run(input({ signal: controller.signal })), { name: 'AbortError' });
  assert.equal(untouched.calls.length, 0);
  const running = new AbortController();
  const statuses = [];
  const mock = mockComfy({ [`history/${promptId}`]: () => Response.json({}) });
  await assert.rejects(executor(mock).run(input({ signal: running.signal, onStatus: (event) => {
    statuses.push(event);
    if (event.status === 'queued') running.abort();
  } })), { name: 'AbortError' });
  assert.deepEqual(mock.calls.at(-1).body, {});
  assert.equal(mock.calls.at(-1).route, `api/jobs/${promptId}/cancel`);
  assert.equal(statuses.at(-1).cancellation, 'cancelled');
  assert.ok(mock.calls.every((call) => call.route !== 'interrupt'));
});

test('older servers delete only the own pending job and report that running work was not interrupted', async () => {
  const controller = new AbortController();
  const statuses = [];
  const mock = mockComfy({ [`api/jobs/${promptId}/cancel`]: () => new Response('', { status: 404 }) });
  await assert.rejects(executor(mock).run(input({ signal: controller.signal, onStatus: (event) => {
    statuses.push(event);
    if (event.status === 'queued') controller.abort();
  } })), { name: 'AbortError' });
  assert.deepEqual(mock.calls.at(-1).body, { delete: [promptId] });
  assert.equal(statuses.at(-1).cancellation, 'pending_deleted_running_not_interrupted');
  assert.ok(mock.calls.every((call) => call.route !== 'interrupt'));
});

test('execution deadline cancels own job and polling exhaustion never resubmits', async () => {
  const statuses = [];
  const mock = mockComfy({ [`history/${promptId}`]: () => Response.json({}) });
  await assert.rejects(executor(mock, { timeoutMs: 15, pollIntervalMs: 50 }).run(input({ onStatus: (event) => statuses.push(event) })), { name: 'AbortError' });
  assert.equal(statuses.at(-1).status, 'timed_out');
  const broken = mockComfy({ [`history/${promptId}`]: () => new Response('', { status: 503 }) });
  await assert.rejects(executor(broken, { maxPollFailures: 1 }).run(input()), /HTTP 503/);
  assert.equal(broken.calls.filter((call) => call.route === 'prompt').length, 1);
  assert.equal(broken.calls.filter((call) => call.route.startsWith('history')).length, 2);
});

test('lost submission acknowledgement is not retried and never invokes a global cancellation', async () => {
  const mock = mockComfy({ prompt: () => { throw new TypeError('Acknowledgement lost'); } });
  await assert.rejects(executor(mock).run(input()), /Acknowledgement lost/);
  assert.deepEqual(mock.calls.map((call) => call.route), ['prompt']);
});

test('confirmed checkpoint resumes the same snapshot without submission or current configuration', async () => {
  const checkpoints = [];
  const first = mockComfy();
  const original = await executor(first).run(input({ onCheckpoint: async (value) => checkpoints.push(value) }));
  assert.equal(checkpoints.length, 2);
  assert.equal(checkpoints[0].promptId, null);
  assert.equal(checkpoints[1].promptId, promptId);
  const restarted = mockComfy();
  const resumed = await executor(restarted).run({ resume: checkpoints[1] });
  assert.equal(resumed.jobId, original.jobId);
  assert.equal(resumed.promptId, original.promptId);
  assert.deepEqual(resumed.snapshot, original.snapshot);
  assert.deepEqual(resumed.prompts, original.prompts);
  assert.equal(resumed.attachments[0].name, original.attachments[0].name);
  assert.deepEqual(restarted.calls.map((call) => call.route), [`history/${promptId}`, 'view']);
  for (const resume of [checkpoints[0], { ...checkpoints[1], createdAt: 1, expiresAt: 2 }]) {
    const rejected = mockComfy();
    await assert.rejects(executor(rejected).run({ resume }), /unconfirmed or expired/);
    assert.equal(rejected.calls.length, 0);
  }
});

test('checkpoint failures prevent submission or safely cancel only the confirmed job', async () => {
  for (const failAt of [1, 2]) {
    const mock = mockComfy();
    let count = 0;
    await assert.rejects(executor(mock).run(input({ onCheckpoint: async () => {
      if (++count === failAt) throw new Error('Checkpoint disk failure');
    } })), /Checkpoint disk failure/);
    assert.deepEqual(mock.calls.map((call) => call.route), failAt === 1 ? [] : ['prompt', `api/jobs/${promptId}/cancel`]);
  }
});

test('resume polling failure leaves the acknowledged job available for a later recovery read', async () => {
  let resume;
  await executor(mockComfy()).run(input({ onCheckpoint: async (value) => { resume = value; } }));
  const broken = mockComfy({ [`history/${promptId}`]: () => new Response('', { status: 503 }) });
  const statuses = [];
  await assert.rejects(executor(broken, { maxPollFailures: 1 }).run({ resume, onStatus: (value) => statuses.push(value) }), /HTTP 503/);
  assert.ok(broken.calls.every((call) => call.route === `history/${promptId}`));
  assert.equal(statuses.at(-1).cancellation, 'recovery_pending');
});

test('disabled execution and unavailable workflow nodes are rejected before submission', async () => {
  for (const override of [{ config: { ...config, enabled: false } }, { config: { ...config, useFunctionTool: false } }, { definitions: {} }, { avatarOrFolder: '' }]) {
    const mock = mockComfy();
    await assert.rejects(executor(mock).run(input(override)));
    assert.equal(mock.calls.length, 0);
  }
});

test('mismatched history, node errors, incomplete status and unknown output nodes never save attachments', async () => {
  for (const entry of [
    { ...history(), prompt: [0, foreignId] },
    { ...history(), status: { status_str: 'error', completed: false, messages: [['execution_error', { exception_message: 'secret path' }]] } },
    { ...history(), status: { status_str: 'success', completed: false } },
    { ...history(), outputs: { unknown: { images: [image] } } },
    history([]),
  ]) {
    let saved = false;
    const mock = mockComfy({ [`history/${promptId}`]: () => Response.json({ [promptId]: entry }) });
    await assert.rejects(executor(mock, { saveAttachments: async () => { saved = true; } }).run(input()), (error) => !error.message.includes('secret path'));
    assert.equal(saved, false);
    assert.ok(mock.calls.every((call) => call.route !== 'view'));
  }
});

test('image references reject traversal, input files, non-PNGs and invalid subfolders before downloads', async () => {
  for (const invalid of [
    { ...image, filename: '../secret.png' }, { ...image, filename: 'C:\\secret.png' },
    { ...image, filename: 'result.svg' }, { ...image, type: 'input' },
    { ...image, subfolder: '../private' }, { ...image, subfolder: '/absolute' },
    { ...image, subfolder: 'folder\\private' }, { ...image, subfolder: 'folder//private' },
  ]) {
    const mock = mockComfy({ [`history/${promptId}`]: () => Response.json({ [promptId]: history([invalid]) }) });
    await assert.rejects(executor(mock).run(input()), /invalid image/);
    assert.ok(mock.calls.every((call) => call.route !== 'view'));
  }
});

test('image count and byte limits, corrupt image content and save failures are enforced', async () => {
  for (const options of [{ maxImages: 1 }, { maxImageBytes: 8 }, { maxTotalBytes: 8 }]) {
    const mock = mockComfy({ [`history/${promptId}`]: () => Response.json({ [promptId]: history([image, { ...image, filename: 'second.png' }]) }) });
    await assert.rejects(executor(mock, options).run(input()), /too many|download limit/);
  }
  const invalid = mockComfy({ view: () => new Response('<html>Not an image</html>') });
  await assert.rejects(executor(invalid).run(input()), /PNG/);
  for (const buffer of [png.subarray(0, 8), png.subarray(0, -1), Buffer.concat([png, Buffer.from('trailing')])]) {
    const corrupt = mockComfy({ view: () => new Response(buffer) });
    await assert.rejects(executor(corrupt).run(input()), /PNG/);
  }
  const damaged = Buffer.from(png); damaged[20] ^= 1;
  await assert.rejects(executor(mockComfy({ view: () => new Response(damaged) })).run(input()), /checksum/);
  const failedSave = mockComfy();
  await assert.rejects(executor(failedSave, { saveAttachments: async () => { throw new Error('Disk full'); } }).run(input()), /Disk full/);
});

test('duplicate image references download once and cancellation failure is reported', async () => {
  const mock = mockComfy({ [`history/${promptId}`]: () => Response.json({ [promptId]: history([image, image]) }) });
  assert.equal((await executor(mock).run(input())).attachments.length, 1);
  assert.equal(mock.calls.filter((call) => call.route === 'view').length, 1);
  const statuses = [];
  const failed = mockComfy({ [`history/${promptId}`]: () => Response.json({ [promptId]: history([]) }),
    [`api/jobs/${promptId}/cancel`]: () => new Response('', { status: 500 }) });
  await assert.rejects(executor(failed).run(input({ onStatus: (event) => statuses.push(event) })));
  assert.equal(statuses.at(-1).cancellation, 'unconfirmed');
});

test('mock HTTP ComfyUI server exercises real fetch, prompt/history/view and attachment adapter', async () => {
  const app = express(); app.use(express.json());
  let submitted;
  app.post('/prompt', (req, res) => { submitted = req.body; res.json({ prompt_id: promptId }); });
  app.get(`/history/${promptId}`, (_req, res) => res.json({ [promptId]: history() }));
  app.get('/view', (req, res) => { assert.equal(req.query.filename, image.filename); res.type('png').send(png); });
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const result = await executor({}).run(input({ config: { ...config, address: `http://127.0.0.1:${server.address().port}` } }));
    assert.equal(result.attachments.length, 1);
    assert.equal(submitted.prompt.positive.inputs.text, prompts.positive);
    assert.match(submitted.client_id, /^[a-f0-9-]{36}$/);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('transport enforces HTTP, JSON, redirect and request deadline boundaries', async () => {
  assert.throws(() => createComfyTransport('file:///secret'));
  assert.throws(() => createComfyExecution({ timeoutMs: 0 }));
  const malformed = createComfyTransport('http://comfy.test', { fetchImpl: async () => new Response('{') });
  await assert.rejects(malformed.request('queue'), /valid JSON/);
  const oversized = createComfyTransport('http://comfy.test', { fetchImpl: async () => new Response('large') });
  await assert.rejects(oversized.request('view', { raw: true, maxBytes: 1 }), /download limit/);
  const app = express(); app.get('/queue', (_req, res) => setTimeout(() => res.json({}), 100));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const transport = createComfyTransport(`http://127.0.0.1:${server.address().port}`, { requestTimeoutMs: 10 });
    await assert.rejects(transport.request('queue'), { name: 'TimeoutError' });
  } finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
});