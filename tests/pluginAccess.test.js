import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import { createPluginRegistry } from '../src/core/plugins/registry.js';
import { createPluginAccessController } from '../src/core/plugins/access.js';
import { createPluginContextHost } from '../src/core/plugins/context.js';
import { PluginAccessError } from '../src/core/plugins/errors.js';

const manifest = (id = 'example.notes', permissions = { required: ['context.chat.read'], optional: ['storage.read'] }) =>
  ({ manifestVersion: 1, id, name: 'Notes', version: '1.0.0', api: { major: 1, minMinor: 0 },
    entry: { client: 'index.js' }, permissions });
const selection = (patch = {}) => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl', ...patch });
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const turn = () => new Promise((resolve) => setImmediate(resolve));

async function setup(t, { readStatus = () => ({ loading: false, isGenerating: true }),
  getSelection, accessOptions, timeoutMs = 1000, permissions } = {}) {
  const registry = createPluginRegistry();
  const access = createPluginAccessController({ registry, ...accessOptions });
  const state = { selected: selection(), reads: 0, selections: 0 };
  const host = createPluginContextHost({ access, timeoutMs,
    getSelection() { state.selections += 1; return getSelection ? getSelection() : state.selected; },
    readStatus(options) { state.reads += 1; return readStatus(options); },
  });
  let context;
  registry.register(manifest('example.notes', permissions), { activate(value) { context = value; } });
  await registry.enable('example.notes');
  t.after(async () => { access.dispose(); await registry.shutdown(); });
  return { registry, access, host, context, state, api: host.bind(context) };
}

test('plugin grants default to deny, are detached, and never imply other capabilities', async (t) => {
  const { registry, access, api, state } = await setup(t);
  assert.deepEqual(access.getGrants('example.notes'), []);
  await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_PERMISSION_DENIED' });
  assert.equal(state.reads, 0); assert.equal(state.selections, 0);
  const raw = ['storage.read'];
  const granted = access.setGrants('example.notes', raw);
  raw.push('context.chat.read'); granted.push('context.chat.read');
  access.getGrants('example.notes').push('context.chat.read');
  await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_PERMISSION_DENIED' });
  assert.deepEqual(access.getGrants('example.notes'), ['storage.read']);
  assert.equal(registry.get('example.notes').state, 'active', 'This step checks reads, not required grants at activation.');
  access.setGrants('example.notes', ['context.chat.read']);
  assert.equal((await api.getSelectedChat()).chat.chatFile, 'first.jsonl');
});

test('grants reject unknown, unrequested, duplicate and executable array fields without changing the prior decision', async (t) => {
  const { access } = await setup(t);
  access.setGrants('example.notes', ['context.chat.read']);
  let calls = 0;
  const getter = ['context.chat.read'];
  Object.defineProperty(getter, '0', { get() { calls += 1; return 'context.chat.read'; }, enumerable: true });
  const iterator = ['context.chat.read'];
  Object.setPrototypeOf(iterator, { [Symbol.iterator]() { calls += 1; return [][Symbol.iterator](); } });
  const symbol = ['context.chat.read']; symbol[Symbol('private')] = true;
  for (const value of [null, {}, 'context.chat.read', ['network.any'], ['storage.write'],
    ['context.chat.read', 'context.chat.read'], [true], Array(1), getter, iterator, symbol]) {
    assert.throws(() => access.setGrants('example.notes', value), { code: 'PLUGIN_GRANTS_INVALID' });
    assert.deepEqual(access.getGrants('example.notes'), ['context.chat.read']);
  }
  assert.equal(calls, 0);
});

