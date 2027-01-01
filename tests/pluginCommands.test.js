import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { createSelectedChatAdapter } from '../src/core/plugins/chatAdapter.js';
import { createPluginCommandHost } from '../src/core/plugins/commands.js';
import { createPluginHost } from '../src/core/plugins/host.js';

const capability = 'commands.chat.generation.stop';
const operation = capability;
const request = () => ({ target: { cardId: 'Fixture.json', chatFile: 'first.jsonl' }, selectionRevision: 1 });
const manifest = (id = 'fixture.commands') => ({ manifestVersion: 1, id, name: 'Commands', version: '1.0.0',
  api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: [],
    optional: ['context.chat.read', capability] } });

async function setup(t, options = {}) {
  let context;
  const calls = [];
  const selection = { revision: 1, ...request().target };
  const port = { getSelection: () => selection, readStatus: () => ({ loading: false, isGenerating: true }),
    stopGeneration(value) { calls.push(value); value.assertCurrent(); return true; }, ...options.port };
  const host = createPluginHost({ chatContext: port, ...options.host });
  t.after(() => host.shutdown());
  host.register(manifest(), { activate(value) { context = value; } });
  await host.enable('fixture.commands');
  if (options.grants !== false) host.setGrants('fixture.commands', [capability]);
  return { host, context, calls, selection, port, stop: (...args) => context.commands.stopSelectedChatGeneration(...args) };
}

test('command boundary is frozen, named, default-deny and distinct from read access', async (t) => {
  const fixture = await setup(t, { grants: false });
  assert.ok(Object.isFrozen(fixture.context.commands));
  assert.deepEqual(Object.keys(fixture.context.commands), ['stopSelectedChatGeneration']);
  await assert.rejects(fixture.stop(request()), { code: 'PLUGIN_PERMISSION_DENIED', operation });
  fixture.host.setGrants('fixture.commands', ['context.chat.read']);
  await assert.rejects(fixture.stop(request()), { code: 'PLUGIN_PERMISSION_DENIED' });
  assert.equal(fixture.calls.length, 0);
  fixture.host.setGrants('fixture.commands', [capability]);
  assert.equal((await fixture.stop(request())).stopRequested, true);
  await assert.rejects(fixture.context.context.getSelectedChat(), { code: 'PLUGIN_PERMISSION_DENIED' });
});

test('command result and origin are detached and host-created, without owner authority or private data', async (t) => {
  const fixture = await setup(t);
  const result = await fixture.stop(request());
  assert.deepEqual(result, { command: 'chat.generation.stop', ...request(),
    origin: { type: 'plugin', pluginId: 'fixture.commands', instanceId: fixture.context.instanceId }, stopRequested: true });
  assert.equal(fixture.calls.length, 1);
  assert.ok(Object.isFrozen(fixture.calls[0].selection));
  assert.ok(Object.isFrozen(fixture.calls[0].origin));
  result.origin.pluginId = 'forged'; result.target.cardId = 'forged';
  assert.equal(fixture.calls[0].origin.pluginId, 'fixture.commands');
  assert.equal((await fixture.stop(request())).target.cardId, 'Fixture.json');
  assert.equal(getEventListeners(fixture.context.signal, 'abort').length, 0);
});

