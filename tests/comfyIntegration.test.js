import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import { encodePngChunks, createTextChunk } from '../server/services/pngCodec.js';
import { importComfyPng } from '../server/services/comfyPngImport.js';
import { connectComfy } from '../server/services/comfyClient.js';
import { createComfyStore } from '../server/services/comfyStore.js';
import { createComfyRouter } from '../server/routes/comfyui.js';
import { normalizeComfyAddress, inspectComfyDependencies } from '../src/core/comfyui/workflow.js';

const prompt = { '230:228': { class_type: 'KSampler', inputs: { seed: 1296, positive: ['262', 0] } }, 262: { class_type: 'CLIPTextEncode', inputs: { text: 'A quiet forest' } } };
function png(chunks = []) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 6;
  return encodePngChunks([{ type: 'IHDR', data: header }, ...chunks, { type: 'IDAT', data: zlib.deflateSync(Buffer.from([0, 0, 0, 0, 255])) }, { type: 'IEND', data: Buffer.alloc(0) }]);
}
const fixture = () => png([createTextChunk('prompt', JSON.stringify(prompt)), createTextChunk('workflow', JSON.stringify({ version: 0.4, nodes: [{ id: 230, type: 'subgraph' }], definitions: { subgraphs: [] } }))]);

test('PNG import preserves executable subgraph IDs and separate editor metadata', () => {
  const imported = importComfyPng(fixture(), 'example.png');
  assert.deepEqual(imported.prompt, prompt);
  assert.equal(imported.workflow.nodes[0].type, 'subgraph');
  assert.equal(imported.filename, 'example.png');
});

test('PNG importer handles compressed text and international text without decoding pixels', () => {
  const payload = Buffer.from(JSON.stringify(prompt));
  for (const chunk of [
    { type: 'zTXt', data: Buffer.concat([Buffer.from('prompt\0\0'), zlib.deflateSync(payload)]) },
    { type: 'iTXt', data: Buffer.concat([Buffer.from('prompt\0\x01\0\0\0'), zlib.deflateSync(payload)]) },
    { type: 'iTXt', data: Buffer.concat([Buffer.from('prompt\0\0\0\0\0'), payload]) },
  ]) assert.deepEqual(importComfyPng(png([chunk])).prompt, prompt);
});

test('PNG import rejects missing, malformed, duplicate, corrupt, oversized and broken-link metadata', () => {
  assert.throws(() => importComfyPng(png()), /no ComfyUI/);
  assert.throws(() => importComfyPng(Buffer.from('not png')), /signature/);
  assert.throws(() => importComfyPng(fixture().subarray(0, 70)), /Truncated|missing/);
  const corrupt = fixture(); corrupt[20] ^= 1;
  assert.throws(() => importComfyPng(corrupt), /checksum/);
  assert.throws(() => importComfyPng(png([createTextChunk('prompt', '{')])), /Invalid JSON/);
  assert.throws(() => importComfyPng(png([createTextChunk('prompt', '{}')])), /Invalid executable/);
  assert.throws(() => importComfyPng(png([createTextChunk('prompt', JSON.stringify(prompt)), createTextChunk('prompt', JSON.stringify(prompt))])), /Duplicate/);
  const broken = structuredClone(prompt); broken['230:228'].inputs.positive = ['missing', 0];
  assert.throws(() => importComfyPng(png([createTextChunk('prompt', JSON.stringify(broken))])), /broken/);
  assert.throws(() => importComfyPng(Buffer.alloc(20 * 1024 * 1024 + 1)), /20 MB/);
  const bomb = { type: 'zTXt', data: Buffer.concat([Buffer.from('prompt\0\0'), zlib.deflateSync(Buffer.alloc(8 * 1024 * 1024 + 1))]) };
  assert.throws(() => importComfyPng(png([bomb])), /oversized/);
  assert.equal(importComfyPng(png([createTextChunk('workflow', '{"nodes":[]}')])).prompt, null);
});

