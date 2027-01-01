import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { createIsolatedPluginHost } from '../src/app/plugins/isolatedHost.js';
import { validatePluginSandboxSource, PLUGIN_SANDBOX_MAX_SOURCE_BYTES } from '../src/app/plugins/sandbox.js';
import { getPluginRelaySource } from '../src/app/plugins/sandboxBootstrap.js';

const manifest = (id = 'example.isolated', required = []) => ({ manifestVersion: 1, id, name: 'Isolated', version: '1.0.0',
  api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required, optional: required.length ? [] : ['context.chat.read'] } });
const source = 'export function activate() {}';
const chatContext = { getSelection: () => ({ revision: 0, cardId: null, chatFile: null }), readStatus: () => null };

function setup(t, options = {}) {
  const calls = [];
  const host = createIsolatedPluginHost({ chatContext, createSandbox: async ({ context, onFault }) => {
    const call = { context, onFault, closed: 0 };
    const close = () => { call.closed += 1; };
    calls.push(call); context.onDispose(close);
    return { close, ready: Promise.resolve() };
  }, ...options });
  t.after(() => host.shutdown());
  return { host, calls };
}

test('isolated host remains inert; source is detached bounded ESM input, never a URL/manifest import', async (t) => {
  for (const invalid of [null, {}, '', ' ', 'x'.repeat(PLUGIN_SANDBOX_MAX_SOURCE_BYTES + 1),
    '🌲'.repeat(PLUGIN_SANDBOX_MAX_SOURCE_BYTES / 4 + 1)]) {
    assert.throws(() => validatePluginSandboxSource(invalid), { code: 'PLUGIN_SANDBOX_SOURCE_INVALID' });
  }
  const { host, calls } = setup(t);
  host.register(manifest(), source);
  assert.equal(calls.length, 0); assert.equal(host.get(manifest().id).state, 'disabled');
  assert.throws(() => host.register(manifest('other.isolated', ['storage.read']), source), { code: 'PLUGIN_RPC_METHOD_INVALID' });
  assert.throws(() => host.register(manifest('other.isolated', ['ui.panel']), source), { code: 'PLUGIN_RPC_METHOD_INVALID' });
  await host.enable(manifest().id); assert.equal(calls.length, 1);
});

test('safe mode stops all local sessions without importing code and leaving mode never auto-enables', async (t) => {
  const { host, calls } = setup(t, { safeMode: true });
  host.register(manifest(), source);
  await assert.rejects(host.enable(manifest().id), { code: 'PLUGIN_SAFE_MODE' }); assert.equal(calls.length, 0);
  await host.setSafeMode(false); assert.equal(host.get(manifest().id).state, 'disabled');
  await host.enable(manifest().id); await host.setSafeMode(true);
  assert.ok(calls[0].closed > 0); assert.equal(host.get(manifest().id).state, 'disabled');
  assert.throws(() => host.setSafeMode('true'), TypeError);
});

test('grant replacement/revoke close session and require explicit enable with fresh instance identity', async (t) => {
  const { host, calls } = setup(t);
  const id = manifest().id;
  host.register(manifest(), source); host.setGrants(id, ['context.chat.read']); await host.enable(id);
  const old = host.get(id).instanceId;
  host.setGrants(id, ['context.chat.read']); await host.disable(id);
  assert.ok(calls[0].closed > 0); assert.equal(calls[0].context.signal.aborted, true);
  await host.enable(id); assert.notEqual(host.get(id).instanceId, old);
  await host.revoke(id); assert.equal(host.get(id).state, 'disabled'); assert.deepEqual(host.getGrants(id), []);
});

test('required grants gate creation and revoke during startup cancels before a session can survive', async (t) => {
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  let started;
  const starting = new Promise((resolve) => { started = resolve; });
  let closed = 0;
  const { host } = setup(t, { createSandbox: async () => { started(); await wait; return { close() { closed += 1; }, ready: Promise.resolve() }; } });
  const id = manifest().id;
  host.register(manifest(id, ['context.chat.read']), source);
  await assert.rejects(host.enable(id), { code: 'PLUGIN_PERMISSION_DENIED' });
  host.setGrants(id, ['context.chat.read']); const enabled = host.enable(id);
  await starting; const stopped = host.revoke(id); release();
  await assert.rejects(enabled); await stopped; assert.equal(closed, 1); assert.equal(host.get(id).state, 'disabled');
});

