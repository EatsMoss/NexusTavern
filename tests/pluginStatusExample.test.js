import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginHostOwner } from '../src/app/AppShell/pluginHostOwner.js';
import { validatePluginManifest } from '../src/core/plugins/manifest.js';
import { createSelectedChatStatusPlugin } from '../tools/plugin-examples/selected-chat-status/index.js';

const directory = new URL('../tools/plugin-examples/selected-chat-status/', import.meta.url);
const manifest = JSON.parse(await fs.readFile(new URL('manifest.json', directory), 'utf8'));
const turn = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve;
  const promise = new Promise((yes) => { resolve = yes; });
  return { promise, resolve };
};

function setup(t, options = {}) {
  const listeners = new Set();
  const updates = [];
  const state = { revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl', reads: 0,
    status: { loading: false, isGenerating: false }, readStatus: null };
  const chatContext = { getSelection() {
    return { revision: state.revision, cardId: state.cardId, chatFile: state.chatFile };
  }, readStatus(value) {
    state.reads += 1;
    return state.readStatus ? state.readStatus(value) : state.status;
  }, subscribe(listener, onClose) {
    const record = { listener, onClose }; listeners.add(record);
    return () => { listeners.delete(record); };
  } };
  const host = createPluginHost({ chatContext, timeoutMs: 1000, ...options.hostOptions });
  const adapter = createSelectedChatStatusPlugin({ onUpdate: options.onUpdate || ((value) => { updates.push(value); }) });
  host.register(manifest, adapter);
  t.after(() => host.shutdown());
  return { host, adapter, updates, state, listeners, chatContext,
    grant: () => host.setGrants(manifest.id, ['context.chat.read']),
    emit: () => { for (const record of [...listeners]) record.listener(); } };
}

test('reference manifest validates with one required read permission and a real local example entry', async () => {
  assert.equal(validatePluginManifest(manifest).id, 'example.selected-chat-status');
  assert.deepEqual(manifest.permissions, { required: ['context.chat.read'], optional: [] });
  assert.ok((await fs.stat(new URL(manifest.entry.client, directory))).isFile());
});

test('reference factory is inert, validates its observer and returns only a trusted activation adapter', () => {
  for (const options of [undefined, {}, { onUpdate: null }, { onUpdate: true }]) {
    assert.throws(() => createSelectedChatStatusPlugin(options), TypeError);
  }
  let calls = 0;
  const adapter = createSelectedChatStatusPlugin({ onUpdate() { calls += 1; } });
  assert.equal(Object.isFrozen(adapter), true);
  assert.deepEqual(Object.keys(adapter), ['activate']);
  assert.equal(calls, 0);
});

test('example activation is default-deny and never reads or subscribes before host consent', async (t) => {
  const { host, state, listeners, updates } = setup(t);
  await assert.rejects(host.enable(manifest.id), { code: 'PLUGIN_PERMISSION_DENIED' });
  assert.equal(host.get(manifest.id).state, 'disabled');
  assert.equal(state.reads, 0); assert.equal(listeners.size, 0); assert.deepEqual(updates, []);
});

test('example explicitly reads once after subscribing and receives only detached context status', async (t) => {
  const { host, state, listeners, updates, grant } = setup(t); grant();
  state.status = { loading: false, isGenerating: false, messages: ['private-message'], secret: 'private-key' };
  await host.enable(manifest.id);
  assert.equal(state.reads, 1); assert.equal(listeners.size, 1);
  assert.deepEqual(updates, [{ state: 'ready', snapshot: { selectionRevision: 1,
    chat: { cardId: 'Fixture.json', chatFile: 'first.jsonl', loading: false, isGenerating: false } } }]);
  assert.doesNotMatch(JSON.stringify(updates), /private-message|private-key/);
  updates[0].snapshot.chat.chatFile = 'changed-by-observer';
  assert.equal(state.chatFile, 'first.jsonl');
});

