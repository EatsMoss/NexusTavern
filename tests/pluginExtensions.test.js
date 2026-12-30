import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MessageChannel } from 'node:worker_threads';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginExtensionHost } from '../src/core/plugins/extensions.js';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';
import { createPluginFixtureStorage } from '../tools/plugin-sdk/dev/storage.js';
import { copyPluginStorageValue, updatePluginStorageRecord, validatePluginStorageRecord } from '../src/core/plugins/storageContracts.js';
import { validatePluginTheme } from '../src/core/plugins/themeContracts.js';
import { createDocumentPluginHost } from '../src/app/plugins/documentHost.js';
import { validatePluginDocumentAssets } from '../src/core/plugins/documentContracts.js';
import { withFileMutation } from '../server/utils/fileMutation.js';

const manifest = { manifestVersion: 1, id: 'example.notes', name: 'Notes', version: '1.0.0',
  api: { major: 1, minMinor: 0 }, entry: { client: 'dist/plugin.js' }, permissions: {
    required: [], optional: ['storage.read', 'storage.write', 'ui.panel', 'context.chat.read'] } };
async function fixture(t, grants = manifest.permissions.optional) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nexustavern-pl3-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const listeners = new Set(); const storage = createPluginFixtureStorage(directory);
  let theme = { mode: 'dark', reducedMotion: false, tokens: { '--md-sys-color-primary': '#6575b3' } };
  const host = createPluginHost({ chatContext: { getSelection: () => ({ revision: 1, cardId: null, chatFile: null }), readStatus: () => null },
    extensionAdapters: { storage, theme: { read: () => theme,
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } } }, createExtensionHost: createPluginExtensionHost });
  let api;
  host.register(manifest, { activate(context) { api = context; } }); host.setGrants(manifest.id, grants); await host.enable(manifest.id);
  t.after(() => host.shutdown());
  return { host, api, storage, directory, listeners, setTheme(value) { theme = value; listeners.forEach((listener) => listener()); } };
}
test('extension storage defaults deny and read/write permissions remain separate', async (t) => {
  const { api } = await fixture(t, ['storage.read']);
  assert.deepEqual(await api.storage.read('notes'), { revision: 0, value: null });
  await assert.rejects(api.storage.write('notes', 'hello', 0), { code: 'PLUGIN_PERMISSION_DENIED' });
  await assert.rejects(api.ui.getTheme(), { code: 'PLUGIN_PERMISSION_DENIED' });
});
test('storage is namespace-bound, detached and persists across provider/host restart', async (t) => {
  const { api, directory, storage } = await fixture(t);
  assert.deepEqual(await api.storage.write('notes', { text: 'hello' }, 0), { revision: 1, value: { text: 'hello' } });
  const read = await api.storage.read('notes'); read.value.text = 'changed';
  assert.equal((await api.storage.read('notes')).value.text, 'hello');
  assert.deepEqual(await storage.read('example.other', 'notes'), { revision: 0, value: null });
  assert.equal((await createPluginFixtureStorage(directory).read(manifest.id, 'notes')).value.text, 'hello');
  await assert.rejects(api.storage.read({ namespace: 'example.other', key: 'notes' }), { code: 'PLUGIN_STORAGE_REQUEST_INVALID' });
  for (const key of ['../secrets', '/api', 'constructor', '__proto__']) await assert.rejects(api.storage.read(key), { code: 'PLUGIN_STORAGE_REQUEST_INVALID' });
});
test('CAS serializes parallel writes and conflicts never overwrite newer data', async (t) => {
  const { api } = await fixture(t);
  const writes = await Promise.allSettled([api.storage.write('notes', 'one', 0), api.storage.write('notes', 'two', 0)]);
  assert.equal(writes.filter((value) => value.status === 'fulfilled').length, 1);
  assert.equal(writes.find((value) => value.status === 'rejected').reason.code, 'PLUGIN_STORAGE_CONFLICT');
  assert.deepEqual(await api.storage.read('notes'), { revision: 1, value: 'one' });
});
test('revoke while queued prevents commit inside the canonical lock', async (t) => {
  const { api, host, directory, storage } = await fixture(t);
  let release; let entered;
  const start = new Promise((resolve) => { entered = resolve; });
  const waiting = withFileMutation(path.join(directory, manifest.id + '.json'), async () => {
    entered(); await new Promise((resolve) => { release = resolve; });
  });
  await start;
  const saving = api.storage.write('notes', 'never committed', 0); saving.catch(() => {});
  await new Promise((resolve) => setImmediate(resolve)); host.revoke(manifest.id); release(); await waiting;
  await assert.rejects(saving, { code: 'PLUGIN_PERMISSION_REVOKED' });
  assert.deepEqual(await storage.read(manifest.id, 'notes'), { revision: 0, value: null });
});
test('corrupt data is not reset and write failure leaves original file', async (t) => {
  const { api, directory } = await fixture(t);
  const file = path.join(directory, manifest.id + '.json'); await fs.writeFile(file, '{private-broken');
  await assert.rejects(api.storage.read('notes'), { code: 'PLUGIN_STORAGE_INVALID' });
  await assert.rejects(api.storage.write('notes', 'new', 0), { code: 'PLUGIN_STORAGE_INVALID' });
  assert.equal(await fs.readFile(file, 'utf8'), '{private-broken');
});
test('required backup failure cannot replace existing notes', async (t) => {
  const { api, directory } = await fixture(t);
  await api.storage.write('notes', 'preserved', 0);
  const file = path.join(directory, manifest.id + '.json'); const original = await fs.readFile(file, 'utf8');
  await fs.writeFile(path.join(directory, '.backups'), 'Synthetic backup failure');
  await assert.rejects(api.storage.write('notes', 'never saved', 1), { code: 'PLUGIN_STORAGE_FAILED' });
  assert.equal(await fs.readFile(file, 'utf8'), original);
});
test('JSON validation bounds values, depth, keys, namespace size and revisions', () => {
  for (const value of [undefined, Infinity, new Date(), { constructor: 'bad' }, Array(2)]) assert.throws(() => copyPluginStorageValue(value));
  const getter = {}; Object.defineProperty(getter, 'text', { enumerable: true, get() { throw new Error('getter invoked'); } });
  assert.throws(() => copyPluginStorageValue(getter)); assert.throws(() => copyPluginStorageValue('🌲'.repeat(2 * 1024 * 1024)), { code: 'PLUGIN_STORAGE_QUOTA' });
  const record = { schemaVersion: 1, revision: 0, values: {} };
  assert.throws(() => updatePluginStorageRecord(record, 'one', null, -1));
  assert.throws(() => updatePluginStorageRecord({ ...record, revision: Number.MAX_SAFE_INTEGER }, 'one', null, Number.MAX_SAFE_INTEGER));
  assert.throws(() => validatePluginStorageRecord({ ...record, extra: 'bad' }), { code: 'PLUGIN_STORAGE_INVALID' });
  const full = { ...record, values: Object.fromEntries(Array.from({ length: 32 }, (_, i) => ['key' + i, null])) };
  assert.equal(Object.keys(updatePluginStorageRecord(full, 'extra', null, 0).values).length, 33);
});
test('theme tokens are allowlisted and cannot carry URLs or user CSS', () => {
  assert.deepEqual(validatePluginTheme({ mode: 'light', reducedMotion: true, tokens: { '--md-sys-color-primary': 'rgb(1, 2, 3)' } }).mode, 'light');
  for (const tokens of [{ '--secret': 'value' }, { '--md-sys-color-primary': 'url(https://example.test)' }, { '--md-sys-color-primary': '#fff;display:none' }]) {
    assert.throws(() => validatePluginTheme({ mode: 'light', reducedMotion: false, tokens }), { code: 'PLUGIN_THEME_INVALID' });
  }
});
test('theme subscription is owned and revoked bindings cannot recover', async (t) => {
  const { api, host, listeners, setTheme } = await fixture(t); let events = 0;
  api.ui.subscribeTheme(() => { events += 1; });
  setTheme({ mode: 'light', reducedMotion: true, tokens: {} }); assert.equal(events, 1);
  assert.equal((await api.ui.getTheme()).mode, 'light'); host.revoke(manifest.id);
  assert.equal(listeners.size, 0); await host.disable(manifest.id);
  await assert.rejects(api.ui.getTheme(), { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
});
test('extension RPC is opt-in and uses existing bound grants, schema and fixed diagnostics', async (t) => {
  const { api } = await fixture(t); const ports = new MessageChannel(); const channel = 'b'.repeat(64);
  const broker = createPluginRpcBroker({ port: ports.port1, channel, context: api, allowExtensions: true });
  const client = createPluginRpcClient({ port: ports.port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); });
  assert.equal((await client.api.ui.getTheme()).mode, 'dark');
  assert.deepEqual(await client.api.storage.write('notes', 'hello', 0), { revision: 1, value: 'hello' });
  await assert.rejects(client.api.storage.write('notes', 'oops', 0), { code: 'PLUGIN_STORAGE_CONFLICT' });
  await assert.rejects(client.api.storage.read({ namespace: 'other' }), { code: 'PLUGIN_STORAGE_REQUEST_INVALID' });
});
test('document mode requires explicit risk acceptance and assets are UTF-8 bounded', () => {
  assert.throws(() => createDocumentPluginHost(), { code: 'PLUGIN_DOCUMENT_OPT_IN_REQUIRED' });
  for (const source of ['', '🌲'.repeat(8 * 1024 * 1024 + 1)]) assert.throws(() => validatePluginDocumentAssets(source), { code: 'PLUGIN_DOCUMENT_SOURCE_INVALID' });
  assert.throws(() => validatePluginDocumentAssets('export const activate=()=>{};', 'x'.repeat(32 * 1024 * 1024 + 1)));
});
