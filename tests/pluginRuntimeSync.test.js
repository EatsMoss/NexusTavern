import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { createPluginRuntimeSync } from '../src/core/plugins/runtimeSync.js';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';
import { createPluginHistoryBridge } from '../src/app/plugins/historyBridge.js';

function setup() {
  const bus = createPluginRuntimeSync();
  const controllers = [];
  const bind = (pluginId = 'fixture.sync') => {
    const controller = new AbortController(); controllers.push(controller);
    const grants = new AbortController();
    const access = { createCapabilityLease(capability) {
      assert.equal(capability, 'storage.read');
      return { signal: grants.signal, assertCurrent() { if (grants.signal.aborted) throw new Error('revoked'); }, close() {} };
    } };
    const lifecycle = { pluginId, signal: controller.signal };
    return { ...bus.bind(lifecycle, access), lifecycle, controller, grants };
  };
  return { bus, bind, close() { controllers.forEach((controller) => controller.abort()); } };
}

test('runtime messages isolate packages, exclude sender, detach JSON and clean up closed surfaces', (t) => {
  const fixture = setup(); t.after(fixture.close);
  const handler = fixture.bind(); const ui = fixture.bind(); const other = fixture.bind('fixture.other');
  const received = [];
  handler.runtime.onMessage((value) => { value.item = 'changed'; });
  handler.runtime.onMessage((value) => received.push(value));
  ui.runtime.onMessage(() => assert.fail('sender received its own message'));
  other.runtime.onMessage(() => assert.fail('other package received message'));
  const payload = { item: 'sword' };
  assert.equal(ui.runtime.sendMessage(payload), null);
  assert.deepEqual(received, [payload]); assert.equal(payload.item, 'sword');
  const stop = handler.runtime.onMessage(() => assert.fail('unsubscribed listener'));
  stop(); ui.runtime.sendMessage(null);
  handler.controller.abort(); ui.runtime.sendMessage({ item: 'shield' });
  assert.equal(received.length, 2);
  assert.throws(() => handler.runtime.sendMessage(null), { code: 'PLUGIN_RPC_CLOSED' });
  let reads = 0;
  assert.throws(() => ui.runtime.sendMessage({ get item() { reads++; return 1; } }));
  assert.equal(reads, 0);
});

test('storage notifications are metadata-only, permission-bound and removed on abort/unsubscribe', (t) => {
  const fixture = setup(); t.after(fixture.close);
  const handler = fixture.bind(); const ui = fixture.bind(); const other = fixture.bind('fixture.other');
  const received = [];
  handler.onStorageChanged((change) => received.push(change));
  other.onStorageChanged(() => assert.fail('other namespace'));
  const stop = ui.onStorageChanged(() => assert.fail('unsubscribed')); stop();
  const change = { scope: 'scene', key: null, revision: 4, target: { cardId: 'card', chatFile: 'chat' } };
  fixture.bus.publishStorage('fixture.sync', change);
  assert.deepEqual(received, [change]); assert.notEqual(received[0], change);
  handler.grants.abort(); fixture.bus.publishStorage('fixture.sync', change);
  assert.equal(received.length, 1);
});

test('real private RPC ports carry runtime and storage events and remove subscriptions on close', async (t) => {
  const fixture = setup(); t.after(fixture.close);
  const makeClient = () => {
    const binding = fixture.bind(); const { port1, port2 } = new MessageChannel();
    const context = { ...binding.lifecycle, runtime: binding.runtime,
      context: { getSelectedChat() {} }, commands: { stopSelectedChatGeneration() {} },
      events: { subscribeSelectedChat() { return () => {}; }, onStorageChanged: binding.onStorageChanged } };
    const channel = 'b'.repeat(64);
    const broker = createPluginRpcBroker({ port: port1, channel, context });
    const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
    t.after(() => { client.close(); broker.close(); });
    return client;
  };
  const handler = makeClient(); const ui = makeClient();
  let resolveMessage; const message = new Promise((resolve) => { resolveMessage = resolve; });
  const stopMessage = await handler.api.runtime.onMessage(resolveMessage);
  const additional = [];
  const stopAdditional = await handler.api.runtime.onMessage((value) => additional.push(value));
  await ui.api.runtime.sendMessage({ item: 'sword' });
  assert.deepEqual(await message, { item: 'sword' });
  assert.deepEqual(additional, [{ item: 'sword' }]);
  await stopAdditional();
  let resolveChange; const change = new Promise((resolve) => { resolveChange = resolve; });
  const stopStorage = await handler.api.events.onStorageChanged(resolveChange);
  fixture.bus.publishStorage('fixture.sync', { scope: 'global', key: 'inventory', revision: 1 });
  assert.deepEqual(await change, { scope: 'global', key: 'inventory', revision: 1 });
  await stopMessage(); await stopStorage();
  const stopAgain = await handler.api.runtime.onMessage(() => {});
  await stopAgain();
  handler.close(); await stopStorage();
});

test('scene mutation notifications follow successful commits only and reject stale targets', async () => {
  const changes = []; let target = { cardId: 'card', chatFile: 'chat' }; let fail = false; let stale = false;
  const bridge = createPluginHistoryBridge({ tokens: new Map([['fixture.sync', 'token']]),
    chatContext: { getSelection: () => target, readStatus: async () => ({ loading: false }) },
    sceneTransport: async () => { if (fail) throw new Error('conflict'); if (stale) target = { ...target, chatFile: 'other' }; return { revision: 3 }; },
    onStorageChanged: (id, change) => changes.push({ id, change }) });
  const api = bridge.bind({ pluginId: 'fixture.sync' }, { createCapabilityLease() {
    return { signal: new AbortController().signal, assertCurrent() {}, close() {} };
  } });
  await api.sceneRead('item'); assert.equal(changes.length, 0);
  for (const run of [() => api.sceneWrite('item', 1, 2), () => api.sceneDelete('item', 2),
    () => api.sceneClear(2), () => api.sceneRestore({}, 2), () => api.sceneMigrate([], 2)]) await run();
  assert.equal(changes.length, 5); assert.equal(changes[2].change.key, null);
  fail = true; await assert.rejects(api.sceneWrite('item', 1, 2)); assert.equal(changes.length, 5);
  fail = false; stale = true; await assert.rejects(api.sceneWrite('item', 1, 2), { code: 'PLUGIN_HISTORY_STALE' });
  assert.equal(changes.length, 5);
});