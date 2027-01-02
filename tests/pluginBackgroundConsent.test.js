import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MessageChannel } from 'node:worker_threads';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';
import { createPluginPackageStore } from '../server/services/pluginPackageStore.js';
import { createPluginConnectionService } from '../server/services/pluginConnectionService.js';
import { createPluginGenerationService } from '../server/services/pluginGeneration.js';
import { createPluginHistoryService } from '../server/services/pluginHistory.js';
import { createPluginHistoryBridge } from '../src/app/plugins/historyBridge.js';
import { createPluginHistoryWritesBridge } from '../src/app/plugins/historyWritesBridge.js';
import { readParsedJsonlChat, writeParsedJsonlChat } from '../server/services/chatJsonlCodec.js';
import { packageManifest, packageZip } from './pluginPackageHelpers.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));
const grants = ['connections.endpoint.invoke', 'network.configured', 'generation.request', 'generation.automatic', 'history.write'];
async function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-background-consent-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const packages = createPluginPackageStore({ directory });
  const manifest = packageManifest({ permissions: { required: [], optional: grants },
    connections: [{ id: 'voice', label: 'Voice', defaultUrl: 'https://voice.test', requiresSecret: false, localAllowed: false }] });
  const review = await packages.reviewLocal(packageZip({ manifest }).toString('base64'));
  const item = await packages.commit({ token: review.token, grants });
  const runtime = packages.openRuntime(item.id, item.digest, false);
  t.after(() => packages.closeRuntime(item.id, runtime.token));
  return { packages, item, runtime, directory };
}

test('persistent owner consents survive restart, stay detached and disappear with revoked grants', async (t) => {
  const { packages, item, directory, runtime } = await fixture(t);
  const patch = { connectors: ['voice'], connections: ['hub'], generationTarget: { connectionId: 'hub', modelId: 'model' }, autoHistoryWrite: true };
  await packages.updateConsents(item.id, patch);
  const restarted = createPluginPackageStore({ directory });
  assert.deepEqual(restarted.getConsents(item.id), patch);
  const copy = restarted.getConsents(item.id); copy.connections.push('forged');
  assert.deepEqual(packages.getConsents(item.id), patch);
  await assert.rejects(packages.updateConsents(item.id, { connections: ['other'] }, () => false), { code: 'PLUGIN_MANAGER_OWNER_ONLY' });
  await assert.rejects(packages.updateConsents(item.id, { arbitrary: true }), { code: 'PLUGIN_PACKAGE_INVALID' });
  packages.closeRuntime(item.id, runtime.token);
  await packages.permissions(item.id, { revision: item.revision, grants: [] });
  assert.deepEqual(packages.getConsents(item.id), { connectors: [], connections: [], generationTarget: null, autoHistoryWrite: false });
});

test('saved endpoint consent dispatches without a second modal, still denying revoked runtimes and duplicate operations', async (t) => {
  const { packages, item, runtime } = await fixture(t); let calls = 0;
  const service = createPluginConnectionService({ packages,
    readHub: () => ({ connections: [{ id: 'hub', type: 'custom', baseUrl: 'https://provider.test/v1', keys: [{ secretKey: 'key', status: 'alive' }] }] }),
    readSecrets: () => ({ key: 'secret' }), journal: { reserve: async () => {} },
    transport: { requestEndpoint: async () => { calls += 1; return { status: 200, contentType: 'text/plain', responseType: 'text', data: 'ok' }; } } });
  t.after(() => service.shutdown());
  const request = (requestId) => ({ requestId, connectionId: 'hub', method: 'GET', path: '/models', responseType: 'text' });
  const first = service.review(item.id, runtime.token, 'connections', request('first'));
  assert.equal(first.task.status, 'awaiting-consent'); assert.equal(calls, 0);
  await service.approve(item.id, runtime.token, first.task.id, true); await tick();
  assert.deepEqual(packages.getConsents(item.id).connections, ['hub']);
  const second = await service.review(item.id, runtime.token, 'connections', request('second'));
  assert.equal(second.task.status, 'running'); await tick(); assert.equal(calls, 2);
  assert.equal(service.review(item.id, runtime.token, 'connections', request('second')).task.id, second.task.id);
  packages.closeRuntime(item.id, runtime.token);
  assert.throws(() => service.review(item.id, runtime.token, 'connections', request('denied')), { code: 'PLUGIN_INTEGRATION_DENIED' });
});

