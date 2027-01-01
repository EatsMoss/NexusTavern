import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginPackageHost } from '../src/app/plugins/packageHost.js';
import { packageManifest } from './pluginPackageHelpers.js';
import { createPluginBeforeSendHost } from '../src/core/plugins/beforeSend.js';
import { createPluginMessageRendererHost } from '../src/core/plugins/messageRenderers.js';

const chatContext = { getSelection: () => ({ revision: 0, cardId: null, chatFile: null }), readStatus: () => null };
const item = (id = 'fixture.package-host') => ({ id, manifest: packageManifest({ id, permissions: { required: [], optional: ['context.chat.read'] } }),
  digest: 'a'.repeat(64), runtime: 'worker', grants: [], blocked: false, acceptDocumentRisks: false });

for (const operation of ['update', 'revoke', 'safeMode']) {
  test(`package island startup is cancelled by ${operation} without reviving stale client sessions`, async (t) => {
    const context = { getSelection: () => ({ revision: 1, cardId: 'Card.png', chatFile: 'chat.jsonl' }),
      readStatus: () => ({ loading: false }),
      readMessage: () => ({ id: 'opaque-message', role: 'assistant', text: 'Source', variantId: 'variant', revision: 1 }) };
    const messageRenderers = createPluginMessageRendererHost({ chatContext: context });
    let worker; let client; let finish; let closes = 0;
    const host = createPluginPackageHost({ createHost: createPluginHost, chatContext: context, messageRenderers,
      runtime: { async open(pack) { return { ...pack, token: 'token', source: 'client', handlerSource: 'handler', css: '' }; },
        async close() {}, storage() {} },
      async createSandbox(options) { worker = options.context; return { ready: Promise.resolve(), close() {} }; },
      createDocumentSandbox(options) { client = options;
        return new Promise((resolve) => { finish = () => resolve({ ready: Promise.resolve(), close() { closes += 1; } }); }); },
    });
    t.after(() => host.shutdown());
    const pack = { ...item(), runtime: 'document', handler: 'handler.js', acceptDocumentRisks: true,
      manifest: packageManifest({ id: 'fixture.package-host', runtime: 'document', handler: 'handler.js',
        permissions: { required: ['text.display', 'ui.panel'], optional: [] } }), grants: ['text.display', 'ui.panel'] };
    await host.syncPackages([pack]); await host.enable(pack.id);
    worker.messageRenderers.register({ id: 'rich' });
    const pending = messageRenderers.render('internal-card', 'Source'); const task = worker.messageRenderers.next();
    worker.messageRenderers.result(task.id, { html: 'Fallback', island: true }); const view = await pending;
    host.mountMessageIsland(view.token, pack.id, {});
    assert.equal(client.context.surface, 'message.island'); assert.equal(client.context.message.id, 'opaque-message');
    assert.equal(client.context.message.rendererId, 'rich');
    if (operation === 'update') await host.syncPackages([{ ...pack, digest: 'b'.repeat(64) }]);
    else if (operation === 'revoke') host.revoke(pack.id, 'ui.panel');
    else await host.setSafeMode(true);
    assert.equal(client.context.signal.aborted, true);
    finish(); await new Promise((resolve) => setImmediate(resolve)); assert.equal(closes, 1);
    assert.throws(() => host.mountMessageIsland(view.token, pack.id, {}));
  });
}