test('malicious session failure is contained; shutdown is shared and clears independent instances', async (t) => {
  const { host, calls } = setup(t);
  for (const id of ['first.isolated', 'second.isolated']) { host.register(manifest(id), source); await host.enable(id); }
  calls[0].onFault({ code: 'PLUGIN_SANDBOX_FAILED', message: 'private-secret' });
  await host.disable('first.isolated');
  assert.equal(host.get('second.isolated').state, 'active');
  assert.doesNotMatch(JSON.stringify(host.getDiagnostic('first.isolated')), /private-secret|stack/);
  const diagnostic = host.getDiagnostic('first.isolated'); diagnostic.code = 'changed';
  assert.equal(host.getDiagnostic('first.isolated').code, 'PLUGIN_SANDBOX_FAILED');
  const shutdown = host.shutdown(); assert.equal(shutdown, host.shutdown());
  assert.equal((await shutdown).graceful, true); assert.ok(calls.every((call) => call.closed > 0));
});

test('package/version replacement drops grants; different isolated hosts never share local instances or tasks', async (t) => {
  const { host: first, calls: one } = setup(t);
  const { host: second, calls: two } = setup(t);
  const id = manifest().id;
  first.register(manifest(), source); second.register(manifest(), source);
  first.setGrants(id, ['context.chat.read']); await first.enable(id);
  assert.deepEqual(second.getGrants(id), []); assert.equal(two.length, 0);
  await first.disable(id); first.unregister(id);
  first.register({ ...manifest(), version: '2.0.0' }, source); assert.deepEqual(first.getGrants(id), []);
  assert.equal(one.length, 1); assert.equal(second.get(id).state, 'disabled');
});

test('stale sandbox failure callbacks cannot disable or poison a replacement instance', async (t) => {
  const { host, calls } = setup(t);
  const id = manifest().id;
  host.register(manifest(), source); await host.enable(id); await host.disable(id); await host.enable(id);
  calls[0].onFault({ code: 'PLUGIN_SANDBOX_FAILED' });
  assert.equal(host.get(id).state, 'active'); assert.equal(host.getDiagnostic(id), null);
  assert.equal(calls[1].context.signal.aborted, false);
});

test('relay has no plugin markup; worker/client/protocol are embedded from their single implementation', async () => {
  const relay = getPluginRelaySource();
  assert.match(relay, /new Worker\(url\)/); assert.match(relay, /createPluginRpcClient/); assert.match(relay, /parsePluginRpcMessage/);
  assert.doesNotMatch(relay, /unsafe-eval|apiFetchJson|localStorage|setGrants/);
  const runtime = await fs.readFile(new URL('../src/app/plugins/sandbox.js', import.meta.url), 'utf8');
  assert.match(runtime, /setAttribute\('sandbox', 'allow-scripts'\)/);
  assert.doesNotMatch(runtime, /allow-same-origin|allow-popups|allow-forms|allow-top-navigation|unsafe-inline|unsafe-eval/);
});

test('ordinary app/server/dev/starter do not consume isolated runtime, and pure core has no browser execution', async () => {
  const root = new URL('../', import.meta.url);
  async function walk(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
      if (entry.isDirectory()) await walk(url);
      else if (/\.(?:js|jsx)$/.test(entry.name)) {
        const content = await fs.readFile(url, 'utf8');
        if (url.pathname.includes('/src/app/plugins/')) continue;
        assert.doesNotMatch(content, /(?:from\s+|import\s*\()['"][^'"]*(?:isolatedHost|sandboxBootstrap|plugins\/sandbox)\.js/);
      }
    }
  }
  for (const name of ['src/app/', 'server/', 'tools/plugin-dev/', 'tools/plugin-starter/']) await walk(new URL(name, root));
});