test('generation consent persists across service and runtime recreation and rejects a different model', async (t) => {
  const { packages, item, runtime, directory } = await fixture(t);
  const target = { connectionId: 'hub', modelId: 'model', current: true };
  const options = { packages, authorizeRuntime: packages.authorizeRuntime, targets: () => [target], run: async () => ({ finishReason: 'stop' }) };
  const first = createPluginGenerationService(options); t.after(() => first.shutdown());
  const request = (requestId) => ({ requestId, instruction: 'Translate', messages: [{ role: 'user', content: 'Hello' }], maxTokens: 10, stream: false });
  const review = first.review(item.id, runtime.token, request('first'));
  await first.approve(item.id, runtime.token, review.task.id, target, true); await tick();
  first.closeRuntime(item.id, runtime.token); packages.closeRuntime(item.id, runtime.token);
  const restarted = createPluginPackageStore({ directory }); const nextRuntime = restarted.openRuntime(item.id, item.digest, false);
  t.after(() => restarted.closeRuntime(item.id, nextRuntime.token));
  const second = createPluginGenerationService({ ...options, packages: restarted, authorizeRuntime: restarted.authorizeRuntime }); t.after(() => second.shutdown());
  assert.equal(second.review(item.id, nextRuntime.token, request('second'), true).task.status, 'running');
  await restarted.updateConsents(item.id, { generationTarget: { connectionId: 'hub', modelId: 'other' } });
  assert.equal(second.review(item.id, nextRuntime.token, request('third'), true).task.status, 'awaiting-consent');
});

test('message push cursor skips existing history and includes final saved user/assistant messages with source metadata', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-message-push-')); t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, 'chat.jsonl'); const target = { cardId: 'card', chatFile: 'chat.jsonl' };
  await writeParsedJsonlChat(filePath, {}, [{ mes: 'old', is_user: true }]);
  let allowed = ['history.read', 'events.chat.read'];
  const service = createPluginHistoryService({ authorizeRuntime: () => allowed, resolve: () => ({ filePath }) });
  const baseline = await service.execute('plugin', 'token', 'messageEvents', target, {}); assert.deepEqual(baseline.messages, []);
  const parsed = readParsedJsonlChat(filePath); parsed.messages.push({ mes: 'new user', is_user: true }, { mes: 'final assistant' });
  await writeParsedJsonlChat(filePath, parsed.header, parsed.messages);
  const result = await service.execute('plugin', 'token', 'messageEvents', target, { after: baseline.cursor, ...(baseline.epoch ? { epoch: baseline.epoch } : {}) });
  assert.deepEqual(result.messages.map((message) => [message.role, message.text]), [['user', 'new user'], ['assistant', 'final assistant']]);
  const changed = readParsedJsonlChat(filePath); changed.messages[2].mes = 'translation';
  await writeParsedJsonlChat(filePath, changed.header, changed.messages, { eventSource: { type: 'plugin', pluginId: 'plugin' } });
  const own = await service.execute('plugin', 'token', 'messageEvents', target, { after: result.cursor, epoch: result.epoch });
  assert.equal(own.messages[0].sourcePluginId, 'plugin');
  const reset = await service.execute('plugin', 'token', 'messageEvents', target, { after: 9999 });
  assert.equal(reset.cursor, own.cursor); assert.deepEqual(reset.messages, []);
  allowed = ['events.chat.read'];
  await assert.rejects(service.execute('plugin', 'token', 'messageEvents', target, {}), { code: 'PLUGIN_HISTORY_DENIED' });
});

