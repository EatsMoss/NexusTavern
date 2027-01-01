import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MessageChannel } from 'node:worker_threads';
import { createPluginUiButtonHost, PLUGIN_BUTTON_LOCATIONS } from '../src/core/plugins/uiButtons.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';

const descriptor = (id = 'main', location = 'chat.header', order = 0) => ({ id, location, order, label: 'Native action' });
async function fixture(t) {
  let selection = { cardId: 'card', chatFile: 'chat', revision: 1 };
  let message = { id: 'message', role: 'assistant', text: 'Source', variantId: 'variant', revision: 1 };
  const chatContext = { getSelection: () => selection, readMessage: (id) => id === message.id ? message : null,
    readStatus: () => ({ loading: false, isGenerating: false }) };
  const buttons = createPluginUiButtonHost({ chatContext }); const contexts = new Map();
  const host = createPluginHost({ uiButtons: buttons, chatContext }); t.after(() => host.shutdown());
  const add = async (id = 'test.alpha', grants = ['ui.panel', 'messages.selected.read']) => {
    host.register({ manifestVersion: 1, id, name: id, version: '1.0.0', api: { major: 1, minMinor: 0 },
      entry: { client: 'index.js' }, permissions: { required: [], optional: ['ui.panel', 'messages.selected.read'] } },
    { activate(context) { contexts.set(id, context); } });
    host.setGrants(id, grants); await host.enable(id);
    const context = contexts.get(id); return { context, api: context.bindUiButtons(context) };
  };
  return { buttons, host, add, setSelection: (value) => { selection = value; }, setMessage: (value) => { message = value; }, getMessage: () => message };
}

test('native declarations cover six slots, order deterministically, reject executable shapes and detach projections', async (t) => {
  const { buttons, add } = await fixture(t); const { api: a } = await add(); const { api: b } = await add('test.beta');
  for (const [index, location] of PLUGIN_BUTTON_LOCATIONS.entries()) a.register(descriptor(`button_${index}`, location));
  b.register({ ...descriptor('0-main', 'chat.header', -1), icon: '🧩', badge: 0, tooltip: 'Open inventory' });
  assert.equal(buttons.list().length, 7); assert.equal(buttons.list('chat.header')[0].pluginId, 'test.beta');
  buttons.list()[0].label = 'Forged'; assert.equal(buttons.list()[0].label, 'Native action');
  for (const raw of [{ ...descriptor(), location: 'unknown' }, { ...descriptor(), html: '<b>unsafe</b>' },
    { ...descriptor(), onClick() {} }, { ...descriptor(), icon: 'x'.repeat(33) }, { ...descriptor(), order: 0.5 },
    { ...descriptor(), badge: {} }, { ...descriptor(), id: '../escape' }]) assert.throws(() => a.register(raw));
  assert.throws(() => b.register(descriptor('0-main'))); b.unregister('0-main'); assert.equal(buttons.list().length, 6);
});

test('click queue isolates plugins, rejects duplicates, stale versions, chat switches and modified messages', async (t) => {
  const { buttons, add, setSelection, setMessage, getMessage } = await fixture(t);
  const { api } = await add(); const { api: other } = await add('test.beta');
  api.register(descriptor()); let entry = buttons.list()[0];
  const id = buttons.invoke(entry.key, entry.version); assert.throws(() => buttons.invoke(entry.key, entry.version));
  assert.equal(other.next(), null); other.complete(id); assert.deepEqual(other.status(id), { cancelled: true });
  assert.deepEqual(api.next(), { id, buttonId: 'main', context: { location: 'chat.header',
    selection: { cardId: 'card', chatFile: 'chat', revision: 1 } } });
  assert.equal(api.next(), null); api.complete(id);
  const stale = buttons.invoke(entry.key, entry.version); setSelection({ cardId: 'card', chatFile: 'other', revision: 2 });
  assert.deepEqual(api.status(stale), { cancelled: true });
  api.unregister('main'); api.register(descriptor()); assert.throws(() => buttons.invoke(entry.key, entry.version));
  api.register(descriptor('message', 'message.actions')); entry = buttons.list('message.actions')[0];
  const messageId = buttons.invoke(entry.key, entry.version, 'message');
  assert.throws(() => buttons.invoke(entry.key, entry.version, 'message'));
  assert.deepEqual(api.next().context, { message: getMessage() });
  setMessage({ ...getMessage(), text: 'Edited', revision: 2 }); assert.deepEqual(api.status(messageId), { cancelled: true });
  assert.throws(() => buttons.invoke(entry.key, entry.version, 'missing'));
});

test('grants, revoke, disable and document signal clean registrations and pending clicks', async (t) => {
  const { buttons, host, add } = await fixture(t); const { api: denied } = await add('test.denied', []);
  assert.throws(() => denied.register(descriptor()), { code: 'PLUGIN_PERMISSION_DENIED' });
  const { api, context } = await add('test.alpha', ['ui.panel']); api.register(descriptor('message', 'message.actions'));
  let entry = buttons.list()[0]; assert.throws(() => buttons.invoke(entry.key, entry.version, 'message'), { code: 'PLUGIN_PERMISSION_DENIED' });
  api.register(descriptor()); entry = buttons.list('chat.header')[0]; const pending = buttons.invoke(entry.key, entry.version);
  host.revoke('test.alpha'); assert.deepEqual(buttons.list(), []); assert.deepEqual(api.status(pending), { cancelled: true });
  host.setGrants('test.alpha', ['ui.panel']);
  const controller = new AbortController(); const disposers = [];
  const documentApi = context.bindUiButtons({ ...context, signal: controller.signal, onDispose: (fn) => disposers.push(fn) });
  documentApi.register(descriptor('document')); controller.abort(); assert.deepEqual(buttons.list(), []);
  assert.throws(() => documentApi.register(descriptor()));
  api.register(descriptor()); await host.disable('test.alpha'); assert.deepEqual(buttons.list(), []);
  assert.throws(() => api.register(descriptor()));
});

test('real RPC delivers immediate click notifications and asynchronous idempotent unregister without idle polling', async (t) => {
  const { buttons, add } = await fixture(t); const { context } = await add(); const { port1, port2 } = new MessageChannel();
  const channel = 'a'.repeat(64); const methods = [];
  port1.addEventListener('message', (event) => { const value = JSON.parse(event.data); if (value.method) methods.push(value.method); });
  const broker = createPluginRpcBroker({ port: port1, channel, context: { ...context, uiButtons: context.bindUiButtons(context) } });
  const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); });
  let resolveClick; const click = new Promise((resolve) => { resolveClick = resolve; });
  const off = await client.api.ui.registerButton(descriptor(), (value) => resolveClick(value));
  assert.equal(methods.includes('ui.nextButton'), false);
  const entry = buttons.list()[0]; buttons.invoke(entry.key, entry.version);
  assert.equal((await click).location, 'chat.header');
  await off(); await off(); assert.deepEqual(buttons.list(), []);
  assert.equal(methods.filter((method) => method === 'ui.unregisterButton').length, 1);
});