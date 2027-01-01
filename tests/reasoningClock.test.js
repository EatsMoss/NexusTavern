import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createReasoningClock } from '../src/core/messages/reasoningClock.js';

const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('reasoning clock excludes request waiting, ticks between chunks and freezes at the first answer', () => {
  let now = 2000;
  const clock = createReasoningClock(() => now);
  assert.equal(clock.durationMs, null);
  clock.stop();
  now = 5000;
  clock.start();
  assert.equal(clock.durationMs, 0);
  now = 5400;
  assert.equal(clock.durationMs, 400);
  clock.start();
  now = 6500;
  clock.stop();
  assert.equal(clock.durationMs, 1500);
  now = 12000;
  clock.start();
  clock.stop();
  assert.equal(clock.durationMs, 1500);
});

test('a single reasoning chunk includes the wait until the answer or stopped completion', () => {
  let now = 0;
  const clock = createReasoningClock(() => now);
  clock.start();
  now = 2350;
  clock.stop();
  now = 9000;
  assert.equal(clock.durationMs, 2350);
  clock.reset();
  assert.equal(clock.durationMs, null);
  clock.start();
  now = 9400;
  assert.equal(clock.durationMs, 400);
});

test('stream frame carries live reasoning duration to reply, swipe and continue messages', () => {
  const streaming = source('../src/features/chat/useChatStreaming.js');
  const start = streaming.indexOf('function flushStreamFrame(');
  const end = streaming.indexOf('\nasync function recoverPostStreamState', start);
  assert.ok(start >= 0 && end > start);
  const flush = new Function('materializeComfyReply', `${streaming.slice(start, end)}; return flushStreamFrame;`)((messages) => messages);
  for (const mode of ['reply', 'swipe', 'continue']) {
    let messages = [{ id: 'stream', index: 1 }, { id: 'other', index: 0 }];
    flush({ mode, tempStreamId: 'stream', targetMessageIndex: 1,
      baseText: '', baseReasoning: '', streamText: '', streamReasoning: 'Analysis',
      reasoningDurationMs: 1200, streamPhase: 'streaming',
      setMessages: (update) => { messages = update(messages); },
    });
    assert.equal(messages[0].reasoningDurationMs, 1200);
    assert.equal(messages[1].reasoningDurationMs, undefined);
  }
});

test('client and server share clock boundaries and client timer is cleaned up', () => {
  const streaming = source('../src/features/chat/useChatStreaming.js');
  const server = source('../server/services/llmStreamer.js');
  assert.match(streaming, /setInterval\(scheduleUiFlush, 100\)/);
  assert.match(streaming, /clearInterval\(reasoningTimer\)/);
  assert.match(streaming, /evt\.type === 'fallback_reset'[\s\S]*?reasoningClock\.reset\(\)/);
  assert.match(streaming, /if \(evt\.textDelta\) \{\s+finishReasoning\(\)/);
  assert.match(streaming, /finally \{\s+finishReasoning\(\)/);
  assert.match(server, /const emitReasoning[\s\S]*?reasoningClock\.start\(\)/);
  assert.match(server, /const emitText[\s\S]*?reasoningClock\.stop\(\)/);
  assert.doesNotMatch(server, /reasoningStartMs|reasoningEndMs/);
});