test('push subscription filters own edits, defers streaming, and unsubscribes on revocation', async (t) => {
  const controller = new AbortController(); let invalidate; let streaming = false; let closed = 0; let calls = 0; const delivered = [];
  const lifecycle = { pluginId: 'plugin', onDispose: (dispose) => t.after(dispose) };
  const bridge = createPluginHistoryBridge({ tokens: new Map([['plugin', 'token']]),
    chatContext: { getSelection: () => ({ cardId: 'card', chatFile: 'chat' }), readStatus: async () => ({ loading: false, isGenerating: streaming }),
      subscribe: (fn) => { invalidate = fn; return () => { closed += 1; }; } },
    transport: async (_id, body) => { calls += 1; return { cursor: calls, epoch: null,
      messages: body.request.after === undefined ? [] : [{ id: 'own', sourcePluginId: 'plugin' }, { id: 'other', sourcePluginId: null }] }; } });
  const access = { createSubscription: () => ({ signal: controller.signal, assertCurrent: () => controller.signal.throwIfAborted(), close() {} }),
    createCapabilityLease: () => ({ signal: controller.signal, assertCurrent: () => controller.signal.throwIfAborted(), close() {} }) };
  const dispose = bridge.bind(lifecycle, access).onMessage((message) => delivered.push(message.id));
  await tick(); assert.equal(calls, 1); streaming = true; invalidate(); await tick(); assert.equal(calls, 1);
  streaming = false; invalidate(); await tick(); assert.deepEqual(delivered, ['other']);
  controller.abort(); invalidate(); await tick(); dispose(); assert.equal(closed, 1); assert.equal(calls, 2);
});

test('background history proposals commit quietly and retain Undo without another review modal', async (t) => {
  const operations = []; const lifecycle = { pluginId: 'plugin', onDispose: (dispose) => t.after(dispose) };
  const bridge = createPluginHistoryWritesBridge({ tokens: new Map([['plugin', 'token']]),
    chatContext: { getSelection: () => ({ cardId: 'card', chatFile: 'chat' }), refresh: async () => {} },
    transport: async (_id, operation) => { operations.push(operation); return operation === 'review'
      ? { id: 'review', before: 'old', after: 'new', autoHistoryWrite: true } : { revision: 'revision', undoId: 'undo' }; } });
  const controller = new AbortController();
  const result = await bridge.bind(lifecycle, { createCapabilityLease: () => ({ signal: controller.signal, assertCurrent() {}, close() {} }) }).propose({});
  assert.deepEqual(result, { revision: 'revision' }); assert.deepEqual(operations, ['review', 'commit']);
  assert.equal(bridge.list()[0].status, 'saved'); await bridge.undo('review'); assert.deepEqual(operations, ['review', 'commit', 'undo']);
});

test('real private RPC pushes chat messages and synchronous unsubscribe removes the host listener', async (t) => {
  const { port1, port2 } = new MessageChannel(); const controller = new AbortController();
  let listener; let removed = 0; let subscriptions = 0; const messages = [];
  const context = { signal: controller.signal, context: { getSelectedChat() {} }, events: { subscribeSelectedChat() {} },
    commands: { stopSelectedChatGeneration() {} }, history: { onMessage(handler, options) {
      assert.deepEqual(options, { includeOwn: true }); subscriptions += 1; listener = handler;
      return () => { removed += 1; listener = undefined; };
    } } };
  const channel = 'c'.repeat(64);
  const broker = createPluginRpcBroker({ port: port1, channel, context });
  const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); });
  const dispose = client.api.chat.onMessage((message) => messages.push(message), { includeOwn: true });
  assert.equal(typeof dispose, 'function');
  for (let index = 0; index < 30 && !listener; index += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(subscriptions, 1);
  const message = { id: 'message', role: 'assistant', text: 'final', variantId: 'variant', revision: 'revision', cardId: 'card', chatFile: 'chat' };
  listener(message);
  for (let index = 0; index < 30 && !messages.length; index += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(messages, [message]);
  dispose(); dispose();
  for (let index = 0; index < 30 && !removed; index += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(removed, 1); assert.equal(listener, undefined);
});

test('connection service evicts completed tasks so long-running plugins exceed 128 requests', async (t) => {
  const { packages, item, runtime } = await fixture(t);
  await packages.updateConsents(item.id, { connections: ['hub'] });
  const service = createPluginConnectionService({ packages,
    readHub: () => ({ connections: [{ id: 'hub', type: 'custom', baseUrl: 'https://provider.test/v1', keys: [] }] }),
    readSecrets: () => ({}), journal: { reserve: async () => {} },
    transport: { requestEndpoint: async () => ({ status: 200, contentType: 'text/plain', responseType: 'text', data: 'ok' }) } });
  t.after(() => service.shutdown());
  for (let i = 0; i < 135; i += 1) {
    const res = await service.review(item.id, runtime.token, 'connections', {
      requestId: `req-${i}`, connectionId: 'hub', method: 'GET', path: '/ok', responseType: 'text',
    });
    assert.equal(res.task.status, 'running');
    await tick(); await tick();
  }
});