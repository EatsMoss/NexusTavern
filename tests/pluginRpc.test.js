import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MessageChannel } from 'node:worker_threads';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage, PLUGIN_RPC_MAX_BYTES } from '../src/core/plugins/rpcProtocol.js';
import { PluginRpcError } from '../src/core/plugins/rpcErrors.js';

const channel = 'a'.repeat(64);
const manifest = { manifestVersion: 1, id: 'example.isolated', name: 'Isolated', version: '1.0.0',
  api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' },
  permissions: { required: [], optional: ['context.chat.read', 'commands.chat.generation.stop'] } };
const wire = (message) => JSON.stringify({ v: 1, channel, ...message });
const request = (id, method = 'context.getSelectedChat', params = []) => wire({ type: 'request', id, method, params });
const tick = () => new Promise((resolve) => setImmediate(resolve));

async function setup(t, { grants = ['context.chat.read'], brokerOptions, chatContext } = {}) {
  let context;
  let faults;
  const fault = new Promise((resolve) => { faults = resolve; });
  const host = createPluginHost({ chatContext: chatContext ?? {
    getSelection: () => ({ revision: 2, cardId: 'Fixture.json', chatFile: 'first.jsonl' }),
    readStatus: () => ({ loading: false, isGenerating: true, messages: ['private'], secrets: 'private' }),
    stopGeneration: () => true,
    subscribe: () => () => {},
  } });
  t.after(() => host.shutdown());
  host.register(manifest, { activate(value) { context = value; } });
  host.setGrants(manifest.id, grants); await host.enable(manifest.id);
  const { port1, port2 } = new MessageChannel();
  const broker = createPluginRpcBroker({ ...brokerOptions, port: port1, channel, context, onFault: faults });
  t.after(() => { broker.close(); port2.close(); });
  const receive = () => new Promise((resolve) => port2.addEventListener('message', (event) => resolve(JSON.parse(event.data)), { once: true }));
  return { host, broker, port: port2, fault, receive };
}

test('wire rejects non-JSON clone types, malformed shapes, forged authority and UTF-8 oversize', () => {
  for (const raw of [{}, new ArrayBuffer(1), null, '{', '[]', wire({ type: 'ready', pluginId: 'other' }),
    wire({ type: 'request', id: 1, method: 'read', params: [], namespace: 'other' }),
    request(0), request(1.1), wire({ type: 'event', event: 'privateData' }),
    '🌲'.repeat(PLUGIN_RPC_MAX_BYTES / 4 + 1)]) assert.throws(() => parsePluginRpcMessage(raw));
  assert.deepEqual(parsePluginRpcMessage(request(1)), { v: 1, channel, type: 'request', id: 1, method: 'context.getSelectedChat', params: [] });
});

test('real broker/client share existing host grants and detached read/Stop semantics', async (t) => {
  const { port, host } = await setup(t, { grants: ['context.chat.read', 'commands.chat.generation.stop'] });
  const client = createPluginRpcClient({ port, channel, parseMessage: parsePluginRpcMessage });
  t.after(client.close);
  const snapshot = await client.api.context.getSelectedChat();
  assert.deepEqual(snapshot, { selectionRevision: 2, chat: { cardId: 'Fixture.json', chatFile: 'first.jsonl', loading: false, isGenerating: true } });
  const result = await client.api.commands.stopSelectedChatGeneration({ target: { cardId: snapshot.chat.cardId,
    chatFile: snapshot.chat.chatFile }, selectionRevision: snapshot.selectionRevision });
  assert.equal(result.stopRequested, true);
  assert.deepEqual(result.origin, { type: 'plugin', pluginId: manifest.id, instanceId: host.get(manifest.id).instanceId });
  await assert.rejects(client.api.context.getSelectedChat({ pluginId: 'other' }), { code: 'PLUGIN_RPC_METHOD_INVALID' });
});

test('default deny and independent Stop grant are enforced by actual PL1 boundary', async (t) => {
  const { port, host } = await setup(t, { grants: [] });
  const client = createPluginRpcClient({ port, channel, parseMessage: parsePluginRpcMessage }); t.after(client.close);
  await assert.rejects(client.api.context.getSelectedChat(), { code: 'PLUGIN_PERMISSION_DENIED' });
  host.setGrants(manifest.id, ['context.chat.read']);
  await client.api.context.getSelectedChat();
  await assert.rejects(client.api.commands.stopSelectedChatGeneration({ target: { cardId: 'Fixture.json', chatFile: 'first.jsonl' },
    selectionRevision: 2 }), { code: 'PLUGIN_PERMISSION_DENIED' });
});

