import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createPluginPackageStore } from '../server/services/pluginPackageStore.js';
import { readPluginPackageZip, validatePluginPackage } from '../server/services/pluginPackageArchive.js';
import { comparePluginVersions, pluginPackageDiagnostic, PLUGIN_PACKAGE_MAX_BYTES } from '../src/core/plugins/packageContracts.js';
import { packageZip, rawPackageZip, packageManifest } from './pluginPackageHelpers.js';
import { packagePluginDirectory } from '../tools/plugin-dev/package.js';
import writeFileAtomic from 'write-file-atomic';

function setup(t, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bb packages portable '));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return { directory, store: createPluginPackageStore({ directory, ...options }) };
}
const localReview = (store, options) => store.reviewLocal(packageZip(options).toString('base64'));
const install = async (store, options, grants = []) => {
  const review = await localReview(store, options); return store.commit({ token: review.token, grants });
};

test('strict package ZIP accepts stored/deflated ESM without executing it', async () => {
  for (const compress of [false, true]) {
    const pack = await validatePluginPackage(packageZip({ source: 'globalThis.__PL7_CANARY__ = true; export function activate() {}', compress }));
    assert.equal(pack.manifest.id, 'fixture.package'); assert.equal(globalThis.__PL7_CANARY__, undefined);
  }
  const manifest = packageManifest({ entry: { client: 'dist/plugin.js' } });
  const pack = await validatePluginPackage(rawPackageZip([['manifest.json', JSON.stringify(manifest)], ['dist/', ''], ['dist/plugin.js', 'export function activate() {}']]));
  assert.equal(pack.manifest.entry.client, 'dist/plugin.js');
});
test('document package validates and retains an independent bounded worker entry without executing it', async (t) => {
  const { store, directory } = setup(t);
  const handlerSource = 'globalThis.__HANDLER_CANARY__ = true; export function activate() {}';
  const descriptor = { packageVersion: 1, runtime: 'document', dataVersion: 1, handler: 'handler.js' };
  const options = { descriptor, entries: [{ fileName: 'handler.js', buffer: handlerSource }] };
  const pack = await validatePluginPackage(packageZip(options));
  assert.equal(pack.handlerSource, handlerSource); assert.equal(globalThis.__HANDLER_CANARY__, undefined);
  const review = await localReview(store, options);
  const installed = await store.commit({ token: review.token, grants: [], acceptDocumentRisks: true });
  assert.equal(installed.handler, 'handler.js');
  const reopened = createPluginPackageStore({ directory });
  const runtime = reopened.openRuntime(installed.id, installed.digest, false);
  assert.equal(runtime.handlerSource, handlerSource); reopened.closeRuntime(installed.id, runtime.token);
  const project = path.join(directory, 'author'); fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'manifest.json'), JSON.stringify(packageManifest()));
  fs.writeFileSync(path.join(project, 'bookbound-package.json'), JSON.stringify(descriptor));
  fs.writeFileSync(path.join(project, 'plugin.js'), 'export function activate() {}');
  fs.writeFileSync(path.join(project, 'handler.js'), handlerSource);
  const output = path.join(directory, 'release.zip'); await packagePluginDirectory(project, output);
  assert.equal((await validatePluginPackage(fs.readFileSync(output))).handlerSource, handlerSource);
  for (const handler of ['../handler.js', '/handler.js', 'plugin.js', 3, 'handler.css']) {
    await assert.rejects(validatePluginPackage(packageZip({ descriptor: { ...descriptor, handler } })));
  }
  await assert.rejects(validatePluginPackage(packageZip({ descriptor })), { code: 'PLUGIN_PACKAGE_INVALID' });
  await assert.rejects(validatePluginPackage(packageZip({ ...options, descriptor: { ...descriptor, runtime: 'worker' } })), { code: 'PLUGIN_PACKAGE_INVALID' });
  await assert.rejects(validatePluginPackage(packageZip({ descriptor, entries: [{ fileName: 'handler.js', buffer: 'export function activate() { import("secret"); }' }] })), { code: 'PLUGIN_PACKAGE_SOURCE' });
});

