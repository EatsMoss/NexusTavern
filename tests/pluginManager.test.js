import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginManager } from '../src/app/plugins/manager.js';
import { getBuiltInPluginContributions } from '../src/app/plugins/builtInContributions.js';
import { pluginManagerDiagnostic } from '../src/core/plugins/managerContracts.js';

const manifest = (id = 'fixture.manager') => ({ manifestVersion: 1, id, name: 'Managed', version: '1.0.0',
  api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'], optional: [] } });
const port = { getSelection: () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }),
  readStatus: () => ({ loading: false, isGenerating: false }) };
async function setup(t, adapter = { activate() {} }, options) {
  const host = createPluginHost({ chatContext: port, registryOptions: options });
  const manager = createPluginManager();
  manager.attach(host); await manager.configure({ connected: true, canManage: true, safeMode: false });
  host.register(manifest(), adapter);
  const entry = manager.view.getSnapshot().entries[0];
  t.after(async () => { manager.dispose(); await host.shutdown(); });
  return { host, manager, view: manager.view, entry };
}

test('manager construction is inert and view cannot register packages or issue authority', () => {
  const manager = createPluginManager();
  assert.deepEqual(manager.view.getSnapshot(), { connected: false, canManage: false, safeMode: true, entries: [] });
  for (const key of ['register', 'attach', 'configure', 'setGrants', 'host', 'shutdown']) assert.equal(manager.view[key], undefined);
  assert.equal(Object.isFrozen(manager.view), true);
});

test('permission review is detached, stops first and does not enable; enable/disable use one lifecycle', async (t) => {
  let started = 0; let disposed = 0;
  const { host, view, entry } = await setup(t, { activate(context) { started += 1; context.onDispose(() => { disposed += 1; }); } });
  const grants = ['context.chat.read'];
  const review = view.reviewGrants(entry.id, entry.registrationId, grants); grants.length = 0; await review;
  assert.deepEqual(host.getGrants(entry.id), ['context.chat.read']); assert.equal(started, 0);
  await view.enable(entry.id, entry.registrationId); await view.enable(entry.id, entry.registrationId);
  assert.equal(started, 1);
  const detached = view.getSnapshot(); detached.entries[0].manifest.name = 'Changed'; detached.entries[0].grants.length = 0;
  assert.equal(view.getSnapshot().entries[0].manifest.name, 'Managed');
  await view.reviewGrants(entry.id, entry.registrationId, []);
  assert.equal(disposed, 1); assert.equal(host.get(entry.id).state, 'disabled');
  await assert.rejects(view.enable(entry.id, entry.registrationId), { code: 'PLUGIN_PERMISSION_DENIED' });
});

test('owner gate is rechecked inside queued operations and remote clients cannot mutate grants', async (t) => {
  const { manager, host, view, entry } = await setup(t);
  const pending = view.reviewGrants(entry.id, entry.registrationId, ['context.chat.read']);
  await manager.configure({ connected: true, canManage: false, safeMode: false });
  await assert.rejects(pending); assert.deepEqual(host.getGrants(entry.id), []);
  await assert.rejects(view.enable(entry.id, entry.registrationId), { code: 'PLUGIN_MANAGER_OWNER_ONLY' });
  await assert.rejects(view.revoke(entry.id, entry.registrationId), { code: 'PLUGIN_MANAGER_OWNER_ONLY' });
});

test('safe mode/disconnect stop active instances and reconnect never auto-enables', async (t) => {
  let started = 0;
  const { manager, host, view, entry } = await setup(t, { activate() { started += 1; } });
  await view.reviewGrants(entry.id, entry.registrationId, ['context.chat.read']); await view.enable(entry.id, entry.registrationId);
  await manager.configure({ connected: false, safeMode: true });
  assert.equal(host.get(entry.id).state, 'disabled');
  await assert.rejects(view.enable(entry.id, entry.registrationId), { code: 'PLUGIN_MANAGER_DISCONNECTED' });
  await manager.configure({ connected: true, canManage: true, safeMode: false });
  assert.equal(started, 1); assert.equal(host.get(entry.id).state, 'disabled');
  const refreshed = view.getSnapshot().entries[0];
  await view.enable(entry.id, refreshed.registrationId);
  await manager.configure({ connected: true, canManage: true, safeMode: true });
  await assert.rejects(view.retry(entry.id, refreshed.registrationId), { code: 'PLUGIN_SAFE_MODE' });
});