for (const [name, messages, code] of [
  ['no handshake', [request(1)], 'PLUGIN_RPC_MESSAGE_INVALID'],
  ['foreign channel', [wire({ type: 'ready', channel: 'b'.repeat(64) })], 'PLUGIN_RPC_CHANNEL_INVALID'],
  ['duplicate handshake', [wire({ type: 'ready' }), wire({ type: 'ready' })], 'PLUGIN_RPC_MESSAGE_INVALID'],
  ['replay', [wire({ type: 'ready' }), request(1), request(1)], 'PLUGIN_RPC_REPLAY'],
  ['skipped ID', [wire({ type: 'ready' }), request(2)], 'PLUGIN_RPC_REPLAY'],
  ['oversize', ['x'.repeat(PLUGIN_RPC_MAX_BYTES + 1)], 'PLUGIN_RPC_SIZE_INVALID'],
  ['forged ID', [wire({ type: 'request', id: 1, method: 'context.getSelectedChat', params: [], pluginId: 'other' })], 'PLUGIN_RPC_MESSAGE_INVALID'],
]) test(`broker closes and faults on ${name}`, async (t) => {
  const { port, fault, broker } = await setup(t);
  for (const message of messages) port.postMessage(message);
  assert.equal((await fault).code, code); assert.equal(broker.closed, true);
});

test('unknown methods, storage paths/namespaces, server tasks and grant management are never dispatched', async (t) => {
  const { port, receive } = await setup(t);
  port.postMessage(wire({ type: 'ready' }));
  let id = 0;
  for (const method of ['storage.read', 'storage.write', 'fetch', '/api/secrets', 'setGrants', 'server.startTask', '__proto__']) {
    const response = receive(); port.postMessage(request(++id, method, [{ namespace: 'other', path: '../secrets' }]));
    const result = await response;
    assert.equal(result.ok, false); assert.equal(result.value.code, 'PLUGIN_RPC_METHOD_INVALID');
    assert.doesNotMatch(JSON.stringify(result), /secrets|namespace|stack|path/);
  }
});

test('rate and lifetime request budgets close the channel without granting more owner work', async (t) => {
  for (const brokerOptions of [{ maxRequestsPerSecond: 1 }, { maxRequests: 1 }]) {
    const { port, fault } = await setup(t, { brokerOptions });
    port.postMessage(wire({ type: 'ready' })); port.postMessage(request(1)); port.postMessage(request(2));
    assert.equal((await fault).code, 'PLUGIN_RPC_LIMIT');
  }
});

test('pending budget remains bounded while trusted owner work is unresolved', async (t) => {
  let release;
  const task = new Promise((resolve) => { release = resolve; });
  const { port, fault } = await setup(t, { brokerOptions: { maxPending: 1 }, chatContext: {
    getSelection: () => ({ revision: 2, cardId: 'Fixture.json', chatFile: 'first.jsonl' }), readStatus: () => task,
  } });
  port.postMessage(wire({ type: 'ready' })); port.postMessage(request(1)); port.postMessage(request(2));
  assert.equal((await fault).code, 'PLUGIN_RPC_LIMIT'); release({ loading: false, isGenerating: true });
});

test('revoked in-flight read does not disclose data and disable closes old broker', async (t) => {
  let started;
  let release;
  const waiting = new Promise((resolve) => { started = resolve; });
  const task = new Promise((resolve) => { release = resolve; });
  const { port, host, broker } = await setup(t, { chatContext: {
    getSelection: () => ({ revision: 2, cardId: 'Fixture.json', chatFile: 'first.jsonl' }), readStatus() { started(); return task; },
  } });
  const client = createPluginRpcClient({ port, channel, parseMessage: parsePluginRpcMessage }); t.after(client.close);
  const read = client.api.context.getSelectedChat(); await waiting; host.revoke(manifest.id);
  await assert.rejects(read, { code: 'PLUGIN_PERMISSION_REVOKED' }); release({ loading: false, isGenerating: true });
  await host.disable(manifest.id); assert.equal(broker.closed, true);
});

test('event subscription is permission-bound, payload-free and released on close', async (t) => {
  let notify;
  let subscriptions = 0;
  const { port, broker } = await setup(t, { chatContext: {
    getSelection: () => ({ revision: 1, cardId: null, chatFile: null }), readStatus: () => null,
    subscribe(listener) { notify = listener; subscriptions += 1; return () => { subscriptions -= 1; }; },
  } });
  const client = createPluginRpcClient({ port, channel, parseMessage: parsePluginRpcMessage }); t.after(client.close);
  let notified;
  const observed = new Promise((resolve) => { notified = resolve; });
  await client.api.events.subscribeSelectedChat((...args) => notified(args));
  assert.equal(subscriptions, 1); notify({ secret: 'private' });
  assert.deepEqual(await observed, []); broker.close(); assert.equal(subscriptions, 0);
});

