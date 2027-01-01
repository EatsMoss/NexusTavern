import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createChatSwipeContinuationStore } from '../../server/services/chatSwipeContinuationStore.js';
import { selectUserSwipeContinuation } from '../../server/services/chatSwipeContinuations.js';
import {
  writeParsedJsonlChat,
  readParsedJsonlChat,
  invalidateChatFileCache,
} from '../../server/services/chatJsonlCodec.js';
import { estimateHistorySliceTokenBreakdown } from '../../src/core/presets/tokenEstimator.js';

const HEADER = { user_name: 'User', character_name: 'Character', chat_metadata: {} };

export function summarize(samples) {
  if (!samples.length) return { count: 0, medianMs: 0, p95Ms: 0, maxMs: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const rounded = (value) => Number(value.toFixed(3));
  return {
    count: sorted.length,
    medianMs: rounded(sorted[Math.ceil(sorted.length * 0.5) - 1]),
    p95Ms: rounded(sorted[Math.ceil(sorted.length * 0.95) - 1]),
    maxMs: rounded(sorted.at(-1)),
  };
}

/** Build twenty swipe anchors with independent, nested-reference tails. */
export async function prepareScenario({ directory, anchors = 20, variants = 20, tailMessages = 4, textLength = 512 }) {
  const store = createChatSwipeContinuationStore({ directory });
  const messages = Array.from({ length: anchors }, (_, anchor) => ({
    name: anchor % 2 ? 'Character' : 'User',
    is_user: anchor % 2 === 0,
    mes: `Anchor ${anchor}, variant 0`,
    swipes: Array.from({ length: variants }, (_, variant) => `Anchor ${anchor}, variant ${variant}`),
    swipe_id: 0,
    swipe_info: [],
  }));
  // Build backwards: downstream references exist before their parent snapshots.
  for (let anchor = anchors - 1; anchor >= 0; anchor -= 1) {
    for (let variant = 0; variant < variants; variant += 1) {
      const replies = Array.from({ length: tailMessages }, (_, index) => ({
        name: 'Character', is_user: false,
        mes: `Tail ${anchor}/${variant}/${index}: ${'Narrative {{char}} greets {{user}}. '.repeat(Math.ceil(textLength / 34)).slice(0, textLength)}`,
        extra: { benchmark: { anchor, variant, index }, reasoning: `Reasoning ${anchor}/${variant}/${index}` },
      }));
      const reference = await store.save([...messages.slice(anchor + 1), ...replies]);
      messages[anchor].swipe_info[variant] = { extra: { nexustavern: { continuation: reference } } };
    }
  }
  return { messages, store, anchors, variants, tailMessages };
}

/** Time the existing production operations without patching their implementations. */
export async function runScenarioPass(fixture, { filePath, directory, restart = false }) {
  const store = restart ? createChatSwipeContinuationStore({ directory }) : fixture.store;
  const samples = Object.fromEntries(['switch', 'load', 'save', 'jsonlWrite', 'prefixTokens', 'loadedTokens']
    .map((name) => [name, []]));
  let writes = 0;
  let largestChatBytes = 0;
  const timedStore = {
    async load(reference) {
      const start = performance.now();
      const result = await store.load(reference);
      samples.load.push(performance.now() - start);
      return result;
    },
    async save(messages) {
      const start = performance.now();
      const result = await store.save(messages);
      samples.save.push(performance.now() - start);
      writes += messages.length > 0 ? 1 : 0;
      return result;
    },
  };
  // Public cache stats do not expose keys: report bounds, not inferred hit rates.
  const initialCache = store.getCacheStats();
  const initialSaveStats = store.getSaveStats();
  for (let anchor = 0; anchor < fixture.anchors; anchor += 1) {
    const prefix = structuredClone(fixture.messages.slice(0, anchor + 1));
    const target = prefix.at(-1);
    const tail = await store.load(target.swipe_info[0].extra.nexustavern.continuation);
    const active = [{ name: 'Character', is_user: false, mes: 'Shared greeting' }, ...prefix, ...tail];
    const index = anchor + 1;
    // Reset the controlled starting branch between anchors; fixture preparation is untimed.
    await writeParsedJsonlChat(filePath, HEADER, active);
    for (let step = 1; step <= fixture.variants; step += 1) {
      const variant = step % fixture.variants;
      const start = performance.now();
      assert.equal(await selectUserSwipeContinuation(active, index, variant, timedStore), true);
      target.swipe_id = variant;
      target.mes = target.swipes[variant];
      const writeStart = performance.now();
      const written = await writeParsedJsonlChat(filePath, HEADER, active);
      samples.jsonlWrite.push(performance.now() - writeStart);
      largestChatBytes = Math.max(largestChatBytes, written.size);
      const tokenStart = performance.now();
      estimateHistorySliceTokenBreakdown(active.slice(0, index), { charName: 'Character', userName: 'User' }, { tailCountAfterSlice: active.length - index });
      samples.prefixTokens.push(performance.now() - tokenStart);
      samples.switch.push(performance.now() - start);
      // Separate pure estimator baseline for a fully loaded client history, not browser timing.
      const loadedStart = performance.now();
      estimateHistorySliceTokenBreakdown(active, { charName: 'Character', userName: 'User' });
      samples.loadedTokens.push(performance.now() - loadedStart);
      const restoredReplies = active.slice(-fixture.tailMessages);
      assert.equal(active.length, fixture.anchors + 1 + fixture.tailMessages);
      for (const [replyIndex, reply] of restoredReplies.entries()) {
        assert.deepEqual(reply.extra.benchmark, { anchor, variant, index: replyIndex });
        assert.equal(reply.extra.reasoning, `Reasoning ${anchor}/${variant}/${replyIndex}`);
      }
      assert.equal(active[0].mes, 'Shared greeting');
      const stats = store.getCacheStats();
      assert.ok(stats.entries <= 24 && stats.bytes <= 8 * 1024 * 1024);
    }
    // Invalidate the parsed cache to verify the saved chat, not its in-memory alias.
    invalidateChatFileCache(filePath);
    const restored = readParsedJsonlChat(filePath);
    assert.deepEqual(restored.messages, active);
  }
  return {
    operations: fixture.anchors * fixture.variants,
    continuationSaveCalls: writes,
    actualContinuationWrites: store.getSaveStats().writes - initialSaveStats.writes,
    reusedContinuations: store.getSaveStats().reused - initialSaveStats.reused,
    largestChatBytes,
    initialCache,
    finalCache: store.getCacheStats(),
    phases: Object.fromEntries(Object.entries(samples).map(([name, values]) => [name, summarize(values)])),
  };
}