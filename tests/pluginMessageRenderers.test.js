import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { createPluginMessageRendererHost } from '../src/core/plugins/messageRenderers.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';
import { packageManifest } from './pluginPackageHelpers.js';

function fixture(t, timeoutMs = 500) {
  let message = { id: 'message', role: 'assistant', text: 'Source', variantId: 'variant', revision: 1 };
  let selection = { revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' };
  const listeners = new Set(); const apis = new Map();
  const context = { getSelection: () => selection, readStatus: () => ({ loading: false }),
    readMessage: () => message, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
  const renderers = createPluginMessageRendererHost({ chatContext: context, timeoutMs });
  const host = createPluginHost({ chatContext: context, messageRenderers: renderers });
  t.after(() => host.shutdown());
  const add = async (id = 'fixture.rich', grants = ['text.display', 'ui.panel']) => {
    host.register(packageManifest({ id, permissions: { required: [], optional: ['text.display', 'ui.panel'] } }),
      { activate(api) { apis.set(id, api); } });
    host.setGrants(id, grants); await host.enable(id); return apis.get(id).messageRenderers;
  };
  return { renderers, host, add, apis,
    edit() { message = { ...message, text: 'Edited', revision: 2 }; for (const fn of [...listeners]) fn(); },
    switchChat() { selection = { ...selection, revision: 2, chatFile: 'second.jsonl' }; for (const fn of [...listeners]) fn(); } };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

for (const [raw, mode] of [[{ html: 'Replace' }, 'replace'], [{ html: 'Append', mode: 'append' }, 'append'],
  [{ appendHtml: 'Alias append' }, 'append'], [{ prependHtml: 'Alias prepend' }, 'prepend']]) {
  test(`renderer retains normalized ${mode} mode and owned actions for ${JSON.stringify(raw)}`, async (t) => {
    const f = fixture(t); const api = await f.add(); api.register({ id: 'rich' });
    const pending = f.renderers.render('message', 'Source'); const task = api.next();
    api.result(task.id, raw); const result = await pending;
    assert.equal(result.mode, mode); assert.equal(result.html, raw.html ?? raw.appendHtml ?? raw.prependHtml);
    f.renderers.invoke(result.token, 'inspect'); assert.equal(api.next().event.messageId, 'message');
    f.renderers.release(result.token);
  });
}

for (const action of ['release', 'edit', 'switchChat', 'revoke', 'disable', 'safeMode', 'unregister', 'shutdown', 'abort']) {
  test(`island session closes during startup after ${action}`, async (t) => {
    const f = fixture(t); const api = await f.add(); api.register({ id: 'rich' });
    const controller = new AbortController();
    const pending = f.renderers.render('internal-card', 'Source', { signal: controller.signal }); const task = api.next();
    api.result(task.id, { html: 'Fallback', island: true }); const result = await pending;
    assert.throws(() => f.renderers.mountIsland(result.token, 'fixture.other', () => {}), { code: 'PLUGIN_MESSAGE_RENDER_INVALID' });
    let signal; let finish; let closes = 0;
    const close = f.renderers.mountIsland(result.token, 'fixture.rich', (context) => {
      signal = context.signal; assert.equal(context.message.id, 'message'); assert.equal(context.rendererId, 'rich');
      return new Promise((resolve) => { finish = resolve; });
    });
    assert.throws(() => f.renderers.mountIsland(result.token, 'fixture.rich', () => {}), { code: 'PLUGIN_MESSAGE_RENDER_INVALID' });
    if (action === 'release') f.renderers.release(result.token);
    else if (action === 'revoke') f.host.revoke('fixture.rich', 'ui.panel');
    else if (action === 'disable') await f.host.disable('fixture.rich');
    else if (action === 'safeMode') await f.host.setSafeMode(true);
    else if (action === 'unregister') api.unregister('rich');
    else if (action === 'shutdown') await f.host.shutdown();
    else if (action === 'abort') controller.abort();
    else f[action]();
    assert.equal(signal.aborted, true);
    finish({ close() { closes += 1; } }); await tick(); close(); assert.equal(closes, 1);
  });
}

test('retained islands have independent tokens and releasing one cancels only its own session and actions', async (t) => {
  const f = fixture(t); const api = await f.add(); api.register({ id: 'rich' });
  const views = [];
  for (const owner of ['first-card', 'second-card']) {
    const pending = f.renderers.render(owner, 'Source'); const task = api.next();
    api.result(task.id, { html: 'Fallback', island: true }); views.push(await pending);
  }
  const closed = [0, 0]; const signals = [];
  views.forEach((view, index) => f.renderers.mountIsland(view.token, 'fixture.rich', ({ signal }) => {
    signals.push(signal); return { close() { closed[index] += 1; } };
  }));
  await tick();
  f.renderers.invoke(views[0].token, 'inspect'); const action = api.next();
  f.renderers.release(views[0].token);
  assert.equal(api.status(action.id).cancelled, true);
  assert.deepEqual(closed, [1, 0]); assert.equal(signals[1].aborted, false);
  f.renderers.invoke(views[1].token, 'inspect'); assert.equal(api.next().kind, 'action');
  await f.host.shutdown(); assert.deepEqual(closed, [1, 1]);
});

test('failed island startup releases its lease without invalidating HTML fallback or action handler', async (t) => {
  const f = fixture(t); const api = await f.add(); api.register({ id: 'rich' });
  const pending = f.renderers.render('message', 'Source'); const task = api.next();
  api.result(task.id, { html: 'Fallback', island: true }); const view = await pending;
  let signal;
  f.renderers.mountIsland(view.token, 'fixture.rich', (context) => {
    signal = context.signal; return Promise.reject(new Error('Client failed'));
  });
  await tick(); assert.equal(signal.aborted, true); assert.equal(api.status(view.token).cancelled, false);
  f.renderers.invoke(view.token, 'inspect'); assert.equal(api.next().kind, 'action');
  f.renderers.release(view.token);
});

test('island mount requires both a retained island result and current ui.panel', async (t) => {
  const f = fixture(t); const api = await f.add('fixture.rich', ['text.display']); api.register({ id: 'rich' });
  const pending = f.renderers.render('message', 'Source'); const task = api.next();
  api.result(task.id, { html: 'Fallback', island: true }); const result = await pending;
  assert.throws(() => f.renderers.mountIsland(result.token, 'fixture.rich', () => { throw new Error('must not execute'); }), { code: 'PLUGIN_PERMISSION_DENIED' });
  f.renderers.release(result.token);
});

test('independent surfaces in one plugin instance cannot consume or unregister the handler renderer', async (t) => {
  const f = fixture(t); const api = await f.add(); api.register({ id: 'rich' });
  const context = f.apis.get('fixture.rich'); const controller = new AbortController(); const disposers = [];
  const surface = { ...context, signal: controller.signal, onDispose: (fn) => disposers.push(fn) };
  const surfaceApi = context.bindMessageRenderers(surface);
  const pending = f.renderers.render('message', 'Source');
  assert.equal(surfaceApi.next(), null); surfaceApi.unregister('rich');
  const task = api.next();
  assert.throws(() => surfaceApi.result(task.id, { html: 'Forged' }), { code: 'PLUGIN_MESSAGE_RENDER_INVALID' });
  controller.abort(); for (const dispose of disposers) dispose();
  api.result(task.id, { html: 'Handler' }); assert.equal((await pending).html, 'Handler');
  f.renderers.release(task.id);
});

test('renderer registration is permission-bound, identity-free and validated without executing accessors', async (t) => {
  const f = fixture(t); const api = await f.add(); const denied = await f.add('fixture.denied', []);
  assert.throws(() => denied.register({ id: 'rich' }), { code: 'PLUGIN_PERMISSION_DENIED' });
  for (const raw of [{ id: 'rich', pluginId: 'other' }, { id: 'Bad' }, { id: 'rich', priority: 1001 },
    { get id() { throw new Error('accessor executed'); } }]) {
    assert.throws(() => api.register(raw), { code: 'PLUGIN_MESSAGE_RENDER_INVALID' });
  }
  assert.equal(api.register({ id: 'rich' }), 'fixture.rich:rich');
  assert.throws(() => api.register({ id: 'rich' }), { code: 'PLUGIN_MESSAGE_RENDER_INVALID' });
  api.unregister('rich'); assert.equal(f.renderers.hasRenderers(), false);
});

test('render output preserves owner identity and actions route only to the producing instance', async (t) => {
  const f = fixture(t); const api = await f.add(); const other = await f.add('fixture.other');
  api.register({ id: 'rich' });
  const pending = f.renderers.render('message', 'Source'); const task = api.next();
  assert.deepEqual(task.message, { id: 'message', role: 'assistant', text: 'Source', variantId: 'variant', revision: 1 });
  assert.throws(() => other.result(task.id, { html: 'forged' }), { code: 'PLUGIN_MESSAGE_RENDER_INVALID' });
  api.result(task.id, { html: '<button>Roll</button>', css: 'button {color:red}' });
  const result = await pending;
  assert.equal(result.pluginId, 'fixture.rich'); assert.equal(result.token, task.id);
  f.renderers.invoke(result.token, 'roll', '{"count":2}'); assert.equal(other.next(), null);
  const action = api.next(); assert.equal(action.kind, 'action');
  assert.deepEqual(action.event, { messageId: 'message', rendererId: 'rich', action: 'roll', payload: { count: 2 } });
  api.result(action.id, null); f.renderers.release(result.token);
  assert.throws(() => f.renderers.invoke(result.token, 'roll'), { code: 'PLUGIN_MESSAGE_RENDER_INVALID' });
});

test('renderAll composes multiple append/prepend widgets and invalidate notifies subscribers', async (t) => {
  const f = fixture(t);
  const first = await f.add('fixture.first');
  const second = await f.add('fixture.second');
  first.register({ id: 'translator', priority: 10 });
  second.register({ id: 'card', priority: 5 });
  const pending = f.renderers.renderAll('message', 'Source');
  const task1 = first.next();
  first.result(task1.id, { mode: 'append', html: '<p>Translated</p>' });
  await tick();
  const task2 = second.next();
  second.result(task2.id, { mode: 'append', html: '<div>Item</div>' });
  const items = await pending;
  assert.equal(items.length, 2);
  assert.deepEqual(items.map((item) => item.html), ['<p>Translated</p>', '<div>Item</div>']);
  const revBefore = f.renderers.getRevision();
  first.invalidate();
  assert.equal(f.renderers.getRevision(), revBefore + 1);
  for (const item of items) f.renderers.release(item.token);
});

test('actions require ui.panel separately from text.display', async (t) => {
  const f = fixture(t); const api = await f.add('fixture.rich', ['text.display']); api.register({ id: 'rich' });
  const pending = f.renderers.render('message', 'Source'); const task = api.next(); api.result(task.id, { html: 'Rich' });
  const result = await pending;
  assert.throws(() => f.renderers.invoke(result.token, 'inspect'), { code: 'PLUGIN_PERMISSION_DENIED' });
  f.renderers.release(result.token);
});

test('host owner ID stays separate from the opaque message ID sent across RPC', async (t) => {
  const f = fixture(t); const api = await f.add(); api.register({ id: 'rich' });
  // The real chat identity adapter uses a different opaque ID, not the card ID.
  const pending = f.renderers.render('internal-card-id', 'Source');
  const task = api.next(); assert.equal(task.message.id, 'message');
  api.result(task.id, { html: 'Rich' }); const result = await pending;
  f.renderers.invoke(result.token, 'inspect'); assert.equal(api.next().event.messageId, 'message');
  f.renderers.release(result.token);
});

for (const action of ['edit', 'switchChat', 'revoke', 'disable', 'safeMode', 'shutdown', 'unregister', 'abort']) {
  test(`renderer rejects queued and retained output after ${action}`, async (t) => {
    const f = fixture(t); const api = await f.add(); api.register({ id: 'rich' });
    const controller = new AbortController(); const pending = f.renderers.render('message', 'Source', { signal: controller.signal });
    const task = api.next();
    if (action === 'edit' || action === 'switchChat') f[action]();
    else if (action === 'revoke') f.host.revoke('fixture.rich', 'text.display');
    else if (action === 'disable') await f.host.disable('fixture.rich');
    else if (action === 'safeMode') await f.host.setSafeMode(true);
    else if (action === 'shutdown') await f.host.shutdown();
    else if (action === 'unregister') api.unregister('rich');
    else controller.abort();
    assert.equal(await pending, null); assert.equal(api.status(task.id).cancelled, true);
    assert.throws(() => api.result(task.id, { html: 'Late' }), { code: 'PLUGIN_MESSAGE_RENDER_INVALID' });
  });
}

test('null, invalid output and timeouts fall back, stable priority chooses the first successful renderer', async (t) => {
  const f = fixture(t, 30); const api = await f.add(); api.register({ id: 'first', priority: 1 }); api.register({ id: 'second' });
  let pending = f.renderers.render('message', 'Source'); let task = api.next(); assert.equal(task.rendererId, 'first');
  api.result(task.id, null); await tick(); task = api.next(); api.result(task.id, { html: 'Second' });
  const result = await pending; assert.equal(result.rendererId, 'second'); f.renderers.release(result.token);
  pending = f.renderers.render('message', 'Source'); task = api.next();
  assert.throws(() => api.result(task.id, { html: 1 }), { code: 'PLUGIN_MESSAGE_RENDER_INVALID' });
  assert.equal(await pending, null);
  assert.equal(await f.renderers.render('message', 'Wrong source'), null);
});

test('real RPC client renders and dispatches sanitized-view actions without transferring callbacks', async (t) => {
  const f = fixture(t, 1000); await f.add(); const context = f.apis.get('fixture.rich');
  const ports = new MessageChannel(); const channel = 'a'.repeat(64);
  const broker = createPluginRpcBroker({ port: ports.port1, channel, context });
  const client = createPluginRpcClient({ port: ports.port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); });
  const dispose = await client.api.messages.registerRenderer({ id: 'rich' }, (message) => ({ html: `<p>${message.text}</p>` }));
  const result = await f.renderers.render('message', 'Source'); assert.equal(result.html, '<p>Source</p>');
  const received = new Promise((resolve) => client.api.messages.onMessageActionClick(resolve));
  f.renderers.invoke(result.token, 'inspect', '{"count":1}');
  assert.deepEqual(await received, { messageId: 'message', rendererId: 'rich', action: 'inspect', payload: { count: 1 } });
  await dispose(); assert.equal(f.renderers.hasRenderers(), false);
});