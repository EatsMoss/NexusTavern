import assert from 'node:assert/strict';
import { test } from 'node:test';
import { streamApiHubGeneration, stopApiHubGeneration } from '../src/core/api/apiHubApi.js';

function stream(events) {
  return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
}

test('reconnect replays only new events and never resubmits generation', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return calls.length === 1 ? stream([{ type: 'delta', text: 'one', _seq: 1 }])
      : stream([{ type: 'delta', text: 'one', _seq: 1 }, { type: 'delta', text: 'two', _seq: 2 }, { type: 'done', _seq: 3 }]);
  });
  const events = []; await streamApiHubGeneration({ requestId: 'fixture-reconnect' }, { onEvent: (event) => events.push(event) });
  assert.deepEqual(events.map((event) => event._seq), [1, 2, 3]);
  assert.deepEqual(calls, [{ url: '/api/hub/generate', body: { requestId: 'fixture-reconnect' } },
    { url: '/api/hub/generate/resume', body: { requestId: 'fixture-reconnect', afterSeq: 1 } }]);
});

test('expired resume is an error even after partial output, never a false successful completion', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => ++calls === 1 ? stream([{ type: 'delta', _seq: 1, text: 'partial' }])
    : Response.json({ ok: false, code: 'NOT_FOUND', error: 'Generation session expired.' }, { status: 404 }));
  await assert.rejects(streamApiHubGeneration({ requestId: 'fixture-expired' }), (error) => error.status === 404);
  assert.equal(calls, 2);
});

test('cancel interrupts retry delay and stop sends only the selected request id', async (t) => {
  const controller = new AbortController(); const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    if (url.endsWith('/stop')) return Response.json({ ok: true });
    setTimeout(() => controller.abort(), 10);
    throw new TypeError('Synthetic disconnected stream');
  });
  await assert.rejects(streamApiHubGeneration({ requestId: 'fixture-stop' }, { signal: controller.signal }), (error) => error.name === 'AbortError');
  await stopApiHubGeneration('fixture-stop');
  assert.deepEqual(calls, [{ url: '/api/hub/generate', body: { requestId: 'fixture-stop' } }, { url: '/api/hub/stop', body: { requestId: 'fixture-stop' } }]);
});