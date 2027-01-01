import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPluginRegistry, PLUGIN_STATES } from '../src/core/plugins/registry.js';
import { PluginRuntimeError } from '../src/core/plugins/errors.js';

const manifest = (id = 'example.notes') => ({ manifestVersion: 1, id, name: 'Notes', version: '1.0.0',
  api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: [] } });
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const turn = () => new Promise((resolve) => setImmediate(resolve));
const create = (options = {}) => createPluginRegistry({ activationTimeoutMs: 1000, cleanupTimeoutMs: 1000, ...options });

test('plugin registry validates registration, rejects duplicates and never exposes adapters or owned data', async () => {
  const registry = create();
  const raw = manifest();
  const adapter = { activate() {} };
  const result = registry.register(raw, adapter);
  assert.equal(result.state, 'disabled');
  assert.equal(result.instanceId, null);
  assert.equal(result.error, null);
  assert.equal(result.recoveryRequired, false);
  raw.name = 'Changed'; adapter.activate = () => { throw new Error('Changed'); };
  result.manifest.name = 'Mutated'; result.manifest.permissions.required.push('secret');
  registry.list()[0].state = 'active';
  assert.equal(registry.get('example.notes').manifest.name, 'Notes');
  assert.deepEqual(registry.get('example.notes').manifest.permissions, { required: [], optional: [] });
  assert.equal(Object.hasOwn(registry.get('example.notes'), 'adapter'), false);
  assert.equal(registry.get('missing'), null);
  assert.throws(() => registry.register(manifest(), { activate() {} }), { code: 'PLUGIN_ALREADY_REGISTERED' });
  assert.throws(() => registry.register({ ...manifest('example.invalid'), trusted: true }, { activate() {} }),
    { code: 'PLUGIN_MANIFEST_INVALID' });
  assert.equal(registry.list().length, 1);
  assert.equal((await registry.enable('example.notes')).state, 'active');
  await registry.shutdown();
  assert.deepEqual(PLUGIN_STATES, ['disabled', 'activating', 'active', 'deactivating', 'failed']);
});

test('registry adapters and limits fail closed without invoking getters', () => {
  const registry = create({ maxPlugins: 1 });
  let calls = 0;
  for (const adapter of [null, {}, { activate: true }, { activate() {}, deactivate: null },
    { activate() {}, trusted: true }, { get activate() { calls += 1; return () => {}; } }]) {
    assert.throws(() => registry.register(manifest(), adapter), { code: 'PLUGIN_ADAPTER_INVALID' });
  }
  assert.equal(calls, 0);
  registry.register(manifest(), { activate() {} });
  assert.throws(() => registry.register(manifest('example.other'), { activate() {} }), { code: 'PLUGIN_REGISTRY_LIMIT' });
  for (const key of ['activationTimeoutMs', 'cleanupTimeoutMs', 'maxPlugins', 'maxDisposers']) {
    for (const value of [0, -1, 0.5, Infinity, '1', 120_001]) assert.throws(() => create({ [key]: value }), TypeError);
  }
});

test('parallel enable shares one activation and reactivation gets a new instance identity', async () => {
  const registry = create();
  const ready = deferred();
  const contexts = [];
  registry.register(manifest(), { activate(context) { contexts.push(context); return ready.promise; } });
  const first = registry.enable('example.notes');
  assert.equal(registry.enable('example.notes'), first);
  assert.equal(registry.get('example.notes').state, 'activating');
  await turn();
  assert.equal(contexts.length, 1);
  const id = registry.get('example.notes').instanceId;
  ready.resolve();
  assert.equal((await first).state, 'active');
  await registry.enable('example.notes');
  assert.equal(contexts.length, 1);
  assert.equal(Object.isFrozen(contexts[0]), true);
  assert.deepEqual(Object.keys(contexts[0]), ['pluginId', 'instanceId', 'signal', 'onDispose']);
  await registry.disable('example.notes');
  assert.equal(contexts[0].signal.aborted, true);
  await registry.enable('example.notes');
  assert.notEqual(registry.get('example.notes').instanceId, id);
  assert.equal(contexts.length, 2);
  await registry.shutdown();
});

