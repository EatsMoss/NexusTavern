import test from 'node:test';
import assert from 'node:assert/strict';
import { createRpmRetryController, isUpstreamRateLimit, annotateUpstreamRateLimit } from '../server/services/rpmRetryController.js';

const limited = () => Object.assign(new Error('Rate limit exceeded'), { httpStatus: 429 });
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const clock = (t) => t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 100_000 });

test('RPM excludes active requests and permanent quota failures', () => {
  assert.equal(isUpstreamRateLimit(limited()), true);
  for (const message of ['Insufficient credits', 'Quota exceeded', 'Daily quota exceeded', 'You already have a request in progress']) {
    assert.equal(isUpstreamRateLimit(Object.assign(new Error(message), { httpStatus: 429 })), false);
  }
  assert.equal(isUpstreamRateLimit({ bodyJson: { error: { type: 'insufficient_quota' } }, httpStatus: 429 }), false);
  assert.equal(isUpstreamRateLimit({ bodyJson: { error: { type: 'rate_limit_error' } } }), true);
  assert.equal(annotateUpstreamRateLimit(limited(), '12').retryAfterSeconds, 12);
});

test('first streamed token anchors the remaining minute across reply and swipe', async (t) => {
  clock(t);
  const controller = createRpmRetryController();
  await controller.run({ scope: 'model', execute: async (progress) => {
    progress('reasoning', true);
    t.mock.timers.tick(10_000);
    progress('text', true);
    return 'reply';
  } });
  t.mock.timers.tick(20_000);
  const events = [];
  let attempts = 0;
  const pending = controller.run({ scope: 'model', onEvent: (event) => events.push(event),
    execute: async () => { if (++attempts === 1) throw limited(); return 'swipe'; } });
  await flush();
  assert.equal(events[0].remainingSeconds, 30);
  t.mock.timers.tick(29_999);
  assert.equal(attempts, 1);
  t.mock.timers.tick(1);
  assert.equal(await pending, 'swipe');
  assert.equal(attempts, 2);
});

test('a second 429 ends the cycle after exactly one retry', async (t) => {
  clock(t);
  const controller = createRpmRetryController();
  controller.recordFirstToken('model');
  let attempts = 0;
  const pending = controller.run({ scope: 'model', execute: async () => { attempts++; throw limited(); } });
  const rejected = assert.rejects(pending, { httpStatus: 429 });
  await flush();
  t.mock.timers.tick(60_000);
  await rejected;
  assert.equal(attempts, 2);
});

test('no timing evidence, expired windows and other models never invent a countdown', async (t) => {
  clock(t);
  const controller = createRpmRetryController();
  controller.recordFirstToken('old');
  t.mock.timers.tick(60_000);
  for (const scope of ['old', 'unknown']) {
    const events = [];
    await assert.rejects(controller.run({ scope, onEvent: (event) => events.push(event), execute: async () => { throw limited(); } }));
    assert.deepEqual(events, []);
  }
});

test('non-streaming output does not establish a false first-token timestamp', async (t) => {
  clock(t);
  const controller = createRpmRetryController();
  await controller.run({ scope: 'model', execute: async (progress) => { progress('text', false); } });
  await assert.rejects(controller.run({ scope: 'model', execute: async () => { throw limited(); } }));
  controller.recordFirstToken('model');
  await assert.rejects(controller.run({ scope: 'model', allowWindow: false, execute: async () => { throw limited(); } }));
});

test('explicit provider timing works without SSE and extends a known window', async (t) => {
  clock(t);
  const controller = createRpmRetryController();
  const events = [];
  let attempts = 0;
  const pending = controller.run({ scope: 'model', onEvent: (event) => events.push(event), execute: async () => {
    if (++attempts === 1) throw annotateUpstreamRateLimit(limited(), '70');
    return 'answer';
  } });
  await flush();
  assert.equal(events[0].remainingSeconds, 70);
  t.mock.timers.tick(70_000);
  assert.equal(await pending, 'answer');
});

test('Stop during countdown clears timers and never sends the retry', async (t) => {
  clock(t);
  const controller = createRpmRetryController();
  controller.recordFirstToken('model');
  const abort = new AbortController();
  const events = [];
  let attempts = 0;
  const pending = controller.run({ scope: 'model', signal: abort.signal, onEvent: (event) => events.push(event),
    execute: async () => { attempts++; throw limited(); } });
  await flush();
  abort.abort();
  assert.deepEqual(await pending, { stoppedBeforeRetry: true });
  const count = events.length;
  t.mock.timers.tick(120_000);
  assert.equal(attempts, 1);
  assert.equal(events.length, count);
});

test('partial text, hidden reasoning and tools prevent unsafe regeneration', async (t) => {
  clock(t);
  for (const kind of ['text', 'reasoning', 'tool']) {
    const controller = createRpmRetryController();
    controller.recordFirstToken('model');
    let attempts = 0;
    await assert.rejects(controller.run({ scope: 'model', execute: async (progress) => {
      attempts++;
      progress(kind, true);
      throw limited();
    } }));
    assert.equal(attempts, 1);
  }
});