import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { createPluginHost } from '../src/core/plugins/host.js';

const manifest = (id = 'example.notes', permissions = { required: ['context.chat.read'], optional: ['storage.read'] }) =>
  ({ manifestVersion: 1, id, name: 'Notes', version: '1.0.0', api: { major: 1, minMinor: 0 },
    entry: { client: 'index.js' }, permissions });
const selection = () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' });
const status = () => ({ loading: false, isGenerating: false });
const deferred = () => {
  let resolve;
  const promise = new Promise((yes) => { resolve = yes; });
  return { promise, resolve };
};
const turn = () => new Promise((resolve) => setImmediate(resolve));

function setup(t, options = {}) {
  const host = createPluginHost({ chatContext: { getSelection: selection, readStatus: status },
    registryOptions: { activationTimeoutMs: 1000, cleanupTimeoutMs: 1000 }, ...options });
  t.after(() => host.shutdown());
  return host;
}

test('host composition requires explicit required grants without touching the chat owner or starting an instance', async (t) => {
  let reads = 0;
  let activations = 0;
  const host = setup(t, { chatContext: { getSelection() { reads += 1; return selection(); },
    readStatus() { reads += 1; return status(); } } });
  host.register(manifest(), { activate() { activations += 1; } });
  assert.deepEqual(host.getGrants('example.notes'), []);
  await assert.rejects(host.enable('example.notes'), { code: 'PLUGIN_PERMISSION_DENIED', operation: 'enable' });
  host.setGrants('example.notes', ['storage.read']);
  await assert.rejects(host.enable('example.notes'), { code: 'PLUGIN_PERMISSION_DENIED' });
  assert.equal(host.get('example.notes').state, 'disabled');
  assert.equal(host.get('example.notes').instanceId, null);
  assert.equal(reads, 0); assert.equal(activations, 0);
  host.setGrants('example.notes', ['context.chat.read']);
  assert.equal((await host.enable('example.notes')).state, 'active');
  assert.equal(activations, 1); assert.equal(reads, 0);
});

test('trusted host adapters receive a frozen bound context and can read during activation without host authority', async (t) => {
  const host = setup(t);
  let context;
  let initial;
  host.register(manifest(), { async activate(value) { context = value; initial = await value.context.getSelectedChat(); } });
  host.setGrants('example.notes', ['context.chat.read']);
  await host.enable('example.notes');
  assert.equal(Object.isFrozen(host), true);
  assert.equal(Object.isFrozen(context), true); assert.equal(Object.isFrozen(context.context), true);
  assert.deepEqual(Object.keys(context), ['pluginId', 'instanceId', 'signal', 'onDispose', 'context', 'events', 'commands']);
  assert.equal(Object.isFrozen(context.events), true);
  assert.deepEqual(Object.keys(context.events), ['subscribeSelectedChat']);
  assert.deepEqual(Object.keys(context.context), ['getSelectedChat']);
  assert.deepEqual(initial, { selectionRevision: 1, chat: { cardId: 'Fixture.json', chatFile: 'first.jsonl', ...status() } });
  assert.equal(context.pluginId, 'example.notes');
  assert.equal(context.instanceId, host.get('example.notes').instanceId);
  initial.chat.cardId = 'changed';
  assert.equal((await context.context.getSelectedChat()).chat.cardId, 'Fixture.json');
  await assert.rejects(context.context.getSelectedChat({ pluginId: 'other', grants: ['context.chat.read'] }),
    { code: 'PLUGIN_CONTEXT_REQUEST_INVALID' });
});

test('optional grants do not block activation or imply consent for context reads', async (t) => {
  const host = setup(t);
  let context;
  host.register(manifest('example.notes', { required: [], optional: ['context.chat.read'] }),
    { activate(value) { context = value; } });
  await host.enable('example.notes');
  await assert.rejects(context.context.getSelectedChat(), { code: 'PLUGIN_PERMISSION_DENIED' });
  host.setGrants('example.notes', ['context.chat.read']);
  assert.equal((await context.context.getSelectedChat()).chat.chatFile, 'first.jsonl');
});

