import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { createSelectedChatStatusPlugin } from '../index.js';

// Explicit trusted dev-module import, never a plugin entry chosen by a manifest or an automatic filesystem search.
let dev;
try {
  const url = new URL(process.env.NEXUSTAVERN_PLUGIN_DEV_URL);
  if (url.protocol !== 'file:' || url.hostname || url.search || url.hash || !url.pathname.endsWith('/authoring.js')) throw new Error();
  dev = await import(url.href);
  if (typeof dev.createPluginDevFixture !== 'function' || typeof dev.parsePluginManifest !== 'function') throw new Error();
} catch {
  throw new Error('Set NEXUSTAVERN_PLUGIN_DEV_URL to the trusted local checkout authoring.js file URL.');
}
const manifest = dev.parsePluginManifest(await fs.readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
const turn = () => new Promise((resolve) => setImmediate(resolve));

function setup(t, onUpdate) {
  const fixture = dev.createPluginDevFixture(); const updates = [];
  t.after(async () => { assert.equal((await fixture.shutdown()).graceful, true);
    assert.equal(fixture.snapshot().resources.subscriptions, 0); });
  const adapter = createSelectedChatStatusPlugin({ onUpdate: onUpdate || ((value) => { updates.push(value); }) });
  fixture.host.register(manifest, adapter);
  return { fixture, updates, grant: () => fixture.host.setGrants(manifest.id, ['context.chat.read']) };
}

test('real host denies activation by default without any selected chat read or subscription', async (t) => {
  const { fixture, updates } = setup(t);
  await assert.rejects(fixture.host.enable(manifest.id), { code: 'PLUGIN_PERMISSION_DENIED' });
  assert.deepEqual(updates, []); assert.deepEqual(fixture.snapshot().resources,
    { selectionReads: 0, statusReads: 0, subscriptions: 0 });
});

test('explicit synthetic consent gives detached initial status and a status-only invalidation', async (t) => {
  const { fixture, updates, grant } = setup(t); grant(); await fixture.host.enable(manifest.id);
  assert.equal(updates.length, 1); const initial = updates[0].snapshot;
  assert.deepEqual(Object.keys(initial.chat), ['cardId', 'chatFile', 'loading', 'isGenerating']);
  fixture.commit({ cardId: 'Fixture.json', chatFile: 'first.jsonl', loading: true, isGenerating: true }); await turn();
  assert.equal(updates.length, 2); assert.equal(updates[1].snapshot.selectionRevision, initial.selectionRevision);
  assert.equal(updates[1].snapshot.chat.isGenerating, true); assert.equal(initial.chat.isGenerating, false);
});

test('chat switch and clear use the existing host selection epoch without messages', async (t) => {
  const { fixture, updates, grant } = setup(t); grant(); await fixture.host.enable(manifest.id);
  const revision = updates[0].snapshot.selectionRevision;
  fixture.commit({ cardId: 'Fixture.json', chatFile: 'second.jsonl', loading: false, isGenerating: false }); await turn();
  assert.equal(updates.at(-1).snapshot.chat.chatFile, 'second.jsonl');
  assert.ok(updates.at(-1).snapshot.selectionRevision > revision);
  fixture.commit({ cardId: null, chatFile: null, loading: false, isGenerating: false }); await turn();
  assert.equal(updates.at(-1).snapshot.chat, null);
});

test('regrant is inert until explicit disable and reactivation; subscriptions do not accumulate', async (t) => {
  const { fixture, updates, grant } = setup(t); grant(); await fixture.host.enable(manifest.id);
  fixture.host.revoke(manifest.id); assert.equal(fixture.snapshot().resources.subscriptions, 0);
  grant(); fixture.commit({ cardId: 'Fixture.json', chatFile: 'second.jsonl', loading: false, isGenerating: false }); await turn();
  assert.equal(updates.length, 1);
  await fixture.host.disable(manifest.id); await fixture.host.enable(manifest.id);
  assert.equal(updates.length, 2); assert.equal(updates.at(-1).snapshot.chat.chatFile, 'second.jsonl');
  assert.equal(fixture.snapshot().resources.subscriptions, 1);
  await fixture.host.disable(manifest.id); assert.equal(fixture.snapshot().resources.subscriptions, 0);
});

test('real lifecycle drains a running observer before graceful shutdown', async (t) => {
  let release; let enter; let observations = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  const entered = new Promise((resolve) => { enter = resolve; });
  t.after(() => { release(); }); // Also release deliberately blocked trusted work if an assertion fails.
  const { fixture, grant } = setup(t, async () => { observations += 1;
    if (observations === 2) { enter(); await gate; } });
  grant(); await fixture.host.enable(manifest.id);
  fixture.commit({ cardId: 'Fixture.json', chatFile: 'second.jsonl', loading: false, isGenerating: false }); await entered;
  let drained = false; const stopped = fixture.shutdown().then((result) => { drained = true; return result; });
  assert.equal(fixture.snapshot().resources.subscriptions, 0); await turn(); assert.equal(drained, false);
  release(); assert.equal((await stopped).graceful, true); assert.equal(observations, 2);
});

test('observer failure is local and safe, then another explicit activation can succeed', async (t) => {
  let fail = true;
  const { fixture, grant } = setup(t, () => { if (fail) throw new Error('starter-private-observer-canary'); }); grant();
  await assert.rejects(fixture.host.enable(manifest.id), (error) => {
    assert.equal(error.code, 'PLUGIN_ACTIVATION_FAILED');
    assert.doesNotMatch(JSON.stringify(error), /starter-private-observer-canary/); return true;
  });
  assert.equal(fixture.snapshot().resources.subscriptions, 0);
  fail = false; await fixture.host.enable(manifest.id); assert.equal(fixture.snapshot().resources.subscriptions, 1);
});
