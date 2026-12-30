import test from 'node:test';
import assert from 'node:assert/strict';
import { createPluginBeforeSendHost } from '../src/core/plugins/beforeSend.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { packageManifest } from './pluginPackageHelpers.js';
import { MessageChannel } from 'node:worker_threads';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';

const input = { text: '/roll', mode: 'reply', attachments: [{ name: 'image.png', type: 'image/png', size: 10 }] };
const tick = () => new Promise((resolve) => setImmediate(resolve));
async function setup(t, timeoutMs = 5000) {
  let selection = { revision: 1, cardId: 'card', chatFile: 'chat' };
  const chatContext = { getSelection: () => selection, readStatus: () => ({ loading: false }), subscribe: () => () => {} };
  const beforeSend = createPluginBeforeSendHost({ chatContext, timeoutMs });
  const contexts = new Map();
  const host = createPluginHost({ chatContext, beforeSend });
  t.after(() => host.shutdown());
  const add = async (id, grants = ['messages.send.intercept']) => {
    host.register(packageManifest({ id, permissions: { required: [], optional: ['messages.send.intercept'] } }),
      { activate(context) { contexts.set(id, context); } });
    host.setGrants(id, grants); await host.enable(id);
    return contexts.get(id).chat;
  };
  return { host, add, contexts, beforeSend, switchChat() { selection = { ...selection, revision: selection.revision + 1, chatFile: 'other' }; } };
}

test('real RPC invokes before-send callback and clears polling/subscriptions on unsubscribe', async (t) => {
  const fixture = await setup(t); await fixture.add('fixture.rpc-send');
  const { port1, port2 } = new MessageChannel(); const channel = 'c'.repeat(64);
  const broker = createPluginRpcBroker({ port: port1, channel, context: fixture.contexts.get('fixture.rpc-send') });
  const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); });
  let calls = 0;
  const unsubscribe = await client.api.chat.onBeforeSend((value, { signal }) => {
    calls++; assert.equal(signal.aborted, false); assert.deepEqual(value.target, { cardId: 'card', chatFile: 'chat' });
    return { text: 'modified' };
  });
  assert.deepEqual(await fixture.beforeSend.intercept(input), { text: 'modified', cancel: false });
  await unsubscribe(); assert.equal(calls, 1);
  assert.deepEqual(await fixture.beforeSend.intercept(input), { text: '/roll', cancel: false });
  const again = await client.api.chat.onBeforeSend(() => ({ cancel: true }));
  assert.deepEqual(await fixture.beforeSend.intercept(input), { cancel: true, clearComposer: false });
  await again();
});

test('before-send queue chains transformed input in plugin-ID order with detached metadata', async (t) => {
  const fixture = await setup(t); const second = await fixture.add('fixture.z'); const first = await fixture.add('fixture.a');
  second.register(); first.register();
  const work = fixture.beforeSend.intercept(input);
  const call = first.next(); assert.deepEqual(call.input.target, { cardId: 'card', chatFile: 'chat' });
  call.input.attachments[0].name = 'changed'; assert.equal(input.attachments[0].name, 'image.png');
  first.result(call.id, { text: 'roll result' }); await tick();
  const next = second.next(); assert.equal(next.input.text, 'roll result');
  assert.equal(next.input.attachments[0].name, 'image.png');
  second.result(next.id, { text: 'final result' });
  assert.deepEqual(await work, { text: 'final result', cancel: false });
});

test('before-send cancellation stops later handlers and reports composer intent', async (t) => {
  const fixture = await setup(t); const first = await fixture.add('fixture.a'); const second = await fixture.add('fixture.z');
  first.register(); second.register();
  const work = fixture.beforeSend.intercept(input); const call = first.next();
  first.result(call.id, { cancel: true, clearComposer: true });
  assert.deepEqual(await work, { cancel: true, clearComposer: true }); assert.equal(second.next(), null);
  first.unregister(); second.unregister();
  assert.deepEqual(await fixture.beforeSend.intercept(input), { text: '/roll', cancel: false });
});

test('before-send default deny, forged task IDs, duplicate registration and malformed results fail closed', async (t) => {
  const fixture = await setup(t); const denied = await fixture.add('fixture.denied', []);
  assert.throws(() => denied.register(), { code: 'PLUGIN_PERMISSION_DENIED' });
  const api = await fixture.add('fixture.allowed'); api.register();
  assert.throws(() => api.register(), { code: 'PLUGIN_RPC_METHOD_INVALID' });
  const work = fixture.beforeSend.intercept(input); const rejected = assert.rejects(work);
  const call = api.next();
  assert.throws(() => api.result('forged', {}), { code: 'PLUGIN_RPC_METHOD_INVALID' });
  assert.throws(() => api.result(call.id, { target: { cardId: 'other' } }), { code: 'PLUGIN_RPC_MESSAGE_INVALID' });
  await rejected;
  let reads = 0;
  await assert.rejects(fixture.beforeSend.intercept({ get text() { reads++; return ''; }, mode: 'reply', attachments: [] }));
  assert.equal(reads, 0);
});

for (const cause of ['revocation', 'disable', 'unregister', 'selection', 'signal']) test(`before-send ${cause} cancels work and rejects late results`, async (t) => {
  const fixture = await setup(t); const api = await fixture.add('fixture.cancel'); api.register();
  const controller = new AbortController();
  const work = fixture.beforeSend.intercept(input, { signal: controller.signal });
  const rejected = assert.rejects(work); const call = api.next();
  if (cause === 'revocation') fixture.host.revoke('fixture.cancel');
  if (cause === 'disable') await fixture.host.disable('fixture.cancel');
  if (cause === 'unregister') api.unregister();
  if (cause === 'selection') { fixture.switchChat(); assert.deepEqual(api.status(call.id), { cancelled: true }); }
  if (cause === 'signal') controller.abort();
  await rejected;
  assert.throws(() => api.result(call.id, { text: 'late' }), { code: 'PLUGIN_RPC_METHOD_INVALID' });
});

test('before-send times out hung handlers, rejects concurrent sends and permits recovery', async (t) => {
  const fixture = await setup(t, 20); const api = await fixture.add('fixture.hung'); api.register();
  const work = fixture.beforeSend.intercept(input);
  await assert.rejects(fixture.beforeSend.intercept(input), { code: 'PLUGIN_RPC_LIMIT' });
  await assert.rejects(work, { code: 'PLUGIN_SANDBOX_TIMEOUT' });
  api.unregister(); assert.deepEqual(await fixture.beforeSend.intercept(input), { text: '/roll', cancel: false });
});