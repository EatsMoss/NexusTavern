import test from 'node:test';
import assert from 'node:assert/strict';
import { copyPluginStorageValue, updatePluginStorageRecord, validatePluginStorageRecord, PLUGIN_STORAGE_MAX_VALUE_BYTES } from '../src/core/plugins/storageContracts.js';
import { validatePluginSceneRecord } from '../server/services/pluginSceneStorage.js';
import { createPluginHistoryService } from '../server/services/pluginHistory.js';
import { parsePluginRpcMessage, PLUGIN_RPC_MAX_BYTES } from '../src/core/plugins/rpcProtocol.js';
import { readPluginPackageZip, validatePluginPackage } from '../server/services/pluginPackageArchive.js';
import { validatePluginSandboxSource } from '../src/app/plugins/sandbox.js';
import { assignPluginHistoryIdentity } from '../src/core/plugins/historyContracts.js';
import { randomUUID } from 'node:crypto';
import { PLUGIN_BUNDLE_MAX_BYTES } from '../src/core/plugins/resourceLimits.js';
import { packageZip, rawPackageZip } from './pluginPackageHelpers.js';

test('storage accepts large inventories and more than 32 keys while preserving byte and JSON guards', () => {
  const inventory = Array.from({ length: 5000 }, (_, i) => ({ id: i, name: `Item ${i}` }));
  assert.deepEqual(copyPluginStorageValue(inventory), inventory);
  const record = { schemaVersion: 1, revision: 0, values: Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`key${i}`, null])) };
  assert.equal(Object.keys(validatePluginStorageRecord(updatePluginStorageRecord(record, 'inventory', inventory, 0)).values).length, 1001);
  assert.equal(copyPluginStorageValue('x'.repeat(PLUGIN_STORAGE_MAX_VALUE_BYTES - 2)).length, PLUGIN_STORAGE_MAX_VALUE_BYTES - 2);
  assert.throws(() => copyPluginStorageValue('x'.repeat(PLUGIN_STORAGE_MAX_VALUE_BYTES - 1)), { code: 'PLUGIN_STORAGE_QUOTA' });
  const scenes = { version: 1, revision: 0, scenes: { ['a'.repeat(64)]: record.values } };
  assert.equal(validatePluginSceneRecord(scenes), scenes);
  const tooLarge = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`key${i}`, 'x'.repeat(7 * 1024 * 1024)]));
  assert.throws(() => validatePluginSceneRecord({ ...scenes, scenes: { ['a'.repeat(64)]: tooLarge } }), { code: 'PLUGIN_STORAGE_QUOTA' });
});

test('history returns 500 complete messages rather than truncating text at old response quotas', async () => {
  const messages = assignPluginHistoryIdentity(Array.from({ length: 500 }, (_, i) => ({ mes: `${i}:` + '🌲'.repeat(100), is_user: true })), randomUUID);
  const service = createPluginHistoryService({ authorizeRuntime: () => ['history.read'], resolve: () => ({ filePath: 'fixture' }),
    lock: async (_key, work) => work(), read: () => ({ header: {}, messages }), write: async () => {} });
  const page = await service.execute('example.history', 'token', 'page', { cardId: 'card', chatFile: 'chat' }, { limit: 500 });
  assert.equal(page.messages.length, 500);
  assert.equal(page.messages[499].text, messages[499].mes);
  await assert.rejects(service.execute('example.history', 'token', 'page', { cardId: 'card', chatFile: 'chat' }, { limit: 501 }), { code: 'PLUGIN_HISTORY_INVALID' });
});

test('RPC admits multi-megabyte UTF-8 payloads and rejects the exact byte overflow', () => {
  const message = { v: 1, channel: 'a'.repeat(64), type: 'response', id: 1, ok: true, value: '' };
  const overhead = Buffer.byteLength(JSON.stringify(message));
  message.value = 'x'.repeat(PLUGIN_RPC_MAX_BYTES - overhead);
  assert.equal(parsePluginRpcMessage(JSON.stringify(message)).value.length, message.value.length);
  message.value += 'x';
  assert.throws(() => parsePluginRpcMessage(JSON.stringify(message)), /PLUGIN_RPC_SIZE_INVALID/);
});

test('package and sandbox accept bundles above old ceilings including highly compressible source', async () => {
  const source = 'export function activate() {}\n/*' + 'x'.repeat(2 * 1024 * 1024) + '*/';
  assert.equal(validatePluginSandboxSource(source), source);
  const pack = await validatePluginPackage(packageZip({ source, compress: true }));
  assert.equal(pack.source, source);
  assert.throws(() => validatePluginSandboxSource('x'.repeat(PLUGIN_BUNDLE_MAX_BYTES + 1)), { code: 'PLUGIN_SANDBOX_SOURCE_INVALID' });
});

test('ZIP accepts standard ut/ux metadata but rejects malformed, duplicate and ZIP64 extras', () => {
  const ut = Buffer.from([0x55, 0x54, 5, 0, 1, 0, 0, 0, 0]);
  const ux = Buffer.from([0x75, 0x78, 5, 0, 1, 1, 0, 1, 0]);
  assert.equal(readPluginPackageZip(rawPackageZip([['plugin.js', 'source']], Buffer.concat([ut, ux]))).get('plugin.js').toString(), 'source');
  for (const extra of [Buffer.from([1, 0, 0, 0]), ut.subarray(0, 8), Buffer.concat([ut, ut]), Buffer.from([0x75, 0x78, 5, 0, 2, 1, 0, 1, 0])]) {
    assert.throws(() => readPluginPackageZip(rawPackageZip([['plugin.js', 'source']], extra)), { code: 'PLUGIN_PACKAGE_UNSAFE' });
  }
  assert.equal(readPluginPackageZip(rawPackageZip(Array.from({ length: 2048 }, (_, i) => [`file${i}`, '']))).size, 2048);
  assert.throws(() => readPluginPackageZip(rawPackageZip(Array.from({ length: 2049 }, (_, i) => [`file${i}`, '']))), { code: 'PLUGIN_PACKAGE_LIMIT' });
});