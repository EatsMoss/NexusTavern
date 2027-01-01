import test from 'node:test';
import assert from 'node:assert/strict';
import { runWithStreamingRetries } from '../server/services/streamingWaitController.js';
import { readUpstreamSseBody } from '../server/services/llmProviderAdapters.js';

const settings = { streamingInitialWaitSeconds: 2, streamingRetryCountdownSeconds: 2,
  streamingMaxRetries: 2, streamingInactivityTimeoutSeconds: 3 };
const flush = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };
const fakeClock = (t) => t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1000 });
const untilAbort = (signal) => new Promise((resolve) => {
  if (signal.aborted) resolve({ stoppedByUser: true });
  else signal.addEventListener('abort', () => resolve({ stoppedByUser: true }), { once: true });
});

test('countdown reports seconds, cancels and settles upstream before retry, then exhausts the configured budget', async (t) => {
  fakeClock(t);
  const events = [];
  const signals = [];
  let release;
  const pending = runWithStreamingRetries({ settings, onEvent: (event) => events.push(event),
    run: ({ signal }) => {
      signals.push(signal);
      if (signals.length === 1) return new Promise((resolve) => { release = resolve; });
      return untilAbort(signal);
    } });
  const rejected = assert.rejects(pending, (error) => error.code === 'STREAM_INITIAL_TIMEOUT'
    && error.streamingTimeout.retriesUsed === 2);
  t.mock.timers.tick(2000);
  assert.equal(events.at(-1).remainingSeconds, 2);
  t.mock.timers.tick(1000);
  assert.equal(events.at(-1).remainingSeconds, 1);
  t.mock.timers.tick(1000);
  assert.equal(signals[0].aborted, true);
  assert.equal(signals.length, 1, 'An aborted but unsettled upstream cannot overlap a new request');
  release({});
  await flush();
  assert.equal(signals.length, 1, 'Proxy release backoff begins only after local cleanup settles');
  t.mock.timers.tick(5000);
  await flush();
  assert.equal(signals.length, 2);
  t.mock.timers.tick(2000);
  t.mock.timers.tick(2000);
  await flush();
  assert.equal(signals.length, 2);
  t.mock.timers.tick(5000);
  await flush();
  assert.equal(signals.length, 3);
  t.mock.timers.tick(2000);
  await rejected;
  assert.equal(events.filter((event) => event.phase === 'retrying').length, 2);
});

test('zero retries still enforces the initial timeout and never starts a countdown', async (t) => {
  fakeClock(t);
  const events = [];
  const pending = runWithStreamingRetries({ settings: { ...settings, streamingMaxRetries: 0 },
    onEvent: (event) => events.push(event), run: ({ signal }) => untilAbort(signal) });
  const rejected = assert.rejects(pending, { code: 'STREAM_INITIAL_TIMEOUT' });
  t.mock.timers.tick(2000);
  await rejected;
  assert.deepEqual(events.map((event) => event.phase), ['waiting']);
});

test('a locally settled cancellation still waits for proxy release before opening a replacement', async (t) => {
  fakeClock(t);
  let attempts = 0;
  const events = [];
  const pending = runWithStreamingRetries({ settings, onEvent: (event) => events.push(event),
    run: ({ signal }) => ++attempts === 1 ? untilAbort(signal) : Promise.resolve({ text: 'Answer' }) });
  t.mock.timers.tick(2000);
  t.mock.timers.tick(2000);
  await flush();
  assert.equal(attempts, 1, 'Local abort settlement is not a remote cancellation acknowledgement');
  assert.equal(events.at(-1).phase, 'retry_wait');
  assert.equal(events.at(-1).remainingSeconds, 5);
  t.mock.timers.tick(4999);
  assert.equal(attempts, 1);
  t.mock.timers.tick(1);
  assert.deepEqual(await pending, { text: 'Answer' });
  assert.equal(attempts, 2);
});

test('a proxy still processing the cancelled request gets the same 5s pause on the next retry', async (t) => {
  fakeClock(t);
  let attempts = 0;
  const events = [];
  const busy = new Error('You already have a request in progress.');
  const pending = runWithStreamingRetries({ settings, onEvent: (event) => events.push(event), run: ({ signal }) => {
    attempts += 1;
    if (attempts === 1) return untilAbort(signal);
    if (attempts === 2) throw busy;
    return { text: 'Recovered' };
  } });
  t.mock.timers.tick(2000);
  t.mock.timers.tick(2000);
  await flush();
  t.mock.timers.tick(5000);
  await flush();
  assert.equal(attempts, 2);
  assert.equal(events.at(-1).phase, 'retry_wait');
  assert.equal(events.at(-1).reason, 'proxy_busy');
  assert.equal(events.at(-1).remainingSeconds, 5);
  t.mock.timers.tick(4999);
  assert.equal(attempts, 2);
  t.mock.timers.tick(1);
  assert.deepEqual(await pending, { text: 'Recovered' });
  assert.equal(attempts, 3);
});