test('example rereads on coalesced invalidations and projects empty selections without status reads', async (t) => {
  const { host, state, updates, grant, emit } = setup(t); grant(); await host.enable(manifest.id);
  state.status.isGenerating = true; emit(); emit(); emit(); await turn();
  assert.equal(state.reads, 2); assert.equal(updates.length, 2);
  assert.equal(updates.at(-1).snapshot.chat.isGenerating, true);
  state.revision += 1; state.cardId = null; state.chatFile = null; emit(); await turn();
  assert.deepEqual(updates.at(-1), { state: 'ready', snapshot: { selectionRevision: 2, chat: null } });
  assert.equal(state.reads, 2);
});

test('initial read and event work share one pump and discard invalidated results before presentation', async (t) => {
  const { host, state, updates, grant, emit } = setup(t); grant();
  const wait = deferred(); const admitted = deferred();
  state.readStatus = () => { admitted.resolve(); return wait.promise; };
  const enabled = host.enable(manifest.id); await admitted.promise;
  state.revision = 2; state.chatFile = 'second.jsonl'; emit(); await turn();
  assert.equal(state.reads, 1); assert.deepEqual(updates, []);
  state.readStatus = null; wait.resolve({ loading: false, isGenerating: false });
  await enabled; await turn();
  assert.equal(state.reads, 2);
  assert.deepEqual(updates, [{ state: 'ready', snapshot: { selectionRevision: 2,
    chat: { cardId: 'Fixture.json', chatFile: 'second.jsonl', loading: false, isGenerating: false } } }]);
});

test('read failures discard the old snapshot and expose only a fixed unavailable state, then recover', async (t) => {
  const { host, state, updates, grant, emit } = setup(t); grant(); await host.enable(manifest.id);
  state.readStatus = () => Promise.reject(new Error('private-source-canary'));
  emit(); await turn();
  assert.deepEqual(updates.at(-1), { state: 'unavailable', snapshot: null });
  assert.doesNotMatch(JSON.stringify(updates), /private-source-canary|stack/);
  state.readStatus = null; emit(); await turn();
  assert.equal(updates.at(-1).state, 'ready');
  assert.equal(host.get(manifest.id).state, 'active');
});

test('revoke closes subscriptions and regrant requires explicit disable/reactivation', async (t) => {
  const { host, listeners, updates, grant, emit } = setup(t); grant(); await host.enable(manifest.id);
  host.revoke(manifest.id); assert.equal(listeners.size, 0);
  emit(); grant(); emit(); await turn(); assert.equal(updates.length, 1);
  await host.disable(manifest.id); await host.enable(manifest.id);
  assert.equal(listeners.size, 1); assert.equal(updates.length, 2);
});

test('disable and reactivation never accumulate subscriptions or reuse old instance work', async (t) => {
  const { host, listeners, updates, grant, emit } = setup(t); grant();
  for (let count = 0; count < 4; count += 1) {
    await host.enable(manifest.id); assert.equal(listeners.size, 1);
    await host.disable(manifest.id); assert.equal(listeners.size, 0);
    emit(); await turn(); assert.equal(updates.length, count + 1);
  }
  assert.equal((await host.shutdown()).graceful, true);
});

test('shutdown cancels a running read and never presents its late settlement', async (t) => {
  const { host, state, updates, grant, emit, listeners } = setup(t); grant(); await host.enable(manifest.id);
  const wait = deferred(); const admitted = deferred();
  state.readStatus = () => { admitted.resolve(); return wait.promise; };
  emit(); await admitted.promise;
  const shutdown = host.shutdown(); assert.equal(listeners.size, 0);
  assert.equal((await shutdown).graceful, true);
  wait.resolve({ loading: false, isGenerating: true }); await turn();
  assert.equal(updates.length, 1);
});

test('disable during the initial read cancels activation without presenting late work', async (t) => {
  const { host, state, updates, grant, listeners } = setup(t); grant();
  const wait = deferred(); const admitted = deferred();
  state.readStatus = () => { admitted.resolve(); return wait.promise; };
  const enabled = host.enable(manifest.id);
  const cancelled = assert.rejects(enabled, { code: 'PLUGIN_OPERATION_CANCELLED' });
  await admitted.promise;
  const stopped = await host.disable(manifest.id);
  await cancelled;
  assert.equal(stopped.state, 'disabled'); assert.equal(listeners.size, 0);
  wait.resolve({ loading: false, isGenerating: true }); await turn();
  assert.deepEqual(updates, []);
  state.readStatus = null; await host.enable(manifest.id);
  assert.equal(updates.length, 1); assert.equal(listeners.size, 1);
});

