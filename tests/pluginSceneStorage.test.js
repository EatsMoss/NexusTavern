import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPluginSceneStorage } from '../server/services/pluginSceneStorage.js';

test('100 scenes with 100 items each survive export, restart and restore; CAS isolates concurrent tabs', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-scenes-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const options = { directory, authorizeRuntime: () => ['storage.read', 'storage.write'] };
  const service = createPluginSceneStorage(options); let revision = 0;
  const items = Array.from({ length: 100 }, (_, index) => ({ id: `item-${index}`, count: index, label: `Object ${index}` }));
  for (let scene = 0; scene < 100; scene += 1) {
    const result = await service.execute('example.inventory', 'token', { cardId: 'card', chatFile: `scene-${scene}` },
      { operation: 'write', key: 'inventory', value: items, revision }); revision = result.revision;
  }
  const target = { cardId: 'card', chatFile: 'scene-99' };
  const restored = createPluginSceneStorage(options);
  assert.deepEqual((await restored.execute('example.inventory', 'token', target, { operation: 'read', key: 'inventory' })).value, items);
  const exported = await restored.execute('example.inventory', 'token', target, { operation: 'export' });
  assert.equal(Object.keys(exported.value.scenes).length, 100);
  await assert.rejects(service.execute('example.inventory', 'token', { cardId: 'card', chatFile: 'overflow' },
    { operation: 'write', key: 'inventory', value: items, revision }), { code: 'PLUGIN_STORAGE_QUOTA' });
  const competing = await Promise.allSettled([service, restored].map((current) => current.execute('example.inventory', 'token', target,
    { operation: 'write', key: 'inventory', value: [], revision })));
  assert.equal(competing.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(competing.find((r) => r.status === 'rejected').reason.code, 'PLUGIN_STORAGE_CONFLICT');
  await restored.execute('example.inventory', 'token', target, { operation: 'restore', value: exported.value, revision: revision + 1 });
  assert.deepEqual((await restored.execute('example.inventory', 'token', target, { operation: 'read', key: 'inventory' })).value, items);
  assert.equal((await restored.execute('example.other', 'token', target, { operation: 'read', key: 'inventory' })).value, null);
});
test('selected-scene export pages are bounded and restore is atomic, scoped and revision checked', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-scenes-pages-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  let grants = ['storage.read', 'storage.write'];
  const service = createPluginSceneStorage({ directory, authorizeRuntime: () => grants });
  const target = { cardId: 'card', chatFile: 'selected' }; const neighbor = { ...target, chatFile: 'neighbor' };
  let revision = 0;
  for (const key of ['a', 'b', 'c']) {
    revision = (await service.execute('example.pages', 'token', target,
      { operation: 'write', key, value: 'x'.repeat(7000), revision })).revision;
  }
  revision = (await service.execute('example.pages', 'token', neighbor,
    { operation: 'write', key: 'keep', value: true, revision })).revision;
  const combined = {}; let before = 0;
  do {
    const page = await service.execute('example.pages', 'token', target, { operation: 'export-page', before });
    assert.equal(page.revision, revision); assert.ok(Buffer.byteLength(JSON.stringify(page)) < 8 * 1024 * 1024 + 1024);
    Object.assign(combined, page.values); before = page.before;
  } while (before !== null);
  assert.deepEqual(Object.keys(combined), ['a', 'b', 'c']);
  await service.execute('example.pages', 'token', target, { operation: 'restore-scene', value: { restored: true }, revision });
  await assert.rejects(service.execute('example.pages', 'token', target,
    { operation: 'restore-scene', value: {}, revision }), { code: 'PLUGIN_STORAGE_CONFLICT' });
  assert.equal((await service.execute('example.pages', 'token', target, { operation: 'read', key: 'a' })).value, null);
  assert.equal((await service.execute('example.pages', 'token', neighbor, { operation: 'read', key: 'keep' })).value, true);
  grants = ['storage.read'];
  await assert.rejects(service.execute('example.pages', 'token', target,
    { operation: 'restore-scene', value: {}, revision: revision + 1 }));
  for (const invalid of [-1, 33, '0']) await assert.rejects(service.execute('example.pages', 'token', target,
    { operation: 'export-page', before: invalid }), { code: 'PLUGIN_STORAGE_REQUEST_INVALID' });
});
test('disk failure and revoked runtime preserve previous scene bytes', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-scenes-fail-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  let allowed = true;
  const authorizeRuntime = () => allowed ? ['storage.read', 'storage.write'] : [];
  const target = { cardId: 'card', chatFile: 'scene' };
  const normal = createPluginSceneStorage({ directory, authorizeRuntime });
  await normal.execute('example.inventory', 'token', target, { operation: 'write', key: 'items', value: [], revision: 0 });
  const file = path.join(directory, 'example.inventory.json'); const before = fs.readFileSync(file);
  const broken = createPluginSceneStorage({ directory, authorizeRuntime, atomicWrite: async () => { throw Object.assign(new Error(), { code: 'ENOSPC' }); } });
  await assert.rejects(broken.execute('example.inventory', 'token', target, { operation: 'write', key: 'items', value: [1], revision: 1 }));
  assert.deepEqual(fs.readFileSync(file), before);
  allowed = false;
  await assert.rejects(normal.execute('example.inventory', 'token', target, { operation: 'write', key: 'items', value: [1], revision: 1 }));
  assert.deepEqual(fs.readFileSync(file), before);
});
test('scene export requires read and restore requires write; oversized values cannot replace data', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-scenes-permission-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const target = { cardId: 'card', chatFile: 'scene' }; let grants = ['storage.write'];
  const service = createPluginSceneStorage({ directory, authorizeRuntime: () => grants });
  await assert.rejects(service.execute('example.inventory', 'token', target, { operation: 'export' }));
   await assert.rejects(service.execute('example.inventory', 'token', target, { operation: 'write', key: 'items', value: 'x'.repeat(8 * 1024 * 1024), revision: 0 }), { code: 'PLUGIN_STORAGE_QUOTA' });
  grants = ['storage.read'];
  await assert.rejects(service.execute('example.inventory', 'token', target, { operation: 'restore', value: { version: 1, revision: 0, scenes: {} }, revision: 0 }));
  assert.equal((await service.execute('example.inventory', 'token', target, { operation: 'read', key: 'items' })).value, null);
});