test('revocation between enable and activation never invokes the trusted adapter or its deactivation', async (t) => {
  const host = setup(t);
  let calls = 0;
  host.register(manifest(), { activate() { calls += 1; }, deactivate() { calls += 1; } });
  host.setGrants('example.notes', ['context.chat.read']);
  const enabled = host.enable('example.notes');
  host.revoke('example.notes');
  await assert.rejects(enabled, { code: 'PLUGIN_ACTIVATION_FAILED' });
  assert.equal(calls, 0);
  assert.equal(host.get('example.notes').state, 'failed');
  assert.equal(host.get('example.notes').recoveryRequired, false);
  host.setGrants('example.notes', ['context.chat.read']);
  await host.enable('example.notes');
  assert.equal(calls, 1);
});

test('host composition preserves shared operations, context identity and owned cleanup across reactivation', async (t) => {
  const host = setup(t);
  const contexts = [];
  const deactivated = [];
  let disposed = 0;
  host.register(manifest(), { activate(context) {
    contexts.push(context); context.onDispose(() => { disposed += 1; });
  }, async deactivate(context) {
    deactivated.push(context);
    await assert.rejects(context.context.getSelectedChat(), { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
  } });
  host.setGrants('example.notes', ['context.chat.read']);
  const enabled = host.enable('example.notes');
  assert.equal(host.enable('example.notes'), enabled);
  await enabled; await host.enable('example.notes');
  assert.equal(contexts.length, 1);
  const disabled = host.disable('example.notes');
  assert.equal(host.disable('example.notes'), disabled);
  assert.equal(contexts[0].signal.aborted, true);
  await disabled;
  assert.equal(deactivated[0], contexts[0]); assert.equal(disposed, 1);
  await host.enable('example.notes');
  assert.equal(contexts.length, 2); assert.notEqual(contexts[1].instanceId, contexts[0].instanceId);
  assert.deepEqual(host.getGrants('example.notes'), ['context.chat.read']);
  await assert.rejects(contexts[0].context.getSelectedChat(), { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
  assert.equal((await contexts[1].context.getSelectedChat()).chat.cardId, 'Fixture.json');
  await host.shutdown();
  assert.equal(deactivated[1], contexts[1]); assert.equal(disposed, 2);
});

test('host decisions cancel pending reads and regrant does not revive the revoked lease or stop an active adapter', async (t) => {
  const task = deferred();
  let signal;
  let context;
  const host = setup(t, { chatContext: { getSelection: selection, readStatus(options) {
    signal = options.signal; return task.promise;
  } } });
  host.register(manifest(), { activate(value) { context = value; } });
  host.setGrants('example.notes', ['context.chat.read']); await host.enable('example.notes');
  const pending = context.context.getSelectedChat();
  const rejected = assert.rejects(pending, { code: 'PLUGIN_PERMISSION_REVOKED' });
  await turn();
  host.revoke('example.notes'); host.setGrants('example.notes', ['context.chat.read']);
  assert.equal(signal.aborted, true);
  await rejected;
  task.resolve(status()); await turn();
  assert.equal(host.get('example.notes').state, 'active');
  assert.equal((await context.context.getSelectedChat()).chat.cardId, 'Fixture.json');
});

test('host composition shares pending budget across plugins and keeps cancelled host work charged until settlement', async (t) => {
  const task = deferred();
  const contexts = [];
  const host = setup(t, { accessOptions: { maxPendingRequests: 1 },
    chatContext: { getSelection: selection, readStatus: () => task.promise } });
  for (const id of ['example.notes', 'example.other']) {
    host.register(manifest(id), { activate(value) { contexts.push(value); } });
    host.setGrants(id, ['context.chat.read']); await host.enable(id);
  }
  const pending = contexts[0].context.getSelectedChat();
  const rejected = assert.rejects(pending, { code: 'PLUGIN_PERMISSION_REVOKED' });
  await turn();
  host.revoke('example.notes'); await rejected;
  await assert.rejects(contexts[1].context.getSelectedChat(), { code: 'PLUGIN_REQUEST_LIMIT' });
  task.resolve(status()); await turn();
  assert.equal((await contexts[1].context.getSelectedChat()).chat.cardId, 'Fixture.json');
});

test('host registration and snapshots stay detached and grants never transfer to another registration', async (t) => {
  const host = setup(t);
  const raw = manifest();
  let original = 0;
  const adapter = { activate() { original += 1; } };
  const registered = host.register(raw, adapter);
  raw.permissions.required.length = 0; registered.manifest.name = 'Changed';
  adapter.activate = () => { throw new Error('changed-secret'); };
  host.list()[0].state = 'active';
  assert.equal(host.get('example.notes').manifest.name, 'Notes');
  await assert.rejects(host.enable('example.notes'), { code: 'PLUGIN_PERMISSION_DENIED' });
  const grants = host.setGrants('example.notes', ['context.chat.read']);
  grants.length = 0; host.getGrants('example.notes').length = 0;
  await host.enable('example.notes'); assert.equal(original, 1);
  await host.disable('example.notes'); host.unregister('example.notes');
  host.register(manifest(), { activate() {} });
  assert.deepEqual(host.getGrants('example.notes'), []);
  assert.notEqual(host.get('example.notes').registrationId, registered.registrationId);
  await assert.rejects(host.enable('example.notes'), { code: 'PLUGIN_PERMISSION_DENIED' });
});

test('host shutdown closes admission synchronously, is reentrant-safe and drains cleanup independently', async (t) => {
  const host = setup(t);
  const task = deferred();
  let context;
  let reentered;
  let disposed = 0;
  host.register(manifest(), { activate(value) {
    context = value;
    value.signal.addEventListener('abort', () => { reentered = host.shutdown(); }, { once: true });
    value.onDispose(() => task.promise);
    value.onDispose(() => { disposed += 1; });
  } });
  host.setGrants('example.notes', ['context.chat.read']); await host.enable('example.notes');
  const shutdown = host.shutdown();
  assert.equal(host.closed, true); assert.equal(context.signal.aborted, true);
  assert.equal(reentered, shutdown); assert.equal(host.shutdown(), shutdown);
  await assert.rejects(host.enable('example.notes'), { code: 'PLUGIN_REGISTRY_CLOSED' });
  assert.throws(() => host.setGrants('example.notes', ['context.chat.read']), { code: 'PLUGIN_ACCESS_CLOSED' });
  assert.throws(() => host.subscribe(() => {}), TypeError);
  assert.throws(() => host.register(manifest('example.other'), { activate() {} }), { code: 'PLUGIN_REGISTRY_CLOSED' });
  await assert.rejects(context.context.getSelectedChat(), { code: 'PLUGIN_ACCESS_CLOSED' });
  let finished = false;
  void shutdown.then(() => { finished = true; });
  await turn();
  assert.equal(disposed, 1); assert.equal(finished, false);
  task.resolve();
  assert.equal((await shutdown).graceful, true);
});

test('host shutdown cancels waiting reads and releases lifecycle request listeners', async (t) => {
  const task = deferred();
  let signal;
  let context;
  const host = setup(t, { chatContext: { getSelection: selection, readStatus(options) {
    signal = options.signal; return task.promise;
  } } });
  host.register(manifest(), { activate(value) { context = value; } });
  host.setGrants('example.notes', ['context.chat.read']); await host.enable('example.notes');
  const pending = context.context.getSelectedChat().then(() => 'unexpected', (error) => error.code);
  await turn();
  await host.shutdown();
  assert.equal(await pending, 'PLUGIN_ACCESS_CLOSED'); assert.equal(signal.aborted, true);
  assert.equal(getEventListeners(context.signal, 'abort').length, 0);
  assert.equal(getEventListeners(signal, 'abort').length, 0);
  task.resolve(status()); await turn();
});

test('host composition isolates activation and cleanup failures and preserves recovery quarantine', async (t) => {
  const host = setup(t);
  let disposed = 0;
  host.register(manifest('example.broken'), { activate(value) {
    value.onDispose(() => { disposed += 1; });
    throw new Error('private-key-canary');
  } });
  host.register(manifest('example.cleanup'), { activate(value) {
    value.onDispose(() => { throw new Error('private-cleanup-canary'); });
  } });
  host.register(manifest('example.healthy'), { activate() {} });
  for (const id of ['example.broken', 'example.cleanup', 'example.healthy']) host.setGrants(id, ['context.chat.read']);
  await assert.rejects(host.enable('example.broken'), { code: 'PLUGIN_ACTIVATION_FAILED' });
  assert.equal(disposed, 1);
  await host.enable('example.cleanup'); await host.enable('example.healthy');
  await assert.rejects(host.disable('example.cleanup'), { code: 'PLUGIN_CLEANUP_FAILED' });
  await assert.rejects(host.enable('example.cleanup'), { code: 'PLUGIN_RECOVERY_REQUIRED' });
  assert.doesNotMatch(JSON.stringify(host.list()), /private-|stack|adapter|controller/);
  assert.equal(host.get('example.healthy').state, 'active');
  assert.equal((await host.shutdown()).graceful, false);
});

test('host observer invalidations are detached and unsubscribe does not leave lifecycle resources', async (t) => {
  const host = setup(t);
  const states = [];
  const unsubscribe = host.subscribe(() => { states.push(host.get('example.notes')?.state); });
  host.subscribe(() => { throw new Error('private-observer'); });
  host.register(manifest(), { activate() {} });
  host.setGrants('example.notes', ['context.chat.read']); await host.enable('example.notes');
  unsubscribe(); await host.disable('example.notes');
  assert.deepEqual(states, ['disabled', 'activating', 'active']);
});

test('host validates options and adapters without getters or implicit trust and keeps diagnostics fixed', async (t) => {
  assert.throws(() => createPluginHost(), TypeError);
  for (const chatContext of [null, {}, { getSelection: selection }, { getSelection: true, readStatus: status }]) {
    assert.throws(() => createPluginHost({ chatContext }), TypeError);
  }
  for (const options of [{ timeoutMs: 0 }, { registryOptions: { maxPlugins: 0 } },
    { accessOptions: { maxPendingRequests: 0 } }]) assert.throws(() => setup(t, options), TypeError);
  const host = setup(t);
  let calls = 0;
  for (const adapter of [null, {}, { activate: true }, { activate() {}, trusted: true },
    { get activate() { calls += 1; return () => {}; } }]) {
    assert.throws(() => host.register(manifest(), adapter), { code: 'PLUGIN_ADAPTER_INVALID' });
  }
  assert.equal(calls, 0); assert.deepEqual(host.list(), []);
  assert.throws(() => host.register({ ...manifest(), trusted: true }, { activate() {} }), { code: 'PLUGIN_MANIFEST_INVALID' });
  await assert.rejects(host.enable('private-key-canary'), (error) => error.code === 'PLUGIN_NOT_FOUND'
    && !JSON.stringify(error).includes('private-key-canary'));
  host.register(manifest(), { activate() {} });
  await assert.rejects(host.enable('example.notes'), (error) => error.toJSON().operation === 'enable'
    && error.status === 403 && !JSON.stringify(error).includes('example.notes'));
});

test('host authority stays in app composition while PL4 presentation consumes projections only', async () => {
  // JSDoc import types are comments, not executable dynamic imports.
  const source = (await fs.readFile(new URL('../src/core/plugins/host.js', import.meta.url), 'utf8'))
    .replace(/\/\*\*[\s\S]*?\*\//g, '');
  const imports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);
  assert.ok(imports.every((specifier) => specifier.startsWith('./')));
  assert.doesNotMatch(source, /\b(?:window|document|fetch|localStorage|eval)\s*[.(]|\bimport\s*\(/);
  const app = new URL('../src/app/', import.meta.url);
  async function check(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
      if (entry.isDirectory()) await check(url);
      else if (/\.(?:js|jsx)$/.test(entry.name)) {
        const content = await fs.readFile(url, 'utf8');
        if (url.pathname.endsWith('/AppShell/pluginHostOwner.js')) {
          assert.match(content, /import \{ createPluginHost \} from '@core\/plugins\/host\.js'/);
          assert.doesNotMatch(content, /\.(?:register|enable|setGrants|revoke)\s*\(/);
        } else if (url.pathname.endsWith('/AppShell/usePluginHost.js')) {
          assert.match(content, /from '\.\/pluginHostOwner\.js'/);
          assert.doesNotMatch(content, /core\/plugins\/|\bcreatePluginHost\b/);
        } else if (url.pathname.endsWith('/AppShell/pluginDisplayTransform.js')) {
          assert.match(content, /contributions\.transformText\('display'/);
          assert.doesNotMatch(content, /createPluginHost|\.(?:register|setGrants|enable|revoke)\s*\(/);
        } else if (url.pathname.endsWith('/AppShell/usePluginDisplayTransform.js')) {
          assert.match(content, /useSyncExternalStore\(owner\.subscribe, owner\.getDisplayTransform/);
          assert.doesNotMatch(content, /core\/plugins\/|createPluginHost|\.(?:register|setGrants)\s*\(/);
        } else if (url.pathname.endsWith('/AppShell/PluginsTomeContent.jsx')) {
          assert.doesNotMatch(content, /createPluginHost|createIsolatedPluginHost|createDocumentPluginHost|\.(?:register|setGrants)\s*\(/);
          assert.match(content, /PluginManagerPanel/);
        } else if (url.pathname.endsWith('/AppShell/usePluginManager.js')) {
          assert.doesNotMatch(content, /createPluginHost|createIsolatedPluginHost|createDocumentPluginHost|\.(?:register|setGrants)\s*\(/);
          assert.match(content, /createPluginManager/);
        } else if (url.pathname.includes('/app/plugins/')) {
          // PL4 manager is reachable; runtime factories still remain explicit opt-ins.
          assert.doesNotMatch(content, /AppShell\/|usePluginHost|@features\/|@ui\//);
        } else assert.doesNotMatch(content, /core\/plugins\/|createPluginHost/);
      }
    }
  }
  await check(app);
});

test('composed host disable and shutdown before activation skip trusted code and deactivation', async (t) => {
  for (const operation of ['disable', 'shutdown']) {
    const host = setup(t);
    let calls = 0;
    host.register(manifest(), { activate() { calls += 1; }, deactivate() { calls += 1; } });
    host.setGrants('example.notes', ['context.chat.read']);
    const enabled = host.enable('example.notes');
    const rejected = assert.rejects(enabled, { code: 'PLUGIN_OPERATION_CANCELLED' });
    const stopped = host[operation]('example.notes');
    await rejected; await stopped;
    assert.equal(calls, 0); assert.equal(host.get('example.notes').state, 'disabled');
  }
});

test('composed host drains resources registered by late activation with the same bound context', async (t) => {
  const host = setup(t);
  const entered = deferred();
  const work = deferred();
  const cleanup = deferred();
  let context;
  let disposed = 0;
  host.register(manifest(), { async activate(value) {
    context = value; entered.resolve(); await work.promise;
    value.onDispose(() => { disposed += 1; return cleanup.promise; });
  }, deactivate(value) { assert.equal(value, context); } });
  host.setGrants('example.notes', ['context.chat.read']);
  const enabled = host.enable('example.notes');
  const rejected = assert.rejects(enabled, { code: 'PLUGIN_OPERATION_CANCELLED' });
  await entered.promise;
  const disabled = host.disable('example.notes');
  assert.equal(context.signal.aborted, true);
  let finished = false;
  void disabled.then(() => { finished = true; });
  work.resolve(); await turn();
  assert.equal(disposed, 1); assert.equal(finished, false);
  await assert.rejects(context.context.getSelectedChat(), { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
  cleanup.resolve(); await rejected; await disabled;
  assert.equal(host.get('example.notes').recoveryRequired, false);
});

test('composed activation deadline keeps recovery quarantine even when trusted code cooperates with abort', async (t) => {
  const host = setup(t, { registryOptions: { activationTimeoutMs: 20, cleanupTimeoutMs: 1000 } });
  let disposed = 0;
  host.register(manifest(), { activate(value) {
    value.onDispose(() => { disposed += 1; });
    return new Promise((resolve) => value.signal.addEventListener('abort', resolve, { once: true }));
  } });
  host.setGrants('example.notes', ['context.chat.read']);
  await assert.rejects(host.enable('example.notes'), { code: 'PLUGIN_ACTIVATION_TIMEOUT' });
  assert.equal(disposed, 1); assert.equal(host.get('example.notes').recoveryRequired, true);
  await assert.rejects(host.enable('example.notes'), { code: 'PLUGIN_RECOVERY_REQUIRED' });
  assert.equal((await host.shutdown()).graceful, false);
});

test('composition cannot replace its authenticated registry through access options and grants remain plugin-local', async (t) => {
  const host = setup(t, { accessOptions: { registry: { getInstance() { throw new Error('foreign registry'); } } } });
  let context;
  host.register(manifest(), { activate(value) { context = value; } });
  host.register(manifest('example.other'), { activate() {} });
  host.setGrants('example.notes', ['context.chat.read']); await host.enable('example.notes');
  assert.equal((await context.context.getSelectedChat()).chat.cardId, 'Fixture.json');
  await assert.rejects(host.enable('example.other'), { code: 'PLUGIN_PERMISSION_DENIED' });
  assert.throws(() => host.setGrants('example.notes', ['storage.write']), { code: 'PLUGIN_GRANTS_INVALID' });
  assert.deepEqual(host.getGrants('example.notes'), ['context.chat.read']);
});
