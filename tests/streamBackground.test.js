import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isStreamTabHidden, subscribeStreamVisibility } from '../src/core/chats/streamVisibility.js';

test('stream visibility subscription flushes and cleans up without browser globals', () => {
  assert.equal(isStreamTabHidden(), false);
  subscribeStreamVisibility(() => {})();
  const previous = globalThis.document;
  const document = new EventTarget();
  document.visibilityState = 'hidden';
  globalThis.document = document;
  try {
    let flushed = 0;
    const unsubscribe = subscribeStreamVisibility(() => flushed++);
    assert.equal(isStreamTabHidden(), true);
    document.dispatchEvent(new Event('visibilitychange'));
    assert.equal(flushed, 1);
    unsubscribe();
    document.dispatchEvent(new Event('visibilitychange'));
    assert.equal(flushed, 1);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('hidden stream drains the actual pacer synchronously despite a pending animation frame', () => {
  const source = readFileSync(new URL('../src/features/chat/useChatStreaming.js', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('const scheduleUiFlush = () => {'), source.indexOf('const unsubscribeVisibility'));
  let frame;
  let drained = 0;
  let cancelled = 0;
  const run = new Function('isStreamTabHidden', 'flushStreamFrame', 'cancelAnimationFrame', 'resolveDrainRef', `
    const mode = 'reply', genRafRef = { current: 42 }, abortCtrl = { signal: { aborted: false } };
    const streamCardId = 'card', targetFile = 'chat';
    const latestContextRef = { current: { selectedCardId: streamCardId, activeChatFile: targetFile } };
    let displayedText = '', displayedReasoning = '', lastFrameAtMs = 0, textBudgetCarry = 0;
    const streamText = 'Complete background response', streamReasoning = 'Complete reasoning';
    const reasoningClock = { durationMs: 1500 };
    const receivedDone = true, getCustomizationRuntimeSnapshot = () => ({ chatAndAi: { smoothStreaming: true } });
    const clearStallTimer = () => {}, tempStreamId = 'temp', targetMessageIndex = null;
    const baseText = '', baseReasoning = '', streamPhase = 'streaming', streamStalled = false, streamStatus = null;
    const streamApiName = '', streamModelName = '', streamFallbackInfo = null, streamWorldInfoInfo = null;
    const activeCharacterName = '', setMessages = () => {};
    const requestAnimationFrame = () => { throw new Error('Hidden stream must not wait for a frame'); };
    ${body}
    scheduleUiFlush();
  `);
  run(() => true, (value) => { frame = value; }, () => cancelled++, () => drained++);
  assert.equal(frame.streamText, 'Complete background response');
  assert.equal(frame.streamReasoning, 'Complete reasoning');
  assert.equal(frame.reasoningDurationMs, 1500);
  assert.equal(cancelled, 1);
  assert.equal(drained, 1);
});