test('command validates exact plain data requests without invoking getters or accepting forged authority', async (t) => {
  const fixture = await setup(t); let getters = 0;
  const getter = { get target() { getters += 1; return request().target; }, selectionRevision: 1 };
  const targetGetter = { target: { get cardId() { getters += 1; return 'Fixture.json'; }, chatFile: 'first.jsonl' }, selectionRevision: 1 };
  for (const args of [[], [undefined], [null], [request(), undefined], [getter], [targetGetter], [Object.create(request())],
    [{ ...request(), origin: { type: 'plugin' } }], [{ ...request(), pluginId: 'other' }], [{ ...request(), signal: {} }],
    [{ ...request(), selectionRevision: '1' }], [{ ...request(), selectionRevision: -1 }],
    [{ ...request(), selectionRevision: Number.MAX_SAFE_INTEGER + 1 }],
    [{ ...request(), target: { ...request().target, extra: 'private' } }],
    [{ ...request(), target: { cardId: null, chatFile: null } }],
    [{ ...request(), target: { cardId: '', chatFile: 'first.jsonl' } }],
    [{ ...request(), target: { cardId: ' Fixture.json', chatFile: 'first.jsonl' } }],
    [{ ...request(), target: { cardId: 'Fixture.json', chatFile: '\u0000private' } }],
    [{ ...request(), [Symbol('private')]: true }]]) {
    await assert.rejects(fixture.stop(...args), { code: 'PLUGIN_COMMAND_REQUEST_INVALID', operation });
  }
  assert.equal(getters, 0); assert.equal(fixture.calls.length, 0);
});

test('caller mutation after admission cannot redirect detached target or revision', async (t) => {
  const fixture = await setup(t); const raw = request(); const pending = fixture.stop(raw);
  raw.target.cardId = 'Other.json'; raw.target.chatFile = 'second.jsonl'; raw.selectionRevision = 99;
  const result = await pending; assert.deepEqual(result.target, request().target);
  assert.equal(result.selectionRevision, 1); assert.equal(fixture.calls[0].selection.chatFile, 'first.jsonl');
});

test('another plugin cannot inherit command permission and API has no arbitrary dispatch', async (t) => {
  const fixture = await setup(t); let other;
  fixture.host.register(manifest('fixture.other'), { activate(value) { other = value; } });
  await fixture.host.enable('fixture.other');
  await assert.rejects(other.commands.stopSelectedChatGeneration(request()), { code: 'PLUGIN_PERMISSION_DENIED' });
  for (const name of ['execute', 'dispatch', 'stopGeneration', 'setGrants', 'getSelection']) {
    assert.equal(Object.hasOwn(fixture.context.commands, name), false);
  }
  assert.equal(fixture.calls.length, 0);
});

test('synchronous owner selection getter reentrancy cannot revoke permission before dispatch unnoticed', async (t) => {
  let fixture; let reads = 0;
  fixture = await setup(t, { port: { getSelection() {
    reads += 1; if (reads === 2) fixture.host.revoke('fixture.commands');
    return { revision: 1, ...request().target };
  } } });
  await assert.rejects(fixture.stop(request()), { code: 'PLUGIN_PERMISSION_REVOKED', operation });
  assert.equal(fixture.calls.length, 0);
});

test('malformed owner selection fails closed with fixed diagnostics', async (t) => {
  for (const value of [null, { revision: -1, ...request().target }, { revision: 1, cardId: null, chatFile: 'private' }]) {
    const fixture = await setup(t, { port: { getSelection: () => value } });
    await assert.rejects(fixture.stop(request()), (error) => error.code === 'PLUGIN_CONTEXT_INVALID'
      && error.operation === operation && !JSON.stringify(error).includes('private'));
    assert.equal(fixture.calls.length, 0);
  }
});

test('post-dispatch owner projection cannot revoke permission and still publish success', async (t) => {
  let fixture; let reads = 0;
  fixture = await setup(t, { port: { getSelection() {
    reads += 1; if (reads === 3) fixture.host.revoke('fixture.commands');
    return { revision: 1, ...request().target };
  } } });
  await assert.rejects(fixture.stop(request()), { code: 'PLUGIN_PERMISSION_REVOKED', operation });
  assert.equal(fixture.calls.length, 1, 'Already-dispatched Stop is not rolled back by denied publication');
});

for (const patch of [{ revision: 2 }, { cardId: 'Other.json' }, { chatFile: 'second.jsonl' }, { cardId: null, chatFile: null }]) {
  test(`command rejects stale selected target ${JSON.stringify(patch)} before dispatch`, async (t) => {
    const fixture = await setup(t); Object.assign(fixture.selection, patch);
    await assert.rejects(fixture.stop(request()), { code: 'PLUGIN_CONTEXT_STALE', operation });
    assert.equal(fixture.calls.length, 0);
  });
}