test('access binds actual lifecycle contexts, not IDs, copies, or another registry context', async (t) => {
  const { access, host, context, registry } = await setup(t);
  access.setGrants('example.notes', ['context.chat.read']);
  const other = createPluginRegistry();
  let foreign;
  other.register(manifest(), { activate(value) { foreign = value; } });
  await other.enable('example.notes');
  t.after(() => other.shutdown());
  assert.equal(foreign.instanceId, context.instanceId, 'Coinciding IDs must not confer authority.');
  for (const candidate of [null, context.instanceId, { ...context }, foreign, registry.get('example.notes')]) {
    assert.throws(() => host.bind(candidate), { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
  }
  assert.equal(Object.isFrozen(host.bind(context)), true);
  assert.deepEqual(Object.keys(host.bind(context)), ['getSelectedChat']);
});

test('selected chat output is allowlisted, detached and excludes messages, prompt and secrets', async (t) => {
  let inspected = 0;
  let options;
  const status = { loading: true, isGenerating: false, messages: [{ mes: 'private-message' }],
    providerKey: 'private-key', get prompt() { inspected += 1; return 'private-prompt'; } };
  const { access, api, state } = await setup(t, { readStatus(value) { options = value; return status; } });
  state.selected.messages = [{ mes: 'private-history' }];
  Object.defineProperty(state.selected, 'secrets', { get() { inspected += 1; return 'private'; } });
  access.setGrants('example.notes', ['context.chat.read']);
  const result = await api.getSelectedChat();
  assert.deepEqual(result, { selectionRevision: 1, chat: { cardId: 'Fixture.json', chatFile: 'first.jsonl',
    loading: true, isGenerating: false } });
  assert.deepEqual(Object.keys(options), ['selection', 'signal']);
  assert.deepEqual(options.selection, selection());
  assert.doesNotMatch(JSON.stringify(result), /private|messages|prompt|provider/);
  assert.equal(inspected, 0);
  result.chat.cardId = 'changed'; options.selection.cardId = 'changed';
  assert.equal(state.selected.cardId, 'Fixture.json');
  assert.equal((await api.getSelectedChat()).chat.cardId, 'Fixture.json');
});

test('selected chat operation accepts no arguments, targets or caller-supplied permissions', async (t) => {
  const { access, api, state } = await setup(t);
  access.setGrants('example.notes', ['context.chat.read']);
  for (const argument of [undefined, null, {}, 'second.jsonl', { grants: ['context.chat.read'] }]) {
    await assert.rejects(api.getSelectedChat(argument), { code: 'PLUGIN_CONTEXT_REQUEST_INVALID' });
  }
  assert.equal(state.reads, 0); assert.equal(state.selections, 0);
});

test('empty selection returns explicit null only to a permitted current instance', async (t) => {
  const { access, api, state } = await setup(t);
  state.selected = selection({ revision: 7, cardId: null, chatFile: null });
  await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_PERMISSION_DENIED' });
  access.setGrants('example.notes', ['context.chat.read']);
  assert.deepEqual(await api.getSelectedChat(), { selectionRevision: 7, chat: null });
  assert.equal(state.reads, 0);
});

test('selection shapes and required getters fail closed without exposing submitted host data', async (t) => {
  let calls = 0;
  const getter = { ...selection(), get cardId() { calls += 1; return 'private-secret'; } };
  const { access, api, state } = await setup(t);
  access.setGrants('example.notes', ['context.chat.read']);
  for (const value of [null, {}, Promise.resolve(selection()), selection({ revision: '1' }),
    selection({ revision: -1 }), selection({ revision: Number.MAX_SAFE_INTEGER + 1 }),
    selection({ cardId: null }), selection({ chatFile: '' }), selection({ cardId: ' private-secret ' }),
    selection({ chatFile: 'private-secret\n' }), selection({ chatFile: 'x'.repeat(513) }), getter,
    Object.create(selection())]) {
    state.selected = value;
    await assert.rejects(api.getSelectedChat(), (error) => error.code === 'PLUGIN_CONTEXT_INVALID'
      && !JSON.stringify(error).includes('private-secret'));
  }
  assert.equal(calls, 0); assert.equal(state.reads, 0);
});

test('status shape and getter failures are sanitized and never coerce booleans', async (t) => {
  let calls = 0;
  let raw;
  const { access, api } = await setup(t, { readStatus() { return raw; } });
  access.setGrants('example.notes', ['context.chat.read']);
  for (raw of [null, {}, { loading: false }, { loading: 'false', isGenerating: true },
    { loading: false, isGenerating: 0 }, { get loading() { calls += 1; return false; }, isGenerating: true },
    Object.create({ loading: false, isGenerating: true })]) {
    await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_CONTEXT_INVALID' });
  }
  assert.equal(calls, 0);
});

test('chat switch and clearing selection reject late status instead of returning another target', async (t) => {
  for (const next of [selection({ revision: 2, chatFile: 'second.jsonl' }),
    selection({ revision: 2, cardId: 'Other.json' }), selection({ revision: 2, cardId: null, chatFile: null })]) {
    const task = deferred();
    const { access, api, state } = await setup(t, { readStatus() { return task.promise; } });
    access.setGrants('example.notes', ['context.chat.read']);
    const result = api.getSelectedChat();
    const rejected = assert.rejects(result, { code: 'PLUGIN_CONTEXT_STALE' });
    await turn(); state.selected = next;
    task.resolve({ loading: false, isGenerating: false });
    await rejected;
  }
});

test('selection revision catches A to B to A and change before adapter admission', async (t) => {
  const task = deferred();
  const { access, api, state } = await setup(t, { readStatus() { return task.promise; } });
  access.setGrants('example.notes', ['context.chat.read']);
  const first = api.getSelectedChat();
  const firstRejected = assert.rejects(first, { code: 'PLUGIN_CONTEXT_STALE' });
  state.selected = selection({ revision: 2 });
  await firstRejected;
  assert.equal(state.reads, 0);
  const second = api.getSelectedChat();
  const secondRejected = assert.rejects(second, { code: 'PLUGIN_CONTEXT_STALE' });
  await turn();
  state.selected = selection({ revision: 3, chatFile: 'second.jsonl' });
  state.selected = selection({ revision: 4 });
  task.resolve({ loading: false, isGenerating: false });
  await secondRejected;
});

test('revoke cancels waiting work immediately, regrant never revives its result, and a new read succeeds', async (t) => {
  const task = deferred();
  let signal;
  let late = true;
  const { access, api } = await setup(t, { readStatus(value) {
    signal = value.signal;
    return late ? task.promise : { loading: false, isGenerating: false };
  } });
  access.setGrants('example.notes', ['context.chat.read']);
  const pending = api.getSelectedChat();
  const rejected = assert.rejects(pending, { code: 'PLUGIN_PERMISSION_REVOKED' });
  await turn();
  assert.equal(signal.aborted, false);
  access.revoke('example.notes');
  assert.equal(signal.aborted, true);
  access.setGrants('example.notes', ['context.chat.read']);
  await rejected;
  task.reject(new Error('Late private adapter failure'));
  await turn(); late = false;
  assert.equal((await api.getSelectedChat()).chat.chatFile, 'first.jsonl');
});

test('grants changing before admission cancels the old lease even when the permission is granted again', async (t) => {
  const { access, api, state } = await setup(t);
  access.setGrants('example.notes', ['context.chat.read']);
  const pending = api.getSelectedChat();
  const rejected = assert.rejects(pending, { code: 'PLUGIN_PERMISSION_REVOKED' });
  access.revoke('example.notes'); access.setGrants('example.notes', ['context.chat.read']);
  await rejected;
  assert.equal(state.reads, 0);
  assert.equal((await api.getSelectedChat()).chat.cardId, 'Fixture.json');
});

test('disable aborts pending context reads and old bound APIs cannot read after reactivation', async (t) => {
  const task = deferred();
  let signal;
  const { registry, access, api, host } = await setup(t, { readStatus(value) { signal = value.signal; return task.promise; } });
  access.setGrants('example.notes', ['context.chat.read']);
  const pending = api.getSelectedChat();
  const rejected = assert.rejects(pending, { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
  await turn();
  const disabled = registry.disable('example.notes');
  assert.equal(signal.aborted, true);
  await rejected; await disabled;
  await registry.enable('example.notes');
  await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
  task.resolve({ loading: false, isGenerating: false }); await turn();
  assert.equal(registry.get('example.notes').state, 'active');
  assert.throws(() => host.bind({ pluginId: 'example.notes', instanceId: registry.get('example.notes').instanceId }),
    { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
});

test('shutdown and access disposal cancel waiting reads and deny further administration', async (t) => {
  for (const shutdown of [true, false]) {
    const task = deferred();
    let signal;
    const { registry, access, api } = await setup(t, { readStatus(value) { signal = value.signal; return task.promise; } });
    access.setGrants('example.notes', ['context.chat.read']);
    const pending = api.getSelectedChat();
    const rejected = assert.rejects(pending, { code: 'PLUGIN_ACCESS_CLOSED' });
    await turn();
    if (shutdown) await registry.shutdown();
    else { access.dispose(); access.dispose(); }
    assert.equal(signal.aborted, true); await rejected;
    await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_ACCESS_CLOSED' });
    assert.throws(() => access.getGrants('example.notes'), { code: 'PLUGIN_ACCESS_CLOSED' });
    assert.throws(() => access.setGrants('example.notes', []), { code: 'PLUGIN_ACCESS_CLOSED' });
    task.resolve({ loading: false, isGenerating: false }); await turn();
  }
});

test('unregister and re-register of the same ID does not inherit old grants or instance authority', async (t) => {
  const { registry, access, api, host } = await setup(t);
  access.setGrants('example.notes', ['context.chat.read']);
  const previous = registry.get('example.notes').registrationId;
  await registry.disable('example.notes'); registry.unregister('example.notes');
  assert.throws(() => access.getGrants('example.notes'), { code: 'PLUGIN_ACCESS_PLUGIN_NOT_FOUND' });
  let context;
  registry.register(manifest(), { activate(value) { context = value; } });
  await registry.enable('example.notes');
  assert.notEqual(registry.get('example.notes').registrationId, previous);
  assert.deepEqual(access.getGrants('example.notes'), []);
  await assert.rejects(host.bind(context).getSelectedChat(), { code: 'PLUGIN_PERMISSION_DENIED' });
  await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
  access.setGrants('example.notes', ['context.chat.read']);
  assert.equal((await host.bind(context).getSelectedChat()).chat.cardId, 'Fixture.json');
});

test('one plugin cannot inherit another grant and revocation does not cancel independent plugin work', async (t) => {
  const task = deferred();
  const { registry, access, api, host } = await setup(t, { readStatus() { return task.promise; } });
  let second;
  registry.register(manifest('example.other'), { activate(value) { second = value; } });
  await registry.enable('example.other');
  const otherApi = host.bind(second);
  access.setGrants('example.notes', ['context.chat.read']);
  await assert.rejects(otherApi.getSelectedChat(), { code: 'PLUGIN_PERMISSION_DENIED' });
  access.setGrants('example.other', ['context.chat.read']);
  const first = api.getSelectedChat();
  const rejected = assert.rejects(first, { code: 'PLUGIN_PERMISSION_REVOKED' });
  const other = otherApi.getSelectedChat();
  await turn(); access.revoke('example.notes'); await rejected;
  task.resolve({ loading: false, isGenerating: false });
  assert.equal((await other).chat.cardId, 'Fixture.json');
});

test('host context errors are fixed diagnostics and malformed exceptions never expose credentials', async (t) => {
  for (const asynchronous of [true, false]) {
    const { access, api } = await setup(t, { readStatus() {
      if (asynchronous) return Promise.reject(new Error('private-provider-key'));
      throw new Error('private-provider-key');
    } });
    access.setGrants('example.notes', ['context.chat.read']);
    await assert.rejects(api.getSelectedChat(), (error) => error instanceof PluginAccessError
      && error.code === 'PLUGIN_CONTEXT_FAILED' && !JSON.stringify(error).includes('private-provider-key'));
  }
  const { access, api } = await setup(t, { getSelection() { throw new Error('private-provider-key'); } });
  access.setGrants('example.notes', ['context.chat.read']);
  await assert.rejects(api.getSelectedChat(), (error) => error.code === 'PLUGIN_CONTEXT_INVALID'
    && !JSON.stringify(error).includes('private-provider-key'));
  assert.deepEqual(new PluginAccessError('PLUGIN_PERMISSION_DENIED', 'context.chat.read').toJSON(),
    { ok: false, code: 'PLUGIN_PERMISSION_DENIED', error: 'This plugin instance does not have the required permission.',
      operation: 'context.chat.read' });
  assert.throws(() => new PluginAccessError('constructor', 'grants'), TypeError);
  assert.throws(() => new PluginAccessError('PLUGIN_PERMISSION_DENIED', 'private-provider-key'), TypeError);
});

test('host context deadline aborts the adapter and late settlement never returns a snapshot', async (t) => {
  const task = deferred();
  let signal;
  const { access, api } = await setup(t, { timeoutMs: 20, readStatus(value) { signal = value.signal; return task.promise; } });
  access.setGrants('example.notes', ['context.chat.read']);
  await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_CONTEXT_TIMEOUT' });
  assert.equal(signal.aborted, true);
  task.reject(new Error('Late private timeout failure')); await turn();
});

test('request limits retain timed-out uncooperative tasks until actual settlement', async (t) => {
  const task = deferred();
  let blocked = true;
  const { access, api, state } = await setup(t, { accessOptions: { maxPendingPerInstance: 1 }, timeoutMs: 20,
    readStatus() { return blocked ? task.promise : { loading: false, isGenerating: false }; } });
  access.setGrants('example.notes', ['context.chat.read']);
  const first = api.getSelectedChat();
  const rejected = assert.rejects(first, { code: 'PLUGIN_CONTEXT_TIMEOUT' });
  await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_REQUEST_LIMIT' });
  await rejected;
  await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_REQUEST_LIMIT' });
  assert.equal(state.reads, 1);
  task.resolve({ loading: false, isGenerating: false }); await turn(); blocked = false;
  assert.equal((await api.getSelectedChat()).chat.chatFile, 'first.jsonl');
});

test('global pending budget covers all instances and revoke does not hide uncooperative tasks', async (t) => {
  const task = deferred();
  const { registry, access, api, host } = await setup(t, { accessOptions: { maxPendingRequests: 1 },
    readStatus() { return task.promise; } });
  let second;
  registry.register(manifest('example.other'), { activate(value) { second = value; } });
  await registry.enable('example.other');
  access.setGrants('example.notes', ['context.chat.read']); access.setGrants('example.other', ['context.chat.read']);
  const pending = api.getSelectedChat();
  const rejected = assert.rejects(pending, { code: 'PLUGIN_PERMISSION_REVOKED' });
  await turn();
  await assert.rejects(host.bind(second).getSelectedChat(), { code: 'PLUGIN_REQUEST_LIMIT' });
  access.revoke('example.notes'); await rejected;
  await assert.rejects(host.bind(second).getSelectedChat(), { code: 'PLUGIN_REQUEST_LIMIT' });
  task.resolve({ loading: false, isGenerating: false }); await turn();
  assert.equal((await host.bind(second).getSelectedChat()).chat.cardId, 'Fixture.json');
});

test('default pending budget shares cancellation listeners across bindings and releases them after completion', async (t) => {
  const task = deferred();
  const { access, api, host, context, state } = await setup(t, { readStatus() { return task.promise; } });
  access.setGrants('example.notes', ['context.chat.read']);
  const baseline = getEventListeners(context.signal, 'abort').length;
  const requests = Array.from({ length: 32 }, (_, index) =>
    (index % 2 ? host.bind(context) : api).getSelectedChat());
  const finished = Promise.allSettled(requests);
  try {
    assert.equal(getEventListeners(context.signal, 'abort').length, baseline + 1);
    await assert.rejects(host.bind(context).getSelectedChat(), { code: 'PLUGIN_REQUEST_LIMIT' });
    assert.equal(state.reads, 32);
  } finally {
    task.resolve({ loading: false, isGenerating: false });
    await finished;
  }
  assert.ok((await finished).every(({ status }) => status === 'fulfilled'));
  assert.equal(getEventListeners(context.signal, 'abort').length, baseline);
  assert.equal((await api.getSelectedChat()).chat.cardId, 'Fixture.json');
});

test('abort listeners are released after success, failure, timeout, revoke, disposal and stop', async (t) => {
  for (const outcome of ['success', 'failure', 'timeout', 'revoke', 'dispose', 'disable']) {
    const task = deferred();
    let signal;
    const { access, api, registry, context } = await setup(t, { timeoutMs: outcome === 'timeout' ? 20 : 1000,
      readStatus(value) { signal = value.signal; return task.promise; } });
    access.setGrants('example.notes', ['context.chat.read']);
    const baseline = getEventListeners(context.signal, 'abort').length;
    const pending = api.getSelectedChat().then(() => 'success', (error) => error.code);
    await turn();
    assert.equal(getEventListeners(signal, 'abort').length, 1);
    if (outcome === 'success') task.resolve({ loading: false, isGenerating: false });
    if (outcome === 'failure') task.reject(new Error('private failure'));
    if (outcome === 'revoke') access.revoke('example.notes');
    if (outcome === 'dispose') access.dispose();
    if (outcome === 'disable') await registry.disable('example.notes');
    const expected = { success: 'success', failure: 'PLUGIN_CONTEXT_FAILED', timeout: 'PLUGIN_CONTEXT_TIMEOUT',
      revoke: 'PLUGIN_PERMISSION_REVOKED', dispose: 'PLUGIN_ACCESS_CLOSED', disable: 'PLUGIN_ACCESS_INSTANCE_INVALID' };
    assert.equal(await pending, expected[outcome]);
    assert.equal(getEventListeners(signal, 'abort').length, 0);
    assert.equal(getEventListeners(context.signal, 'abort').length, baseline);
    task.reject(new Error('late private failure')); await turn();
  }
});

test('host status adapters cannot bypass a revoke or selection switch through synchronous side effects', async (t) => {
  let change;
  const { access, api, state } = await setup(t, { readStatus() { change(); return { loading: false, isGenerating: false }; } });
  access.setGrants('example.notes', ['context.chat.read']);
  change = () => access.revoke('example.notes');
  await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_PERMISSION_REVOKED' });
  access.setGrants('example.notes', ['context.chat.read']);
  change = () => { state.selected = selection({ revision: 2 }); };
  await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_CONTEXT_STALE' });
});

test('selection adapter revocation before admission and before returning data never leaks a context', async (t) => {
  for (const revokeAt of [2, 3]) {
    let calls = 0;
    let revoke;
    const { access, api, state } = await setup(t, { getSelection() {
      if (++calls === revokeAt) revoke();
      return selection();
    } });
    revoke = () => access.revoke('example.notes');
    access.setGrants('example.notes', ['context.chat.read']);
    await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_PERMISSION_REVOKED' });
    assert.equal(state.reads, revokeAt === 2 ? 0 : 1);
  }
});

test('host status projection side effects are checked before final context delivery', async (t) => {
  let revoke;
  const { access, api } = await setup(t, { readStatus() {
    return new Proxy({ loading: false, isGenerating: false }, {
      getOwnPropertyDescriptor(target, key) { revoke(); return Reflect.getOwnPropertyDescriptor(target, key); },
    });
  } });
  revoke = () => access.revoke('example.notes');
  access.setGrants('example.notes', ['context.chat.read']);
  await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_PERMISSION_REVOKED' });
});

test('read binding works during real activation and cannot be used by deactivation', async () => {
  const registry = createPluginRegistry();
  const access = createPluginAccessController({ registry });
  const host = createPluginContextHost({ access, getSelection: () => selection(),
    readStatus: () => ({ loading: false, isGenerating: false }) });
  let api;
  let initial;
  let deactivated = false;
  registry.register(manifest(), { async activate(context) {
    api = host.bind(context); initial = await api.getSelectedChat();
  }, deactivate(context) {
    assert.throws(() => host.bind(context), { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
    deactivated = true;
  } });
  access.setGrants('example.notes', ['context.chat.read']);
  await registry.enable('example.notes');
  assert.equal(initial.chat.cardId, 'Fixture.json');
  await registry.disable('example.notes');
  assert.equal(deactivated, true);
  await assert.rejects(api.getSelectedChat(), { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
  access.dispose(); await registry.shutdown();
});

test('access and context host options are bounded and unknown grant targets are never interpolated', () => {
  assert.throws(() => createPluginAccessController(), TypeError);
  assert.throws(() => createPluginContextHost(), TypeError);
  const registry = createPluginRegistry();
  const access = createPluginAccessController({ registry });
  for (const key of ['maxPendingRequests', 'maxPendingPerInstance']) {
    for (const value of [0, -1, 0.5, Infinity, '1', 1025]) {
      assert.throws(() => createPluginAccessController({ registry, [key]: value }), TypeError);
    }
  }
  for (const timeoutMs of [0, -1, 0.5, Infinity, '1', 120_001]) {
    assert.throws(() => createPluginContextHost({ access, getSelection: () => selection(), readStatus: () => ({}), timeoutMs }), TypeError);
  }
  assert.throws(() => access.setGrants('private-provider-key', []), (error) => error.code === 'PLUGIN_ACCESS_PLUGIN_NOT_FOUND'
    && !JSON.stringify(error).includes('private-provider-key'));
  access.dispose();
});