test('panel and handler before-send bindings register independently and panel closure retains the handler', async (t) => {
  const context = { ...chatContext, getSelection: () => ({ revision: 1, cardId: 'Card.png', chatFile: 'chat.jsonl' }) };
  const beforeSend = createPluginBeforeSendHost({ chatContext: context }); const workers = []; const panels = [];
  const host = createPluginPackageHost({ createHost: createPluginHost, chatContext: context, beforeSend,
    runtime: { async open(pack) { return { ...pack, token: 'token', source: 'export function activate() {}', handlerSource: 'export function activate() {}' }; },
      async close() {}, storage() { throw new Error('No storage expected'); } },
    async createSandbox(options) { workers.push(options); return { ready: Promise.resolve(), close() {} }; },
    async createDocumentSandbox(options) { panels.push(options); return { ready: Promise.resolve(), close() {} }; },
  });
  t.after(() => host.shutdown());
  const pack = item('fixture.send-bindings'); pack.runtime = 'document'; pack.handler = 'dist/handler.js'; pack.acceptDocumentRisks = true;
  pack.manifest = packageManifest({ id: pack.id, runtime: 'document', handler: pack.handler,
    permissions: { required: ['messages.send.intercept'], optional: [] } }); pack.grants = ['messages.send.intercept'];
  await host.syncPackages([pack]); host.setPackageSlot(pack.id, {}); await host.enable(pack.id);
  const worker = workers[0].context.chat; const panel = panels[0].context.chat;
  assert.notEqual(worker, panel); worker.register(); panel.register();
  const input = { text: 'hello', mode: 'reply', attachments: [] };
  const work = beforeSend.intercept(input); const first = worker.next(); worker.result(first.id, { text: 'worker' });
  await new Promise((resolve) => setImmediate(resolve));
  const second = panel.next(); assert.equal(second.input.text, 'worker'); panel.result(second.id, { text: 'panel' });
  assert.deepEqual(await work, { text: 'panel', cancel: false });
  host.setPackageSlot(pack.id, null); await new Promise((resolve) => setImmediate(resolve));
  assert.equal(panels[0].context.signal.aborted, true);
  const later = beforeSend.intercept(input); const call = worker.next(); worker.result(call.id, { text: 'still active' });
  assert.deepEqual(await later, { text: 'still active', cancel: false });
  await host.disable(pack.id); assert.deepEqual(await beforeSend.intercept(input), { text: 'hello', cancel: false });
});
function setup(t) {
  const calls = []; const closed = [];
  const host = createPluginPackageHost({ createHost: createPluginHost, chatContext,
    runtime: { async open(pack) { return { ...pack, token: `token-${calls.length}`, source: 'export function activate() {}', css: '' }; },
      async close(id, token) { closed.push({ id, token }); }, storage() { throw new Error('No storage expected'); } },
    async createSandbox(options) { const call = { ...options, closed: false }; calls.push(call);
      return { ready: Promise.resolve(), close() { call.closed = true; } }; },
  });
  t.after(() => host.shutdown()); return { host, calls, closed };
}

test('package global storage emits after authorized success but not reads, failed CAS or disable', async (t) => {
  let context; let revision = 0; let pending;
  const host = createPluginPackageHost({ createHost: createPluginHost, chatContext,
    runtime: { async open(pack) { return { ...pack, token: 'token', source: 'export function activate() {}', css: '' }; },
      async close() {}, async storage(id, request) {
        if (request.operation === 'read') return { revision, value: null };
        if (request.revision !== revision) throw Object.assign(new Error('conflict'), { code: 'PLUGIN_STORAGE_CONFLICT' });
        if (pending) await pending;
        return { revision: ++revision, value: request.value };
      } },
    async createSandbox(options) { context = options.context; return { ready: Promise.resolve(), close() {} }; },
  });
  t.after(() => host.shutdown());
  const pack = item(); pack.manifest.permissions.optional = ['storage.read', 'storage.write']; pack.grants = ['storage.read', 'storage.write'];
  await host.syncPackages([pack]); await host.enable(pack.id);
  const changes = []; context.events.onStorageChanged((change) => changes.push(change));
  await context.storage.read('item'); assert.equal(changes.length, 0);
  await context.storage.write('item', 'sword', 0);
  assert.deepEqual(changes, [{ scope: 'global', key: 'item', revision: 1 }]);
  await assert.rejects(context.storage.write('item', 'shield', 0), { code: 'PLUGIN_STORAGE_CONFLICT' });
  assert.equal(changes.length, 1);
  let release; pending = new Promise((resolve) => { release = resolve; });
  const write = context.storage.write('item', 'shield', 1); write.catch(() => {});
  await new Promise((resolve) => setImmediate(resolve));
  const disabled = host.disable(pack.id); release(); await disabled; await assert.rejects(write);
  assert.equal(changes.length, 1);
});

