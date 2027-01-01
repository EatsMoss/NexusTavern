import test from 'node:test';
import assert from 'node:assert/strict';
import { readUpstreamSseBody } from '../server/services/llmProviderAdapters.js';

test('Stop during a stalled JSON response remains a stopped outcome, not an empty response', async () => {
  const controller = new AbortController();
  const res = {
    body: {},
    headers: new Headers({ 'content-type': 'application/json' }),
    json: () => new Promise((resolve, reject) => {
      controller.signal.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')), { once: true });
    }),
  };
  const pending = readUpstreamSseBody({ res, protocol: 'openai', signal: controller.signal,
    emitReasoning: () => assert.fail('Cancelled JSON must not emit reasoning'),
    inlineSplitter: { push: () => assert.fail('Cancelled JSON must not emit text') },
  });
  controller.abort();
  assert.equal((await pending).stoppedByUser, true);
});

test('Stop cancels a stalled SSE reader and retains reasoning already delivered', { timeout: 2000 }, async () => {
  const controller = new AbortController();
  let cancelled = false;
  let reasoning = '';
  let receivedReasoning;
  const received = new Promise((resolve) => { receivedReasoning = resolve; });
  const body = new ReadableStream({
    start(stream) {
      stream.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"reasoning_content":"Partial thought"}}]}\n\n'));
    },
    cancel() { cancelled = true; },
  });
  const pending = readUpstreamSseBody({
    res: new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
    protocol: 'openai', signal: controller.signal,
    emitReasoning: (delta) => { reasoning += delta; receivedReasoning(); },
    inlineSplitter: { push: () => assert.fail('No answer has arrived') },
  });
  await received;
  controller.abort();
  assert.equal((await pending).stoppedByUser, true);
  assert.equal(cancelled, true);
  assert.equal(reasoning, 'Partial thought');
});

test('an already aborted JSON response cannot emit buffered provider output', async () => {
  const controller = new AbortController();
  controller.abort();
  const outcome = await readUpstreamSseBody({
    res: new Response(JSON.stringify({ choices: [{ message: { content: 'Buffered answer' } }] }),
      { headers: { 'content-type': 'application/json' } }),
    protocol: 'openai', signal: controller.signal,
    emitReasoning: () => assert.fail('Stopped'), inlineSplitter: { push: () => assert.fail('Stopped') },
  });
  assert.equal(outcome.stoppedByUser, true);
});

test('SSE cancellation waits for the first reader.cancel promise to settle', { timeout: 2000 }, async () => {
  const controller = new AbortController();
  let releaseCancellation;
  let settled = false;
  const body = new ReadableStream({
    cancel: () => new Promise((resolve) => { releaseCancellation = resolve; }),
  });
  const pending = readUpstreamSseBody({ res: new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
    protocol: 'openai', signal: controller.signal, emitReasoning: () => {}, inlineSplitter: { push() {} } });
  pending.then(() => { settled = true; });
  controller.abort();
  try {
    for (let i = 0; i < 12; i += 1) await Promise.resolve();
    assert.equal(settled, false, 'A second cancel call must not hide unfinished transport cleanup');
  } finally {
    releaseCancellation();
    await pending;
  }
  assert.equal(settled, true);
});

test('an already aborted JSON response does not wait for a body that never arrives', async () => {
  const controller = new AbortController();
  controller.abort();
  const outcome = await readUpstreamSseBody({
    res: { body: {}, headers: new Headers({ 'content-type': 'application/json' }),
      json: () => assert.fail('An aborted request must not start reading JSON') },
    protocol: 'openai', signal: controller.signal,
    emitReasoning: () => {}, inlineSplitter: { push: () => {} },
  });
  assert.equal(outcome.stoppedByUser, true);
});