import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { validatePluginManifest } from '../src/core/plugins/manifest.js';
import { validatePluginPackage, readPluginPackageZip } from '../server/services/pluginPackageArchive.js';
import { createPluginPackageStore } from '../server/services/pluginPackageStore.js';
import { preparePluginPackage } from '../tools/plugin-dev/packageDirectory.js';
import { embedPluginAssetReferences } from '../src/core/plugins/packageAssets.js';
import { packageManifest, rawPackageZip } from './pluginPackageHelpers.js';

const manifest = (patch = {}) => packageManifest({ runtime: 'document', entry: { client: 'dist/plugin.js' }, handler: 'dist/handler.js', dataVersion: 1, ...patch });
const entries = [{ fileName: 'dist/handler.js', buffer: 'export function activate() {}' }];
const unifiedZip = (manifest, descriptor) => rawPackageZip([['manifest.json', JSON.stringify(manifest)],
  [manifest.entry.client, 'export function activate() {}'], ['dist/handler.js', entries[0].buffer],
  ...(descriptor ? [['bookbound-package.json', JSON.stringify(descriptor)]] : [])]);

test('unified manifest carries runtime, handler and detached declarative migrations without legacy descriptor', async () => {
  const raw = manifest({ dataVersion: 2, migrations: [{ from: 1, to: 2, operations: [{ op: 'default', key: 'inventory', value: { items: [1] } }] }] });
  const validated = validatePluginManifest(raw); validated.migrations[0].operations[0].value.items.push(2);
  assert.deepEqual(raw.migrations[0].operations[0].value.items, [1]);
  const pack = await validatePluginPackage(unifiedZip(raw));
  assert.equal(pack.descriptor.runtime, 'document'); assert.equal(pack.descriptor.handler, 'dist/handler.js');
  assert.equal(pack.descriptor.dataVersion, 2); assert.deepEqual(pack.descriptor.migrations, raw.migrations);
});

test('legacy descriptor remains supported but conflicting unified declarations fail closed', async () => {
  const descriptor = { packageVersion: 1, runtime: 'document', dataVersion: 1, handler: 'dist/handler.js' };
  assert.equal((await validatePluginPackage(unifiedZip(manifest(), descriptor))).handlerSource, entries[0].buffer);
  for (const patch of [{ runtime: 'worker' }, { dataVersion: 2 }, { handler: 'dist/other.js' }]) {
    await assert.rejects(validatePluginPackage(unifiedZip(manifest(), { ...descriptor, ...patch })), { code: 'PLUGIN_PACKAGE_INVALID' });
  }
});

test('unified metadata rejects authority, invalid migrations, unsafe handler and getters without execution', () => {
  for (const patch of [{ handler: '../handler.js' }, { runtime: 'worker' }, { connections: ['arbitrary-http'] }, { surfaces: ['unknown.surface'] },
    { migrations: [{ from: 1, to: 3, operations: [] }] }, { migrations: [{ from: 1, to: 2, operations: [{ op: 'remove', key: 'x', value: 2 }] }] }]) {
    assert.throws(() => validatePluginManifest(manifest(patch)), { code: 'PLUGIN_MANIFEST_INVALID' });
  }
  let reads = 0; const raw = manifest(); Object.defineProperty(raw, 'handler', { enumerable: true, get() { reads += 1; return 'dist/handler.js'; } });
  assert.throws(() => validatePluginManifest(raw)); assert.equal(reads, 0);
});

test('nested passive assets survive pack, install and restart with content integrity and document reference resolution', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-unified-assets-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const project = path.join(directory, 'project'); fs.mkdirSync(path.join(project, 'dist/assets/icons'), { recursive: true });
  fs.writeFileSync(path.join(project, 'manifest.json'), JSON.stringify(manifest()));
  fs.writeFileSync(path.join(project, 'dist/plugin.js'), 'export function activate() { return "./assets/icons/item.png"; }');
  fs.writeFileSync(path.join(project, 'dist/handler.js'), entries[0].buffer);
  fs.writeFileSync(path.join(project, 'dist/plugin.css'), 'body { background: url(assets/icons/item.png); }');
  const bytes = Buffer.from([137, 80, 78, 71]); fs.writeFileSync(path.join(project, 'dist/assets/icons/item.png'), bytes);
  const prepared = await preparePluginPackage(project);
  assert.deepEqual(readPluginPackageZip(prepared.buffer).get('dist/assets/icons/item.png'), bytes);
  const storeDirectory = path.join(directory, 'packages'); const store = createPluginPackageStore({ directory: storeDirectory });
  const review = await store.reviewLocal(prepared.buffer.toString('base64'));
  const item = await store.commit({ token: review.token, grants: [], acceptDocumentRisks: true });
  const reopened = createPluginPackageStore({ directory: storeDirectory }); const pack = reopened.openRuntime(item.id, item.digest, false);
  const rendered = embedPluginAssetReferences(pack.source, pack.css, pack.assets, pack.manifest.entry.client);
  assert.match(rendered.source, /data:image\/png;base64,iVBORw==/); assert.match(rendered.css, /data:image\/png;base64,iVBORw==/);
  reopened.closeRuntime(item.id, pack.token);
  const file = path.join(storeDirectory, `${item.id}.json`); const record = JSON.parse(fs.readFileSync(file));
  record.package.assets['dist/assets/icons/item.png'] += 'x'; fs.writeFileSync(file, JSON.stringify(record));
  assert.throws(() => reopened.list(), { code: 'PLUGIN_PACKAGE_STORAGE' });
});

test('asset directories never admit executable files or outside paths', async () => {
  for (const fileName of ['dist/assets/a.js', 'dist/assets/a.html', 'assets/a.png']) {
    await assert.rejects(validatePluginPackage(rawPackageZip([['manifest.json', JSON.stringify(packageManifest())],
      ['plugin.js', 'export function activate() {}'], [fileName, 'code']])), { code: 'PLUGIN_PACKAGE_INVALID' });
  }
});