test('package synchronization is inert and detached; grants and replacement stop only the selected instance', async (t) => {
  const { host, calls, closed } = setup(t); const first = item(); const neighbor = item('fixture.package-neighbor');
  await host.syncPackages([first, neighbor]); first.grants.push('context.chat.read');
  assert.deepEqual(host.getGrants(first.id), []); assert.equal(calls.length, 0);
  await host.enable(first.id); await host.enable(neighbor.id);
  await host.syncPackages([{ ...first, grants: ['context.chat.read'] }, neighbor]);
  assert.equal(host.get(first.id).state, 'disabled'); assert.equal(host.get(neighbor.id).state, 'active');
  assert.equal(calls[0].closed, true); assert.equal(closed.length, 1);
  const previous = host.get(first.id).registrationId;
  await host.syncPackages([{ ...first, digest: 'b'.repeat(64) }, neighbor]);
  assert.notEqual(host.get(first.id).registrationId, previous); assert.equal(host.get(first.id).state, 'disabled');
  assert.equal(host.get(neighbor.id).state, 'active');
});

test('stale package sandbox faults cannot stop or poison a replacement activation', async (t) => {
  const { host, calls } = setup(t); const pack = item(); await host.syncPackages([pack]);
  await host.enable(pack.id); await host.disable(pack.id); await host.enable(pack.id);
  calls[0].onFault({ code: 'PLUGIN_SANDBOX_FAILED', message: 'private-secret' });
  assert.equal(host.get(pack.id).state, 'active'); assert.equal(host.getDiagnostic(pack.id), null);
  calls[1].onFault({ code: 'PLUGIN_SANDBOX_FAILED', message: 'private-secret' }); await host.disable(pack.id);
  assert.equal(host.getDiagnostic(pack.id).code, 'PLUGIN_SANDBOX_FAILED');
  assert.doesNotMatch(JSON.stringify(host.getDiagnostic(pack.id)), /private-secret|stack/);
  await host.enable(pack.id); assert.equal(host.getDiagnostic(pack.id), null);
});