test('connection addresses reject unsafe schemes and embedded credentials', () => {
  assert.equal(normalizeComfyAddress(' http://127.0.0.1:8000/ '), 'http://127.0.0.1:8000');
  for (const value of ['file:///c:/test', 'http://user:password@localhost', 'http://localhost/?token=x', 'invalid']) assert.throws(() => normalizeComfyAddress(value));
});

test('dependency inspection supports classic and new COMBO schemas and missing nodes', () => {
  const graph = { prompt: { 1: { class_type: 'Loader', inputs: { model: 'missing' } }, 2: { class_type: 'Custom', inputs: {} } } };
  for (const definition of [[['available']], ['COMBO', { options: ['available'] }]]) {
    const issues = inspectComfyDependencies(graph, { Loader: { input: { required: { model: definition } } } });
    assert.equal(issues.length, 2);
    assert.equal(issues[0].kind, 'option');
    assert.equal(issues[1].kind, 'node');
  }
  assert.equal(inspectComfyDependencies({ workflow: { nodes: [] } }, {}).length, 1);
});

test('Comfy client reads only service endpoints and handles unavailable or invalid servers', async () => {
  const routes = [];
  const mock = async (url) => {
    routes.push(url);
    return Response.json(url.endsWith('system_stats') ? { system: { comfyui_version: 'test' } } : { KSampler: { input: {} }, CLIPTextEncode: { input: {} } });
  };
  const connection = await connectComfy('http://localhost:8000', { prompt }, mock);
  assert.equal(connection.version, 'test');
  assert.equal(connection.issues.length, 0);
  assert.deepEqual(routes.sort(), ['http://localhost:8000/object_info', 'http://localhost:8000/system_stats']);
  await assert.rejects(connectComfy('http://localhost', null, async () => new Response('', { status: 503 })), /HTTP 503/);
  await assert.rejects(connectComfy('http://localhost', null, async () => new Response('not json')), /valid JSON/);
  await assert.rejects(connectComfy('http://localhost', null, async () => Response.json({})), /valid ComfyUI/);
});

test('routes persist connection and PNG independently in an isolated store and leave failed imports unchanged', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-comfy-test-'));
  const store = createComfyStore(directory);
  const app = express(); app.use(express.json({ limit: '30mb' }));
  app.use('/api/comfyui', createComfyRouter({ store, connect: async (address) => ({ address: normalizeComfyAddress(address), version: 'mock', issues: [] }) }));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const base = `http://127.0.0.1:${server.address().port}/api/comfyui`;
  const send = async (route, body, method = 'POST') => fetch(base + route, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.equal((await (await fetch(base)).json()).config.imported, null);
    assert.equal((await send('/connect', { address: 'http://localhost:8000' })).status, 200);
    assert.equal((await send('/import', { filename: 'original.png', pngBase64: fixture().toString('base64') })).status, 200);
    await Promise.all([store.update({ enabled: true }), store.update({ address: 'http://localhost:8188' })]);
    const restored = await createComfyStore(directory).read();
    assert.equal(restored.enabled, true); assert.deepEqual(restored.imported.prompt, prompt);
    assert.equal((await send('/import', { pngBase64: 'invalid' })).status, 400);
    assert.deepEqual((await store.read()).imported, restored.imported);
    assert.equal((await send('/import', { filename: 'api.json', jsonText: JSON.stringify(prompt) })).status, 200);
    const jsonRestored = await createComfyStore(directory).read();
    assert.deepEqual(jsonRestored.imported.prompt, prompt);
    assert.equal(jsonRestored.imported.workflow, null);
    assert.equal(jsonRestored.imported.filename, 'api.json');
    for (const upload of [
      { jsonText: '{"nodes":[],"links":[]}', filename: 'editor.json' },
      { jsonText: '{' },
      { jsonText: 'null' },
      { jsonText: JSON.stringify(prompt), pngBase64: fixture().toString('base64') },
    ]) {
      const response = await send('/import', upload);
      assert.equal(response.status, 400);
      if (upload.filename === 'editor.json') assert.match((await response.json()).error, /editor workflow JSON.*API Format/);
      assert.deepEqual(await store.read(), jsonRestored);
    }
    assert.equal((await send('', { address: 'file:///invalid' }, 'PUT')).status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(directory, { recursive: true, force: true });
  }
});