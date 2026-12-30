import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import { validatePluginManifest } from '../src/core/plugins/manifest.js';
import { resolvePluginPackageDescriptor } from '../src/core/plugins/packageDescriptor.js';
import { pluginDocumentSurfaces } from '../src/core/plugins/surfaceContracts.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginPackageHost } from '../src/app/plugins/packageHost.js';
import { packageManifest, packageZip } from './pluginPackageHelpers.js';
import { validatePluginPackage } from '../server/services/pluginPackageArchive.js';

const manifest = (patch = {}) => packageManifest({ runtime: 'document', handler: 'handler.js',
  permissions: { required: ['ui.panel'], optional: [] }, surfaces: ['settings', 'chat.sidebar', 'chat.composer.bar'], ...patch });
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

test('slot removal and replacement abort pending document startup before waiting for ready', async (t) => {
  const panels = []; const workers = [];
  const host = createPluginPackageHost({ createHost: createPluginHost,
    chatContext: { getSelection: () => ({ revision: 0, cardId: null, chatFile: null }), readStatus: () => null },
    runtime: { async open(pack) { return { ...pack, token: 'token', source: 'panel', handlerSource: 'handler' }; },
      async close() {}, storage() {} },
    async createSandbox(options) { workers.push(options); return { ready: Promise.resolve(), close() {} }; },
    async createDocumentSandbox(options) {
      let rejectReady;
      const ready = new Promise((resolve, reject) => { rejectReady = reject; }); ready.catch(() => {});
      const close = () => rejectReady(new Error('closed during startup'));
      options.context.signal.addEventListener('abort', close, { once: true });
      panels.push(options); return { ready, close };
    } });
  t.after(() => host.shutdown());
  const raw = manifest(); const pack = { id: raw.id, manifest: raw, runtime: 'document', handler: raw.handler,
    digest: 'a'.repeat(64), grants: ['ui.panel'], blocked: false, acceptDocumentRisks: true };
  await host.syncPackages([pack]); await host.enable(pack.id);
  host.setPackageSlot(pack.id, {}, 'chat.sidebar'); await tick();
  assert.equal(panels.length, 1);
  host.setPackageSlot(pack.id, null, 'chat.sidebar');
  assert.equal(panels[0].context.signal.aborted, true);
  host.setPackageSlot(pack.id, {}, 'chat.sidebar'); await tick();
  assert.equal(panels.length, 2);
  host.setPackageSlot(pack.id, {}, 'chat.sidebar');
  assert.equal(panels[1].context.signal.aborted, true); await tick();
  assert.equal(panels.length, 3);
  host.setPackageSlot(pack.id, null, 'chat.sidebar'); await tick();
  assert.equal(panels[2].context.signal.aborted, true);
  for (const panel of panels) panel.onFault(new Error('late closed-session fault'));
  assert.equal(workers[0].context.signal.aborted, false);
  assert.equal(host.get(pack.id).state, 'active'); assert.equal(host.getDiagnostic(pack.id), null);
});

test('overlay slot removal clears handler-owned interactivity while retaining the handler', async (t) => {
  const workers = []; const panels = [];
  const host = createPluginPackageHost({ createHost: createPluginHost,
    chatContext: { getSelection: () => ({ revision: 0, cardId: null, chatFile: null }), readStatus: () => null },
    runtime: { async open(pack) { return { ...pack, token: 'token', source: 'panel', handlerSource: 'handler' }; },
      async close() {}, storage() {} },
    async createSandbox(options) { workers.push(options); return { ready: Promise.resolve(), close() {} }; },
    async createDocumentSandbox(options) { panels.push(options); return { ready: Promise.resolve(), close() {} }; } });
  t.after(() => host.shutdown());
  const raw = manifest({ surfaces: ['chat.overlay'] });
  const pack = { id: raw.id, manifest: raw, runtime: 'document', handler: raw.handler,
    digest: 'a'.repeat(64), grants: ['ui.panel'], blocked: false, acceptDocumentRisks: true };
  await host.syncPackages([pack]); await host.enable(pack.id);
  host.setPackageSlot(pack.id, {}, 'chat.overlay'); await tick();
  workers[0].context.documentSurfaces.setOverlayInteractive(true);
  assert.equal(host.listPackageSurfaces()[0].overlayInteractive, true);
  host.setPackageSlot(pack.id, null, 'chat.overlay');
  assert.equal(host.listPackageSurfaces()[0].overlayInteractive, false);
  assert.equal(panels[0].context.signal.aborted, true);
  assert.equal(workers[0].context.signal.aborted, false);
  host.setPackageSlot(pack.id, {}, 'chat.overlay'); await tick();
  assert.equal(host.listPackageSurfaces()[0].overlayInteractive, false);
  await host.syncPackages([{ ...pack, digest: 'b'.repeat(64) }]);
  assert.equal(workers[0].context.signal.aborted, true);
  assert.deepEqual(host.listPackageSurfaces(), []);
});