for (const change of ['switch', 'revoke', 'disable', 'shutdown']) {
  test(`command rechecks ${change} across its admission microtask without dispatch`, async (t) => {
    const fixture = await setup(t);
    const pending = fixture.stop(request());
    let cleanup;
    if (change === 'switch') fixture.selection.revision += 1;
    if (change === 'revoke') { fixture.host.revoke('fixture.commands'); fixture.host.setGrants('fixture.commands', [capability]); }
    if (change === 'disable') cleanup = fixture.host.disable('fixture.commands');
    if (change === 'shutdown') cleanup = fixture.host.shutdown();
    await assert.rejects(pending, { code: { switch: 'PLUGIN_CONTEXT_STALE', revoke: 'PLUGIN_PERMISSION_REVOKED',
      disable: 'PLUGIN_ACCESS_INSTANCE_INVALID', shutdown: 'PLUGIN_ACCESS_CLOSED' }[change], operation });
    await cleanup; assert.equal(fixture.calls.length, 0);
  });
}

test('retained command cannot operate after disable/re-enable or same-ID registration replacement', async (t) => {
  const fixture = await setup(t); const old = fixture.context.commands;
  await fixture.host.disable('fixture.commands'); await fixture.host.enable('fixture.commands');
  await assert.rejects(old.stopSelectedChatGeneration(request()), { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
  await fixture.host.disable('fixture.commands'); await fixture.host.unregister('fixture.commands');
  fixture.host.register(manifest(), { activate() {} });
  fixture.host.setGrants('fixture.commands', [capability]); await fixture.host.enable('fixture.commands');
  await assert.rejects(old.stopSelectedChatGeneration(request()), { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
  assert.equal(fixture.calls.length, 0);
});

test('read-only owner has an explicit unavailable command even with synthetic grants', async (t) => {
  const fixture = await setup(t, { port: { stopGeneration: undefined } });
  await assert.rejects(fixture.stop(request()), { code: 'PLUGIN_COMMAND_UNAVAILABLE', operation });
});

test('command returns false for no matching local generation without implying saved state', async (t) => {
  const fixture = await setup(t, { port: { stopGeneration: () => false } });
  assert.equal((await fixture.stop(request())).stopRequested, false);
});

test('owner failures and invalid asynchronous results expose only fixed diagnostics and release leases', async (t) => {
  let fail = true;
  const fixture = await setup(t, { port: { stopGeneration() {
    if (fail) throw new Error('private-provider-key'); return true;
  } }, host: { accessOptions: { maxPendingPerInstance: 1 } } });
  await assert.rejects(fixture.stop(request()), (error) => error.code === 'PLUGIN_COMMAND_FAILED'
    && !JSON.stringify(error).includes('private-provider-key'));
  fail = false; assert.equal((await fixture.stop(request())).stopRequested, true);
  for (const value of [undefined, 'yes', {}, Promise.reject(new Error('private-late-key'))]) {
    const faulty = await setup(t, { port: { stopGeneration: () => value } });
    await assert.rejects(faulty.stop(request()), { code: 'PLUGIN_COMMAND_FAILED' });
  }
});

test('commands share the existing pending budget with context reads and repeated calls release listeners', async (t) => {
  const fixture = await setup(t, { host: { accessOptions: { maxPendingPerInstance: 1 } } });
  fixture.host.setGrants('fixture.commands', [capability, 'context.chat.read']);
  const pending = fixture.context.context.getSelectedChat();
  await assert.rejects(fixture.stop(request()), { code: 'PLUGIN_REQUEST_LIMIT', operation });
  await pending;
  for (let count = 0; count < 40; count += 1) await fixture.stop(request());
  assert.equal(getEventListeners(fixture.context.signal, 'abort').length, 0);
});

test('owner adapter rejects loading, structural revisions and same-identity replacement, but allows pagination', async (t) => {
  const state = { selectedCardId: 'Fixture.json', session: { ...request().target }, windowRevision: 1, cardRevision: 1,
    loading: false, isGenerating: true };
  let dispatched = 0;
  const adapter = createSelectedChatAdapter({ getState: () => state, stopGeneration() { dispatched += 1; return true; } });
  const fixture = await setup(t, { port: adapter });
  const current = () => ({ target: request().target, selectionRevision: adapter.getSelection().revision });
  const saved = current();
  state.messages = ['prepended'];
  assert.equal((await fixture.stop(saved)).stopRequested, true);
  state.loading = true;
  await assert.rejects(fixture.stop(saved), { code: 'PLUGIN_COMMAND_TARGET_UNAVAILABLE' });
  state.loading = false; state.windowRevision += 1;
  await assert.rejects(fixture.stop(saved), { code: 'PLUGIN_CONTEXT_STALE' });
  const replacement = current(); state.session = { ...request().target };
  await assert.rejects(fixture.stop(replacement), { code: 'PLUGIN_CONTEXT_STALE' });
  assert.equal((await fixture.stop(current())).stopRequested, true); assert.equal(dispatched, 2);
});

test('owner reentrancy rechecks grants and a post-dispatch cancellation never promises rollback', async (t) => {
  let fixture;
  fixture = await setup(t, { port: { stopGeneration({ assertCurrent }) {
    fixture.host.revoke('fixture.commands'); assertCurrent(); return true;
  } } });
  await assert.rejects(fixture.stop(request()), { code: 'PLUGIN_PERMISSION_REVOKED', operation });
  let committed = 0;
  const after = await setup(t, { port: { stopGeneration() { committed += 1; after.host.revoke('fixture.commands'); return true; } } });
  await assert.rejects(after.stop(request()), { code: 'PLUGIN_PERMISSION_REVOKED' });
  assert.equal(committed, 1, 'Already-dispatched Stop cannot be rolled back');
});

test('command factory validates adapters and core has no workspace/application imports', async () => {
  for (const options of [undefined, {}, { access: { bind() {} }, getSelection() {}, stopGeneration: true }]) {
    assert.throws(() => createPluginCommandHost(options), TypeError);
  }
  const source = await fs.readFile(new URL('../src/core/plugins/commands.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from ['"].*(?:features|app|react|node:)|\b(?:fetch|setMessages|setState|window|document)\s*[.(]/);
});

test('actual streaming-owner command admits only matching current stream and preserves existing Stop', async () => {
  const source = (await fs.readFile(new URL('../src/features/chat/useChatStreaming.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  const start = source.indexOf('const stopSelectedGeneration = useCallback(');
  const end = source.indexOf('\n\n  const respondImageReview', start);
  assert.ok(start >= 0 && end > start);
  const refs = { latestContextRef: { current: { selectedCardId: 'Fixture.json', activeChatFile: 'first.jsonl' } }, activeStreamCardRef: { current: 'Fixture.json' },
    activeStreamChatRef: { current: 'first.jsonl' }, genRequestIdRef: { current: 'generation-1' } };
  let stopped = 0;
  const make = new Function(...Object.keys(refs), 'stopGeneration', `const useCallback = (fn) => fn; ${source.slice(start, end)}; return stopSelectedGeneration;`);
  const stop = make(...Object.values(refs), () => { stopped += 1; });
  assert.equal(stop(request().target), true);
  assert.equal(stop({ ...request().target, cardId: 'Other.json' }), false);
  assert.equal(stop({ ...request().target, chatFile: 'second.jsonl' }), false);
  refs.activeStreamChatRef.current = 'second.jsonl'; assert.equal(stop(request().target), false);
  refs.activeStreamChatRef.current = 'first.jsonl'; refs.genRequestIdRef.current = ''; assert.equal(stop(request().target), false);
  refs.genRequestIdRef.current = 'generation-2'; refs.latestContextRef.current = { selectedCardId: 'Fixture.json', activeChatFile: 'second.jsonl' };
  assert.equal(stop(request().target), false); assert.equal(stopped, 1);
});
