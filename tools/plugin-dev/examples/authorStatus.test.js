import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPluginDevFixture, getPluginDevCapabilityCatalog, parsePluginManifest } from '../authoring.js';
import { createSelectedChatStatusPlugin } from '../../plugin-examples/selected-chat-status/index.js';

// Author-test data, not a published package, installed registration or a manifest-selected import.
const manifest = parsePluginManifest(JSON.stringify({ manifestVersion: 1, id: 'example.author-status', name: 'Author status',
  version: '1.0.0', api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' },
  permissions: { required: ['context.chat.read'], optional: [] } }));
const turn = () => new Promise((resolve) => setImmediate(resolve));

test('author manifest requests only the implemented dev read capability, without a grant', () => {
  const capability = getPluginDevCapabilityCatalog().find(({ id }) => id === manifest.permissions.required[0]);
  assert.equal(capability.status, 'experimental-implemented');
  assert.deepEqual(capability.operations, ['context.getSelectedChat', 'events.subscribeSelectedChat']);
  assert.equal(Object.hasOwn(manifest, 'grants'), false);
});

test('trusted author test uses explicit consent and existing read/event/lifecycle cleanup', async () => {
  const fixture = createPluginDevFixture();
  let latest;
  let observations = 0;
  /** @type {import('../authoring.js').TrustedPluginAdapter} */
  const adapter = createSelectedChatStatusPlugin({ onUpdate(value) { observations += 1; latest = value; } });
  try {
    fixture.host.register(manifest, adapter);
    await assert.rejects(fixture.host.enable(manifest.id), { code: 'PLUGIN_PERMISSION_DENIED' });
    assert.equal(observations, 0); assert.equal(fixture.snapshot().resources.statusReads, 0);
    fixture.host.setGrants(manifest.id, ['context.chat.read']); // Host-only synthetic consent, never plugin authority.
    await fixture.host.enable(manifest.id);
    assert.equal(observations, 1); assert.equal(latest.snapshot.chat.chatFile, 'first.jsonl');
    fixture.commit({ cardId: 'Fixture.json', chatFile: 'second.jsonl', loading: false, isGenerating: true });
    await turn();
    assert.equal(observations, 2); assert.equal(latest.snapshot.chat.chatFile, 'second.jsonl');
    assert.equal(latest.snapshot.chat.isGenerating, true);
    fixture.host.revoke(manifest.id); assert.equal(fixture.snapshot().resources.subscriptions, 0);
    fixture.commit({ cardId: null, chatFile: null, loading: false, isGenerating: false }); await turn();
    assert.equal(observations, 2); // Revoke does not retract already delivered observations.
    fixture.host.setGrants(manifest.id, ['context.chat.read']);
    await fixture.host.disable(manifest.id); await fixture.host.enable(manifest.id);
    assert.equal(observations, 3); assert.equal(latest.snapshot.chat, null);
    await fixture.host.disable(manifest.id); assert.equal(fixture.snapshot().resources.subscriptions, 0);
  } finally {
    const result = await fixture.shutdown();
    assert.equal(result.graceful, true); assert.equal(fixture.snapshot().resources.subscriptions, 0);
  }
});
