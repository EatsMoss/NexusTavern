import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { prepareScenario, runScenarioPass, summarize } from '../tools/chat-swipe-benchmark/scenario.js';
import { invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';
import { createSerializationMessages, measureSerialization } from '../tools/chat-swipe-benchmark/serializationScenario.js';
import { createChatSwipeContinuationStore } from '../server/services/chatSwipeContinuationStore.js';

it('summarizes measured durations without hardware-specific performance assertions', () => {
  assert.deepEqual(summarize([]), { count: 0, medianMs: 0, p95Ms: 0, maxMs: 0 });
  assert.deepEqual(summarize([4, 1, 3, 2]), { count: 4, medianMs: 2, p95Ms: 4, maxMs: 4 });
});

it('measures CPU phases with the production continuation envelope and content hash', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-serialization-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const messages = createSerializationMessages(3, 64);
  const original = structuredClone(messages);
  const result = await measureSerialization({ messages, rounds: 3 });
  const reference = await createChatSwipeContinuationStore({ directory }).save(messages);
  assert.equal(result.reference, reference);
  assert.equal(result.bytes, (await fs.stat(path.join(directory, `${reference}.json`))).size);
  for (const phase of Object.values(result.phases)) {
    assert.equal(phase.count, 3);
    assert.ok(phase.medianMs >= 0 && phase.maxMs >= phase.medianMs);
  }
  assert.deepEqual(messages, original);
  assert.equal((await measureSerialization({ messages: [], rounds: 1 })).messages, 0);
  await assert.rejects(measureSerialization({ messages, rounds: 0 }), /Invalid/);
});

it('benchmarks nested independent continuations and verifies disk restoration after cache restart', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-swipe-benchmark-test-'));
  const filePath = path.join(root, 'chat.jsonl');
  const directory = path.join(root, 'tails');
  t.after(async () => {
    invalidateChatFileCache(filePath);
    await fs.rm(root, { recursive: true, force: true });
  });
  const fixture = await prepareScenario({ directory, anchors: 3, variants: 3, tailMessages: 2, textLength: 64 });
  const original = structuredClone(fixture.messages);
  for (const restart of [false, false, true]) {
    const result = await runScenarioPass(fixture, { filePath, directory, restart });
    assert.equal(result.operations, 9);
    assert.equal(result.continuationSaveCalls, 9);
    assert.equal(result.actualContinuationWrites, 0);
    assert.equal(result.reusedContinuations, 9);
    assert.equal(result.phases.switch.count, 9);
    assert.equal(result.phases.load.count, 9);
    assert.equal(result.phases.save.count, 9);
    assert.ok(result.largestChatBytes > 0);
    if (restart) assert.deepEqual(result.initialCache, { entries: 0, bytes: 0 });
    assert.deepEqual(fixture.messages, original, 'Measured mutations must not alter the reference fixture');
  }
});