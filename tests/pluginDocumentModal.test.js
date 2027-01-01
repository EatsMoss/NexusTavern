import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { createPluginDocumentSurfaceHost } from '../src/core/plugins/documentSurfaces.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';
import { packageManifest } from './pluginPackageHelpers.js';
import { createPluginPackageHost } from '../src/app/plugins/packageHost.js';

function fixture(t) {
  const manifests = new Map(); const contexts = new Map();
  const surfaces = createPluginDocumentSurfaceHost({ getManifest: (id) => manifests.get(id) });
  const host = createPluginHost({ documentSurfaces: surfaces,
    chatContext: { getSelection: () => ({ revision: 0, cardId: null, chatFile: null }), readStatus: () => null } });
  t.after(() => host.shutdown());
  const add = async (id = 'fixture.modal', declared = true, granted = true) => {
    const manifest = packageManifest({ id, runtime: 'document', handler: 'handler.js',
      surfaces: declared ? ['chat.modal'] : ['settings'], permissions: { required: [], optional: ['ui.panel'] } });
    manifests.set(id, manifest);
    host.register(manifest, { activate(context) { contexts.set(id, context.bindDocumentSurfaces(context)); } });
    host.setGrants(id, granted ? ['ui.panel'] : []); await host.enable(id);
    return contexts.get(id);
  };
  return { host, surfaces, add };
}

test('modal ownership is idempotent, declaration-bound, permission-bound and rejects payloads', async (t) => {
  const { surfaces, add } = fixture(t);
  const api = await add(); const other = await add('fixture.other');
  const undeclared = await add('fixture.settings', false); const denied = await add('fixture.denied', true, false);
  assert.throws(() => undeclared.openModal(), { code: 'PLUGIN_UI_SURFACE_INVALID' });
  assert.throws(() => denied.openModal(), { code: 'PLUGIN_PERMISSION_DENIED' });
  assert.throws(() => api.openModal({ html: '<script />' }), { code: 'PLUGIN_UI_SURFACE_INVALID' });
  let changes = 0; const stop = surfaces.subscribe(() => changes++); t.after(stop);
  assert.equal(api.openModal(), null); assert.equal(api.openModal(), null); assert.equal(changes, 1);
  assert.throws(() => other.openModal(), { code: 'PLUGIN_UI_SURFACE_BUSY' });
  surfaces.close('fixture.other'); assert.equal(surfaces.isOpen('fixture.modal'), true);
  surfaces.close('fixture.modal'); assert.equal(changes, 2);
  other.openModal(); assert.equal(surfaces.isOpen('fixture.other'), true);
});

for (const action of ['disable', 'revoke', 'safeMode', 'shutdown']) {
  test(`modal cleans up on ${action} and stale API cannot reopen`, async (t) => {
    const { host, surfaces, add } = fixture(t); const api = await add(); api.openModal();
    if (action === 'safeMode') await host.setSafeMode(true);
    else if (action === 'shutdown') await host.shutdown();
    else await host[action]('fixture.modal');
    assert.equal(surfaces.isOpen('fixture.modal'), false);
    assert.throws(() => api.openModal());
  });
}

test('installed handler opens modal; package replacement clears ownership and stale handler', async (t) => {
  const workers = [];
  const host = createPluginPackageHost({ createHost: createPluginHost,
    chatContext: { getSelection: () => ({ revision: 0, cardId: null, chatFile: null }), readStatus: () => null },
    runtime: { async open(pack) { return { ...pack, token: 'token', source: 'panel', handlerSource: 'handler' }; },
      async close() {}, storage() {} },
    async createSandbox(options) { workers.push(options); return { ready: Promise.resolve(), close() {} }; },
  });
  t.after(() => host.shutdown());
  const manifest = packageManifest({ runtime: 'document', handler: 'handler.js', surfaces: ['chat.modal'],
    permissions: { required: [], optional: ['ui.panel'] } });
  const pack = { id: manifest.id, manifest, runtime: 'document', handler: manifest.handler,
    digest: 'a'.repeat(64), grants: ['ui.panel'], blocked: false, acceptDocumentRisks: true };
  await host.syncPackages([pack]); await host.enable(pack.id);
  const api = workers[0].context.documentSurfaces;
  api.openModal(); assert.equal(host.listPackageSurfaces()[0].modalOpen, true);
  await host.syncPackages([{ ...pack, digest: 'b'.repeat(64) }]);
  assert.deepEqual(host.listPackageSurfaces(), []); assert.throws(() => api.openModal());
  await host.enable(pack.id); assert.equal(host.listPackageSurfaces()[0].modalOpen, false);
});

test('real private RPC carries named modals, updates modalId and closes without a technical launcher', async (t) => {
  const { surfaces, add } = fixture(t); const api = await add();
  const { port1, port2 } = new MessageChannel(); const channel = 'c'.repeat(64);
  const broker = createPluginRpcBroker({ port: port1, channel, context: {
    signal: new AbortController().signal, documentSurfaces: api,
    context: { getSelectedChat() {} }, commands: { stopSelectedChatGeneration() {} },
    events: { subscribeSelectedChat() { return () => {}; } },
  } });
  const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); });
  await assert.rejects(client.api.ui.openModal({ html: '<script />' }), { code: 'PLUGIN_UI_SURFACE_INVALID' });
  assert.equal(surfaces.isOpen('fixture.modal'), false);
  const changes = [];
  const stop = await client.api.ui.subscribeModal((value) => changes.push(value)); t.after(stop);
  assert.equal(await client.api.ui.openModal(), null);
  assert.equal(client.api.ui.modalId, 'default');
  assert.equal(surfaces.isOpen('fixture.modal'), true);
  await client.api.ui.openModal({ id: 'inventory', title: 'Inventory', size: 'lg' });
  assert.deepEqual(surfaces.getModal('fixture.modal'), { id: 'inventory', title: 'Inventory', size: 'lg' });
  assert.equal(client.api.ui.modalId, 'inventory');
  await client.api.ui.openModal({ id: 'notes', title: 'Notes', size: 'sm' });
  assert.equal(client.api.ui.modalId, 'notes');
  assert.equal(await client.api.ui.closeModal(), null);
  assert.equal(client.api.ui.modalId, null);
  assert.equal(surfaces.isOpen('fixture.modal'), false);
  assert.deepEqual(changes.map((value) => value?.id ?? null), ['default', 'inventory', 'notes', null]);
});

test('named modal validation and close retain host ownership and idempotence', async (t) => {
  const { surfaces, add } = fixture(t); const api = await add(); const other = await add('fixture.other');
  for (const options of [null, [], { id: '' }, { id: 'Bad ID' }, { size: 'full' }, { title: 42 }]) {
    assert.throws(() => api.openModal(options), { code: 'PLUGIN_UI_SURFACE_INVALID' });
  }
  api.openModal({ id: 'notes_2', title: 'Notes', size: 'xl' });
  other.closeModal(); assert.equal(surfaces.isOpen('fixture.modal'), true);
  assert.deepEqual(api.getModal(), { id: 'notes_2', title: 'Notes', size: 'xl' });
  api.closeModal(); api.closeModal(); assert.equal(api.getModal(), null);
});