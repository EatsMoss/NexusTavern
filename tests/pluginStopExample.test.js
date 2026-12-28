import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPluginHost } from '../src/core/plugins/host.js';
import { validatePluginManifest } from '../src/core/plugins/manifest.js';
import { createSelectedChatStopPlugin } from '../tools/plugin-examples/selected-chat-stop/index.js';
import { checkPluginDirectory, getPluginDevCapabilityCatalog } from '../tools/plugin-dev/check.js';

const directory = new URL('../tools/plugin-examples/selected-chat-stop/', import.meta.url);
const raw = JSON.parse(await fs.readFile(new URL('manifest.json', directory), 'utf8'));
const grants = ['context.chat.read', 'commands.chat.generation.stop'];

async function setup(t) {
  const manifest = validatePluginManifest(raw);
  const state = { revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' };
  let facade = null; let stopped = 0; let updates = 0;
  const host = createPluginHost({ chatContext: { getSelection: () => state,
    readStatus: () => ({ loading: false, isGenerating: true }), stopGeneration() { stopped += 1; return true; } } });
  t.after(() => host.shutdown());
  host.register(manifest, createSelectedChatStopPlugin({ onReady(value) { facade = value; updates += 1; } }));
  return { host, state, manifest, get facade() { return facade; }, get stopped() { return stopped; }, get updates() { return updates; },
    async enable() { host.setGrants(manifest.id, grants); await host.enable(manifest.id); } };
}

test('trusted command reference validates manifest and cannot activate without both grants', async (t) => {
  const fixture = await setup(t);
  for (const granted of [[], ['context.chat.read'], ['commands.chat.generation.stop']]) {
    fixture.host.setGrants(raw.id, granted);
    await assert.rejects(fixture.host.enable(raw.id), { code: 'PLUGIN_PERMISSION_DENIED' });
  }
  assert.equal(fixture.facade, null); assert.equal(fixture.stopped, 0);
  await fixture.enable(); const snapshot = await fixture.facade.read();
  assert.equal((await fixture.facade.stop(snapshot)).stopRequested, true); assert.equal(fixture.stopped, 1);
  assert.ok(Object.isFrozen(fixture.facade)); assert.deepEqual(Object.keys(fixture.facade), ['read', 'stop']);
});

test('reference forwards captured selection rather than silently switching its command target', async (t) => {
  const fixture = await setup(t); await fixture.enable();
  const snapshot = await fixture.facade.read(); fixture.state.chatFile = 'second.jsonl'; fixture.state.revision += 1;
  await assert.rejects(fixture.facade.stop(snapshot), { code: 'PLUGIN_CONTEXT_STALE' });
  assert.equal(fixture.stopped, 0);
  const result = await fixture.facade.stop(await fixture.facade.read()); assert.equal(result.target.chatFile, 'second.jsonl');
});

test('disable/re-enable releases reference facade and retained old operations cannot accumulate authority', async (t) => {
  const fixture = await setup(t); await fixture.enable();
  const old = fixture.facade; const snapshot = await old.read();
  await fixture.host.disable(raw.id); assert.equal(fixture.facade, null);
  await assert.rejects(old.stop(snapshot), { code: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
  await fixture.enable(); assert.notEqual(fixture.facade, old);
  fixture.host.revoke(raw.id); await assert.rejects(fixture.facade.stop(snapshot), { code: 'PLUGIN_PERMISSION_DENIED' });
  assert.equal(fixture.stopped, 0);
  assert.equal((await fixture.host.shutdown()).graceful, true); assert.equal(fixture.facade, null); assert.equal(fixture.updates, 4);
});

test('reference observer failure uses real activation cleanup and supports explicit recovery', async (t) => {
  const fixture = await setup(t); let fail = true; let cleaned = 0;
  fixture.host.register({ ...raw, id: 'fixture.failed-stop' }, createSelectedChatStopPlugin({ onReady(value) {
    if (value && fail) throw new Error('private-observer-key'); if (!value) cleaned += 1;
  } }));
  fixture.host.setGrants('fixture.failed-stop', grants);
  await assert.rejects(fixture.host.enable('fixture.failed-stop'), (error) => error.code === 'PLUGIN_ACTIVATION_FAILED'
    && !JSON.stringify(error).includes('private-observer-key'));
  assert.equal(cleaned, 1); fail = false;
  assert.equal((await fixture.host.enable('fixture.failed-stop')).state, 'active');
  await fixture.host.disable('fixture.failed-stop'); assert.equal(cleaned, 2);
});

test('read-only dev checker deliberately rejects command reference without executing it', async () => {
  const result = await checkPluginDirectory(fileURLToPath(directory));
  assert.equal(result.code, 'PLUGIN_DEV_REQUIRED_UNAVAILABLE'); assert.equal(result.execution, 'not-performed');
  assert.deepEqual(result.capabilities, ['commands.chat.generation.stop']);
  const capability = getPluginDevCapabilityCatalog().find(({ id }) => id === 'commands.chat.generation.stop');
  assert.deepEqual(capability.operations, []); assert.equal(capability.status, 'unavailable');
});

test('command reference is standalone and absent from all ordinary application/server consumers', async () => {
  const source = await fs.readFile(new URL('index.js', directory), 'utf8');
  assert.doesNotMatch(source, /\bimport\s|\b(?:fetch|window|document|process|eval|localStorage)\s*[.(]|setGrants|createPluginHost/);
  assert.throws(() => createSelectedChatStopPlugin(), TypeError);
  for (const folder of ['src', 'server']) {
    async function inspect(url) {
      for (const entry of await fs.readdir(url, { withFileTypes: true })) {
        const child = new URL(entry.name + (entry.isDirectory() ? '/' : ''), url);
        if (entry.isDirectory()) await inspect(child);
        else if (/\.(?:js|jsx)$/.test(entry.name)) {
          assert.doesNotMatch(await fs.readFile(child, 'utf8'), /plugin-examples|selected-chat-stop|createSelectedChatStopPlugin/);
        }
      }
    }
    await inspect(new URL(`../${folder}/`, import.meta.url));
  }
});
