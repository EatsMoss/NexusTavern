import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { createPluginDocumentSurfaceHost } from '../src/core/plugins/documentSurfaces.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';
import { validatePluginManifest } from '../src/core/plugins/manifest.js';
import { packageManifest } from './pluginPackageHelpers.js';

function fixture(t) {
  const manifests = new Map(); const contexts = new Map();
  const surfaces = createPluginDocumentSurfaceHost({ getManifest: (id) => manifests.get(id) });
  const host = createPluginHost({ documentSurfaces: surfaces,
    chatContext: { getSelection: () => ({ revision: 0, cardId: null, chatFile: null }), readStatus: () => null } });
  t.after(() => host.shutdown());
  const add = async (id = 'fixture.overlay', declared = true, granted = true) => {
    const manifest = packageManifest({ id, runtime: 'document', handler: 'handler.js',
      surfaces: declared ? ['chat.overlay'] : ['settings'], permissions: { required: [], optional: ['ui.panel'] } });
    validatePluginManifest(manifest); manifests.set(id, manifest);
    host.register(manifest, { activate(context) { contexts.set(id, context.bindDocumentSurfaces(context)); } });
    host.setGrants(id, granted ? ['ui.panel'] : []); await host.enable(id);
    return contexts.get(id);
  };
  return { host, surfaces, add };
}

test('overlay requires declaration, grant and a boolean, defaults off and isolates packages', async (t) => {
  const { surfaces, add } = fixture(t);
  const api = await add(); const other = await add('fixture.other');
  const undeclared = await add('fixture.settings', false); const denied = await add('fixture.denied', true, false);
  assert.equal(surfaces.isOverlayInteractive('fixture.overlay'), false);
  assert.throws(() => undeclared.setOverlayInteractive(true), { code: 'PLUGIN_UI_SURFACE_INVALID' });
  assert.throws(() => denied.setOverlayInteractive(true), { code: 'PLUGIN_PERMISSION_DENIED' });
  for (const value of [null, 1, 'true', {}, undefined]) {
    assert.throws(() => api.setOverlayInteractive(value), { code: 'PLUGIN_UI_SURFACE_INVALID' });
  }
  let changes = 0; t.after(surfaces.subscribe(() => changes++));
  assert.equal(api.setOverlayInteractive(true), null); api.setOverlayInteractive(true);
  assert.equal(changes, 1);
  other.setOverlayInteractive(true); other.setOverlayInteractive(false);
  assert.equal(surfaces.isOverlayInteractive('fixture.overlay'), true);
  api.setOverlayInteractive(false); api.setOverlayInteractive(false);
  assert.equal(changes, 4);
});

for (const action of ['disable', 'revoke', 'safeMode', 'shutdown']) {
  test(`overlay resets on ${action} and stale API cannot capture clicks`, async (t) => {
    const { host, surfaces, add } = fixture(t); const api = await add(); api.setOverlayInteractive(true);
    if (action === 'safeMode') await host.setSafeMode(true);
    else if (action === 'shutdown') await host.shutdown();
    else await host[action]('fixture.overlay');
    assert.equal(surfaces.isOverlayInteractive('fixture.overlay'), false);
    assert.throws(() => api.setOverlayInteractive(true));
  });
}

test('private RPC toggles overlay and channel closure releases only its own capture', async (t) => {
  const { surfaces, add } = fixture(t); const api = await add(); const other = await add('fixture.other');
  const { port1, port2 } = new MessageChannel(); const channel = 'c'.repeat(64);
  const broker = createPluginRpcBroker({ port: port1, channel, context: {
    signal: new AbortController().signal, documentSurfaces: api,
    context: { getSelectedChat() {} }, commands: { stopSelectedChatGeneration() {} },
    events: { subscribeSelectedChat() { return () => {}; } },
  } });
  const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); });
  await assert.rejects(client.api.ui.setOverlayInteractive('true'), { code: 'PLUGIN_UI_SURFACE_INVALID' });
  assert.equal(await client.api.ui.setOverlayInteractive(true), null);
  assert.equal(surfaces.isOverlayInteractive('fixture.overlay'), true);
  await client.api.ui.setOverlayInteractive(false);
  assert.equal(surfaces.isOverlayInteractive('fixture.overlay'), false);
  await client.api.ui.setOverlayInteractive(true); other.setOverlayInteractive(true);
  broker.close();
  assert.equal(surfaces.isOverlayInteractive('fixture.overlay'), false);
  assert.equal(surfaces.isOverlayInteractive('fixture.other'), true);
});