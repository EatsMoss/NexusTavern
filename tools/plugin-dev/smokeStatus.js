import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { parsePluginManifest } from '../../src/core/plugins/manifest.js';
import { createSelectedChatStatusPlugin } from '../plugin-examples/selected-chat-status/index.js';
import { createPluginDevFixture } from './fixture.js';

const turn = () => new Promise((resolve) => setImmediate(resolve));
const selection = (chatFile, patch = {}) => ({ cardId: chatFile === null ? null : 'Fixture.json', chatFile,
  loading: false, isGenerating: false, ...patch });

/** Executes only the explicitly imported trusted reference, never a manifest-selected or external module. */
export async function runSelectedChatStatusSmoke() {
  const steps = [];
  let fixture;
  let stage = 'initialization';
  let updates = 0;
  let latest;
  let failed = false;
  let cleanup = { graceful: false, subscriptions: 0 };
  try {
    const manifest = parsePluginManifest(await fs.readFile(new URL('../plugin-examples/selected-chat-status/manifest.json', import.meta.url), 'utf8'));
    assert.deepEqual(manifest.permissions, { required: ['context.chat.read'], optional: [] });
    fixture = createPluginDevFixture();
    const { host } = fixture;
    host.register(manifest, createSelectedChatStatusPlugin({ onUpdate(value) { updates += 1; latest = value; } }));
    const pass = () => { steps.push({ name: stage, state: 'passed' }); };
    const ready = (chatFile, generating = false) => {
      assert.equal(latest.state, 'ready');
      assert.deepEqual(latest.snapshot.chat, chatFile === null ? null : {
        cardId: 'Fixture.json', chatFile, loading: false, isGenerating: generating,
      });
    };

    stage = 'default-deny';
    await assert.rejects(host.enable(manifest.id), { code: 'PLUGIN_PERMISSION_DENIED' });
    assert.equal(updates, 0); assert.equal(host.get(manifest.id).state, 'disabled');
    assert.deepEqual(fixture.snapshot().resources, { selectionReads: 0, statusReads: 0, subscriptions: 0 }); pass();

    stage = 'initial-read';
    host.setGrants(manifest.id, ['context.chat.read']);
    await host.enable(manifest.id);
    const firstInstance = host.get(manifest.id).instanceId;
    assert.equal(updates, 1); ready('first.jsonl');
    assert.equal(fixture.snapshot().resources.subscriptions, 1); pass();

    stage = 'status-update';
    fixture.commit(selection('first.jsonl', { isGenerating: true })); await turn();
    assert.equal(updates, 2); ready('first.jsonl', true); pass();

    stage = 'chat-switch';
    fixture.commit(selection('second.jsonl')); await turn();
    assert.equal(updates, 3); ready('second.jsonl'); pass();

    stage = 'empty-selection';
    fixture.commit(selection(null)); await turn();
    assert.equal(updates, 4); ready(null); pass();

    stage = 'revoke';
    host.revoke(manifest.id);
    assert.equal(fixture.snapshot().resources.subscriptions, 0);
    fixture.commit(selection('first.jsonl')); await turn();
    assert.equal(updates, 4); assert.equal(host.get(manifest.id).state, 'active'); pass();

    stage = 'regrant-inert';
    host.setGrants(manifest.id, ['context.chat.read']);
    fixture.commit(selection('second.jsonl')); await turn();
    assert.equal(updates, 4); assert.equal(fixture.snapshot().resources.subscriptions, 0); pass();

    stage = 'reactivation';
    await host.disable(manifest.id); await host.enable(manifest.id);
    assert.notEqual(host.get(manifest.id).instanceId, firstInstance);
    assert.equal(updates, 5); ready('second.jsonl');
    fixture.commit(selection('first.jsonl')); await turn();
    assert.equal(updates, 6); ready('first.jsonl'); pass();

    stage = 'disable';
    await host.disable(manifest.id);
    assert.equal(host.get(manifest.id).state, 'disabled'); assert.equal(fixture.snapshot().resources.subscriptions, 0);
    fixture.commit(selection('second.jsonl')); await turn(); assert.equal(updates, 6); pass();

    stage = 'shutdown';
    await host.enable(manifest.id); assert.equal(updates, 7);
    const pending = fixture.shutdown(); assert.equal(host.closed, true);
    assert.equal(fixture.snapshot().resources.subscriptions, 0);
    assert.equal(pending, fixture.shutdown());
    assert.equal((await pending).graceful, true);
    await assert.rejects(host.enable(manifest.id), { code: 'PLUGIN_REGISTRY_CLOSED' });
    assert.throws(() => fixture.commit(selection('first.jsonl')), TypeError);
    await turn(); assert.equal(updates, 7); pass();
  } catch { failed = true; }
  finally {
    if (fixture) {
      try {
        const result = await fixture.shutdown();
        cleanup = { graceful: result.graceful, subscriptions: fixture.snapshot().resources.subscriptions };
        if (!cleanup.graceful || cleanup.subscriptions !== 0) failed = true;
      } catch { failed = true; }
    }
  }
  if (failed) return { ok: false, code: 'PLUGIN_DEV_SMOKE_FAILED',
    error: 'The trusted selected chat reference smoke check failed.', stage, steps, cleanup, execution: 'trusted-reference-only' };
  return { ok: true, code: 'PLUGIN_DEV_SMOKE_PASSED', steps, observations: updates, cleanup, execution: 'trusted-reference-only' };
}