test('parallel disable aborts immediately, invokes cleanup once and blocks overlap', async () => {
  const registry = create();
  const cleanup = deferred();
  let context;
  let deactivations = 0;
  let disposed = 0;
  const disposer = () => { disposed += 1; return cleanup.promise; };
  registry.register(manifest(), { activate(value) { context = value; value.onDispose(disposer); value.onDispose(disposer); },
    deactivate() { deactivations += 1; } });
  await registry.enable('example.notes');
  const first = registry.disable('example.notes');
  assert.equal(context.signal.aborted, true);
  assert.equal(registry.get('example.notes').state, 'deactivating');
  assert.equal(registry.disable('example.notes'), first);
  await assert.rejects(registry.enable('example.notes'), { code: 'PLUGIN_BUSY' });
  assert.throws(() => registry.unregister('example.notes'), { code: 'PLUGIN_BUSY' });
  await turn();
  assert.equal(disposed, 1); assert.equal(deactivations, 1);
  cleanup.resolve();
  assert.equal((await first).state, 'disabled');
  await registry.disable('example.notes');
  assert.equal(disposed, 1); assert.equal(deactivations, 1);
  assert.throws(() => context.onDispose(() => {}), { code: 'PLUGIN_INSTANCE_INACTIVE' });
  registry.unregister('example.notes');
  assert.deepEqual(registry.list(), []);
});

test('disable before the first microtask skips activation and safely unregisters', async () => {
  const registry = create();
  let calls = 0;
  registry.register(manifest(), { activate() { calls += 1; }, deactivate() { calls += 1; } });
  const enabled = registry.enable('example.notes');
  const rejected = assert.rejects(enabled, { code: 'PLUGIN_OPERATION_CANCELLED' });
  const disabled = registry.disable('example.notes');
  await rejected;
  assert.equal((await disabled).state, 'disabled');
  assert.equal(calls, 0);
  registry.unregister('example.notes');
});

test('disable drains late activation and disposes late registrations before permitting another instance', async () => {
  const registry = create();
  const started = deferred();
  const finish = deferred();
  const lateCleanup = deferred();
  let disposed = 0;
  let context;
  registry.register(manifest(), { async activate(value) {
    context = value; started.resolve();
    await finish.promise;
    value.onDispose(() => { disposed += 1; return lateCleanup.promise; });
  } });
  const enabled = registry.enable('example.notes');
  const rejected = assert.rejects(enabled, { code: 'PLUGIN_OPERATION_CANCELLED' });
  await started.promise;
  let stopped = false;
  const disabled = registry.disable('example.notes').then((result) => { stopped = true; return result; });
  assert.equal(context.signal.aborted, true);
  await turn();
  assert.equal(stopped, false);
  finish.resolve();
  await turn();
  assert.equal(disposed, 1); assert.equal(stopped, false);
  lateCleanup.resolve();
  await rejected;
  assert.equal((await disabled).state, 'disabled');
  assert.equal(registry.get('example.notes').instanceId, null);
});

test('activation failure is sanitized, cleans partial resources and permits a retry only after safe cleanup', async () => {
  const registry = create();
  let calls = 0;
  let disposed = 0;
  registry.register(manifest(), { activate(context) {
    context.onDispose(() => { disposed += 1; });
    if (++calls === 1) throw new Error('private-provider-key-and-path');
  } });
  await assert.rejects(registry.enable('example.notes'), { code: 'PLUGIN_ACTIVATION_FAILED' });
  const failed = registry.get('example.notes');
  assert.equal(failed.state, 'failed'); assert.equal(failed.recoveryRequired, false);
  assert.equal(disposed, 1); assert.equal(failed.instanceId, null);
  assert.doesNotMatch(JSON.stringify(failed), /private-provider|stack/);
  failed.error.code = 'Changed';
  assert.equal(registry.get('example.notes').error.code, 'PLUGIN_ACTIVATION_FAILED');
  assert.equal((await registry.enable('example.notes')).state, 'active');
  await registry.shutdown();
  assert.equal(disposed, 2);
});

