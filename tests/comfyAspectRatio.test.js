import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { describeComfyAspectRatio, applyComfyAspectRatio, normalizeComfyAspectRatio } from '../src/core/comfyui/aspectRatio.js';
import { createComfyStore } from '../server/services/comfyStore.js';
import { createComfyRouter } from '../server/routes/comfyui.js';
import { buildComfyGenerationSnapshot } from '../src/core/comfyui/generation.js';
import { createGenerateImageTool } from '../src/core/tools/imageTool.js';
import { createComfyToolRuntime } from '../server/services/comfyToolRuntime.js';
import { prepareComfySwipeConfig } from '../src/core/comfyui/swipes.js';

const imported = { prompt: {
  ratio: { class_type: 'ResolutionSelector', inputs: { aspect_ratio: '1:1 (Square)', megapixels: 1, multiple: 8 } },
  latent: { class_type: 'EmptyLatentImage', inputs: { width: ['ratio', 0], height: ['ratio', 1] } },
  positive: { class_type: 'CLIPTextEncode', inputs: { text: 'Original' } },
  sampler: { class_type: 'KSampler', inputs: { seed: 17, positive: ['positive', 0] } },
} };
const definitions = {
  ResolutionSelector: { input: { required: { aspect_ratio: [['1:1 (Square)', '2:3 (Portrait)', '3:2 (Landscape)']], megapixels: ['FLOAT'], multiple: ['INT'] } } },
  EmptyLatentImage: { input: { required: { width: ['INT'], height: ['INT'] } } },
  CLIPTextEncode: { input: { required: { text: ['STRING'] } } },
  KSampler: { input: { required: { seed: ['INT'] } } },
};
const bindings = { positive: { nodeId: 'positive', inputName: 'text' }, negative: null, seeds: [{ nodeId: 'sampler', inputName: 'seed' }] };
const config = { enabled: true, useFunctionTool: true, imported, workflowSettings: { values: {}, bindings }, generationAspectRatio: 'auto' };

test('aspect choices require a verified single selector, preserve links and respect manual priority', () => {
  assert.equal(normalizeComfyAspectRatio('4:6'), '2:3');
  for (const value of [null, '0:1', '1/1', '1:1 junk']) assert.throws(() => normalizeComfyAspectRatio(value));
  assert.deepEqual(describeComfyAspectRatio(imported, definitions).options.map((option) => option.value), ['1:1', '2:3', '3:2']);
  assert.equal(describeComfyAspectRatio(imported, {}), null);
  const before = structuredClone(config);
  const automatic = applyComfyAspectRatio(config, definitions, '2:3');
  const snapshot = buildComfyGenerationSnapshot(automatic.imported, definitions, automatic.workflowSettings, { positive: 'Edited', negative: '' });
  assert.equal(snapshot.ratio.inputs.aspect_ratio, '2:3 (Portrait)');
  assert.equal(snapshot.ratio.inputs.megapixels, 1);
  assert.deepEqual(snapshot.latent.inputs, imported.prompt.latent.inputs);
  assert.deepEqual(config, before);
  const manual = applyComfyAspectRatio({ ...config, generationAspectRatio: '3:2' }, definitions, '2:3');
  assert.equal(manual.workflowSettings.values['["ratio","aspect_ratio"]'], '3:2 (Landscape)');
  assert.equal(applyComfyAspectRatio(config, definitions), config);
  assert.throws(() => applyComfyAspectRatio(config, definitions, '9:16'), /not supported/);
  const ambiguous = structuredClone(imported);
  ambiguous.prompt.otherRatio = structuredClone(imported.prompt.ratio);
  ambiguous.prompt.otherLatent = { class_type: 'EmptyLatentImage', inputs: { width: ['otherRatio', 0], height: ['otherRatio', 1] } };
  assert.equal(describeComfyAspectRatio(ambiguous, definitions), null);
});

test('tool schema advertises workflow ratios and omits ratio when unsupported', () => {
  const tool = createGenerateImageTool('', ['1:1', '2:3']);
  assert.deepEqual(tool.parameters.properties.aspect_ratio.enum, ['1:1', '2:3']);
  assert.equal(createGenerateImageTool('', []).parameters.properties.aspect_ratio, undefined);
  assert.throws(() => tool.validateArguments({ positive_prompt: 'Forest', aspect_ratio: 'bad' }), /aspect ratio/);
  assert.throws(() => tool.validateArguments({ positive_prompt: 'Forest', aspect_ratio: '9:16' }), /not available/);
  assert.throws(() => createGenerateImageTool('', []).validateArguments({ positive_prompt: 'Forest', aspect_ratio: '1:1' }), /not available/);
});

