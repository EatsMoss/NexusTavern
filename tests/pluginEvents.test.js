import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import { createSelectedChatNotifications } from '../src/core/plugins/chatNotifications.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginEventHost } from '../src/core/plugins/events.js';
import { PluginAccessError } from '../src/core/plugins/errors.js';

const manifest = (id = 'example.events') => ({ manifestVersion: 1, id, name: 'Events', version: '1.0.0',
  api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: [], optional: ['context.chat.read'] } });
const turn = () => new Promise((resolve) => setImmediate(resolve));
const signature = (revision = 1) => ({ revision, loading: false, isGenerating: false });
const deferred = () => {
  let resolve;
  const promise = new Promise((yes) => { resolve = yes; });
  return { promise, resolve };
};

async function setup(t, options = {}) {
  const records = new Set();
  const source = { admissions: 0, cleanups: 0,
    subscribe(listener, onClose) {
      source.admissions += 1;
      const record = { listener, onClose }; records.add(record);
      return () => { if (records.delete(record)) source.cleanups += 1; };
    },
    emit(...args) { for (const record of [...records]) record.listener(...args); },
    close() { for (const record of [...records]) record.onClose(); },
    get size() { return records.size; },
  };
  const host = createPluginHost({ chatContext: { getSelection: () => ({ revision: 1, cardId: null, chatFile: null }),
    readStatus: () => ({ loading: false, isGenerating: false }), subscribe: source.subscribe }, ...options });
  t.after(() => host.shutdown());
  let context;
  host.register(manifest(), { activate(value) { context = value; } });
  await host.enable('example.events');
  return { host, source, context, events: context.events, grant: () => host.setGrants('example.events', ['context.chat.read']) };
}

test('named event subscriptions deny before touching the owner and expose a frozen minimal API', async (t) => {
  const { source, context, events } = await setup(t);
  assert.equal(Object.isFrozen(events), true);
  assert.deepEqual(Object.keys(events), ['subscribeSelectedChat']);
  assert.throws(() => events.subscribeSelectedChat(() => {}), { code: 'PLUGIN_PERMISSION_DENIED', operation: 'events.chat.subscribe' });
  assert.equal(source.admissions, 0);
  assert.equal(context.signal.aborted, false);
});

test('subscriptions accept exactly one function, never IDs, targets or caller rights', async (t) => {
  const { events, grant, source } = await setup(t); grant();
  for (const args of [[], [undefined], [null], [{}], ['context.chat.read'], [() => {}, undefined],
    [() => {}, { pluginId: 'forged', grants: ['context.chat.read'] }]]) {
    assert.throws(() => events.subscribeSelectedChat(...args), { code: 'PLUGIN_EVENT_LISTENER_INVALID' });
  }
  assert.equal(source.size, 0); assert.equal(source.admissions, 0);
});

test('owner invalidations are coalesced, asynchronous, payload-free and do not read context implicitly', async (t) => {
  const { events, grant, source } = await setup(t); grant();
  const args = [];
  const unsubscribe = events.subscribeSelectedChat((...values) => { args.push(values); });
  source.emit({ messages: ['private'], pluginId: 'forged' }); source.emit('private');
  assert.equal(args.length, 0);
  await turn(); assert.deepEqual(args, [[]]);
  source.emit(); await turn(); assert.deepEqual(args, [[], []]);
  unsubscribe(); unsubscribe();
  source.emit(); await turn(); assert.equal(args.length, 2);
  assert.equal(source.size, 0); assert.equal(source.cleanups, 1);
});

test('queued callbacks are suppressed immediately by unsubscribe and grant replacement', async (t) => {
  for (const operation of ['unsubscribe', 'revoke', 'replace']) {
    const { events, grant, host, source } = await setup(t); grant();
    let calls = 0;
    const unsubscribe = events.subscribeSelectedChat(() => { calls += 1; });
    source.emit();
    if (operation === 'unsubscribe') unsubscribe();
    else if (operation === 'revoke') host.revoke('example.events');
    else grant();
    await turn(); assert.equal(calls, 0); assert.equal(source.size, 0);
    assert.equal(source.cleanups, 1); assert.equal(host.get('example.events').state, 'active');
  }
});

test('regrant never revives an old subscription but permits explicit resubscription', async (t) => {
  const { events, grant, host, source } = await setup(t); grant();
  let calls = 0;
  const old = events.subscribeSelectedChat(() => { calls += 1; });
  host.revoke('example.events'); grant(); source.emit(); await turn(); assert.equal(calls, 0);
  const current = events.subscribeSelectedChat(() => { calls += 1; });
  old(); source.emit(); await turn(); assert.equal(calls, 1); assert.equal(source.size, 1);
  current(); assert.equal(source.size, 0);
});