test('mutating a rejected lifecycle error cannot change the registry-owned diagnostic', async () => {
  const registry = create();
  registry.register(manifest(), { activate() { throw new Error('private'); } });
  await assert.rejects(registry.enable('example.notes'), (error) => {
    error.message = 'mutated-secret'; error.code = 'changed'; return true;
  });
  assert.equal(registry.get('example.notes').error.code, 'PLUGIN_ACTIVATION_FAILED');
  assert.doesNotMatch(JSON.stringify(registry.list()), /mutated-secret|changed/);
  await registry.shutdown();
});

test('cleanup failures do not skip other resources and quarantine the instance', async () => {
  const registry = create();
  const disposed = [];
  registry.register(manifest(), { activate(context) {
    context.onDispose(() => { disposed.push('first'); throw new Error('secret'); });
    context.onDispose(() => { disposed.push('second'); });
  }, deactivate() { disposed.push('deactivate'); return Promise.reject(new Error('private')); } });
  await registry.enable('example.notes');
  await assert.rejects(registry.disable('example.notes'), { code: 'PLUGIN_CLEANUP_FAILED' });
  assert.deepEqual(disposed.sort(), ['deactivate', 'first', 'second']);
  assert.equal(registry.get('example.notes').state, 'failed');
  assert.equal(registry.get('example.notes').recoveryRequired, true);
  assert.doesNotMatch(JSON.stringify(registry.list()), /secret|private/);
  await assert.rejects(registry.enable('example.notes'), { code: 'PLUGIN_RECOVERY_REQUIRED' });
  await assert.rejects(registry.disable('example.notes'), { code: 'PLUGIN_RECOVERY_REQUIRED' });
  assert.throws(() => registry.unregister('example.notes'), { code: 'PLUGIN_RECOVERY_REQUIRED' });
  assert.equal((await registry.shutdown()).graceful, false);
});

test('activation timeout aborts and never lets late settlement reactivate a quarantined instance', async () => {
  const registry = create({ activationTimeoutMs: 20, cleanupTimeoutMs: 20 });
  const finish = deferred();
  let context;
  registry.register(manifest(), { activate(value) { context = value; return finish.promise; } });
  await assert.rejects(registry.enable('example.notes'), { code: 'PLUGIN_CLEANUP_TIMEOUT' });
  assert.equal(context.signal.aborted, true);
  assert.equal(registry.get('example.notes').state, 'failed');
  assert.equal(registry.get('example.notes').recoveryRequired, true);
  const instanceId = registry.get('example.notes').instanceId;
  finish.reject(new Error('Late private failure'));
  await turn();
  assert.equal(registry.get('example.notes').state, 'failed');
  assert.equal(registry.get('example.notes').instanceId, instanceId);
  await assert.rejects(registry.enable('example.notes'), { code: 'PLUGIN_RECOVERY_REQUIRED' });
  assert.equal((await registry.shutdown()).graceful, false);
});

test('activation timeout with cooperative abort preserves activation diagnostics but still requires recovery', async () => {
  const registry = create({ activationTimeoutMs: 20 });
  registry.register(manifest(), { activate({ signal }) {
    return new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
  } });
  await assert.rejects(registry.enable('example.notes'), { code: 'PLUGIN_ACTIVATION_TIMEOUT' });
  assert.equal(registry.get('example.notes').error.code, 'PLUGIN_ACTIVATION_TIMEOUT');
  assert.equal(registry.get('example.notes').recoveryRequired, true);
  await assert.rejects(registry.enable('example.notes'), { code: 'PLUGIN_RECOVERY_REQUIRED' });
  assert.equal((await registry.shutdown()).graceful, false);
});

