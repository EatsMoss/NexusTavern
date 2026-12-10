import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { calculateComfyResolution, resolveComfyDimensions, groupComfyControls, normalizeComfyPrefixes } from '../src/core/comfyui/presentation.js';
import { createComfyRouter } from '../server/routes/comfyui.js';
import { createComfyStore } from '../server/services/comfyStore.js';

test('resolution follows installed ResolutionSelector area, multiple and Python tie rounding', () => {
  assert.deepEqual(calculateComfyResolution('1:1 (Square)', 1, 8), { width: 1024, height: 1024 });
  assert.deepEqual(calculateComfyResolution('1:1 (Square)', 1.1999999999999997, 8), { width: 1120, height: 1120 });
  assert.deepEqual(calculateComfyResolution('2:3 (Portrait Photo)', 1, 8), { width: 840, height: 1256 });
  assert.deepEqual(calculateComfyResolution('1:1 (Square)', (20 / 1024) ** 2, 8), { width: 16, height: 16 });
  assert.equal(calculateComfyResolution('unknown', 1, 8), null);
  assert.equal(calculateComfyResolution('1:1', -1, 8), null);
  const graph = { prompt: {
    r: { class_type: 'ResolutionSelector', inputs: { aspect_ratio: '1:1', megapixels: 1, multiple: 8 } },
    l: { class_type: 'EmptyLatentImage', inputs: { width: ['r', 0], height: ['r', 1] } },
  } };
  assert.deepEqual(resolveComfyDimensions(graph, { '["r","megapixels"]': 4 }), [{ nodeId: 'l', width: 2048, height: 2048 }]);
  assert.deepEqual(graph.prompt.l.inputs.width, ['r', 0]);
});

test('visible controls follow owner order, models collapse separately and image text stays hidden', () => {
  const names = ['batch_size', 'denoise', 'seed', 'steps', 'cfg', 'sampler_name', 'scheduler', 'megapixels', 'aspect_ratio'];
  const fields = names.map((inputName) => ({ inputName, key: inputName, kind: 'number' }));
  const grouped = groupComfyControls([
    { title: 'Sampler', classType: 'KSampler', fields },
    { title: 'Prompt', classType: 'CLIPTextEncode', fields: [{ inputName: 'text', key: 'text', kind: 'textarea', type: 'STRING' }] },
    { title: 'Model', classType: 'UNETLoader', fields: [{ inputName: 'unet_name', key: 'model', kind: 'combo' }] },
  ]);
  assert.deepEqual(grouped.parameters.map((field) => field.inputName), names.toReversed());
  assert.equal(grouped.models[0].inputName, 'unet_name');
  assert.deepEqual(grouped.additional, []);
});

test('prefix API saves without importing or connecting to ComfyUI and rejects invalid values', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-comfy-prefix-'));
  const store = createComfyStore(directory);
  const app = express(); app.use(express.json());
  app.use(createComfyRouter({ store, connect: async () => { throw new Error('Must not connect'); } }));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const send = (prefixes) => fetch(`http://127.0.0.1:${server.address().port}/`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes }),
  });
  try {
    const prefixes = { positive: 'soft lighting, ', negative: 'blur, ' };
    assert.equal((await send(prefixes)).status, 200);
    assert.deepEqual((await createComfyStore(directory).read()).prefixes, prefixes);
    assert.equal((await send({ positive: 123 })).status, 400);
    assert.deepEqual((await store.read()).prefixes, prefixes);
    assert.deepEqual(normalizeComfyPrefixes(), { positive: '', negative: '' });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(directory, { recursive: true, force: true });
  }
});