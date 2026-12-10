import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { prepareComfyPrompts, buildComfyGenerationSnapshot } from '../src/core/comfyui/generation.js';
import { resolveComfySettings, fieldKey } from '../src/core/comfyui/fields.js';
import { createGenerateImageTool, GENERATE_IMAGE_TOOL } from '../src/core/tools/imageTool.js';
import { createToolRegistry } from '../src/core/tools/registry.js';
import { createComfyStore } from '../server/services/comfyStore.js';
import { createComfyRouter } from '../server/routes/comfyui.js';

const imported = { prompt: {
  '230:228': { class_type: 'KSampler', inputs: { positive: ['262', 0], negative: ['151', 0], seed: 12, steps: 20 } },
  262: { class_type: 'CLIPTextEncode', inputs: { text: 'Imported positive' } },
  151: { class_type: 'CLIPTextEncode', inputs: { text: 'Imported negative' } },
  other: { class_type: 'CLIPTextEncode', inputs: { text: 'Unused imported text' } },
} };
const definitions = {
  KSampler: { input: { required: { seed: ['INT', { min: 0 }], steps: ['INT', { min: 1, max: 100 }] } } },
  CLIPTextEncode: { input: { required: { text: ['STRING', { multiline: true }] } } },
};

test('image tool description stays minimal without duplicating injected instructions and retains validation', () => {
  const tool = createGenerateImageTool('  Write concise visual tags.  ');
  assert.equal(tool.description, GENERATE_IMAGE_TOOL.description);
  assert.deepEqual(tool.parameters, GENERATE_IMAGE_TOOL.parameters);
  assert.equal(createGenerateImageTool().description, GENERATE_IMAGE_TOOL.description);
  tool.parameters.required.push('extra');
  assert.deepEqual(GENERATE_IMAGE_TOOL.parameters.required, ['positive_prompt']);
  const registry = createToolRegistry([createGenerateImageTool('Use visual tags.')]);
  assert.throws(() => registry.validateCall({ id: '1', name: 'generate_image', arguments: { positive_prompt: 'Forest', url: 'https://example.com' } }), /Unknown/);
  for (const value of [null, 1, {}, 'a'.repeat(16001)]) assert.throws(() => createGenerateImageTool(value), /instruction/);
});

test('prompt preparation combines prefixes without mutating arguments or importing PNG descriptions', () => {
  const args = { positive_prompt: '  Forest  ', negative_prompt: '  Blur  ' };
  const prefixes = { positive: '  detailed\ncinematic  ', negative: '  low quality  ' };
  assert.deepEqual(prepareComfyPrompts(args, prefixes), { positive: 'detailed\ncinematic\nForest', negative: 'low quality\nBlur' });
  assert.deepEqual(args, { positive_prompt: '  Forest  ', negative_prompt: '  Blur  ' });
  assert.equal(prefixes.positive, '  detailed\ncinematic  ');
  assert.deepEqual(prepareComfyPrompts({ positive_prompt: 'Forest' }), { positive: 'Forest', negative: '' });
  assert.equal(prepareComfyPrompts({ positive_prompt: 'Forest' }, { negative: 'Blur' }).negative, 'Blur');
  for (const args of [null, [], { positive_prompt: ' ' }, { positive_prompt: 'Forest', negative_prompt: 1 }, { positive_prompt: 'Forest', address: 'http://localhost' }]) {
    assert.throws(() => prepareComfyPrompts(args));
  }
});

test('generation snapshot uses exact reviewed prompts, preserves settings and links, and leaves the import unchanged', () => {
  const original = structuredClone(imported);
  const settings = resolveComfySettings(imported);
  settings.values[fieldKey('230:228', 'steps')] = 30;
  const prompts = prepareComfyPrompts({ positive_prompt: 'Forest' }, { positive: 'detailed', negative: 'Blur' });
  prompts.positive = '  Reviewed mountain  ';
  const snapshot = buildComfyGenerationSnapshot(imported, definitions, settings, prompts);
  assert.equal(snapshot['262'].inputs.text, '  Reviewed mountain  ');
  assert.equal(snapshot['151'].inputs.text, 'Blur');
  assert.equal(snapshot.other.inputs.text, '');
  assert.equal(snapshot['230:228'].inputs.steps, 30);
  assert.equal(snapshot['230:228'].inputs.seed, 12);
  assert.deepEqual(snapshot['230:228'].inputs.positive, ['262', 0]);
  assert.deepEqual(imported, original);
  assert.equal(settings.values[fieldKey('230:228', 'steps')], 30);
});

test('generation requires a positive binding, accepts absent negative and rejects invalid reviewed values', () => {
  const settings = resolveComfySettings(imported);
  settings.bindings.negative = null;
  assert.equal(buildComfyGenerationSnapshot(imported, definitions, settings, { positive: 'Forest', negative: 'Blur' })['151'].inputs.text, '');
  for (const prompts of [null, { positive: ' ', negative: '' }, { positive: 'Forest', negative: 1 }, { positive: 'a'.repeat(1016002), negative: '' }]) {
    assert.throws(() => buildComfyGenerationSnapshot(imported, definitions, settings, prompts));
  }
  settings.bindings.positive = null;
  assert.throws(() => buildComfyGenerationSnapshot(imported, definitions, settings, { positive: 'Forest', negative: '' }), /positive prompt binding/);
});

test('prompt instruction API persists offline, defaults empty and rejects invalid writes atomically', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-comfy-generation-'));
  const store = createComfyStore(directory);
  const app = express(); app.use(express.json());
  app.use(createComfyRouter({ store, connect: async () => { throw new Error('ComfyUI must not be contacted'); } }));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const put = (body) => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.equal((await store.read()).promptInstruction, '');
    assert.equal((await put({ promptInstruction: 'Use visual tags.', prefixes: { positive: 'detailed' } })).status, 200);
    assert.equal((await createComfyStore(directory).read()).promptInstruction, 'Use visual tags.');
    for (const promptInstruction of [null, 42, {}, 'a'.repeat(16001)]) {
      assert.equal((await put({ promptInstruction, enabled: true })).status, 400);
      assert.equal((await store.read()).enabled, false);
      assert.equal((await store.read()).promptInstruction, 'Use visual tags.');
    }
    assert.equal((await put({ promptInstruction: '' })).status, 200);
    assert.equal((await store.read()).promptInstruction, '');
    await fs.writeFile(path.join(directory, 'comfyui.json'), JSON.stringify({ version: 1, enabled: false }));
    assert.equal((await createComfyStore(directory).read()).promptInstruction, '');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(directory, { recursive: true, force: true });
  }
});