test('cleanup timeout leaves other plugins usable and late completion does not remove quarantine', async () => {
  const registry = create({ cleanupTimeoutMs: 20 });
  const clean = deferred();
  registry.register(manifest(), { activate(context) { context.onDispose(() => clean.promise); } });
  registry.register(manifest('example.other'), { activate() {} });
  await registry.enable('example.notes');
  await assert.rejects(registry.disable('example.notes'), { code: 'PLUGIN_CLEANUP_TIMEOUT' });
  assert.equal((await registry.enable('example.other')).state, 'active');
  clean.resolve(); await turn();
  assert.equal(registry.get('example.notes').recoveryRequired, true);
  assert.equal((await registry.shutdown()).graceful, false);
  assert.equal(registry.get('example.other').state, 'disabled');
});

test('invalid and excessive cleanup registrations fail activation without leaking registered resources', async () => {
  for (const invalid of [true, null, {}, 'callback']) {
    const registry = create();
    registry.register(manifest(), { activate(context) { context.onDispose(invalid); } });
    await assert.rejects(registry.enable('example.notes'), { code: 'PLUGIN_ACTIVATION_FAILED' });
    assert.equal(registry.get('example.notes').recoveryRequired, false);
    await registry.shutdown();
  }
  const registry = create({ maxDisposers: 1 });
  let disposed = 0;
  registry.register(manifest(), { activate(context) {
    context.onDispose(() => { disposed += 1; });
    assert.throws(() => context.onDispose(() => {}), { code: 'PLUGIN_RESOURCE_LIMIT' });
    throw new Error('Resource setup failed');
  } });
  await assert.rejects(registry.enable('example.notes'), { code: 'PLUGIN_ACTIVATION_FAILED' });
  assert.equal(disposed, 1);
  await registry.shutdown();
});

test('registry observers are isolated, unsubscribe works and reentrant disable sees published operation', async () => {
  const registry = create();
  let notifications = 0;
  const unsubscribe = registry.subscribe(() => { notifications += 1; });
  registry.subscribe(() => { throw new Error('Observer failure'); });
  registry.subscribe(() => Promise.reject(new Error('Async observer failure')));
  registry.register(manifest(), { activate() {} });
  assert.equal(notifications, 1);
  let disabled;
  const stop = registry.subscribe(() => {
    if (registry.get('example.notes')?.state === 'activating') disabled = registry.disable('example.notes');
  });
  await assert.rejects(registry.enable('example.notes'), { code: 'PLUGIN_OPERATION_CANCELLED' });
  assert.equal((await disabled).state, 'disabled');
  stop(); unsubscribe(); unsubscribe();
  const count = notifications;
  await registry.enable('example.notes'); await registry.disable('example.notes');
  assert.equal(notifications, count);
  await registry.shutdown();
});

test('reentrant abort listener cannot replace the pending disable operation', async () => {
  const registry = create();
  let inner;
  registry.register(manifest(), { activate({ signal }) {
    signal.addEventListener('abort', () => { inner = registry.disable('example.notes'); }, { once: true });
  } });
  await registry.enable('example.notes');
  const outer = registry.disable('example.notes');
  assert.equal(inner, outer);
  assert.equal((await outer).state, 'disabled');
  await registry.shutdown();
});

test('reentrant observer notifications are coalesced and no-op disable does not recurse', async () => {
  const registry = create();
  let calls = 0;
  registry.subscribe(() => {
    calls += 1;
    if (registry.get('example.notes')?.state === 'disabled') {
      registry.register(manifest(`observer.plugin${calls}`), { activate() {} });
      void registry.disable('example.notes');
    }
  });
  registry.register(manifest(), { activate() {} });
  assert.equal(calls, 1);
  assert.equal(registry.list().length, 2);
  await registry.disable('example.notes');
  assert.equal(calls, 1);
  await registry.shutdown();
});