test('revoke during an event read cancels permission work and presents no late private status', async (t) => {
  const { host, state, updates, grant, emit, listeners } = setup(t); grant(); await host.enable(manifest.id);
  const wait = deferred(); const admitted = deferred(); let signal;
  state.readStatus = (options) => { signal = options.signal; admitted.resolve(); return wait.promise; };
  emit(); await admitted.promise;
  host.revoke(manifest.id); assert.equal(signal.aborted, true); assert.equal(listeners.size, 0);
  await turn(); assert.deepEqual(updates.at(-1), { state: 'unavailable', snapshot: null });
  const count = updates.length;
  grant(); wait.resolve({ loading: false, isGenerating: true }); emit(); await turn();
  assert.equal(updates.length, count); assert.equal(state.reads, 2);
});

test('asynchronous observers are serialized and explicitly drained before app owner replacement', async (t) => {
  const wait = deferred(); let updates = 0; let active = 0; let maximum = 0;
  const fixture = setup(t, { async onUpdate() {
    updates += 1; active += 1; maximum = Math.max(maximum, active);
    if (updates === 2) await wait.promise;
    active -= 1;
  } });
  // Exercise the same adapter through the app owner rather than a second lifecycle implementation.
  const owner = createPluginHostOwner(); const stop = owner.mount(fixture.chatContext);
  const host = owner.getHost(); host.register(manifest, fixture.adapter);
  host.setGrants(manifest.id, ['context.chat.read']); await host.enable(manifest.id);
  fixture.emit(); await turn(); assert.equal(updates, 2);
  fixture.emit(); fixture.emit(); await turn(); assert.equal(updates, 2);
  stop(); const stopNew = owner.mount(fixture.chatContext); await turn();
  assert.equal(owner.getHost(), null); assert.equal(active, 1);
  wait.resolve(); await host.shutdown(); await turn();
  assert.equal(maximum, 1); assert.equal(updates, 2);
  assert.ok(owner.getHost()); stopNew(); await turn();
});

test('observer rejection during an event stays local and a later invalidation can recover', async (t) => {
  let count = 0;
  const { host, grant, emit } = setup(t, { onUpdate() {
    count += 1;
    if (count === 2) return Promise.reject(new Error('private-observer-canary'));
  } });
  grant(); await host.enable(manifest.id); emit(); await turn(); emit(); await turn();
  assert.equal(count, 3); assert.equal(host.get(manifest.id).state, 'active');
  assert.doesNotMatch(JSON.stringify(host.list()), /private-observer-canary/);
});

test('example cleanup timeout preserves recovery quarantine for an unsettled observer', async (t) => {
  const wait = deferred(); let count = 0;
  const { host, grant, emit, listeners } = setup(t, { hostOptions: { registryOptions: { cleanupTimeoutMs: 20 } },
    onUpdate() { count += 1; if (count === 2) return wait.promise; } });
  grant(); await host.enable(manifest.id); emit(); await turn();
  assert.equal(count, 2);
  const stopped = host.disable(manifest.id);
  assert.equal(listeners.size, 0);
  await assert.rejects(stopped, { code: 'PLUGIN_CLEANUP_TIMEOUT' });
  assert.equal(host.get(manifest.id).recoveryRequired, true);
  wait.resolve(); await turn();
  await assert.rejects(host.enable(manifest.id), { code: 'PLUGIN_RECOVERY_REQUIRED' });
  assert.equal((await host.shutdown()).graceful, false);
});