test('Stop during proxy-release backoff clears timers and never opens a replacement', async (t) => {
  fakeClock(t);
  const controller = new AbortController();
  let attempts = 0;
  const events = [];
  const pending = runWithStreamingRetries({ settings, signal: controller.signal,
    onEvent: (event) => events.push(event), run: ({ signal }) => { attempts += 1; return untilAbort(signal); } });
  t.mock.timers.tick(2000);
  t.mock.timers.tick(2000);
  await flush();
  controller.abort();
  assert.equal((await pending).stoppedByUser, true);
  const count = events.length;
  t.mock.timers.tick(100000);
  assert.equal(attempts, 1);
  assert.equal(events.length, count);
});

test('active-request conflicts respect the retry budget and do not restart an initial request', async (t) => {
  fakeClock(t);
  const busy = new Error('You already have a request in progress');
  let attempts = 0;
  const events = [];
  const pending = runWithStreamingRetries({ settings: { ...settings, streamingMaxRetries: 1 },
    onEvent: (event) => events.push(event), run: ({ signal }) => ++attempts === 1 ? untilAbort(signal) : Promise.reject(busy) });
  const rejected = assert.rejects(pending, (error) => error === busy);
  t.mock.timers.tick(2000);
  t.mock.timers.tick(2000);
  await flush();
  t.mock.timers.tick(5000);
  await rejected;
  t.mock.timers.tick(100000);
  assert.equal(attempts, 2);
  assert.equal(events.filter((event) => event.reason === 'proxy_busy').length, 0);
  attempts = 0;
  await assert.rejects(runWithStreamingRetries({ settings, run: () => { attempts += 1; throw busy; } }), (error) => error === busy);
  assert.equal(attempts, 1);
});

test('Retry-After extends the proxy-release delay without a model-wait timer expiring', async (t) => {
  fakeClock(t);
  let attempts = 0;
  const events = [];
  const busy = Object.assign(new Error('Another request is active'), { retryAfterSeconds: 45 });
  const pending = runWithStreamingRetries({ settings, onEvent: (event) => events.push(event), run: ({ signal }) => {
    attempts += 1;
    if (attempts === 1) return untilAbort(signal);
    if (attempts === 2) throw busy;
    return { text: 'Done' };
  } });
  t.mock.timers.tick(2000);
  t.mock.timers.tick(2000);
  await flush();
  t.mock.timers.tick(5000);
  await flush();
  assert.equal(events.at(-1).remainingSeconds, 45);
  t.mock.timers.tick(44999);
  assert.equal(attempts, 2);
  t.mock.timers.tick(1);
  assert.deepEqual(await pending, { text: 'Done' });
});

for (const kind of ['text', 'reasoning', 'tool']) {
  test(`active-request error after ${kind} progress cannot regenerate output or side effects`, async (t) => {
    fakeClock(t);
    let attempts = 0;
    const busy = new Error('Another request is active');
    const pending = runWithStreamingRetries({ settings, run: ({ signal, wait }) => {
      attempts += 1;
      if (attempts === 1) return untilAbort(signal);
      wait.progress(kind);
      throw busy;
    } });
    const rejected = assert.rejects(pending, (error) => error === busy);
    t.mock.timers.tick(2000);
    t.mock.timers.tick(2000);
    await flush();
    t.mock.timers.tick(5000);
    await rejected;
    t.mock.timers.tick(100000);
    assert.equal(attempts, 2);
  });
}

for (const kind of ['text', 'reasoning', 'tool']) {
  test(`${kind} during countdown cancels retry and changes to inactivity timing`, async (t) => {
    fakeClock(t);
    let wait;
    let attempts = 0;
    const events = [];
    const pending = runWithStreamingRetries({ settings, onEvent: (event) => events.push(event),
      run: (attempt) => { attempts += 1; wait = attempt.wait; return untilAbort(attempt.signal); } });
    t.mock.timers.tick(2000);
    t.mock.timers.tick(1999);
    wait.progress(kind);
    t.mock.timers.tick(2999);
    assert.equal(attempts, 1);
    assert.equal(wait.error, null);
    t.mock.timers.tick(1);
    const result = await pending;
    assert.equal(result.streamingTimeout.stage, 'inactivity');
    assert.equal(result.stoppedByUser, false);
    assert.equal(attempts, 1);
    assert.equal(events.at(-1).phase, 'generating');
  });
}