test('individual disable leaves neighboring plugins active and does not revoke grants', async (t) => {
  const { host, view, entry } = await setup(t);
  host.register(manifest('fixture.neighbor'), { activate() {} });
  const neighbor = view.getSnapshot().entries.find((item) => item.id === 'fixture.neighbor');
  for (const item of [entry, neighbor]) {
    await view.reviewGrants(item.id, item.registrationId, ['context.chat.read']);
    await view.enable(item.id, item.registrationId);
  }
  const instance = host.get(neighbor.id).instanceId;
  await view.disable(entry.id, entry.registrationId);
  assert.equal(host.get(entry.id).state, 'disabled');
  assert.deepEqual(host.getGrants(entry.id), ['context.chat.read']);
  assert.equal(host.get(neighbor.id).state, 'active');
  assert.equal(host.get(neighbor.id).instanceId, instance);
  await view.enable(entry.id, entry.registrationId);
  assert.equal(host.get(entry.id).state, 'active');
  assert.equal(host.get(neighbor.id).instanceId, instance);
});

test('local retry recovers only its failed registration with fixed diagnostics', async (t) => {
  let attempts = 0;
  const { host, view, entry } = await setup(t, { activate() { if (++attempts === 1) throw new Error('private-canary-secret'); } });
  const second = host.register(manifest('fixture.neighbor'), { activate() {} });
  host.setGrants(second.id, ['context.chat.read']); await host.enable(second.id);
  await view.reviewGrants(entry.id, entry.registrationId, ['context.chat.read']);
  await assert.rejects(view.enable(entry.id, entry.registrationId));
  assert.equal(host.get(second.id).state, 'active');
  assert.doesNotMatch(JSON.stringify(view.getSnapshot()), /private-canary-secret|stack/);
  await view.retry(entry.id, entry.registrationId);
  assert.equal(host.get(entry.id).state, 'active'); assert.equal(host.get(second.id).state, 'active');
});

test('stale registration IDs cannot enable a replacement or approve its permissions', async (t) => {
  const { host, view, entry } = await setup(t);
  host.unregister(entry.id); host.register({ ...manifest(), version: '2.0.0' }, { activate() {} });
  await assert.rejects(view.enable(entry.id, entry.registrationId), { code: 'PLUGIN_MANAGER_STALE' });
  await assert.rejects(view.reviewGrants(entry.id, entry.registrationId, ['context.chat.read']), { code: 'PLUGIN_MANAGER_STALE' });
  assert.deepEqual(host.getGrants(entry.id), []);
});

test('bounded cleanup quarantine blocks retry while safe mode still stops independent plugins', async (t) => {
  const { host, manager, view, entry } = await setup(t, { activate(context) { context.onDispose(() => new Promise(() => {})); } },
    { cleanupTimeoutMs: 15 });
  await view.reviewGrants(entry.id, entry.registrationId, ['context.chat.read']); await view.enable(entry.id, entry.registrationId);
  const second = host.register(manifest('fixture.neighbor'), { activate() {} }); host.setGrants(second.id, ['context.chat.read']); await host.enable(second.id);
  await manager.configure({ connected: true, canManage: true, safeMode: true });
  assert.equal(host.get(entry.id).recoveryRequired, true); assert.equal(host.get(second.id).state, 'disabled');
  await manager.configure({ connected: true, canManage: true, safeMode: false });
  await assert.rejects(view.retry(entry.id, entry.registrationId), { code: 'PLUGIN_RECOVERY_REQUIRED' });
});

