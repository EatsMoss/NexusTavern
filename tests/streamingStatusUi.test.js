import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { formatStreamingStatus } from '../src/core/chats/streamingStatus.js';
import { materializeComfyReply } from '../src/core/comfyui/chatMessages.js';

let server;
let MessageDecorator;
before(async () => {
  server = await createServer({ configFile: false, root: fileURLToPath(new URL('../', import.meta.url)),
    resolve: { alias: { '@core': fileURLToPath(new URL('../src/core', import.meta.url)),
      '@ui': fileURLToPath(new URL('../src/ui', import.meta.url)) } },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom', logLevel: 'error' });
  ({ MessageDecorator } = await server.ssrLoadModule('/src/ui/molecules/MessageDecorator/MessageDecorator.jsx'));
});
after(async () => { await server?.close(); });

test('server retry/countdown/tool statuses render visibly and accessibly without replacing existing text', () => {
  const statuses = [
    { phase: 'retry_countdown', retryNumber: 2, maxRetries: 3, remainingSeconds: 4 },
    { phase: 'retry_cancelling' },
    { phase: 'retry_wait', retryNumber: 2, maxRetries: 3, remainingSeconds: 20, reason: 'proxy_busy' },
    { phase: 'retrying', retriesUsed: 2, maxRetries: 3 },
    { phase: 'waiting', retriesUsed: 2, maxRetries: 3 },
    { phase: 'tool_execution' },
    { phase: 'retry_wait', reason: 'rpm', retryNumber: 1, maxRetries: 1, remainingSeconds: 24 },
    { phase: 'retrying', reason: 'rpm', retriesUsed: 1, maxRetries: 1 },
  ];
  for (const streamStatus of statuses) {
    const markup = renderToStaticMarkup(React.createElement(MessageDecorator, { text: 'Existing response',
      isStreaming: true, streamPhase: 'generating', streamStatus }));
    assert.ok(markup.includes(formatStreamingStatus(streamStatus)));
    assert.match(markup, /bb-decorator-server-status/);
    assert.match(markup, /role="status" aria-live="polite"/);
    assert.match(markup, /Existing/);
    assert.match(markup, /response/);
  }
  const finished = renderToStaticMarkup(React.createElement(MessageDecorator, { text: 'Saved partial',
    isStreaming: false, streamStatus: statuses[0] }));
  assert.doesNotMatch(finished, /bb-decorator-server-status|Retry 2/);
  assert.equal(formatStreamingStatus({ phase: 'generating' }), '');
  assert.equal(formatStreamingStatus(null), '');
  assert.match(formatStreamingStatus(statuses[0]), /Cancel request in 4s before retry/);
  assert.match(formatStreamingStatus(statuses[2]), /Waiting for proxy to release previous request/);
});

test('RPM status shows remaining time without an attempt fraction or a separate cancel button', () => {
  const statuses = [
    { phase: 'retry_wait', reason: 'rpm', remainingSeconds: 24, retryNumber: 1, maxRetries: 1 },
    { phase: 'retrying', reason: 'rpm', retriesUsed: 1, maxRetries: 1 },
    { phase: 'waiting', reason: 'rpm', retriesUsed: 1, maxRetries: 1 },
  ];
  assert.equal(formatStreamingStatus(statuses[0]), 'Rate limit (429). Retry in 24s…');
  assert.equal(formatStreamingStatus(statuses[1]), 'Retrying request…');
  assert.equal(formatStreamingStatus(statuses[2]), 'Waiting for response…');
  for (const streamStatus of statuses) {
    const markup = renderToStaticMarkup(React.createElement(MessageDecorator, {
      text: '', isStreaming: true, streamPhase: 'waiting', streamStatus,
    }));
    assert.ok(markup.includes(formatStreamingStatus(streamStatus)));
    assert.doesNotMatch(markup, /1\/1|scheduled|proxy|<button|Cancel retry/);
  }
});

const source = readFileSync(new URL('../src/features/chat/useChatStreaming.js', import.meta.url), 'utf8');
const functionBody = (name, next) => source.slice(source.indexOf(`function ${name}(`), source.indexOf(next, source.indexOf(`function ${name}(`)));

test('reply/swipe/continue UI frames receive the same server retry status without creating another message', () => {
  const frame = new Function('materializeComfyReply', `${functionBody('flushStreamFrame', '\nasync function recoverPostStreamState')}\nreturn flushStreamFrame;`)(materializeComfyReply);
  for (const mode of ['reply', 'swipe', 'continue']) {
    let messages = [{ id: 'temp', index: 1, text: 'Base', reasoning: '', isStreaming: true }];
    const streamStatus = { phase: 'retry_countdown', remainingSeconds: 2, retryNumber: 1, maxRetries: 3 };
    frame({ mode, tempStreamId: 'temp', targetMessageIndex: 1, baseText: 'Base', baseReasoning: '',
      streamText: '', streamReasoning: '', streamPhase: 'waiting', streamStatus,
      setMessages: (update) => { messages = update(messages); } });
    assert.equal(messages.length, 1);
    assert.deepEqual(messages[0].streamStatus, streamStatus);
    assert.equal(messages[0].text, mode === 'continue' ? 'Base' : '');
  }
});

test('timeout done preserves the committed partial UI and reports the error without a history reload', async () => {
  const recover = new Function('fetchCharacterChats', `async ${functionBody('recoverPostStreamState', '\nexport function useChatStreaming')}\nreturn recoverPostStreamState;`)(async () => ({ chats: [] }));
  for (const mode of ['reply', 'swipe', 'continue']) {
    let error;
    let changed = false;
    let reloaded = false;
    await recover({ streamErrorMsg: 'Inactivity timeout', receivedDone: true, mode, streamText: 'Partial',
      tempStreamId: 'temp', isRealCard: true, selectedCardId: 'card', targetFile: 'test.jsonl',
      setGenerationError: (message) => { error = message; }, setMessages: () => { changed = true; },
      setChatFiles: () => {}, openChatFileWindow: () => { reloaded = true; } });
    assert.equal(error, 'Inactivity timeout');
    assert.equal(changed, false);
    assert.equal(reloaded, false);
  }
});

test('API reconnect resumes the same server generation and deduplicates replayed retry status and partial output', async () => {
  const api = readFileSync(new URL('../src/core/api/apiHubApi.js', import.meta.url), 'utf8');
  const body = api.slice(api.indexOf('export async function streamApiHubGeneration('), api.indexOf('\nexport async function stopApiHubGeneration('));
  const requests = [];
  const seen = [];
  const countdown = { _seq: 1, type: 'stream_status', phase: 'retry_countdown', remainingSeconds: 1 };
  const partial = { _seq: 2, type: 'delta', textDelta: 'Partial' };
  const stream = new Function('apiFetchSse', `${body.replace('export ', '')}\nreturn streamApiHubGeneration;`)(async (url, options) => {
    requests.push({ url, body: options.body });
    options.onEvent(countdown);
    options.onEvent(partial);
    if (requests.length === 2) options.onEvent({ _seq: 3, type: 'done', text: 'Partial', streamingTimeout: { stage: 'inactivity' } });
  });
  await stream({ requestId: 'same-generation' }, { onEvent: (event) => seen.push(event) });
  assert.deepEqual(requests, [
    { url: '/api/hub/generate', body: { requestId: 'same-generation' } },
    { url: '/api/hub/generate/resume', body: { requestId: 'same-generation', afterSeq: 2 } },
  ]);
  assert.deepEqual(seen.map((event) => event._seq), [1, 2, 3]);
});