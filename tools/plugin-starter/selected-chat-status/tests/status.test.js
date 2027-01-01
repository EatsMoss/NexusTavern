import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSelectedChatStatusPlugin } from '../index.js';

const snapshot = { selectionRevision: 1, chat: { cardId: 'Synthetic.json', chatFile: 'first.jsonl',
  loading: false, isGenerating: false } };
const deferred = () => {
  let resolve; const promise = new Promise((yes) => { resolve = yes; }); return { promise, resolve };
};

// API doubles for adapter unit tests only. Real grants/epochs/lifecycle are tested in host.test.js.
function setup(t, { read = async () => structuredClone(snapshot), observe = () => {} } = {}) {
  const controller = new AbortController(); const disposers = []; const updates = [];
  let listener; let reads = 0; let subscriptions = 0;
  const adapter = createSelectedChatStatusPlugin({ async onUpdate(value) { updates.push(value); await observe(value); } });
  const api = { signal: controller.signal, onDispose(callback) { disposers.push(callback); },
    context: { getSelectedChat(...args) { assert.equal(args.length, 0); reads += 1; return read(); } },
    events: { subscribeSelectedChat(callback) { subscriptions += 1; listener = callback;
      return () => { subscriptions = 0; listener = undefined; }; } } };
  const dispose = async () => { controller.abort(); await Promise.all(disposers.map((callback) => callback())); };
  t.after(dispose);
  return { adapter, api, updates, dispose, invalidate: () => listener?.(), resources: () => ({ reads, subscriptions }) };
}

test('factory is inert, requires an observer and returns only a frozen activate adapter', () => {
  for (const options of [undefined, {}, { onUpdate: null }, { onUpdate: true }]) {
    assert.throws(() => createSelectedChatStatusPlugin(options), TypeError);
  }
  let calls = 0; const adapter = createSelectedChatStatusPlugin({ onUpdate() { calls += 1; } });
  assert.equal(calls, 0); assert.equal(Object.isFrozen(adapter), true); assert.deepEqual(Object.keys(adapter), ['activate']);
});

test('activation subscribes and explicitly reads the initial snapshot with no target argument', async (t) => {
  const fixture = setup(t); await fixture.adapter.activate(fixture.api);
  assert.deepEqual(fixture.updates, [{ state: 'ready', snapshot }]);
  assert.deepEqual(fixture.resources(), { reads: 1, subscriptions: 1 });
});

test('read failure presents a fixed unavailable result without raw error details', async (t) => {
  const fixture = setup(t, { read: async () => { throw new Error('private-read-canary'); } });
  await fixture.adapter.activate(fixture.api);
  assert.deepEqual(fixture.updates, [{ state: 'unavailable', snapshot: null }]);
  assert.doesNotMatch(JSON.stringify(fixture.updates), /private-read-canary/);
});

test('invalidations during an asynchronous observer serialize and coalesce into a later read', async (t) => {
  const gate = deferred(); const entered = deferred(); let calls = 0;
  t.after(() => { gate.resolve(); });
  const fixture = setup(t, { async observe() { calls += 1; if (calls === 1) { entered.resolve(); await gate.promise; } } });
  const active = fixture.adapter.activate(fixture.api); await entered.promise;
  fixture.invalidate(); fixture.invalidate(); assert.equal(fixture.resources().reads, 1);
  gate.resolve(); await active;
  assert.equal(fixture.resources().reads, 2); assert.equal(fixture.updates.length, 2);
});

test('abort suppresses a late initial read even when the unit double ignores cancellation', async (t) => {
  const gate = deferred(); const entered = deferred();
  t.after(() => { gate.resolve(structuredClone(snapshot)); });
  const fixture = setup(t, { read() { entered.resolve(); return gate.promise; } });
  const active = fixture.adapter.activate(fixture.api); await entered.promise; fixture.api.signal.throwIfAborted();
  const stopped = fixture.dispose(); assert.equal(fixture.resources().subscriptions, 0);
  gate.resolve(structuredClone(snapshot)); await active; await stopped;
  assert.deepEqual(fixture.updates, []);
});

test('disposer explicitly waits for already-running observer work and detaches subscriptions immediately', async (t) => {
  const gate = deferred(); const entered = deferred();
  t.after(() => { gate.resolve(); });
  const fixture = setup(t, { async observe() { entered.resolve(); await gate.promise; } });
  const active = fixture.adapter.activate(fixture.api); await entered.promise;
  let drained = false; const stopped = fixture.dispose().then(() => { drained = true; });
  await Promise.resolve(); assert.equal(drained, false); assert.equal(fixture.resources().subscriptions, 0);
  gate.resolve(); await active; await stopped; assert.equal(drained, true);
});

test('observer activation failure closes the subscription and replaces raw exception text', async (t) => {
  const fixture = setup(t, { observe() { throw new Error('private-observer-canary'); } });
  await assert.rejects(fixture.adapter.activate(fixture.api), (error) => {
    assert.equal(error.message, 'Selected chat status activation failed.');
    assert.doesNotMatch(error.message, /private-observer-canary/); return true;
  });
  assert.equal(fixture.resources().subscriptions, 0);
});

test('each activation of a retained adapter owns independent work and cleanup', async (t) => {
  const first = setup(t); await first.adapter.activate(first.api); await first.dispose();
  const second = setup(t); await first.adapter.activate(second.api);
  assert.equal(first.resources().subscriptions, 0); assert.equal(second.resources().subscriptions, 1);
  assert.equal(first.updates.length, 2); await second.dispose();
});
