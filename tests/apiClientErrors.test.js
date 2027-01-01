import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiFetchJson, apiFetchSse } from '../src/core/api/apiClient.js';

async function withFetch(t, fetcher) {
  const original = globalThis.fetch;
  globalThis.fetch = fetcher;
  t.after(() => { globalThis.fetch = original; });
}

test('JSON client preserves status/code/line and rejects false success and HTML', async (t) => {
  await withFetch(t, async () => Response.json({ ok: false, code: 'STORED_DATA_INVALID', error: 'Stored data is damaged.', line: 4 }, { status: 409 }));
  await assert.rejects(apiFetchJson('/api/test'), (error) => error.status === 409 && error.code === 'STORED_DATA_INVALID' && error.line === 4);
  globalThis.fetch = async () => new Response('<html>private proxy failure</html>');
  await assert.rejects(apiFetchJson('/api/test'), (error) => error.code === 'INVALID_RESPONSE' && !error.message.includes('private'));
  globalThis.fetch = async () => Response.json({ ok: false, error: 'Not saved', code: 'CONFLICT' });
  await assert.rejects(apiFetchJson('/api/test'), /Not saved/);
  globalThis.fetch = async () => Response.json([]);
  await assert.rejects(apiFetchJson('/api/test'), (error) => error.code === 'INVALID_RESPONSE');
});

test('API timeout and caller cancellation stay distinct; SSE has no short JSON deadline', async (t) => {
  await withFetch(t, (_url, { signal }) => new Promise((_resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  await assert.rejects(apiFetchJson('/api/test', { timeoutMs: 10 }), (error) => error.code === 'REQUEST_TIMEOUT');
  const caller = new AbortController(); caller.abort();
  await assert.rejects(apiFetchJson('/api/test', { signal: caller.signal }), (error) => error.name === 'AbortError');
  globalThis.fetch = async () => new Response('data: {"type":"done"}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
  const events = []; await apiFetchSse('/api/test', { onEvent: (event) => events.push(event) });
  assert.equal(events[0].type, 'done');
});

test('SSE rejects HTML and malformed events rather than silently accepting them', async (t) => {
  await withFetch(t, async () => new Response('<html>error</html>'));
  await assert.rejects(apiFetchSse('/api/test'), (error) => error.code === 'INVALID_RESPONSE');
  globalThis.fetch = async () => new Response('data: {broken\n\n', { headers: { 'content-type': 'text/event-stream' } });
  await assert.rejects(apiFetchSse('/api/test'), (error) => error.code === 'INVALID_RESPONSE');
});

test('cancellation during JSON body reading preserves the caller reason rather than a format error', async (t) => {
  await withFetch(t, async (_url, { signal }) => new Response(new ReadableStream({
    start(controller) {
      signal.addEventListener('abort', () => controller.error(signal.reason), { once: true });
    },
  }), { headers: { 'content-type': 'application/json' } }));
  const caller = new AbortController();
  const request = apiFetchJson('/api/test', { signal: caller.signal });
  await new Promise((resolve) => setImmediate(resolve));
  caller.abort(new Error('Caller canceled body reading'));
  await assert.rejects(request, (error) => error === caller.signal.reason);
  await assert.rejects(apiFetchJson('/api/test', { timeoutMs: 10 }), (error) => error.code === 'REQUEST_TIMEOUT');
});