test('malformed package projections are rejected before partially changing the registry', async (t) => {
  const { host } = setup(t); const pack = item(); await host.syncPackages([pack]);
  for (const invalid of [null, [pack, pack], [{ ...pack, grants: ['tools.execute'] }], [{ ...pack, digest: 'invalid' }]]) {
    await assert.rejects(host.syncPackages(invalid), { code: 'PLUGIN_PACKAGE_INVALID' });
    assert.equal(host.list().length, 1); assert.deepEqual(host.getGrants(pack.id), []);
  }
  await host.syncPackages([{ ...pack, blocked: true }]); assert.equal(host.get(pack.id).state, 'disabled');
  await assert.rejects(host.enable(pack.id), { code: 'PLUGIN_PACKAGE_BUSY' });
  await host.syncPackages([pack]); await host.enable(pack.id); assert.equal(host.get(pack.id).state, 'active');
  await host.syncPackages([]); assert.equal(host.list().length, 0);
});
test('document slot reopening restores owner enable intent but explicit disable and safe mode do not', async (t) => {
  let starts = 0; let closes = 0;
  const host = createPluginPackageHost({ createHost: createPluginHost, chatContext,
    runtime: { async open(pack) { return { ...pack, token: `token-${starts}`, source: 'export function activate() {}', css: '' }; },
      async close() {}, storage() {} },
    async createDocumentSandbox({ container }) {
      assert.ok(container); starts += 1;
      return { ready: Promise.resolve(), close() { closes += 1; } };
    } });
  t.after(() => host.shutdown());
  const pack = { ...item(), runtime: 'document', acceptDocumentRisks: true };
  await host.syncPackages([pack]); host.setPackageSlot(pack.id, {}); await host.enable(pack.id);
  host.setPackageSlot(pack.id, null);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(host.get(pack.id).state, 'disabled'); assert.equal(closes, 1);
  host.setPackageSlot(pack.id, {}); await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(host.get(pack.id).state, 'active'); assert.equal(starts, 2);
  await host.disable(pack.id); host.setPackageSlot(pack.id, null); host.setPackageSlot(pack.id, {});
  await new Promise((resolve) => setTimeout(resolve, 10)); assert.equal(starts, 2);
  await host.enable(pack.id); await host.setSafeMode(true);
  host.setPackageSlot(pack.id, null); await host.setSafeMode(false); host.setPackageSlot(pack.id, {});
  await new Promise((resolve) => setTimeout(resolve, 10)); assert.equal(starts, 3);
});
test('independent document handler remains active with panels closed and panel disposal aborts only panel transport', async (t) => {
  const workers = []; const panels = []; const tokens = [];
  const host = createPluginPackageHost({ createHost: createPluginHost, chatContext,
    runtime: { async open(pack) { return { ...pack, token: 'shared-token', source: 'panel', handlerSource: 'handler', css: '' }; },
      async close(id, token) { tokens.push(token); }, storage() {} },
    async createSandbox(options) { workers.push(options); return { ready: Promise.resolve(), close() {} }; },
    async createDocumentSandbox(options) { panels.push(options); return { ready: Promise.resolve(), close() {} }; } });
  t.after(() => host.shutdown());
  const pack = { ...item(), runtime: 'document', handler: 'handler.js', acceptDocumentRisks: true };
  await host.syncPackages([pack]); await host.enable(pack.id);
  assert.equal(host.get(pack.id).state, 'active'); assert.equal(workers.length, 1); assert.equal(panels.length, 0);
  host.setPackageSlot(pack.id, {}); await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(panels.length, 1); assert.equal(panels[0].source, 'panel');
  host.setPackageSlot(pack.id, null); await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(panels[0].context.signal.aborted, true); assert.equal(workers[0].context.signal.aborted, false);
  assert.equal(host.get(pack.id).state, 'active'); assert.deepEqual(tokens, []);
  host.setPackageSlot(pack.id, {}); await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(panels.length, 2); assert.equal(workers.length, 1);
  panels[0].onFault({ code: 'PLUGIN_SANDBOX_FAILED' });
  assert.equal(host.get(pack.id).state, 'active'); assert.equal(host.getDiagnostic(pack.id), null);
  await host.disable(pack.id);
  assert.equal(panels[1].context.signal.aborted, true); assert.equal(workers[0].context.signal.aborted, true);
  assert.deepEqual(tokens, ['shared-token']);
  host.setPackageSlot(pack.id, {}); await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(panels.length, 2);
  await host.enable(pack.id); await host.setSafeMode(true);
  assert.equal(workers[1].context.signal.aborted, true); assert.equal(panels[2].context.signal.aborted, true);
  await host.setSafeMode(false); await host.enable(pack.id);
  await host.syncPackages([{ ...pack, grants: ['context.chat.read'] }]);
  assert.equal(workers[2].context.signal.aborted, true); assert.equal(panels[3].context.signal.aborted, true);
  await host.enable(pack.id);
  workers[3].onFault({ code: 'PLUGIN_SANDBOX_FAILED' }); await host.disable(pack.id);
  assert.equal(panels[4].context.signal.aborted, true);
  assert.equal(host.getDiagnostic(pack.id).code, 'PLUGIN_SANDBOX_FAILED');
});
