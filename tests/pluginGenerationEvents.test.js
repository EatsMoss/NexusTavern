import test from 'node:test';
import assert from 'node:assert/strict';
import { observePluginChatGeneration } from '../server/services/pluginGenerationEvents.js';

const options = { characterAvatar: 'character', chatFileName: 'chat.jsonl' };
function fixture() {
  const published = []; let messages = [{ mes: 'before' }];
  return { published, update() { messages = [{ mes: 'saved' }]; }, adapters: {
    resolve: () => ({ filePath: 'chat.jsonl' }), read: () => ({ messages }),
    events: { publish(key, type, revision, source) { published.push({ key, type, revision, source }); } },
  } };
}
test('generation lifecycle completion follows canonical persistence and emits no text', async () => {
  const f = fixture();
  const result = await observePluginChatGeneration(options, async () => { f.update(); return { text: 'private' }; }, f.adapters);
  assert.equal(result.text, 'private');
  assert.deepEqual(f.published.map((event) => event.type), ['generation.started', 'generation.completed']);
  assert.notEqual(f.published[0].revision, f.published[1].revision);
  assert.doesNotMatch(JSON.stringify(f.published), /private|before|saved/);
});
test('cancel, failure and stopped-before-start each publish exactly one terminal event', async () => {
  for (const [run, type] of [
    [async () => { throw new DOMException('Cancelled', 'AbortError'); }, 'generation.cancelled'],
    [async () => { throw new Error('Provider failure'); }, 'generation.failed'],
    [async () => ({ stopped: true }), 'generation.cancelled'],
  ]) {
    const f = fixture(); await observePluginChatGeneration(options, run, f.adapters).catch(() => {});
    assert.deepEqual(f.published.map((event) => event.type), ['generation.started', type]);
  }
});
test('nonpersistent requests and unavailable observers never fail or retry provider work', async () => {
  let calls = 0; const f = fixture();
  await observePluginChatGeneration({ ...options, persist: false }, async () => { calls += 1; }, f.adapters);
  assert.equal(f.published.length, 0);
  await observePluginChatGeneration(options, async () => { calls += 1; }, { ...f.adapters, read() { throw new Error(); } });
  assert.equal(calls, 2); assert.equal(f.published.length, 0);
});