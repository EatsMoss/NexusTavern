import assert from 'node:assert/strict';
import test from 'node:test';
import { MessageChannel } from 'node:worker_threads';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { PluginExtensionError } from '../src/core/plugins/extensionErrors.js';

function fixture(t, { conflicts = [], failure, value = 0 } = {}) {
  const channel = 'a'.repeat(64); const { port1, port2 } = new MessageChannel();
  let revision = 0; let reads = 0; let writes = 0;
  port1.on('message', (raw) => {
    const message = JSON.parse(raw); if (message.type !== 'request') return;
    let code; let result;
    if (message.method.endsWith('Read') || message.method === 'storage.read') {
      reads += 1; result = { revision, value };
    } else {
      writes += 1; code = failure ?? conflicts.shift();
      if (code) { revision += 1; value = typeof value === 'number' ? value + 1 : value; }
      else {
        assert.equal(message.params[2], revision); value = message.params[1]; revision += 1;
        result = { revision, value };
      }
    }
    port1.postMessage(JSON.stringify({ v: 1, channel, type: 'response', id: message.id,
      ok: !code, value: code ? { code } : result }));
  });
  const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); port1.close(); });
  return { api: client.api, close: client.close, counts: () => ({ reads, writes }) };
}

test('update helpers use existing read/write operations through the real private RPC broker', async (t) => {
  const channel = 'b'.repeat(64); const { port1, port2 } = new MessageChannel();
  const controller = new AbortController(); const seen = []; let revision = 0; let value = 0;
  const read = async () => { seen.push('read'); return { revision, value }; };
  const write = async (key, next, expected) => {
    seen.push('write');
    if (revision === 0) { revision = 1; value = 10; throw new PluginExtensionError('PLUGIN_STORAGE_CONFLICT'); }
    assert.equal(expected, revision); value = next; revision += 1; return { revision, value };
  };
  const context = { signal: controller.signal, context: { getSelectedChat: () => null },
    events: { subscribeSelectedChat: () => () => {} }, commands: { stopSelectedChatGeneration: () => null },
    storage: { read, write }, history: { sceneRead: read, sceneWrite: write } };
  const broker = createPluginRpcBroker({ port: port1, channel, context, allowExtensions: true });
  const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); });
  assert.deepEqual(await client.api.storage.update('counter', (current) => current + 1), { revision: 2, value: 11 });
  assert.deepEqual(await client.api.history.sceneUpdate('counter', (current) => current + 1), { revision: 3, value: 12 });
  assert.deepEqual(seen, ['read', 'write', 'read', 'write', 'read', 'write']);
});

for (const scene of [false, true]) {
  const update = (api, fn) => scene ? api.history.sceneUpdate('counter', fn) : api.storage.update('counter', fn);
  test(`${scene ? 'scene' : 'global'} update rereads conflicts and awaits the updater`, async (t) => {
    const { api, counts } = fixture(t, { conflicts: ['PLUGIN_STORAGE_CONFLICT', ...(scene ? ['PLUGIN_SCENE_CONFLICT'] : [])] });
    const inputs = [];
    const result = await update(api, async (value) => { inputs.push(value); return value + 10; });
    const attempts = scene ? 3 : 2;
    assert.deepEqual(result, { revision: attempts, value: attempts - 1 + 10 });
    assert.deepEqual(inputs, scene ? [0, 1, 2] : [0, 1]);
    assert.deepEqual(counts(), { reads: attempts, writes: attempts });
  });
  test(`${scene ? 'scene' : 'global'} update preserves a no-op snapshot and validates callback`, async (t) => {
    const { api, counts } = fixture(t, { value: { counter: 1 } });
    assert.deepEqual(await update(api, (value) => { value.counter = 99; }), { revision: 0, value: { counter: 1 } });
    await assert.rejects(update(api, null), { code: 'PLUGIN_RPC_METHOD_INVALID' });
    await assert.rejects(update(api, () => { throw new Error('Updater failed'); }), /Updater failed/);
    assert.deepEqual(counts(), { reads: 2, writes: 0 });
  });
  test(`${scene ? 'scene' : 'global'} update stops after four retries and propagates revocation`, async (t) => {
    const conflicted = fixture(t, { failure: 'PLUGIN_STORAGE_CONFLICT' });
    await assert.rejects(update(conflicted.api, (value) => value + 1), { code: 'PLUGIN_STORAGE_CONFLICT' });
    assert.deepEqual(conflicted.counts(), { reads: 5, writes: 5 });
    const denied = fixture(t, { failure: 'PLUGIN_PERMISSION_DENIED' });
    await assert.rejects(update(denied.api, () => 1), { code: 'PLUGIN_PERMISSION_DENIED' });
    assert.deepEqual(denied.counts(), { reads: 1, writes: 1 });
    denied.close();
    await assert.rejects(update(denied.api, () => 1), { code: 'PLUGIN_RPC_CLOSED' });
  });
}