test('an initial status read failure yields an unavailable active example, not a private activation error', async (t) => {
  const { host, state, updates, grant } = setup(t); grant();
  state.readStatus = () => { throw new Error('private-read-canary'); };
  await host.enable(manifest.id);
  assert.equal(host.get(manifest.id).state, 'active');
  assert.deepEqual(updates, [{ state: 'unavailable', snapshot: null }]);
});

test('invalidations received during observer settlement are not lost by the shared read pump', async (t) => {
  let count = 0; let emit;
  const fixture = setup(t, { onUpdate() {
    count += 1;
    if (count === 2) queueMicrotask(() => emit());
  } });
  emit = fixture.emit;
  fixture.grant(); await fixture.host.enable(manifest.id);
  emit(); await turn();
  assert.equal(count, 3);
  assert.equal(fixture.state.reads, 3);
});

test('failed initial observer and missing event source release admission resources', async (t) => {
  const first = setup(t, { onUpdate() { throw new Error('private-observer-canary'); } }); first.grant();
  await assert.rejects(first.host.enable(manifest.id), { code: 'PLUGIN_ACTIVATION_FAILED' });
  assert.equal(first.listeners.size, 0);
  const second = setup(t, { hostOptions: { chatContext: { getSelection: () => ({ revision: 1, cardId: null, chatFile: null }),
    readStatus() {} } } }); second.grant();
  await assert.rejects(second.host.enable(manifest.id), { code: 'PLUGIN_ACTIVATION_FAILED' });
  assert.deepEqual(second.updates, []);
  assert.doesNotMatch(JSON.stringify(first.host.list()), /private-observer-canary/);
});

test('example uses zero-argument reads/listeners and removes its lifecycle abort observer', async () => {
  const controller = new AbortController(); const disposers = []; const args = [];
  let listener; let detached = 0;
  const adapter = createSelectedChatStatusPlugin({ onUpdate() {} });
  await adapter.activate({ signal: controller.signal, onDispose: (dispose) => disposers.push(dispose),
    context: { getSelectedChat(...values) { args.push(values); return { selectionRevision: 1, chat: null }; } },
    events: { subscribeSelectedChat(...values) { assert.equal(values.length, 1); listener = values[0]; return () => { detached += 1; }; } } });
  await listener();
  assert.deepEqual(args, [[], []]);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 1);
  await disposers[0]();
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  assert.equal(detached, 1);
  await listener(); assert.equal(args.length, 2);
});

test('example independently suppresses late resolution/rejection even if a read ignores lifecycle abort', async () => {
  for (const outcome of ['resolve', 'reject']) {
    const controller = new AbortController(); const disposers = []; const wait = deferred();
    let detached = 0; let read = false; let updates = 0;
    const adapter = createSelectedChatStatusPlugin({ onUpdate() { updates += 1; } });
    const enabled = adapter.activate({ signal: controller.signal, onDispose: (dispose) => disposers.push(dispose),
      context: { getSelectedChat() {
        read = true;
        return wait.promise.then(() => {
          if (outcome === 'reject') throw new Error('private-late-canary');
          return { selectionRevision: 1, chat: null };
        });
      } }, events: { subscribeSelectedChat() { return () => { detached += 1; }; } } });
    await turn(); assert.equal(read, true);
    controller.abort(); const cleanup = disposers[0]();
    assert.equal(detached, 1);
    wait.resolve(); await enabled; await cleanup;
    assert.equal(updates, 0); assert.equal(detached, 1);
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  }
});

test('example is independent native ESM with no internal imports, globals, storage or production consumers', async () => {
  const source = await fs.readFile(new URL('index.js', directory), 'utf8');
  assert.doesNotMatch(source, /\bimport\b|\b(?:window|document|fetch|localStorage|globalThis|process|eval|console)\s*[.(]|set(?:Timeout|Interval)\(/);
  async function check(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
      if (entry.isDirectory()) await check(url);
      else if (/\.(?:js|jsx)$/.test(entry.name)) assert.doesNotMatch(await fs.readFile(url, 'utf8'), /plugin-examples|createSelectedChatStatusPlugin/);
    }
  }
  await check(new URL('../src/', import.meta.url)); await check(new URL('../server/', import.meta.url));
});