test('operation lock prevents duplicate commands and host replacement invalidates pending work', async (t) => {
  const { host, manager, view, entry } = await setup(t);
  const first = view.reviewGrants(entry.id, entry.registrationId, ['context.chat.read']);
  await assert.rejects(view.reviewGrants(entry.id, entry.registrationId, []), { code: 'PLUGIN_MANAGER_BUSY' }); await first;
  const pending = view.enable(entry.id, entry.registrationId); manager.attach(null); await assert.rejects(pending);
  assert.notEqual(host.get(entry.id).state, 'active');
});

test('built-in contributions preserve owners, settings commands and honest application versions', async () => {
  let enabled;
  const items = getBuiltInPluginContributions({ regexWorkspace: { masterEnabled: true, activeScripts: [{}, { disabled: true }],
    handleToggleMaster: (value) => { enabled = value; } } });
  assert.deepEqual(items.map(({ id }) => id), ['regex', 'recap', 'auto-title', 'refusal', 'comfyui', 'st-importer']);
  assert.equal(items[0].badge, '1 active'); await items[0].toggle(false); assert.equal(enabled, false);
  assert.ok(items.every((item) => item.builtIn && item.version === '0.8.0'));
  assert.equal(items[5].toggle, null);
});

test('diagnostic projection rejects forged messages and unknown codes', () => {
  assert.equal(pluginManagerDiagnostic({ code: 'PLUGIN_POLICY_CONFLICT', message: 'secret' }).code, 'PLUGIN_POLICY_CONFLICT');
  assert.doesNotMatch(JSON.stringify(pluginManagerDiagnostic({ code: 'UNKNOWN', message: 'secret', stack: 'secret' })), /secret|UNKNOWN/);
});

test('closed host invalidations remain readable until owner detaches and never leak grant authority', async (t) => {
  const { host, view, entry } = await setup(t);
  await view.reviewGrants(entry.id, entry.registrationId, ['context.chat.read']);
  await view.enable(entry.id, entry.registrationId);
  const snapshots = []; const off = view.subscribe(() => snapshots.push(view.getSnapshot()));
  await host.shutdown(); off();
  assert.ok(snapshots.length > 0); assert.deepEqual(view.getSnapshot().entries[0].grants, []);
  await assert.rejects(view.enable(entry.id, entry.registrationId), { code: 'PLUGIN_MANAGER_DISCONNECTED' });
});

test('permission review cannot resume into another host after bounded cleanup', async (t) => {
  let finish;
  const disposal = new Promise((resolve) => { finish = resolve; });
  const { host, manager, view, entry } = await setup(t, { activate(context) { context.onDispose(() => disposal); } });
  await view.reviewGrants(entry.id, entry.registrationId, ['context.chat.read']); await view.enable(entry.id, entry.registrationId);
  const review = view.reviewGrants(entry.id, entry.registrationId, []);
  await new Promise((resolve) => setImmediate(resolve));
  const replacement = createPluginHost({ chatContext: port }); replacement.register(manifest(), { activate() {} });
  manager.attach(replacement); finish(); await assert.rejects(review, { code: 'PLUGIN_MANAGER_STALE' });
  assert.deepEqual(replacement.getGrants(entry.id), []); assert.equal(replacement.get(entry.id).state, 'disabled');
  await host.shutdown(); await replacement.shutdown();
});

test('retained UI registration cannot approve another host with an identical registry sequence', async (t) => {
  const { host, manager, view, entry } = await setup(t);
  const replacement = createPluginHost({ chatContext: port }); replacement.register(manifest(), { activate() {} });
  assert.equal(host.get(entry.id).registrationId, replacement.get(entry.id).registrationId);
  manager.attach(replacement); await manager.configure({ connected: true, canManage: true, safeMode: false });
  await assert.rejects(view.reviewGrants(entry.id, entry.registrationId, ['context.chat.read']), { code: 'PLUGIN_MANAGER_STALE' });
  await assert.rejects(view.enable(entry.id, entry.registrationId), { code: 'PLUGIN_MANAGER_STALE' });
  assert.deepEqual(replacement.getGrants(entry.id), []); await replacement.shutdown();
});