test('actual chat mounts document surface UI through a narrow app-owned context and bounded resize protocol', async () => {
  const read = (name) => fs.readFile(new URL(`../${name}`, import.meta.url), 'utf8');
  const [provider, viewport, ui, sandbox] = await Promise.all([
    read('src/app/AppShell/PluginUiProvider.jsx'), read('src/features/chat/ChatViewport.jsx'),
    read('src/ui/molecules/PluginDocumentSurfaces/PluginDocumentSurfaces.jsx'), read('src/app/plugins/documentSandbox.js'),
  ]);
  assert.match(provider, /PluginDocumentSurfaceContext\.Provider/);
  assert.match(provider, /setSlot:.*setPackageSlot/);
  assert.match(viewport, /PluginDocumentSurfaces surfaces=\{\['chat\.header\.hud', 'chat\.modal'\]\}/);
  assert.match(viewport, /PluginDocumentSurfaces surfaces=\{\['chat\.overlay'\]\}/);
  assert.match(viewport, /PluginDocumentSurfaces surfaces=\{\['chat\.sidebar', 'chat\.drawer'\]\}/);
  assert.match(viewport, /PluginDocumentSurfaces surfaces=\{\['chat\.composer\.bar'\]\}/);
  assert.doesNotMatch(viewport + ui, /pluginHostOwner|createPluginPackageHost|getHost\(/);
  assert.match(ui, /useSyncExternalStore/);
  assert.match(sandbox, /height < 32 \|\| height > 240/);
  assert.match(sandbox, /observer\?\.disconnect\(\)/);
});

test('document surface declarations are detached, unique, closed vocabulary and permission-bound', () => {
  const raw = manifest(); const parsed = validatePluginManifest(raw);
  parsed.surfaces.pop(); assert.equal(raw.surfaces.length, 3);
  assert.deepEqual(pluginDocumentSurfaces(packageManifest()), ['settings']);
  for (const patch of [{ surfaces: ['chat.sidebar', 'chat.sidebar'] }, { surfaces: ['unknown'] },
    { runtime: 'worker', handler: undefined }, { permissions: { required: [], optional: [] } }]) {
    assert.throws(() => validatePluginManifest(manifest(patch)), { code: 'PLUGIN_MANIFEST_INVALID' });
  }
  assert.equal(resolvePluginPackageDescriptor(validatePluginManifest(raw)).runtime, 'document');
  const noHandler = manifest(); delete noHandler.handler;
  assert.throws(() => resolvePluginPackageDescriptor(validatePluginManifest(noHandler)), { code: 'PLUGIN_PACKAGE_INVALID' });
});

test('ZIP installer preserves surface declarations and denies worker or handlerless chat locations', async () => {
  const raw = manifest();
  const zip = (value, descriptor) => packageZip({ manifest: value, descriptor,
    entries: [{ fileName: 'handler.js', buffer: 'export function activate() {}' }] });
  const pack = await validatePluginPackage(zip(raw));
  assert.deepEqual(pack.manifest.surfaces, raw.surfaces);
  assert.equal(pack.descriptor.handler, 'handler.js');
  const noHandler = manifest(); delete noHandler.handler;
  await assert.rejects(validatePluginPackage(zip(noHandler)), { code: 'PLUGIN_PACKAGE_INVALID' });
  await assert.rejects(validatePluginPackage(zip(raw, { packageVersion: 1, runtime: 'worker', dataVersion: 1 })),
    { code: 'PLUGIN_PACKAGE_INVALID' });
});

test('multiple document slots keep independent lifecycles and one handler; disable closes all and reopening does not enable', async (t) => {
  const workers = []; const panels = []; const closed = [];
  const host = createPluginPackageHost({ createHost: createPluginHost,
    chatContext: { getSelection: () => ({ revision: 0, cardId: null, chatFile: null }), readStatus: () => null },
    runtime: { async open(pack) { return { ...pack, token: 'token', source: 'panel', handlerSource: 'handler' }; },
      async close(id, token) { closed.push(token); }, storage() {} },
    async createSandbox(options) { workers.push(options); return { ready: Promise.resolve(), close() {} }; },
    async createDocumentSandbox(options) { panels.push(options); return { ready: Promise.resolve(), close() {} }; } });
  t.after(() => host.shutdown());
  const raw = manifest({ permissions: { required: [], optional: ['ui.panel'] } });
  const pack = { id: raw.id, manifest: raw, runtime: 'document', handler: raw.handler,
    digest: 'a'.repeat(64), grants: ['ui.panel'], blocked: false, acceptDocumentRisks: true };
  await host.syncPackages([pack]);
  assert.deepEqual(host.listPackageSurfaces(), []);
  const settings = {}; const sidebar = {}; const bar = {};
  host.setPackageSlot(pack.id, settings); host.setPackageSlot(pack.id, sidebar, 'chat.sidebar');
  await host.enable(pack.id); await tick();
  assert.equal(workers.length, 1); assert.equal(panels.length, 2);
  assert.deepEqual(panels.map((panel) => panel.context.surface), ['settings', 'chat.sidebar']);
  assert.equal(host.listPackageSurfaces().length, 3);
  host.setPackageSlot(pack.id, sidebar, 'chat.sidebar'); await tick(); assert.equal(panels.length, 2);
  host.setPackageSlot(pack.id, bar, 'chat.composer.bar'); await tick(); assert.equal(panels.length, 3);
  host.setPackageSlot(pack.id, null, 'chat.sidebar'); await tick();
  assert.equal(panels[1].context.signal.aborted, true);
  assert.equal(panels[0].context.signal.aborted, false); assert.equal(workers[0].context.signal.aborted, false);
  host.setPackageSlot(pack.id, {}, 'chat.modal'); await tick(); assert.equal(panels.length, 3);
  await host.disable(pack.id);
  assert.equal(panels[0].context.signal.aborted, true); assert.equal(panels[2].context.signal.aborted, true);
  assert.equal(workers[0].context.signal.aborted, true); assert.deepEqual(closed, ['token']);
  host.setPackageSlot(pack.id, {}, 'chat.sidebar'); await tick(); assert.equal(panels.length, 3);
  await host.enable(pack.id); await host.setSafeMode(true);
  assert.equal(workers[1].context.signal.aborted, true);
  assert.ok(panels.every((panel) => panel.context.signal.aborted));
  assert.deepEqual(host.listPackageSurfaces(), []);
  await host.setSafeMode(false); await host.enable(pack.id);
  await host.syncPackages([{ ...pack, grants: [] }]);
  assert.equal(workers[2].context.signal.aborted, true);
  assert.ok(panels.every((panel) => panel.context.signal.aborted));
  await host.enable(pack.id);
  const count = panels.length;
  host.setPackageSlot(pack.id, {}, 'chat.sidebar'); await tick();
  assert.equal(panels.length, count); assert.deepEqual(host.listPackageSurfaces(), []);
  await host.syncPackages([{ ...pack, digest: 'b'.repeat(64) }]);
  assert.equal(workers[3].context.signal.aborted, true);
  assert.ok(panels.every((panel) => panel.context.signal.aborted));
});