test('image swipes use manual ratio or retain the saved ratio in Auto without changing the original workflow', () => {
  const snapshot = structuredClone(imported.prompt);
  snapshot.ratio.inputs.aspect_ratio = '2:3 (Portrait)';
  const plugin = { snapshot, bindings, prompts: { positive: 'Saved exact prompt', negative: '' } };
  for (const [generationAspectRatio, expected] of [['auto', '2:3 (Portrait)'], ['3:2', '3:2 (Landscape)']]) {
    const swipe = prepareComfySwipeConfig({ ...config, generationAspectRatio, randomSeedOnSwipe: false }, plugin, definitions);
    const applied = applyComfyAspectRatio(swipe, definitions);
    const next = buildComfyGenerationSnapshot(applied.imported, definitions, applied.workflowSettings, plugin.prompts);
    assert.equal(next.ratio.inputs.aspect_ratio, expected);
    assert.equal(next.positive.inputs.text, 'Saved exact prompt');
    assert.equal(next.sampler.inputs.seed, 17);
  }
  assert.equal(plugin.snapshot.ratio.inputs.aspect_ratio, '2:3 (Portrait)');
  assert.equal(config.imported.prompt.ratio.inputs.aspect_ratio, '1:1 (Square)');
});

test('runtime applies requested ratios in Auto and manual priority to actual execution configuration', async () => {
  for (const [manual, expected] of [['auto', '2:3 (Portrait)'], ['3:2', '3:2 (Landscape)']]) {
    let ran = false;
    const runtime = await createComfyToolRuntime({ requestId: 'test', characterAvatar: 'fixture', chatFileName: 'chat.jsonl',
      mode: 'reply', persist: true, onEvent: () => {}, tools: { read: async () => ({ enabled: true }) },
      store: { read: async () => ({ ...config, generationAspectRatio: manual }) }, connect: async () => ({ definitions }),
      saveMessage: async () => ({ message: {} }), execution: { run: async (input) => {
        ran = true;
        const snapshot = buildComfyGenerationSnapshot(input.config.imported, definitions, input.config.workflowSettings, input.prompts);
        assert.equal(snapshot.ratio.inputs.aspect_ratio, expected);
        return { attachments: [{}] };
      } } });
    assert.equal((await runtime.handlers.get('generate_image')({ positive_prompt: 'Forest', aspect_ratio: '2:3' },
      { signal: new AbortController().signal })).status, 'completed');
    assert.equal(ran, true);
  }
});

test('ratio API persists Auto and manual choices offline, refreshes options on connect and rejects invalid values', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-ratio-'));
  const store = createComfyStore(directory);
  await store.update({ imported });
  const app = express(); app.use(express.json()); app.use(createComfyRouter({ store,
    connect: async () => ({ address: 'http://comfy.test', definitions }) }));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const save = (generationAspectRatio) => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ generationAspectRatio }) });
    assert.equal((await store.read()).generationAspectRatio, 'auto');
    await store.update({ aspectRatioControl: null });
    const workflow = await fetch(`${url}/workflow`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ importedAt: imported.importedAt, settings: { values: {}, bindings } }) });
    assert.equal(workflow.status, 200);
    assert.deepEqual((await workflow.json()).config.aspectRatioControl.options.map((option) => option.value), ['1:1', '2:3', '3:2']);
    assert.equal((await save('2:3')).status, 200);
    assert.equal((await fetch(`${url}/connect`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 200);
    assert.equal((await save('2:3')).status, 200);
    assert.equal((await createComfyStore(directory).read()).generationAspectRatio, '2:3');
    assert.equal((await save('9:16')).status, 400);
    assert.equal((await save(null)).status, 400);
    assert.equal((await save('auto')).status, 200);
    assert.equal((await store.read()).generationAspectRatio, 'auto');
  } finally { await new Promise((resolve) => server.close(resolve)); await fs.rm(directory, { recursive: true, force: true }); }
});

test('ratio control is reusable, demonstrated and placed in the leading image corner', async () => {
  const read = (file) => fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8');
  const [control, card, frame, css, kit, sandbox] = await Promise.all([
    read('src/ui/molecules/ImageAspectRatioControl/ImageAspectRatioControl.jsx'), read('src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'),
    read('src/ui/molecules/ImageGenerationFrame/ImageGenerationFrame.jsx'), read('src/ui/molecules/ImageGenerationFrame/ImageGenerationFrame.css'),
    read('src/ui/index.js'), read('src/ui/tokens/TokenSandbox.jsx'),
  ]);
  assert.match(control, /<Dropdown/); assert.match(control, /value: 'auto', label: 'Auto'/);
  assert.match(control, /if \(!busy\) onChange/);
  assert.match(card, /leadingControls=\{<>[\s\S]*<ImageAspectRatioControl/);
  assert.match(frame, /bb-image-generation-frame__leading-controls/);
  assert.match(css, /margin-inline-end: auto/);
  assert.match(kit, /export \{ ImageAspectRatioControl \}/);
  assert.match(sandbox, /generationAspectRatio: 'auto', aspectRatioControl/);
});