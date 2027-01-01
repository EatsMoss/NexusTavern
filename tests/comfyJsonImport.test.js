import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseComfyApiJson } from '../src/core/comfyui/jsonImport.js';
import { importComfyFile } from '../src/core/api/comfyui.js';
import { COMFY_METADATA_LIMIT } from '../src/core/comfyui/workflow.js';

const prompt = {
  '230:228': { class_type: 'KSampler', inputs: { seed: 1296, positive: ['262', 0] } },
  262: { class_type: 'CLIPTextEncode', inputs: { text: 'A quiet forest' } },
};

test('API JSON import preserves executable nodes, links and values without editor conversion', () => {
  const text = JSON.stringify(prompt);
  const imported = parseComfyApiJson(text);
  assert.deepEqual(imported, { prompt, workflow: null });
  assert.deepEqual(parseComfyApiJson(`\uFEFF${text}`), imported);
  assert.equal(JSON.stringify(prompt), text);
});

test('API JSON rejects editor exports, invalid graphs, malformed JSON and broken links', () => {
  for (const editor of [{ nodes: [], links: [], version: 0.4 }, { workflow: { nodes: [] } }]) {
    assert.throws(() => parseComfyApiJson(JSON.stringify(editor)), /editor workflow JSON.*API Format/);
  }
  for (const text of ['null', 'false', '[]', '{}', '{"1":{"inputs":{}}}']) {
    assert.throws(() => parseComfyApiJson(text), /Invalid executable|Invalid ComfyUI node/);
  }
  assert.throws(() => parseComfyApiJson(''), /non-empty/);
  assert.throws(() => parseComfyApiJson('{'), /Invalid workflow JSON/);
  const broken = structuredClone(prompt);
  broken['230:228'].inputs.positive = ['missing', 0];
  assert.throws(() => parseComfyApiJson(JSON.stringify(broken)), /broken node link/);
});

test('API JSON limits UTF-8 bytes and the number of executable nodes', () => {
  assert.throws(() => parseComfyApiJson(' '.repeat(COMFY_METADATA_LIMIT + 1) + '{}'), /8 MB/);
  assert.throws(() => parseComfyApiJson(JSON.stringify({ 1: { class_type: 'Text', inputs: { text: 'я'.repeat(COMFY_METADATA_LIMIT / 2) } } })), /8 MB/);
  const nodes = Object.fromEntries(Array.from({ length: 2001 }, (_, index) => [String(index), { class_type: 'Text', inputs: {} }]));
  assert.throws(() => parseComfyApiJson(JSON.stringify(nodes)), /Invalid executable/);
});

test('client uploads API JSON and PNG through the same endpoint and preserves cancellation', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options, body: JSON.parse(options.body) });
    return Response.json({ ok: true });
  });
  const controller = new AbortController();
  const signal = controller.signal;
  const json = new File([JSON.stringify(prompt)], 'workflow.JSON', { type: 'application/json' });
  assert.deepEqual(await importComfyFile(json, signal), { ok: true });
  assert.equal(requests[0].url, '/api/comfyui/import');
  assert.equal(requests[0].options.signal.aborted, false);
  assert.deepEqual(JSON.parse(requests[0].body.jsonText), prompt);
  assert.equal(requests[0].body.filename, 'workflow.JSON');
  assert.equal(requests[0].body.pngBase64, undefined);
  await importComfyFile(new File([new Uint8Array([137, 80, 78, 71])], 'original.png'), signal);
  assert.equal(requests[1].body.pngBase64, 'iVBORw==');
  assert.equal(requests[1].body.jsonText, undefined);
  await assert.rejects(importComfyFile(new File(['{"nodes":[]}'], 'editor.json')), /editor workflow JSON/);
  await assert.rejects(importComfyFile(new File(['{}'], 'image.jpg')), /original PNG/);
  await assert.rejects(importComfyFile({ name: 'huge.json', size: COMFY_METADATA_LIMIT + 1 }), /8 MB/);
  assert.equal(requests.length, 2);
  controller.abort();
  assert.equal(requests[0].options.signal.aborted, true);
  assert.equal(requests[1].options.signal.aborted, true);
});