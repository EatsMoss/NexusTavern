import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import express from 'express';
import { describeComfyToolAvailability } from '../src/core/comfyui/toolAvailability.js';
import { createToolsRouter } from '../server/routes/tools.js';

const config = { enabled: true, useFunctionTool: true, address: 'http://comfy.test', imported: { prompt: {
  sampler: { class_type: 'KSampler', inputs: { seed: 1, positive: ['text', 0] } },
  text: { class_type: 'CLIPTextEncode', inputs: { text: 'Original' } },
} } };
const connection = { address: config.address, definitions: {
  KSampler: { input: { required: { seed: ['INT'] } } },
  CLIPTextEncode: { input: { required: { text: ['STRING'] } } },
} };

test('tool availability distinguishes configured from ready and does not mutate workflows', () => {
  const before = JSON.stringify(config);
  assert.deepEqual(describeComfyToolAvailability(config), [{ name: 'generate_image', status: 'configured' }]);
  assert.deepEqual(describeComfyToolAvailability(config, connection), [{ name: 'generate_image', status: 'ready' }]);
  assert.equal(JSON.stringify(config), before);
  for (const patch of [{ enabled: false }, { useFunctionTool: false }, { imported: null },
    { workflowSettings: { values: {}, bindings: { positive: null, negative: null, seeds: [] } } }]) {
    assert.deepEqual(describeComfyToolAvailability({ ...config, ...patch }, connection), []);
  }
  assert.deepEqual(describeComfyToolAvailability(config, { ...connection, address: 'http://other.test' }), []);
  assert.deepEqual(describeComfyToolAvailability(config, { ...connection, definitions: {} }), []);
});

test('tools API reports configuration independently of global permission without external requests', async () => {
  let enabled = false;
  let current = config;
  const app = express(); app.use(express.json());
  app.use(createToolsRouter({ store: { read: async () => ({ enabled }), update: async (value) => ({ enabled: enabled = value }) },
    comfyStore: { read: async () => current } }));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const initial = await (await fetch(url)).json();
    assert.equal(initial.config.enabled, false);
    assert.deepEqual(initial.availableTools, [{ name: 'generate_image', status: 'configured' }]);
    const saved = await (await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"enabled":true}' })).json();
    assert.equal(saved.config.enabled, true);
    assert.deepEqual(saved.availableTools, initial.availableTools);
    current = { ...config, enabled: false };
    assert.deepEqual((await (await fetch(url)).json()).availableTools, []);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('Tools tooltip follows live ComfyUI state and does not claim verified model support', async () => {
  const read = (file) => fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8');
  const [shell, hook, composer] = await Promise.all([
    read('src/app/AppShell/AppShell.jsx'), read('src/features/tools/useToolsWorkspace.js'), read('src/features/chat/ChatComposer.jsx'),
  ]);
  assert.match(shell, /availableTools: comfyWorkspace.connection \? describeComfyToolAvailability\(comfyWorkspace.config, comfyWorkspace.connection\) : \[\]/);
  assert.doesNotMatch(hook, /setAvailableTools/);
  assert.match(composer, /Function-calling compatibility for the selected model and route is not verified/);
  assert.doesNotMatch(composer, /no tools available yet/);
});