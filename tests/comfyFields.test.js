import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { describeComfyFields, inferComfyBindings, fieldKey, parseComfyFieldValue, validateComfySettings, buildComfySnapshot, resolveComfySettings } from '../src/core/comfyui/fields.js';
import { createComfyAutosave } from '../src/core/comfyui/autosave.js';
import { createComfyStore } from '../server/services/comfyStore.js';
import { createComfyRouter } from '../server/routes/comfyui.js';

const imported = { importedAt: 'fixture-1', prompt: {
  '230:228': { class_type: 'KSampler', inputs: { positive: ['262', 0], negative: ['151', 0], seed: 1296, steps: 20, scheduler: 'normal' } },
  262: { class_type: 'CLIPTextEncode', inputs: { text: 'Forest' } },
  151: { class_type: 'CLIPTextEncode', inputs: { text: 'Blur' } },
  220: { class_type: 'Custom', inputs: { ratio: 'Square', enabled: true, preview: { width: 1024 } } },
} };
const definitions = {
  KSampler: { input: { required: { positive: ['CONDITIONING'], negative: ['CONDITIONING'], seed: ['INT', { min: 0, max: 18446744073709552000 }], steps: ['INT', { min: 1, max: 10000 }], scheduler: [['normal', 'simple']] } } },
  CLIPTextEncode: { input: { required: { text: ['STRING', { multiline: true }] } } },
  Custom: { input: { required: { ratio: ['COMBO', { options: ['Square', 'Portrait'] }], enabled: ['BOOLEAN'], preview: ['RESOLUTION_PREVIEW'] } } },
};

test('fields preserve subgraph IDs, links, modern combos and unsupported values', () => {
  const fields = describeComfyFields(imported, definitions).flatMap((node) => node.fields);
  assert.equal(fields.find((field) => field.inputName === 'positive').kind, 'link');
  assert.equal(fields.find((field) => field.inputName === 'ratio').kind, 'combo');
  assert.equal(fields.find((field) => field.inputName === 'preview').kind, 'readonly');
  assert.equal(fields.find((field) => field.inputName === 'enabled').kind, 'boolean');
  assert.equal(fields.find((field) => field.inputName === 'seed').nodeId, '230:228');
  assert.ok(describeComfyFields(imported, {}).flatMap((node) => node.fields).every((field) => ['link', 'readonly'].includes(field.kind)));
});

test('bindings infer only unambiguous supported sampler branches and allow missing negative', () => {
  assert.deepEqual(inferComfyBindings(imported), { positive: { nodeId: '262', inputName: 'text' }, negative: { nodeId: '151', inputName: 'text' }, seeds: [{ nodeId: '230:228', inputName: 'seed' }] });
  const graph = structuredClone(imported);
  delete graph.prompt['230:228'].inputs.negative;
  assert.equal(inferComfyBindings(graph).negative, null);
  graph.prompt.second = structuredClone(graph.prompt['230:228']);
  assert.deepEqual(inferComfyBindings(graph), { positive: null, negative: null, seeds: [] });
  graph.prompt['230:228'].class_type = 'UnknownSampler';
  delete graph.prompt.second;
  assert.equal(inferComfyBindings(graph).positive, null);
});

test('snapshot validates values and bindings without mutating the original graph', () => {
  const original = structuredClone(imported);
  const settings = resolveComfySettings(imported);
  settings.values[fieldKey('262', 'text')] = 'Mountain';
  settings.values[fieldKey('230:228', 'steps')] = 30;
  const snapshot = buildComfySnapshot(imported, definitions, settings);
  assert.equal(snapshot['262'].inputs.text, '');
  assert.equal(snapshot['151'].inputs.text, '');
  assert.deepEqual(snapshot['230:228'].inputs.positive, ['262', 0]);
  assert.deepEqual(snapshot['220'].inputs.preview, { width: 1024 });
  assert.deepEqual(imported, original);
  for (const [name, value] of [['steps', 0], ['steps', 1.5], ['steps', '30'], ['scheduler', 'missing'], ['seed', Number.MAX_SAFE_INTEGER + 1], ['positive', 'broken']]) {
    assert.throws(() => validateComfySettings(imported, definitions, { ...settings, values: { [fieldKey('230:228', name)]: value } }));
  }
  assert.throws(() => validateComfySettings(imported, definitions, { ...settings, bindings: { ...settings.bindings, negative: settings.bindings.positive } }), /different/);
  assert.throws(() => validateComfySettings(imported, definitions, { ...settings, bindings: { ...settings.bindings, seeds: [{ nodeId: '262', inputName: 'text' }] } }), /integer/);
  const number = describeComfyFields(imported, definitions).flatMap((node) => node.fields).find((field) => field.inputName === 'steps');
  assert.throws(() => parseComfyFieldValue(number, ''), /number/);
  assert.equal(parseComfyFieldValue(number, '25'), 25);
});

test('autosave serializes writes, coalesces pending edits and reports failures', async () => {
  let release;
  const writes = [];
  const statuses = [];
  const queue = createComfyAutosave(async (item) => {
    writes.push(item);
    if (item === 1) await new Promise((resolve) => { release = resolve; });
    if (item === 4) throw new Error('offline');
  }, (status) => statuses.push(status));
  queue.enqueue(1); queue.enqueue(2); queue.enqueue(3);
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(writes, [1, 3]);
  assert.equal(statuses.at(-1), 'All changes saved');
  queue.enqueue(4);
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(statuses.at(-1), /Not saved: offline/);
  queue.stop(); queue.enqueue(5);
  assert.deepEqual(writes, [1, 3, 4]);
});

test('workflow API persists settings with live schema validation and rejects stale imports', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-comfy-fields-'));
  const store = createComfyStore(directory);
  await store.update({ imported });
  const app = express(); app.use(express.json());
  app.use(createComfyRouter({ store, connect: async () => ({ definitions }) }));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const send = (body) => fetch(`http://127.0.0.1:${server.address().port}/workflow`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const settings = resolveComfySettings(imported);
    settings.values[fieldKey('230:228', 'steps')] = 25;
    assert.equal((await send({ importedAt: imported.importedAt, settings })).status, 200);
    assert.deepEqual((await createComfyStore(directory).read()).workflowSettings, settings);
    assert.equal((await send({ importedAt: 'stale', settings })).status, 400);
    const invalid = structuredClone(settings); invalid.values[fieldKey('230:228', 'steps')] = -1;
    assert.equal((await send({ importedAt: imported.importedAt, settings: invalid })).status, 400);
    assert.deepEqual((await store.read()).workflowSettings, settings);
    await store.update({ imported: { ...imported, importedAt: 'replacement' }, workflowSettings: null });
    await assert.rejects(store.updateWorkflow(imported.importedAt, settings), /changed/);
    assert.equal((await store.read()).workflowSettings, null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('autosave debounces typing and cancels delayed writes when stopped', async () => {
  const writes = [];
  const queue = createComfyAutosave(async (item) => { writes.push(item); }, () => {}, 10);
  queue.enqueue(1); queue.enqueue(2); queue.enqueue(3);
  assert.deepEqual(writes, []);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(writes, [3]);
  queue.enqueue(4); queue.stop();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(writes, [3]);
});