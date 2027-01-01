import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { createPluginHostOwner } from '../src/app/AppShell/pluginHostOwner.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createSelectedChatNotifications } from '../src/core/plugins/chatNotifications.js';

const turn = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve;
  const promise = new Promise((yes) => { resolve = yes; });
  return { promise, resolve };
};
const port = () => ({ getSelection: () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }),
  readStatus: () => ({ loading: false, isGenerating: false }) });
const manifest = { manifestVersion: 1, id: 'fixture.owner', name: 'Owner', version: '1.0.0',
  api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'] } };

test('app owner construction is inert and the default mounted host is empty without reading the chat', async () => {
  let reads = 0;
  const owner = createPluginHostOwner();
  assert.equal(Object.isFrozen(owner), true);
  assert.equal(owner.getHost(), null);
  assert.deepEqual(owner.getStatus(), { state: 'idle', reason: null });
  const detached = owner.getStatus(); detached.state = 'private-canary';
  assert.deepEqual(owner.getStatus(), { state: 'idle', reason: null });
  const unmount = owner.mount({ getSelection() { reads += 1; }, readStatus() { reads += 1; } });
  const host = owner.getHost();
  assert.deepEqual(host.list(), []);
  assert.equal(reads, 0);
  assert.deepEqual(owner.getStatus(), { state: 'ready', reason: null });
  unmount();
  assert.equal(host.closed, true);
  assert.equal(owner.getHost(), null);
  await turn();
  assert.deepEqual(owner.getStatus(), { state: 'idle', reason: null });
});

test('one mounted owner rejects overlapping mount and cleanup is idempotent', async () => {
  let created = 0;
  let stopped = 0;
  const owner = createPluginHostOwner({ createHost() {
    created += 1;
    return { shutdown() { stopped += 1; return { graceful: true }; } };
  } });
  const unmount = owner.mount(port());
  assert.throws(() => owner.mount(port()), TypeError);
  unmount(); unmount();
  assert.equal(stopped, 1);
  assert.equal(created, 1);
  await turn();
});

test('port replacement waits for previous shutdown and skips superseded pending mounts', async () => {
  const drain = deferred();
  const ports = [];
  const owner = createPluginHostOwner({ createHost({ chatContext }) {
    ports.push(chatContext);
    return { shutdown: () => ports.length === 1 ? drain.promise : { graceful: true } };
  } });
  const first = port(); const second = port(); const third = port();
  const stopFirst = owner.mount(first);
  stopFirst();
  const stopSecond = owner.mount(second);
  assert.equal(owner.getHost(), null);
  assert.deepEqual(owner.getStatus(), { state: 'stopping', reason: null });
  stopSecond();
  const stopThird = owner.mount(third);
  stopFirst(); // A stale cleanup cannot detach the pending new owner.
  assert.deepEqual(ports, [first]);
  drain.resolve({ graceful: true }); await turn();
  assert.deepEqual(ports, [first, third]);
  assert.equal(owner.getStatus().state, 'ready');
  stopThird(); await turn();
});

test('unmount while draining never constructs a deferred replacement host', async () => {
  const drain = deferred();
  let created = 0;
  const owner = createPluginHostOwner({ createHost() {
    created += 1; return { shutdown: () => drain.promise };
  } });
  owner.mount(port())();
  owner.mount(port())();
  drain.resolve({ graceful: true }); await turn();
  assert.equal(created, 1);
  assert.equal(owner.getHost(), null);
  assert.equal(owner.getStatus().state, 'idle');
});

test('many port replacements while draining start only the latest pending mount', async () => {
  const drain = deferred();
  const ports = [];
  const owner = createPluginHostOwner({ createHost({ chatContext }) {
    ports.push(chatContext);
    return { shutdown: () => ports.length === 1 ? drain.promise : { graceful: true } };
  } });
  owner.mount(port())();
  let stop;
  let latest;
  for (let count = 0; count < 1000; count += 1) {
    stop?.(); latest = port(); stop = owner.mount(latest);
  }
  assert.equal(ports.length, 1);
  drain.resolve({ graceful: true }); await turn();
  assert.equal(ports.length, 2);
  assert.equal(ports[1], latest);
  stop(); await turn();
});

test('shutdown publishes its barrier before synchronous reentrant mount', async () => {
  const drain = deferred();
  let created = 0;
  let stopReplacement;
  const owner = createPluginHostOwner({ createHost() {
    created += 1;
    return { shutdown() {
      if (created === 1) { stopReplacement = owner.mount(port()); return drain.promise; }
      return { graceful: true };
    } };
  } });
  owner.mount(port())();
  assert.equal(created, 1);
  assert.equal(owner.getHost(), null);
  drain.resolve({ graceful: true }); await turn();
  assert.equal(created, 2);
  stopReplacement(); await turn();
});

test('non-graceful, rejected and throwing shutdown quarantine replacement without raw diagnostics', async () => {
  for (const shutdown of [() => ({ graceful: false, error: 'private-key-canary' }), () => null,
    () => Promise.reject(new Error('private-key-canary')), () => { throw new Error('private-key-canary'); }]) {
    let created = 0;
    const owner = createPluginHostOwner({ createHost() { created += 1; return { shutdown }; } });
    owner.mount(port())();
    const stop = owner.mount(port());
    await turn();
    assert.equal(created, 1);
    assert.equal(owner.getHost(), null);
    assert.deepEqual(owner.getStatus(), { state: 'blocked', reason: 'cleanup' });
    stop();
    owner.mount(port())(); await turn();
    assert.equal(created, 1);
    assert.doesNotMatch(JSON.stringify(owner.getStatus()), /private-key-canary|stack/);
  }
});

test('factory failure remains local and blocked across remounts with fixed safe status', async () => {
  assert.throws(() => createPluginHostOwner({ createHost: null }), TypeError);
  let calls = 0;
  const owner = createPluginHostOwner({ createHost() { calls += 1; throw new Error('private-factory-canary'); } });
  owner.mount(port())(); owner.mount(port())();
  assert.equal(calls, 1);
  assert.deepEqual(owner.getStatus(), { state: 'blocked', reason: 'initialization' });
  assert.equal(owner.getHost(), null);
  const invalid = createPluginHostOwner();
  invalid.mount({})();
  assert.deepEqual(invalid.getStatus(), { state: 'blocked', reason: 'initialization' });
  await turn();
});

test('real owner unmount cancels pending reads, detaches sources and suppresses queued callbacks', async () => {
  const source = createSelectedChatNotifications();
  const status = deferred(); const admitted = deferred();
  let listeners = 0;
  let callbacks = 0;
  let disposed = 0;
  let context;
  const owner = createPluginHostOwner();
  const stop = owner.mount({ ...port(), readStatus() { admitted.resolve(); return status.promise; },
    subscribe(listener, onClose) {
      listeners += 1;
      const unsubscribe = source.subscribe(listener, onClose);
      return () => { listeners -= 1; unsubscribe(); };
    } });
  const host = owner.getHost();
  host.register(manifest, { activate(value) {
    context = value;
    value.events.subscribeSelectedChat(() => { callbacks += 1; });
    value.onDispose(() => { disposed += 1; });
  } });
  host.setGrants(manifest.id, ['context.chat.read']); await host.enable(manifest.id);
  const pending = context.context.getSelectedChat().then(() => 'unexpected', (error) => error.code);
  await admitted.promise;
  source.publish({ revision: 1, loading: false, isGenerating: true });
  stop();
  assert.equal(host.closed, true);
  assert.equal(context.signal.aborted, true);
  assert.equal(listeners, 0);
  assert.equal(await pending, 'PLUGIN_ACCESS_CLOSED');
  status.resolve({ loading: false, isGenerating: false });
  await host.shutdown(); await turn();
  assert.equal(callbacks, 0);
  assert.equal(disposed, 1);
  await assert.rejects(context.context.getSelectedChat(), { code: 'PLUGIN_ACCESS_CLOSED' });
  assert.equal(owner.getStatus().state, 'idle');
});

test('real lifecycle disposal is drained before an empty replacement with no inherited grants', async () => {
  const disposal = deferred();
  const owner = createPluginHostOwner();
  const stop = owner.mount(port());
  const old = owner.getHost();
  old.register(manifest, { activate(value) { value.onDispose(() => disposal.promise); } });
  old.setGrants(manifest.id, ['context.chat.read']); await old.enable(manifest.id);
  stop();
  const stopNew = owner.mount(port());
  await turn();
  assert.equal(owner.getHost(), null);
  disposal.resolve(); await old.shutdown(); await turn();
  const next = owner.getHost();
  assert.notEqual(next, old);
  assert.deepEqual(next.list(), []);
  next.register(manifest, { activate() {} });
  assert.deepEqual(next.getGrants(manifest.id), []);
  stopNew(); await turn();
});

test('real cleanup timeout blocks automatic host replacement even after late settlement', async () => {
  const disposal = deferred();
  let created = 0;
  const owner = createPluginHostOwner({ createHost(options) {
    created += 1;
    return createPluginHost({ ...options, registryOptions: { cleanupTimeoutMs: 20 } });
  } });
  const stop = owner.mount(port());
  const host = owner.getHost();
  host.register(manifest, { activate(value) { value.onDispose(() => disposal.promise); } });
  host.setGrants(manifest.id, ['context.chat.read']); await host.enable(manifest.id);
  stop();
  const stopNew = owner.mount(port());
  assert.equal((await host.shutdown()).graceful, false); await turn();
  assert.deepEqual(owner.getStatus(), { state: 'blocked', reason: 'cleanup' });
  disposal.resolve(); await turn();
  assert.equal(created, 1);
  assert.equal(owner.getHost(), null);
  stopNew();
});

test('AppShell wires the existing port and exposes only the manager view to presentation', async () => {
  const shell = await fs.readFile(new URL('../src/app/AppShell/AppShell.jsx', import.meta.url), 'utf8');
  assert.match(shell, /import \{ usePluginHost \} from '\.\/usePluginHost\.js'/);
  assert.equal([...shell.matchAll(/usePluginHost\(chat\.pluginContext\)/g)].length, 1);
  assert.match(shell, /const pluginHostOwner = usePluginHost\(chat\.pluginContext\)/);
  assert.match(shell, /const pluginManager = usePluginManager\(pluginHostOwner\)/);
  assert.doesNotMatch(shell, /pluginHost=|\.pluginContext\.(?:subscribe|readStatus|getSelection)\(/);
  const hook = await fs.readFile(new URL('../src/app/AppShell/usePluginHost.js', import.meta.url), 'utf8');
  assert.match(hook, /useEffect\(\(\) => owner\.mount\(chatContext\), \[owner, chatContext\]\)/);
  assert.doesNotMatch(hook, /\.(?:register|setGrants|enable)\s*\(/);
  const owner = await fs.readFile(new URL('../src/app/AppShell/pluginHostOwner.js', import.meta.url), 'utf8');
  assert.doesNotMatch(owner + hook, /\b(?:window|document|fetch|localStorage|globalThis|eval)\s*[.(]|\bimport\s*\(|setInterval\(/);
});