for (const name of ['../plugin.js', '/plugin.js', 'a\\plugin.js', 'C:plugin.js', 'con.js', 'a//b.js', 'a/./b.js', 'a/../b.js', 'a./b.js', 'a%2fb.js']) {
  test(`strict ZIP denies unsafe path ${name}`, () => assert.throws(() => readPluginPackageZip(rawPackageZip([[name, 'code']])), { code: 'PLUGIN_PACKAGE_UNSAFE' }));
}
test('strict ZIP denies CRC damage, duplicate case, prefix collision, local mismatch, links, encryption and truncation', () => {
  const duplicate = rawPackageZip([['plugin.js', 'x'], ['PLUGIN.js', 'x']]);
  assert.throws(() => readPluginPackageZip(duplicate), { code: 'PLUGIN_PACKAGE_UNSAFE' });
  assert.throws(() => readPluginPackageZip(rawPackageZip([['a', 'x'], ['a/b', 'x']])), { code: 'PLUGIN_PACKAGE_UNSAFE' });
  const good = packageZip(); const central = good.readUInt32LE(good.length - 6);
  for (const mutate of [(buffer) => buffer.writeUInt16LE(1, 6), (buffer) => buffer.writeUInt32LE(0xa0000000, central + 38),
    (buffer) => { buffer[30] ^= 1; }, (buffer) => { buffer[30 + buffer.readUInt16LE(26)] ^= 1; }]) {
    const buffer = Buffer.from(good); mutate(buffer); assert.throws(() => readPluginPackageZip(buffer));
  }
  assert.throws(() => readPluginPackageZip(good.subarray(0, good.length - 2)));
  assert.throws(() => readPluginPackageZip(Buffer.alloc(PLUGIN_PACKAGE_MAX_BYTES + 1)), { code: 'PLUGIN_PACKAGE_LIMIT' });
});
for (const source of ['import x from "secret"; export function activate() {}', 'export function activate() { import("secret"); }',
  'export function activate() { import /* bypass */ ("secret"); }', 'export function activate() { import // bypass\n ("secret"); }',
  'export const other = 1;', 'export function activate( {}']) {
  test('non-self-contained or invalid ESM is rejected before evaluation: ' + source.slice(0, 35), async () => {
    await assert.rejects(validatePluginPackage(packageZip({ source })), { code: 'PLUGIN_PACKAGE_SOURCE' });
  });
}
test('unsupported capability and unexpected executable assets are rejected', async () => {
  await assert.rejects(validatePluginPackage(packageZip({ manifest: packageManifest({ permissions: { required: ['text.permanent'], optional: [] } }) })), { code: 'PLUGIN_PACKAGE_UNSUPPORTED' });
  await assert.rejects(validatePluginPackage(packageZip({ entries: [{ fileName: 'postinstall.js', buffer: 'code' }] })), { code: 'PLUGIN_PACKAGE_INVALID' });
});
test('portable store is inert, installs disabled and survives recreation without Vite or source imports', async (t) => {
  const { store, directory } = setup(t); assert.deepEqual(store.list(), []); assert.equal(fs.readdirSync(directory).length, 0);
  const installed = await install(store); assert.equal(installed.manifest.version, '1.0.0'); assert.equal(installed.origin.type, 'local');
  const second = createPluginPackageStore({ directory }); assert.deepEqual(second.list(), [installed]);
  const runtime = second.openRuntime(installed.id, installed.digest, false); assert.equal(runtime.source, 'export function activate() {}');
  second.closeRuntime(installed.id, runtime.token);
});
test('permissions and document risk require explicit confirmation; rejected review does not write', async (t) => {
  const { store } = setup(t);
  const review = await localReview(store, { manifest: packageManifest({ permissions: { required: ['ui.panel'], optional: ['storage.read'] } }) });
  assert.equal(review.runtime, 'document');
  await assert.rejects(store.commit({ token: review.token, grants: ['ui.panel'] }), { code: 'PLUGIN_PACKAGE_GRANTS' });
  await assert.rejects(store.commit({ token: review.token, grants: [], acceptDocumentRisks: true }), { code: 'PLUGIN_PACKAGE_GRANTS' });
  assert.equal(store.list().length, 0);
  const installed = await store.commit({ token: review.token, grants: ['ui.panel'], acceptDocumentRisks: true });
  assert.deepEqual(installed.grants, ['ui.panel']);
});
test('CAS update rejects stale review and same/lower/changed identity, retaining the original', async (t) => {
  const { store } = setup(t); const installed = await install(store);
  const first = await localReview(store, { manifest: packageManifest({ version: '1.1.0' }) });
  const second = await localReview(store, { manifest: packageManifest({ version: '1.2.0' }) });
  await store.commit({ token: first.token, grants: [] });
  await assert.rejects(store.commit({ token: second.token, grants: [] }), { code: 'PLUGIN_PACKAGE_CONFLICT' });
  for (const version of ['1.0.0', '0.9.0']) await assert.rejects(localReview(store, { manifest: packageManifest({ version }) }), { code: 'PLUGIN_PACKAGE_IDENTITY' });
  const sameLocal = await localReview(store, { manifest: packageManifest({ version: '1.1.0' }) });
  assert.equal(sameLocal.manifest.version, '1.1.0');
  assert.equal(store.list()[0].manifest.version, '1.1.0'); assert.notEqual(store.list()[0].digest, installed.digest);
});
test('storage uses package-bound grants, revisions and token; revoked grants and safe mode fail closed', async (t) => {
  const { store } = setup(t);
  const installed = await install(store, { manifest: packageManifest({ permissions: { required: ['ui.panel', 'storage.read', 'storage.write'], optional: [] } }) }, [] ).catch(() => null);
  assert.equal(installed, null);
  const review = await localReview(store, { manifest: packageManifest({ permissions: { required: ['ui.panel', 'storage.read', 'storage.write'], optional: [] } }) });
  const item = await store.commit({ token: review.token, grants: ['ui.panel', 'storage.read', 'storage.write'], acceptDocumentRisks: true });
  const runtime = store.openRuntime(item.id, item.digest, false);
  const written = await store.runtimeStorage(item.id, { token: runtime.token, operation: 'write', key: 'notes', revision: 0, value: 'draft' });
  assert.equal(written.revision, 1);
  await assert.rejects(store.runtimeStorage(item.id, { token: runtime.token, operation: 'write', key: 'notes', revision: 0, value: 'lost' }), { code: 'PLUGIN_STORAGE_CONFLICT' });
  store.closeRuntime(item.id, runtime.token);
  await store.permissions(item.id, { revision: item.revision, grants: [] });
  assert.throws(() => store.openRuntime(item.id, item.digest, true), { code: 'PLUGIN_PACKAGE_BUSY' });
  await assert.rejects(store.runtimeStorage(item.id, { token: runtime.token, operation: 'read', key: 'notes' }), { code: 'PLUGIN_PACKAGE_CONFLICT' });
  assert.equal(store.exportData(item.id).data.values.notes, 'draft');
});
test('update waits for all tab cleanup and blocked tokens cannot write; no acknowledgement keeps old code', async (t) => {
  const { store } = setup(t, { quiescenceMs: 100 }); const item = await install(store);
  const runtime = store.openRuntime(item.id, item.digest, false);
  const candidate = await localReview(store, { manifest: packageManifest({ version: '2.0.0' }) });
  const pending = store.commit({ token: candidate.token, grants: [] });
  await new Promise((resolve) => setTimeout(resolve, 10)); assert.equal(store.list()[0].blocked, true);
  assert.throws(() => store.openRuntime(item.id, item.digest, false), { code: 'PLUGIN_PACKAGE_BUSY' });
  await assert.rejects(pending, { code: 'PLUGIN_PACKAGE_BUSY' }); assert.equal(store.list()[0].manifest.version, '1.0.0');
  const commit = store.commit({ token: candidate.token, grants: [] });
  setTimeout(() => store.closeRuntime(item.id, runtime.token), 10);
  assert.equal((await commit).manifest.version, '2.0.0');
});
test('migration, export, retain and delete touch only the selected namespace and backup whole envelope', async (t) => {
  const { store, directory } = setup(t); const item = await install(store);
  const file = path.join(directory, `${item.id}.json`); const record = JSON.parse(fs.readFileSync(file));
  record.data.values.old = 'saved'; fs.writeFileSync(file, JSON.stringify(record));
  await install(store, { manifest: packageManifest({ id: 'fixture.neighbor' }) });
  const descriptor = { packageVersion: 1, runtime: 'worker', dataVersion: 2, migrations: [{ from: 1, to: 2, operations: [{ op: 'rename', key: 'old', to: 'notes' }] }] };
  const updated = await install(store, { manifest: packageManifest({ version: '2.0.0' }), descriptor });
  assert.deepEqual(store.exportData(item.id).data.values, { notes: 'saved' });
  const backups = fs.readdirSync(path.join(directory, '.backups'));
  assert.ok(backups.length);
  assert.ok(backups.some((name) => JSON.parse(fs.readFileSync(path.join(directory, '.backups', name))).data.values.old === 'saved'));
  await store.remove(item.id, { revision: updated.revision, data: 'retain' });
  assert.equal(store.list().find((entry) => entry.id === item.id).retained, true);
  assert.equal(store.exportData(item.id).data.values.notes, 'saved');
  await store.remove(item.id, { revision: updated.revision + 1, data: 'delete' });
  assert.deepEqual(store.exportData(item.id).data.values, {}); assert.equal(store.list().find((entry) => entry.id === 'fixture.neighbor').manifest.version, '1.0.0');
});
test('missing migration, corrupt record, denied owner and atomic failure preserve installed bytes', async (t) => {
  const { store, directory } = setup(t); const item = await install(store); const file = path.join(directory, `${item.id}.json`);
  const original = fs.readFileSync(file);
  await assert.rejects(localReview(store, { manifest: packageManifest({ version: '2.0.0' }), descriptor: { packageVersion: 1, runtime: 'worker', dataVersion: 2 } }), { code: 'PLUGIN_PACKAGE_MIGRATION' });
  const broken = createPluginPackageStore({ directory, write: async () => { throw new Error('private path'); } });
  const review = await localReview(broken, { manifest: packageManifest({ version: '2.0.0' }) });
  await assert.rejects(broken.commit({ token: review.token, grants: [] })); assert.deepEqual(fs.readFileSync(file), original);
  await assert.rejects(store.remove(item.id, { revision: item.revision, data: 'delete' }, () => false), { code: 'PLUGIN_MANAGER_OWNER_ONLY' });
  fs.writeFileSync(file, '{broken'); assert.throws(() => store.list(), { code: 'PLUGIN_PACKAGE_STORAGE' });
  assert.equal(fs.readFileSync(file, 'utf8'), '{broken');
  assert.equal(pluginPackageDiagnostic(new Error('secret path')).error.includes('secret'), false);
});
test('SemVer handles numeric and string prereleases without downgrade or metadata-only update', () => {
  assert.equal(comparePluginVersions('1.0.0', '1.0.0+build'), 0);
  assert.equal(comparePluginVersions('1.0.0', '1.0.0-rc.1'), 1);
  assert.equal(comparePluginVersions('1.0.0-rc.10', '1.0.0-rc.2'), 1);
  assert.equal(comparePluginVersions('1.0.0-a.1', '1.0.0-a.x'), -1);
});
test('author packer preserves nested built assets, never executes scripts and refuses overwrites', async (t) => {
  const { directory } = setup(t); const project = path.join(directory, 'author project'); fs.mkdirSync(path.join(project, 'dist'), { recursive: true });
  const manifest = packageManifest({ entry: { client: 'dist/plugin.js' }, permissions: { required: ['ui.panel'], optional: [] } });
  fs.writeFileSync(path.join(project, 'manifest.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(project, 'dist', 'plugin.js'), 'globalThis.__PL7_PACK_CANARY__ = true; export function activate() {}');
  fs.writeFileSync(path.join(project, 'dist', 'plugin.css'), 'body { margin: 0; }');
  fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ scripts: { postinstall: 'throw private-canary' } }));
  const output = path.join(directory, 'release.zip'); const result = await packagePluginDirectory(project, output);
  assert.equal(result.ok, true); assert.equal(globalThis.__PL7_PACK_CANARY__, undefined);
  const pack = await validatePluginPackage(fs.readFileSync(output)); assert.equal(pack.css, 'body { margin: 0; }');
  await assert.rejects(packagePluginDirectory(project, output), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(path.join(project, 'dist', 'plugin.js'), 'utf8').includes('__PL7_PACK_CANARY__'), true);
});
test('author packer rejects incompatible permissions, unbundled imports and incomplete migrations before writing', async (t) => {
  const { directory } = setup(t);
  const output = path.join(directory, 'release.zip');
  const write = (file, value) => fs.writeFileSync(path.join(directory, file), value);
  const reject = async (code) => {
    await assert.rejects(packagePluginDirectory(directory, output), { code });
    assert.equal(fs.existsSync(output), false);
  };
  write('manifest.json', JSON.stringify(packageManifest({ permissions: { required: ['text.permanent'] } })));
  write('plugin.js', 'export function activate() {}');
  await reject('PLUGIN_PACKAGE_UNSUPPORTED');
  write('manifest.json', JSON.stringify(packageManifest()));
  write('plugin.js', "import 'not-bundled'; export function activate() {}");
  await reject('PLUGIN_PACKAGE_SOURCE');
  write('plugin.js', 'export function activate() {}');
  write('bookbound-package.json', JSON.stringify({ packageVersion: 1, runtime: 'worker', dataVersion: 2 }));
  await reject('PLUGIN_PACKAGE_MIGRATION');
});