test('client rejects late/foreign responses and bounded pending work closes on timeout', async (t) => {
  const { port1, port2 } = new MessageChannel(); t.after(() => { port1.close(); port2.close(); });
  const client = createPluginRpcClient({ port: port1, channel, parseMessage: parsePluginRpcMessage, timeoutMs: 20 });
  const read = client.api.context.getSelectedChat();
  port2.postMessage(wire({ type: 'response', channel: 'b'.repeat(64), id: 1, ok: true, value: 'private' }));
  await assert.rejects(read, { code: 'PLUGIN_RPC_CLOSED' });
  await tick();
  const next = new MessageChannel(); t.after(() => { next.port1.close(); next.port2.close(); });
  const silent = createPluginRpcClient({ port: next.port1, channel, parseMessage: parsePluginRpcMessage, timeoutMs: 20 });
  await assert.rejects(silent.api.context.getSelectedChat(), { code: 'PLUGIN_RPC_CLOSED' });
});

test('fixed RPC diagnostics reuse the existing error envelope without caller inputs', () => {
  const error = new PluginRpcError('PLUGIN_RPC_REPLAY');
  assert.deepEqual(error.toJSON(), { ok: false, code: 'PLUGIN_RPC_REPLAY', error: error.message });
  assert.throws(() => new PluginRpcError('constructor'), TypeError);
  assert.throws(() => new PluginRpcError('private-secret'), TypeError);
});

test('broker preserves stale selected-target rejection without dispatching Stop in another chat', async (t) => {
  let revision = 2;
  let stops = 0;
  const { port } = await setup(t, { grants: ['context.chat.read', 'commands.chat.generation.stop'], chatContext: {
    getSelection: () => ({ revision, cardId: 'Fixture.json', chatFile: 'first.jsonl' }),
    readStatus: () => ({ loading: false, isGenerating: true }), stopGeneration: () => { stops += 1; return true; },
  } });
  const client = createPluginRpcClient({ port, channel, parseMessage: parsePluginRpcMessage }); t.after(client.close);
  const captured = await client.api.context.getSelectedChat(); revision += 2;
  await assert.rejects(client.api.commands.stopSelectedChatGeneration({ target: { cardId: captured.chat.cardId,
    chatFile: captured.chat.chatFile }, selectionRevision: captured.selectionRevision }), { code: 'PLUGIN_CONTEXT_STALE' });
  assert.equal(stops, 0);
});

test('new instance binding cannot revive old ports and closed transport drops late owner results', async (t) => {
  let release;
  let started;
  const wait = new Promise((resolve) => { started = resolve; });
  const task = new Promise((resolve) => { release = resolve; });
  const { port, broker, host } = await setup(t, { chatContext: {
    getSelection: () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }), readStatus() { started(); return task; },
  } });
  const messages = [];
  port.addEventListener('message', (event) => messages.push(event.data)); port.start();
  port.postMessage(wire({ type: 'ready' })); port.postMessage(request(1)); await wait;
  await host.disable(manifest.id); await host.enable(manifest.id);
  assert.equal(broker.closed, true); release({ loading: false, isGenerating: true });
  port.postMessage(request(2)); await tick(); await tick();
  assert.deepEqual(messages, []);
});

test('RPC adapters enforce configured ceilings and never serialize arbitrary owner errors', async (t) => {
  for (const options of [{ maxPending: 0 }, { maxPending: 129 }, { maxRequestsPerSecond: 1025 }, { maxRequests: Number.MAX_SAFE_INTEGER + 1 }]) {
    const { port1, port2 } = new MessageChannel();
    try {
      assert.throws(() => createPluginRpcBroker({ ...options, port: port1, channel,
        context: { signal: new AbortController().signal, context: { getSelectedChat() {} },
          events: { subscribeSelectedChat() {} }, commands: { stopSelectedChatGeneration() {} } } }), TypeError);
    } finally { port1.close(); port2.close(); }
  }
  const { port } = await setup(t, { chatContext: {
    getSelection: () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }),
    readStatus: () => { throw new Error('private-owner-secret'); },
  } });
  const client = createPluginRpcClient({ port, channel, parseMessage: parsePluginRpcMessage }); t.after(client.close);
  await assert.rejects(client.api.context.getSelectedChat(), (error) => error.code === 'PLUGIN_CONTEXT_FAILED'
    && !JSON.stringify(error).includes('private-owner-secret') && !error.message.includes('private-owner-secret'));
});

test('transferred ports are rejected, closed and cannot create additional RPC channels', async (t) => {
  const { port, fault } = await setup(t);
  const extra = new MessageChannel(); t.after(() => { extra.port1.close(); extra.port2.close(); });
  port.postMessage(wire({ type: 'ready' }), [extra.port1]);
  assert.equal((await fault).code, 'PLUGIN_RPC_MESSAGE_INVALID');
});