test('cleanup drains resources registered by other cleanup callbacks without invoking a disposer twice', async () => {
  const registry = create();
  const calls = [];
  registry.register(manifest(), { activate(context) {
    const late = () => { calls.push('late'); };
    const first = async () => {
      calls.push('first');
      await turn();
      context.onDispose(late); context.onDispose(first);
    };
    context.onDispose(first);
  } });
  await registry.enable('example.notes');
  assert.equal((await registry.disable('example.notes')).state, 'disabled');
  assert.deepEqual(calls, ['first', 'late']);
  await registry.shutdown();
});

test('shutdown during activation timeout never reports a quarantined instance as graceful', async () => {
  const registry = create({ activationTimeoutMs: 20 });
  let shutdown;
  registry.register(manifest(), { activate({ signal }) {
    return new Promise((resolve) => signal.addEventListener('abort', () => {
      shutdown = registry.shutdown(); resolve();
    }, { once: true }));
  } });
  await assert.rejects(registry.enable('example.notes'), { code: 'PLUGIN_ACTIVATION_TIMEOUT' });
  const result = await shutdown;
  assert.equal(result.graceful, false);
  assert.equal(registry.get('example.notes').recoveryRequired, true);
});

test('shutdown is idempotent, aborts all instances, stops admission and drains independent cleanup', async () => {
  const registry = create();
  const contexts = [];
  let cleanup = 0;
  const adapter = { activate(context) { contexts.push(context); context.onDispose(() => { cleanup += 1; }); } };
  registry.register(manifest(), adapter); registry.register(manifest('example.other'), adapter);
  await Promise.all([registry.enable('example.notes'), registry.enable('example.other')]);
  const first = registry.shutdown();
  assert.equal(first, registry.shutdown());
  assert.ok(contexts.every(({ signal }) => signal.aborted));
  assert.throws(() => registry.register(manifest('example.new'), adapter), { code: 'PLUGIN_REGISTRY_CLOSED' });
  await assert.rejects(registry.enable('example.notes'), { code: 'PLUGIN_REGISTRY_CLOSED' });
  assert.throws(() => registry.unregister('example.notes'), { code: 'PLUGIN_REGISTRY_CLOSED' });
  const result = await first;
  assert.equal(result.graceful, true); assert.equal(cleanup, 2);
  assert.ok(result.plugins.every(({ state }) => state === 'disabled'));
});

test('shutdown during activation drains cancellation without exposing a late active state', async () => {
  const registry = create();
  const started = deferred();
  registry.register(manifest(), { activate({ signal }) {
    started.resolve(); return new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
  } });
  const enabled = registry.enable('example.notes');
  const rejected = assert.rejects(enabled, { code: 'PLUGIN_OPERATION_CANCELLED' });
  await started.promise;
  const result = await registry.shutdown();
  await rejected;
  assert.equal(result.graceful, true);
  assert.equal(registry.get('example.notes').state, 'disabled');
});

test('unknown operations and runtime diagnostics do not echo IDs or adapter exceptions', async () => {
  const registry = create();
  const privateId = 'private-provider-secret';
  await assert.rejects(registry.enable(privateId), (error) => error instanceof PluginRuntimeError
    && error.code === 'PLUGIN_NOT_FOUND' && !JSON.stringify(error).includes(privateId));
  await assert.rejects(registry.disable(privateId), { code: 'PLUGIN_NOT_FOUND' });
  assert.throws(() => registry.unregister(privateId), { code: 'PLUGIN_NOT_FOUND' });
  assert.deepEqual(new PluginRuntimeError('PLUGIN_CLEANUP_TIMEOUT', 'cleanup').toJSON(),
    { ok: false, code: 'PLUGIN_CLEANUP_TIMEOUT', error: 'Plugin cleanup timed out. Recovery is required before another instance can start.',
      operation: 'cleanup' });
  assert.throws(() => new PluginRuntimeError('constructor', 'enable'), TypeError);
  assert.throws(() => new PluginRuntimeError('PLUGIN_NOT_FOUND', privateId), TypeError);
  await registry.shutdown();
});