test('restart refuses silently modified installed executable content', async (t) => {
  const { store, directory } = setup(t); const item = await install(store); const file = path.join(directory, `${item.id}.json`);
  const record = JSON.parse(fs.readFileSync(file)); record.package.source = 'export function activate() { throw 1; }';
  fs.writeFileSync(file, JSON.stringify(record));
  assert.throws(() => createPluginPackageStore({ directory }).list(), { code: 'PLUGIN_PACKAGE_STORAGE' });
  assert.equal(JSON.parse(fs.readFileSync(file)).package.source, record.package.source);
});
test('atomic retries recheck owner cancellation and preserve the installed envelope', async (t) => {
  const { store, directory } = setup(t); const item = await install(store);
  const file = path.join(directory, `${item.id}.json`); const original = fs.readFileSync(file);
  let allowed = true; let attempts = 0;
  const retrying = createPluginPackageStore({ directory, atomicWrite() {
    attempts += 1; allowed = false; throw Object.assign(new Error('Synthetic contention'), { code: 'EPERM' });
  } });
  const candidate = await localReview(retrying, { manifest: packageManifest({ version: '2.0.0' }) });
  await assert.rejects(retrying.commit({ token: candidate.token, grants: [] }, () => allowed), { code: 'PLUGIN_MANAGER_OWNER_ONLY' });
  assert.equal(attempts, 1); assert.deepEqual(fs.readFileSync(file), original);
  assert.equal(retrying.list()[0].blocked, false);
  const backups = fs.readdirSync(path.join(directory, '.backups')).filter((name) => name.endsWith('.json'));
  assert.ok(backups.some((name) => fs.readFileSync(path.join(directory, '.backups', name)).equals(original)));
});
test('storage retries recheck runtime authorization before replacing data', async (t) => {
  let allowed = true; let attempts = 0; let contend = false;
  const { store, directory } = setup(t, { atomicWrite(...args) {
    if (!contend) return writeFileAtomic(...args);
    attempts += 1; allowed = false; throw Object.assign(new Error('Synthetic contention'), { code: 'EBUSY' });
  } });
  const review = await localReview(store, { manifest: packageManifest({ permissions: { required: ['ui.panel', 'storage.write'], optional: [] } }) });
  const item = await store.commit({ token: review.token, grants: ['ui.panel', 'storage.write'], acceptDocumentRisks: true });
  const runtime = store.openRuntime(item.id, item.digest, false); const file = path.join(directory, `${item.id}.json`);
  const original = fs.readFileSync(file); contend = true;
  await assert.rejects(store.runtimeStorage(item.id, { token: runtime.token, operation: 'write', key: 'notes', value: 'lost', revision: 0 },
    () => allowed), { code: 'PLUGIN_MANAGER_OWNER_ONLY' });
  assert.equal(attempts, 1); assert.deepEqual(fs.readFileSync(file), original);
  store.closeRuntime(item.id, runtime.token);
});
test('legacy records without a content digest fail closed and remain untouched', async (t) => {
  const { store, directory } = setup(t); const item = await install(store); const file = path.join(directory, `${item.id}.json`);
  const record = JSON.parse(fs.readFileSync(file)); delete record.package.contentDigest;
  fs.writeFileSync(file, JSON.stringify(record)); const original = fs.readFileSync(file);
  assert.throws(() => createPluginPackageStore({ directory }).list(), { code: 'PLUGIN_PACKAGE_STORAGE' });
  assert.deepEqual(fs.readFileSync(file), original);
});