test('disable, shutdown and owner closure unsubscribe without explicit plugin disposal', async (t) => {
  for (const operation of ['disable', 'shutdown', 'owner']) {
    const { events, grant, host, source, context } = await setup(t); grant();
    let calls = 0;
    events.subscribeSelectedChat(() => { calls += 1; });
    source.emit();
    if (operation === 'owner') source.close();
    else await host[operation]('example.events');
    await turn(); assert.equal(calls, 0); assert.equal(source.size, 0); assert.equal(source.cleanups, 1);
    assert.equal(context.signal.aborted, operation !== 'owner');
  }
});

test('retained event APIs cannot subscribe after stop, replacement or shutdown', async (t) => {
  const { host, grant, events, source } = await setup(t); grant();
  events.subscribeSelectedChat(() => {});
  await host.disable('example.events'); await host.enable('example.events');
  assert.throws(() => events.subscribeSelectedChat(() => {}), { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
  await host.shutdown();
  assert.throws(() => events.subscribeSelectedChat(() => {}), { code: 'PLUGIN_ACCESS_CLOSED' });
  assert.equal(source.admissions, 1);
});

test('subscription budgets are independent from reads and unsubscribe releases admission', async (t) => {
  const { events, grant, context, source } = await setup(t, { accessOptions: { maxSubscriptionsPerInstance: 1, maxPendingPerInstance: 1 } });
  grant(); const unsubscribe = events.subscribeSelectedChat(() => {});
  assert.throws(() => events.subscribeSelectedChat(() => {}), { code: 'PLUGIN_SUBSCRIPTION_LIMIT' });
  assert.deepEqual(await context.context.getSelectedChat(), { selectionRevision: 1, chat: null });
  unsubscribe(); events.subscribeSelectedChat(() => {}); assert.equal(source.size, 1);
});

test('global subscription budget and permissions remain plugin-local', async (t) => {
  const { events, host, source, grant } = await setup(t, { accessOptions: { maxSubscriptions: 1 } });
  grant(); let other;
  host.register(manifest('example.other'), { activate(value) { other = value.events; } });
  await host.enable('example.other');
  const unsubscribe = events.subscribeSelectedChat(() => {});
  assert.throws(() => other.subscribeSelectedChat(() => {}), { code: 'PLUGIN_PERMISSION_DENIED' });
  host.setGrants('example.other', ['context.chat.read']);
  assert.throws(() => other.subscribeSelectedChat(() => {}), { code: 'PLUGIN_SUBSCRIPTION_LIMIT' });
  unsubscribe(); other.subscribeSelectedChat(() => {});
  host.revoke('example.events'); assert.equal(source.size, 1);
  host.revoke('example.other'); assert.equal(source.size, 0);
});

test('async listener work is serialized with one coalesced follow-up and does not block another subscription', async (t) => {
  const { events, grant, source } = await setup(t); grant();
  const work = deferred(); let slow = 0; let fast = 0;
  events.subscribeSelectedChat(() => { slow += 1; if (slow === 1) return work.promise; });
  events.subscribeSelectedChat(() => { fast += 1; });
  source.emit(); await turn(); assert.equal(slow, 1); assert.equal(fast, 1);
  for (let index = 0; index < 50; index += 1) source.emit();
  await turn(); assert.equal(slow, 1); assert.equal(fast, 2);
  work.resolve(); await turn(); assert.equal(slow, 2); assert.equal(fast, 2);
});

test('sync and async listener failures stay local and later notifications still work', async (t) => {
  const { events, grant, source } = await setup(t); grant();
  let healthy = 0; let failing = 0;
  events.subscribeSelectedChat(() => { failing += 1; throw new Error('private-secret'); });
  events.subscribeSelectedChat(() => Promise.reject(new Error('private-secret')));
  events.subscribeSelectedChat(() => { healthy += 1; });
  source.emit(); await turn(); source.emit(); await turn();
  assert.equal(healthy, 2); assert.equal(failing, 2);
});

test('revocation during a running callback prevents follow-up delivery but cannot preempt trusted code', async (t) => {
  const { events, grant, host, source } = await setup(t); grant();
  const work = deferred(); let calls = 0;
  events.subscribeSelectedChat(() => { calls += 1; return work.promise; });
  source.emit(); await turn(); source.emit(); host.revoke('example.events');
  work.resolve(); await turn(); assert.equal(calls, 1); assert.equal(source.size, 0);
});

test('closed subscriptions retain unsettled callback budget across unsubscribe, revoke and reactivation', async (t) => {
  for (const operation of ['unsubscribe', 'revoke', 'disable']) {
    const { events, grant, host, source, context } = await setup(t, { accessOptions: { maxSubscriptions: 1 } });
    grant(); const work = deferred(); let next = events;
    const unsubscribe = events.subscribeSelectedChat(() => work.promise);
    source.emit(); await turn();
    if (operation === 'unsubscribe') unsubscribe();
    if (operation === 'revoke') { host.revoke('example.events'); grant(); }
    if (operation === 'disable') {
      await host.disable('example.events'); host.unregister('example.events');
      host.register(manifest(), { activate(value) { next = value.events; } });
      grant(); await host.enable('example.events');
    }
    assert.equal(source.size, 0);
    assert.equal(getEventListeners(context.signal, 'abort').length, 0);
    assert.throws(() => next.subscribeSelectedChat(() => {}), { code: 'PLUGIN_SUBSCRIPTION_LIMIT' });
    work.resolve(); await turn();
    assert.doesNotThrow(() => next.subscribeSelectedChat(() => {})());
  }
});

test('async and malformed source failures are observed without exposing private diagnostics', async (t) => {
  for (const subscribe of [() => Promise.reject(new Error('private-source')),
    () => () => Promise.reject(new Error('private-cleanup'))]) {
    const { events, grant } = await setup(t, { chatContext: {
      getSelection: () => ({ revision: 1, cardId: null, chatFile: null }), readStatus: () => ({}), subscribe } });
    grant();
    try { events.subscribeSelectedChat(() => {})(); }
    catch (error) { assert.equal(error.code, 'PLUGIN_EVENT_SOURCE_INVALID'); assert.doesNotMatch(JSON.stringify(error), /private-source/); }
    await turn();
  }
});

test('source diagnostics are rebuilt from fixed admission codes instead of exposing mutable host errors', async (t) => {
  const failure = new PluginAccessError('PLUGIN_EVENT_SOURCE_CLOSED', 'events.chat.subscribe');
  failure.message = 'private-source-secret'; failure.operation = 'private-source-secret'; failure.details = 'private-source-secret';
  const { events, grant } = await setup(t, { chatContext: {
    getSelection: () => ({ revision: 1, cardId: null, chatFile: null }), readStatus: () => ({}), subscribe() { throw failure; } } });
  grant();
  assert.throws(() => events.subscribeSelectedChat(() => {}), (error) => error !== failure
    && error.code === 'PLUGIN_EVENT_SOURCE_CLOSED' && error.operation === 'events.chat.subscribe'
    && !JSON.stringify(error.toJSON()).includes('private-source-secret'));
});

test('subscriptions share lifecycle signal watchers and remove them after unsubscribe', async (t) => {
  const { events, context, grant } = await setup(t); grant();
  const baseline = getEventListeners(context.signal, 'abort').length;
  const cleanups = Array.from({ length: 32 }, () => events.subscribeSelectedChat(() => {}));
  assert.equal(getEventListeners(context.signal, 'abort').length, baseline + 1);
  for (const cleanup of cleanups) cleanup();
  assert.equal(getEventListeners(context.signal, 'abort').length, baseline);
});

test('missing and malformed event sources fail safely without spending subscription budget', async (t) => {
  for (const subscribe of [undefined, () => null, () => { throw new Error('private-secret'); }]) {
    const { events, grant } = await setup(t, { accessOptions: { maxSubscriptions: 1 },
      chatContext: { getSelection: () => ({ revision: 1, cardId: null, chatFile: null }), readStatus: () => ({}), subscribe } });
    grant();
    for (let index = 0; index < 3; index += 1) {
      assert.throws(() => events.subscribeSelectedChat(() => {}), (error) => error.code === (subscribe ? 'PLUGIN_EVENT_SOURCE_INVALID' : 'PLUGIN_EVENTS_UNAVAILABLE')
        && !JSON.stringify(error.toJSON()).includes('private-secret'));
    }
  }
});

test('reentrant source closure, revocation and emissions during subscribe clean late-returned handles', async (t) => {
  for (const operation of ['close', 'revoke']) {
    let host; let cleaned = 0; let delivered = 0;
    const result = await setup(t, { chatContext: { getSelection: () => ({ revision: 1, cardId: null, chatFile: null }),
      readStatus: () => ({}), subscribe(listener, onClose) {
        listener({ private: 'secret' });
        if (operation === 'close') onClose(); else host.revoke('example.events');
        return () => { cleaned += 1; };
      } } });
    host = result.host; result.grant();
    assert.throws(() => result.events.subscribeSelectedChat(() => { delivered += 1; }), { code: 'PLUGIN_EVENT_SOURCE_CLOSED' });
    await turn(); assert.equal(cleaned, 1); assert.equal(delivered, 0);
  }
});

test('throwing source cleanup still closes subscription resources and suppresses queued callbacks', async (t) => {
  const { events, grant } = await setup(t, { accessOptions: { maxSubscriptions: 1 },
    chatContext: { getSelection: () => ({ revision: 1, cardId: null, chatFile: null }), readStatus: () => ({}),
      subscribe() { return () => { throw new Error('private-cleanup'); }; } } });
  grant(); const unsubscribe = events.subscribeSelectedChat(() => {});
  assert.doesNotThrow(unsubscribe); assert.doesNotThrow(unsubscribe);
  assert.doesNotThrow(() => events.subscribeSelectedChat(() => {})());
});

test('event host and subscription limits reject invalid configuration', () => {
  assert.throws(() => createPluginEventHost(), TypeError);
  assert.throws(() => createPluginEventHost({ access: { bind() {} }, subscribe: {} }), TypeError);
  for (const key of ['maxSubscriptions', 'maxSubscriptionsPerInstance']) {
    for (const value of [0, -1, 1.5, '1', 1025]) {
      assert.throws(() => createPluginHost({ chatContext: { getSelection() {}, readStatus() {} }, accessOptions: { [key]: value } }), TypeError);
    }
  }
  assert.throws(() => createPluginHost({ chatContext: { getSelection() {}, readStatus() {}, subscribe: {} } }), TypeError);
});

test('owner notifications retain only a signature and omit all owner payload', async () => {
  const source = createSelectedChatNotifications(); let calls = 0; let closed = 0;
  source.publish(signature());
  const unsubscribe = source.subscribe((...args) => { assert.deepEqual(args, []); calls += 1; }, () => { closed += 1; });
  source.publish({ ...signature(), messages: ['private'] }); assert.equal(calls, 0);
  source.publish({ ...signature(), loading: true }); assert.equal(calls, 1);
  source.publish({ ...signature(), isGenerating: true }); assert.equal(calls, 2);
  source.publish(signature(2)); assert.equal(calls, 3);
  unsubscribe(); unsubscribe(); source.close(); assert.equal(closed, 0);
});

test('owner notification cleanup, bounded listeners and strict-effect reopening are independent', () => {
  const source = createSelectedChatNotifications({ maxListeners: 1 }); let calls = 0; let closed = 0;
  const old = source.subscribe(() => { calls += 1; }, () => { closed += 1; });
  assert.throws(() => source.subscribe(() => {}, () => {}), { code: 'PLUGIN_SUBSCRIPTION_LIMIT' });
  source.close(); source.close(); source.publish(signature());
  assert.equal(closed, 1); assert.equal(calls, 0);
  assert.throws(() => source.subscribe(() => {}, () => {}), { code: 'PLUGIN_EVENT_SOURCE_CLOSED' });
  source.open(); source.subscribe(() => { calls += 1; }, () => {}); old(); source.publish(signature());
  assert.equal(calls, 1); source.close();
});

test('owner observers tolerate reentrant unsubscribe, close, publish and listener failures', async () => {
  const source = createSelectedChatNotifications(); let calls = 0; let second;
  source.subscribe(() => { calls += 1; source.publish(signature(2)); second(); }, () => {});
  second = source.subscribe(() => { calls += 100; }, () => {});
  source.subscribe(() => { throw new Error('private'); }, () => { throw new Error('private'); });
  source.subscribe(() => Promise.reject(new Error('private')), () => Promise.reject(new Error('private')));
  source.publish(signature()); await turn(); assert.equal(calls, 1);
  source.subscribe(() => source.close(), () => {}); source.publish(signature(3)); await turn(); assert.equal(calls, 2);
});

test('owner notification signatures and configuration are validated without coercion', () => {
  for (const maxListeners of [0, -1, '1', 1.2, 1025]) assert.throws(() => createSelectedChatNotifications({ maxListeners }), TypeError);
  const source = createSelectedChatNotifications();
  for (const patch of [{ revision: -1 }, { revision: Number.MAX_SAFE_INTEGER + 1 }, { loading: 1 }, { isGenerating: 'false' }]) {
    assert.throws(() => source.publish({ ...signature(), ...patch }), TypeError);
  }
  assert.throws(() => source.subscribe(null, () => {}), TypeError);
  assert.throws(() => source.subscribe(() => {}), TypeError);
});