test('model progress resets inactivity; manual review/tool work is excluded and continuation never retries', async (t) => {
  fakeClock(t);
  let wait;
  let upstreamSignal;
  const pending = runWithStreamingRetries({ settings, run: (attempt) => {
    wait = attempt.wait; upstreamSignal = attempt.signal; return untilAbort(upstreamSignal);
  } });
  wait.progress('tool');
  t.mock.timers.tick(2900);
  wait.pause();
  t.mock.timers.tick(900000);
  assert.equal(upstreamSignal.aborted, false);
  wait.resume();
  t.mock.timers.tick(2900);
  wait.progress('reasoning');
  t.mock.timers.tick(2999);
  assert.equal(upstreamSignal.aborted, false);
  t.mock.timers.tick(1);
  assert.equal((await pending).streamingTimeout.stage, 'inactivity');
});

for (const stage of ['waiting', 'countdown', 'retry_abort', 'partial']) {
  test(`Stop wins during ${stage} and leaves no retry timers`, async (t) => {
    fakeClock(t);
    const controller = new AbortController();
    let wait;
    let release;
    let attempts = 0;
    const events = [];
    const pending = runWithStreamingRetries({ settings, signal: controller.signal,
      onEvent: (event) => events.push(event), run: (attempt) => {
        attempts += 1; wait = attempt.wait;
        if (stage === 'retry_abort') return new Promise((resolve) => { release = resolve; });
        return untilAbort(attempt.signal);
      } });
    if (stage === 'countdown') t.mock.timers.tick(2000);
    if (stage === 'retry_abort') { t.mock.timers.tick(2000); t.mock.timers.tick(2000); }
    if (stage === 'partial') wait.progress('text');
    controller.abort();
    release?.({ stoppedByUser: true });
    const result = await pending;
    assert.equal(result.stoppedByUser, true);
    assert.equal(result.streamingTimeout, undefined);
    const eventCount = events.length;
    t.mock.timers.tick(100000);
    assert.equal(events.length, eventCount);
    assert.equal(attempts, 1);
  });
}

test('normal completion and ordinary provider/refusal errors dispose timers without retrying', async (t) => {
  fakeClock(t);
  const events = [];
  assert.deepEqual(await runWithStreamingRetries({ settings, onEvent: (event) => events.push(event), run: async () => ({ text: 'Done' }) }), { text: 'Done' });
  const error = Object.assign(new Error('Refusal'), { refusalDetected: true });
  await assert.rejects(runWithStreamingRetries({ settings, run: async () => { throw error; } }), (actual) => actual === error);
  t.mock.timers.tick(100000);
  assert.equal(events.length, 1);
});

test('SSE heartbeats/usage do not count, but raw inline and hidden native reasoning do', async () => {
  const progress = [];
  const reasoning = [];
  const text = [];
  const chunks = [': ping\n\n', 'data: {"choices":[{"delta":{"role":"assistant","content":""}}]}\n\n',
    'data: {"usage":{"completion_tokens":1}}\n\n',
    'data: {"choices":[{"delta":{"reasoning_content":"Hidden thought"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"<think>"}}]}\n\n'];
  await readUpstreamSseBody({ res: new Response(chunks.join(''), { headers: { 'content-type': 'text/event-stream' } }),
    protocol: 'openai', onProgress: (kind) => progress.push(kind),
    emitReasoning: (delta) => reasoning.push(delta), inlineSplitter: { push: (delta) => text.push(delta) } });
  assert.deepEqual(progress, ['reasoning', 'text']);
  assert.deepEqual(reasoning, ['Hidden thought']);
  assert.deepEqual(text, ['<think>']);
});

test('buffered SSE events after cancellation cannot become late progress or output', async () => {
  const controller = new AbortController();
  const text = [];
  const event = (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
  await readUpstreamSseBody({ res: new Response(event('First') + event('Late'), { headers: { 'content-type': 'text/event-stream' } }),
    protocol: 'openai', signal: controller.signal, emitReasoning: () => {},
    inlineSplitter: { push: (delta) => { text.push(delta); controller.abort(); } } });
  assert.deepEqual(text, ['First']);
});