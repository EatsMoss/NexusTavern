import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { EventEmitter } from 'node:events';
import { executeSingleTargetAttempt, streamChatGeneration } from '../server/services/llmStreamer.js';
import { finalizeAndPersistStreamResponse } from '../server/services/llmResponsePersistence.js';
import { API_HUB_FILE_PATH } from '../server/services/apiHubStore.js';
import { setSecretValue } from '../server/services/secretsStore.js';
import { NEXUSTAVERN_CUSTOMIZATION_FILE, DEFAULT_USER_DIR, ensureUserDirectories } from '../server/utils/paths.js';
import { writeParsedJsonlChat, readParsedJsonlChat, invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';
import { createToolRegistry } from '../src/core/tools/registry.js';
import { GENERATE_IMAGE_TOOL } from '../src/core/tools/imageTool.js';
import { createOrGetGenerationSession, pushGenerationEvent, attachResponseToGenerationSession,
  finalizeGenerationSession, cleanupGenerationSession } from '../server/services/generationSessionHub.js';

const settings = { streamingInitialWaitSeconds: 2, streamingRetryCountdownSeconds: 1,
  streamingMaxRetries: 1, streamingInactivityTimeoutSeconds: 3 };
const target = { connectionId: 'stream-test', connectionName: 'Test', protocol: 'openai',
  modelId: 'test-model', upstreamModelId: 'test-model', modelName: 'Test model',
  endpointUrl: 'http://127.0.0.1:1/v1/chat/completions' };
const compiled = { messages: [{ role: 'user', content: 'Hello' }], samplers: { stream: true, max_tokens: 32, temperature: 1 },
  charName: 'Character', userName: 'User', stats: {}, presetName: '' };
const eventText = (content) => `data: ${JSON.stringify(content)}\n\n`;
const answer = (text) => ({ choices: [{ delta: { content: text } }] });
const refusalConfig = { enabled: false, bannedPhrases: [] };
const emptyRuntime = () => ({ registry: createToolRegistry(), handlers: new Map(), sideEffectsStarted: false });
const flush = async () => { for (let i = 0; i < 24; i += 1) await Promise.resolve(); await nextTurn(); };
function setup(t, fetch) {
  ensureUserDirectories();
  fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify({ version: 3, activeConnectionId: target.connectionId,
    activeModelId: target.modelId, autoSwitchKeys: false, connections: [{ id: target.connectionId,
      name: 'Test', type: 'custom_endpoint', baseUrl: 'http://127.0.0.1:1/v1', keys: [],
      manualModels: [{ id: target.modelId, name: target.modelName }] }] }));
  t.mock.method(globalThis, 'fetch', fetch);
  t.mock.method(console, 'log', () => {});
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1000 });
}
const attempt = (onEvent, extra = {}) => executeSingleTargetAttempt({ target, compiled,
  normalizedMode: 'reply', resolvedIdx: null, baseContinueText: '', refusalConfig,
  refusalRegexScripts: [], toolRuntime: emptyRuntime(), streamingSettings: settings, onEvent, ...extra });
function stalledResponse(signal, chunks = [], onCancel = () => {}) {
  return new Response(new ReadableStream({ start(stream) {
    for (const chunk of chunks) stream.enqueue(new TextEncoder().encode(chunk));
  }, cancel() { return onCancel(signal); } }), { headers: { 'content-type': 'text/event-stream' } });
}

for (const transport of ['http', 'sse', 'in-band']) {
  test(`${transport}: RPM waits from the previous first token and retries a swipe once without health probes`, async (t) => {
    let requests = 0;
    setup(t, async (_url, { method }) => {
      assert.equal(method, 'POST');
      requests++;
      if (requests !== 2) return new Response(eventText(answer('Answer')) + 'data: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } });
      if (transport === 'http') return Response.json({ error: { message: 'Rate limit exceeded' } }, { status: 429 });
      const chunk = transport === 'sse' ? { error: { type: 'rate_limit_error', message: 'Rate limit exceeded' } }
        : { choices: [{ delta: { content: '<!-- oai-proxy-error -->\nProxy error (HTTP 429)\n*Rate limit exceeded*' },
          finish_reason: 'Proxy error (HTTP 429)' }] };
      return new Response(eventText(chunk), { headers: { 'content-type': 'text/event-stream' } });
    });
    const uniqueTarget = { ...target, upstreamModelId: `rpm-${transport}` };
    await attempt(() => {}, { target: uniqueTarget });
    t.mock.timers.tick(20_000);
    const events = [];
    const pending = attempt((event) => events.push(event), { target: uniqueTarget, normalizedMode: 'swipe', resolvedIdx: 0 });
    await flush();
    assert.equal(events.at(-1).reason, 'rpm');
    assert.equal(events.at(-1).remainingSeconds, 40);
    t.mock.timers.tick(39_999);
    assert.equal(requests, 2);
    t.mock.timers.tick(1);
    assert.equal((await pending).generatedText, 'Answer');
    assert.equal(requests, 3);
  });
}

for (const mode of ['reply', 'swipe', 'continue']) {
  test(`${mode}: server retry produces exactly one persisted message/swipe and no duplicate prefix`, async (t) => {
    const folder = `retry_${mode}`;
    const fileName = 'test.jsonl';
    let requests = 0;
    let cancelled = false;
    setup(t, async (_url, { signal }) => {
      requests += 1;
      if (requests === 1) return stalledResponse(signal, [': ping\n\n'], () => { cancelled = true; });
      assert.equal(cancelled, true, 'Upstream reader must be cancelled before opening replacement');
      return new Response(eventText(answer('New output')) + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
    });
    const directory = path.join(DEFAULT_USER_DIR, 'chats', folder);
    fs.mkdirSync(directory, { recursive: true });
    const file = path.join(directory, fileName);
    await writeParsedJsonlChat(file, { character_name: 'Character', chat_metadata: {} },
      [{ name: 'Character', is_user: false, mes: 'Base', swipes: ['Base'], swipe_id: 0 }]);
    const events = [];
    const resultPromise = attempt((event) => events.push(event), { normalizedMode: mode,
      resolvedIdx: 0, baseContinueText: mode === 'continue' ? 'Base' : '' });
    await flush();
    t.mock.timers.tick(2000);
    t.mock.timers.tick(1000);
    await flush();
    assert.equal(requests, 1, 'Replacement must not start immediately after abort');
    assert.equal(events.at(-1).phase, 'retry_wait');
    t.mock.timers.tick(5000);
    const result = await resultPromise;
    assert.equal(requests, 2);
    assert.equal(result.generatedText, mode === 'continue' ? ' New output' : 'New output');
    const done = await finalizeAndPersistStreamResponse({ attemptResult: result, characterAvatar: folder,
      chatFileName: fileName, compiled, normalizedMode: mode, resolvedIdx: 0, baseContinueText: mode === 'continue' ? 'Base' : '',
      persist: true, activeTarget: target });
    invalidateChatFileCache(file);
    const messages = readParsedJsonlChat(file).messages;
    assert.equal(messages.length, mode === 'reply' ? 2 : 1);
    if (mode === 'swipe') assert.deepEqual(messages[0].swipes, ['Base', 'New output']);
    if (mode === 'continue') assert.deepEqual(messages[0].swipes, ['Base New output']);
    assert.equal(done.message.mes, mode === 'continue' ? 'Base New output' : 'New output');
    assert.equal(events.filter((event) => event.type === 'stream_status' && event.phase === 'retrying').length, 1);
  });
}

for (const mode of ['reply', 'swipe', 'continue']) {
  test(`${mode}: inactivity timeout preserves incomplete partial text and visible reasoning in JSONL`, async (t) => {
    let requests = 0;
    let cancelled = false;
    setup(t, async (_url, { signal }) => {
      requests += 1;
      return stalledResponse(signal, [eventText({ choices: [{ delta: { reasoning_content: 'Partial thought' } }] }),
        eventText(answer('Unfinished fragment'))], () => { cancelled = true; });
    });
    fs.writeFileSync(NEXUSTAVERN_CUSTOMIZATION_FILE, JSON.stringify({ chatAndAi: { trimIncompleteSentences: true } }));
    const folder = `partial_${mode}`;
    const directory = path.join(DEFAULT_USER_DIR, 'chats', folder);
    fs.mkdirSync(directory, { recursive: true });
    const file = path.join(directory, 'test.jsonl');
    await writeParsedJsonlChat(file, { character_name: 'Character', chat_metadata: {} },
      [{ name: 'Character', is_user: false, mes: 'Base', swipes: ['Base'], swipe_id: 0 }]);
    const pending = attempt(() => {}, { normalizedMode: mode, resolvedIdx: 0,
      baseContinueText: mode === 'continue' ? 'Base' : '' });
    await flush();
    t.mock.timers.tick(3000);
    const result = await pending;
    assert.equal(result.streamingTimeout.code, 'STREAM_INACTIVITY_TIMEOUT');
    assert.equal(result.stoppedByUser, false);
    assert.equal(requests, 1);
    assert.equal(cancelled, true);
    const done = await finalizeAndPersistStreamResponse({ attemptResult: result, characterAvatar: folder,
      chatFileName: 'test.jsonl', compiled, normalizedMode: mode, resolvedIdx: 0,
      baseContinueText: mode === 'continue' ? 'Base' : '', persist: true, activeTarget: target });
    invalidateChatFileCache(file);
    const messages = readParsedJsonlChat(file).messages;
    assert.equal(messages.length, mode === 'reply' ? 2 : 1);
    assert.equal(done.message.mes, mode === 'continue' ? 'Base Unfinished fragment' : 'Unfinished fragment');
    assert.equal(done.reasoning, 'Partial thought');
    assert.equal(done.stopped, false);
    assert.equal(done.streamingTimeout.stage, 'inactivity');
  });
}

test('generation reads stored timeout settings, zero retries aborts headers wait and returns initial timeout', async (t) => {
  let requests = 0;
  setup(t, (_url, { signal }) => {
    requests += 1;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }));
  });
  fs.writeFileSync(NEXUSTAVERN_CUSTOMIZATION_FILE, JSON.stringify({ chatAndAi: { ...settings, streamingMaxRetries: 0 } }));
  const events = [];
  const pending = streamChatGeneration({ persist: false, cardOverride: { name: 'Character' },
    messagesOverride: [{ role: 'user', text: 'Hello' }], presetOverride: { data: { stream: true }, orderedPrompts: [] },
    onEvent: (event) => events.push(event) });
  const rejected = assert.rejects(pending, { code: 'STREAM_INITIAL_TIMEOUT' });
  await flush();
  t.mock.timers.tick(2000);
  await rejected;
  assert.equal(requests, 1);
  assert.equal(events.some((event) => event.phase === 'retry_countdown'), false);
});

test('configured streaming waits beyond 45 seconds are not interrupted by the old connect limit', async (t) => {
  let release;
  let providerSignal;
  setup(t, (_url, { signal }) => { providerSignal = signal; return new Promise((resolve) => { release = resolve; }); });
  const pending = attempt(() => {}, { streamingSettings: { ...settings, streamingInitialWaitSeconds: 60 } });
  await flush();
  t.mock.timers.tick(46000);
  assert.equal(providerSignal.aborted, false);
  release(new Response(eventText(answer('Success')), { headers: { 'content-type': 'text/event-stream' } }));
  assert.equal((await pending).generatedText, 'Success');
});

test('hidden reasoning cancels countdown without exposing it and never regenerates', async (t) => {
  let stream;
  let requests = 0;
  setup(t, async () => {
    requests += 1;
    return new Response(new ReadableStream({ start(controller) { stream = controller; } }),
      { headers: { 'content-type': 'text/event-stream' } });
  });
  const events = [];
  const pending = attempt((event) => events.push(event), { compiled: { ...compiled, samplers: { stream: true, reasoning_hidden: true } } });
  await flush();
  t.mock.timers.tick(2000);
  stream.enqueue(new TextEncoder().encode(eventText({ choices: [{ delta: { reasoning_content: 'Secret thought' } }] })));
  await flush();
  t.mock.timers.tick(3000);
  const result = await pending;
  assert.equal(result.generatedReasoning, 'Secret thought');
  assert.equal(result.streamingTimeout.stage, 'inactivity');
  assert.equal(requests, 1);
  assert.equal(events.some((event) => event.reasoningDelta), false);
});

test('tool execution/review is outside model timers; stalled continuation preserves output and executes once', async (t) => {
  let requests = 0;
  let executed = 0;
  let finishTool;
  let toolStarted;
  const started = new Promise((resolve) => { toolStarted = resolve; });
  setup(t, async (_url, { signal }) => {
    requests += 1;
    if (requests === 1) return Response.json({ choices: [{ message: { tool_calls: [{ id: 'image-1', type: 'function',
      function: { name: 'generate_image', arguments: '{"positive_prompt":"Forest"}' } }] }, finish_reason: 'tool_calls' }] });
    return stalledResponse(signal, [eventText(answer('Partial after tool'))]);
  });
  const runtime = { registry: createToolRegistry([GENERATE_IMAGE_TOOL]), sideEffectsStarted: false,
    handlers: new Map([['generate_image', async () => {
      executed += 1; toolStarted();
      return new Promise((resolve) => { finishTool = () => resolve({ status: 'completed' }); });
    }]]) };
  const pending = attempt(() => {}, { toolRuntime: runtime });
  await started;
  t.mock.timers.tick(200000);
  assert.equal(requests, 1);
  finishTool();
  await flush();
  assert.equal(requests, 2);
  t.mock.timers.tick(3000);
  const result = await pending;
  assert.equal(result.generatedText, 'Partial after tool');
  assert.equal(result.streamingTimeout.stage, 'inactivity');
  assert.equal(executed, 1);
  assert.equal(requests, 2);
});

test('SSE resume replays retry status from the same session without duplicating generation or deltas', () => {
  const id = 'retry-reconnect';
  const { session } = createOrGetGenerationSession(id);
  try {
    pushGenerationEvent(session, { type: 'stream_status', phase: 'waiting' });
    pushGenerationEvent(session, { type: 'stream_status', phase: 'retry_countdown', remainingSeconds: 2 });
    pushGenerationEvent(session, { type: 'delta', textDelta: 'Partial' });
    const req = new EventEmitter(); req.headers = {};
    const res = new EventEmitter();
    const output = [];
    Object.assign(res, { writableEnded: false, status: () => {}, setHeader: () => {},
      write: (data) => output.push(data), end: () => { res.writableEnded = true; res.emit('close'); } });
    attachResponseToGenerationSession(req, res, session, 1);
    const existing = createOrGetGenerationSession(id);
    assert.equal(existing.isNew, false);
    assert.equal(existing.session, session);
    pushGenerationEvent(session, { type: 'done', text: 'Partial' });
    finalizeGenerationSession(session);
    assert.equal(output.filter((data) => data.includes('retry_countdown')).length, 1);
    assert.equal(output.filter((data) => data.includes('textDelta')).length, 1);
    assert.equal(output.some((data) => data.includes('"phase":"waiting"')), false);
    assert.equal(session.abortCtrl.signal.aborted, false);
  } finally { cleanupGenerationSession(id); }
});

test('Stop while retry cancellation is settling still returns done instead of losing the stop acknowledgement', async (t) => {
  let rejectUpstream;
  setup(t, () => new Promise((_, reject) => { rejectUpstream = reject; }));
  const controller = new AbortController();
  const pending = attempt(() => {}, { signal: controller.signal });
  await flush();
  t.mock.timers.tick(2000);
  t.mock.timers.tick(1000);
  controller.abort();
  rejectUpstream(new DOMException('Cancelled', 'AbortError'));
  const result = await pending;
  assert.equal(result.abortedBeforeStart, true);
  assert.equal(result.abortedPayload.type, 'done');
  assert.equal(result.abortedPayload.stopped, true);
  assert.equal(result.streamingTimeout, undefined);
});

for (const transport of ['http', 'sse', 'in-band']) {
  test(`${transport}: proxy active-request rejection pauses before retry, avoids health probes and recovers within the retry budget`, async (t) => {
    let requests = 0;
    const events = [];
    setup(t, async (_url, { signal, method }) => {
      assert.equal(method, 'POST', 'An active-request conflict is not an offline or API key failure');
      requests += 1;
      if (requests === 1) return stalledResponse(signal);
      if (requests === 2) {
        const message = 'You already have a request in progress. Please wait.';
        if (transport === 'http') return Response.json({ error: { message } },
          { status: 429, headers: { 'Retry-After': '30' } });
        const chunk = transport === 'sse' ? { error: { message } } : {
          choices: [{ delta: { content: `<!-- oai-proxy-error -->\n\nProxy error (HTTP 429)\n*${message}*\n` },
            finish_reason: 'Proxy error (HTTP 429)' }],
        };
        return new Response(eventText(chunk), { headers: { 'content-type': 'text/event-stream' } });
      }
      return new Response(eventText(answer('Recovered answer')) + 'data: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } });
    });
    const pending = attempt((event) => events.push(event), { streamingSettings: { ...settings, streamingMaxRetries: 2 } });
    await flush();
    t.mock.timers.tick(2000);
    t.mock.timers.tick(1000);
    await flush();
    assert.equal(requests, 1);
    t.mock.timers.tick(5000);
    await flush();
    assert.equal(requests, 2);
    assert.equal(events.at(-1).reason, 'proxy_busy');
    const seconds = transport === 'http' ? 30 : 5;
    assert.equal(events.at(-1).remainingSeconds, seconds);
    t.mock.timers.tick(seconds * 1000 - 1);
    assert.equal(requests, 2);
    t.mock.timers.tick(1);
    const result = await pending;
    assert.equal(requests, 3);
    assert.equal(result.generatedText, 'Recovered answer');
    assert.equal(result.streamingTimeout, undefined);
    assert.equal(events.filter((event) => event.textDelta).map((event) => event.textDelta).join(''), 'Recovered answer');
  });
}

test('asynchronous reader cancellation settles before the post-abort proxy-release wait starts', async (t) => {
  let requests = 0;
  let release;
  const events = [];
  setup(t, async (_url, { signal }) => ++requests === 1
    ? stalledResponse(signal, [], () => new Promise((resolve) => { release = resolve; }))
    : new Response(eventText(answer('Done')), { headers: { 'content-type': 'text/event-stream' } }));
  const pending = attempt((event) => events.push(event));
  await flush();
  t.mock.timers.tick(2000);
  t.mock.timers.tick(1000);
  await flush();
  t.mock.timers.tick(30000);
  await flush();
  assert.equal(requests, 1);
  assert.equal(events.at(-1).phase, 'retry_cancelling');
  release();
  await flush();
  assert.equal(events.at(-1).phase, 'retry_wait');
  assert.equal(events.at(-1).remainingSeconds, 5);
  t.mock.timers.tick(5000);
  assert.equal((await pending).generatedText, 'Done');
  assert.equal(requests, 2);
});

test('proxy active-request conflicts keep the same API key and never trigger immediate key failover', async (t) => {
  let requests = 0;
  setup(t, async (_url, { signal, method, headers }) => {
    assert.equal(method, 'POST');
    assert.equal(headers.Authorization, 'Bearer synthetic-primary');
    requests += 1;
    if (requests === 1) return stalledResponse(signal);
    if (requests === 2) return Response.json({ error: { message: 'You already have a request in progress' } }, { status: 429 });
    return new Response(eventText(answer('Same key recovered')), { headers: { 'content-type': 'text/event-stream' } });
  });
  await setSecretValue('retry_primary', 'synthetic-primary');
  await setSecretValue('retry_backup', 'synthetic-backup');
  const hub = JSON.parse(fs.readFileSync(API_HUB_FILE_PATH, 'utf8'));
  hub.autoSwitchKeys = true;
  hub.connections[0].preferredKeyId = 'primary';
  hub.connections[0].keys = [
    { id: 'primary', secretKey: 'retry_primary', status: 'active' },
    { id: 'backup', secretKey: 'retry_backup', status: 'active' },
  ];
  fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify(hub));
  const pending = attempt(() => {}, { streamingSettings: { ...settings, streamingMaxRetries: 2 } });
  await flush();
  t.mock.timers.tick(2000);
  t.mock.timers.tick(1000);
  await flush();
  t.mock.timers.tick(5000);
  await flush();
  assert.equal(requests, 2);
  const stored = JSON.parse(fs.readFileSync(API_HUB_FILE_PATH, 'utf8'));
  assert.equal(stored.connections[0].keys[0].status, 'active');
  assert.equal(stored.connections[0].preferredKeyId, 'primary');
  t.mock.timers.tick(5000);
  assert.equal((await pending).generatedText, 'Same key recovered');
  assert.equal(requests, 3);
});

test('Gemini Flex active-request errors do not bypass the session backoff via a quick Flex retry', async (t) => {
  let requests = 0;
  const events = [];
  setup(t, async (_url, { signal, method }) => {
    assert.equal(method, 'POST');
    requests += 1;
    if (requests === 1) return stalledResponse(signal);
    if (requests === 2) return Response.json({ error: { message: 'Previous request is still running' } }, { status: 503 });
    return new Response(eventText({ candidates: [{ content: { parts: [{ text: 'Flex recovered' }] } }] }),
      { headers: { 'content-type': 'text/event-stream' } });
  });
  const pending = attempt((event) => events.push(event), { target: { ...target, protocol: 'gemini', upstreamModelId: 'gemini-3-pro' },
    compiled: { ...compiled, samplers: { ...compiled.samplers, service_tier: 'flex' } },
    streamingSettings: { ...settings, streamingMaxRetries: 2 } });
  await flush();
  t.mock.timers.tick(2000);
  t.mock.timers.tick(1000);
  await flush();
  t.mock.timers.tick(5000);
  await flush();
  assert.equal(events.at(-1).reason, 'proxy_busy');
  t.mock.timers.tick(2500);
  await flush();
  assert.equal(requests, 2);
  t.mock.timers.tick(2500);
  assert.equal((await pending).generatedText, 'Flex recovered');
  assert.equal(requests, 3);
});

for (const mode of ['reply', 'swipe', 'continue']) {
  test(`${mode}: Stop during proxy-release delay acknowledges done without another upstream request`, async (t) => {
    let requests = 0;
    const events = [];
    setup(t, async (_url, { signal }) => { requests += 1; return stalledResponse(signal); });
    const controller = new AbortController();
    const pending = attempt((event) => events.push(event), { signal: controller.signal,
      normalizedMode: mode, baseContinueText: mode === 'continue' ? 'Existing text' : '' });
    await flush();
    t.mock.timers.tick(2000);
    t.mock.timers.tick(1000);
    await flush();
    assert.equal(events.at(-1).phase, 'retry_wait');
    controller.abort();
    const result = await pending;
    assert.equal(result.abortedBeforeStart, true);
    assert.equal(result.abortedPayload.type, 'done');
    assert.equal(result.abortedPayload.stopped, true);
    assert.equal(result.abortedPayload.text, mode === 'continue' ? 'Existing text' : '');
    const count = events.length;
    t.mock.timers.tick(100000);
    assert.equal(requests, 1);
    assert.equal(events.length, count);
  });
}

for (const retryAfter of ['12', new Date(13_000).toUTCString()]) {
  test(`fully non-streaming RPM respects Retry-After ${retryAfter} and sends one retry`, async (t) => {
    let requests = 0;
    const events = [];
    setup(t, async (_url, { method, body }) => {
      assert.equal(method, 'POST', 'Rate limits must not trigger health probes');
      assert.equal(JSON.parse(body).stream, false);
      if (++requests === 1) return Response.json({ error: { message: 'Rate limit exceeded' } },
        { status: 429, headers: { 'Retry-After': retryAfter } });
      return Response.json({ choices: [{ message: { content: 'Non-streamed answer' } }] });
    });
    const pending = attempt((event) => events.push(event), { compiled: { ...compiled,
      samplers: { stream: false, upstream_non_streaming: true } } });
    await flush();
    assert.equal(events.at(-1).reason, 'rpm');
    assert.equal(events.at(-1).remainingSeconds, 12);
    t.mock.timers.tick(11_999);
    assert.equal(requests, 1);
    t.mock.timers.tick(1);
    const result = await pending;
    assert.equal(result.generatedText, 'Non-streamed answer');
    assert.equal(requests, 2);
    assert.equal(events.some((event) => event.type === 'delta'), false);
  });
}

for (const retryAfter of [null, 'invalid']) {
  test(`fully non-streaming RPM with ${retryAfter === null ? 'missing' : 'invalid'} Retry-After fails without retry`, async (t) => {
    let requests = 0;
    const events = [];
    setup(t, async (_url, { method }) => {
      assert.equal(method, 'POST');
      requests++;
      return Response.json({ error: { message: 'Rate limit exceeded' } },
        { status: 429, headers: retryAfter === null ? {} : { 'Retry-After': retryAfter } });
    });
    await assert.rejects(attempt((event) => events.push(event), { compiled: { ...compiled,
      samplers: { stream: false, upstream_non_streaming: true } } }), { httpStatus: 429 });
    t.mock.timers.tick(60_000);
    assert.equal(requests, 1);
    assert.equal(events.some((event) => event.type === 'stream_status'), false);
  });
}

test('fully non-streaming RPM stops after a second 429 even with another Retry-After', async (t) => {
  let requests = 0;
  setup(t, async () => {
    requests++;
    return Response.json({ error: { message: 'Rate limit exceeded' } },
      { status: 429, headers: { 'Retry-After': '12' } });
  });
  const pending = attempt(() => {}, { compiled: { ...compiled,
    samplers: { stream: false, upstream_non_streaming: true } } });
  const rejected = assert.rejects(pending, { httpStatus: 429 });
  await flush();
  t.mock.timers.tick(12_000);
  await rejected;
  t.mock.timers.tick(60_000);
  assert.equal(requests, 2);
});

test('explicit provider non-streaming waits retain their longer limit and do not enable streaming retries', async (t) => {
  let release;
  let providerSignal;
  const events = [];
  setup(t, (_url, { signal }) => { providerSignal = signal; return new Promise((resolve) => { release = resolve; }); });
  const pending = attempt((event) => events.push(event), { compiled: { ...compiled,
    samplers: { stream: false, upstream_non_streaming: true } } });
  await flush();
  t.mock.timers.tick(46000);
  assert.equal(providerSignal.aborted, false);
  release(Response.json({ choices: [{ message: { content: 'Non-streamed answer' } }] }));
  assert.equal((await pending).generatedText, 'Non-streamed answer');
  assert.equal(events.some((event) => event.type === 'stream_status'), false);
});

test('buffered client streaming remains governed by server progress and inactivity timing', async (t) => {
  const events = [];
  setup(t, async (_url, { signal }) => stalledResponse(signal, [eventText(answer('Buffered partial'))]));
  const pending = attempt((event) => events.push(event), { compiled: { ...compiled, samplers: { stream: false } } });
  await flush();
  t.mock.timers.tick(3000);
  const result = await pending;
  assert.equal(result.generatedText, 'Buffered partial');
  assert.equal(result.streamingTimeout.stage, 'inactivity');
  assert.equal(events.some((event) => event.type === 'delta'), false);
});

test('provider DONE closes the reader even when a proxy keeps the SSE connection alive', async (t) => {
  let cancelled = false;
  setup(t, async (_url, { signal }) => stalledResponse(signal, [eventText(answer('Complete')),
    'data: [DONE]\n\n'], () => { cancelled = true; }));
  const result = await attempt(() => {});
  assert.equal(result.generatedText, 'Complete');
  assert.equal(result.streamingTimeout, undefined);
  assert.equal(cancelled, true);
  t.mock.timers.tick(100000);
});

for (const protocol of ['anthropic', 'gemini']) {
  test(`${protocol}: native reasoning counts as progress and survives an inactivity timeout`, async (t) => {
    const chunk = protocol === 'anthropic'
      ? { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'Native thought' } }
      : { candidates: [{ content: { parts: [{ thought: true, text: 'Native thought' }] } }] };
    setup(t, async (_url, { signal }) => stalledResponse(signal, [eventText(chunk)]));
    const pending = attempt(() => {}, { target: { ...target, protocol } });
    await flush();
    t.mock.timers.tick(3000);
    const result = await pending;
    assert.equal(result.generatedReasoning, 'Native thought');
    assert.equal(result.streamingTimeout.stage, 'inactivity');
  });
}

test('a streaming timeout does not trigger Refusal Catcher fallback', async (t) => {
  let requests = 0;
  setup(t, async (_url, { signal }) => {
    requests += 1;
    return stalledResponse(signal);
  });
  fs.writeFileSync(NEXUSTAVERN_CUSTOMIZATION_FILE, JSON.stringify({ chatAndAi: { ...settings, streamingMaxRetries: 0 } }));
  const { NEXUSTAVERN_REFUSAL_FILE } = await import('../server/utils/paths.js');
  fs.writeFileSync(NEXUSTAVERN_REFUSAL_FILE, JSON.stringify({ enabled: true, fallbackEnabled: true,
    fallbackConnectionId: 'missing-fallback', fallbackModelId: 'missing-model', bannedPhrases: ['refuse'] }));
  const pending = streamChatGeneration({ persist: false, cardOverride: { name: 'Character' },
    messagesOverride: [{ role: 'user', text: 'Hello' }], presetOverride: { data: { stream: true }, orderedPrompts: [] } });
  const rejected = assert.rejects(pending, { code: 'STREAM_INITIAL_TIMEOUT' });
  await flush();
  t.mock.timers.tick(2000);
  await rejected;
  assert.equal(requests, 1);
});

test('Refusal Catcher still switches targets once with fresh wait timers and no leaked primary output', async (t) => {
  let requests = 0;
  setup(t, async () => {
    requests += 1;
    return new Response(eventText(answer(requests === 1 ? 'I refuse' : 'Fallback answer')) + 'data: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } });
  });
  const hub = JSON.parse(fs.readFileSync(API_HUB_FILE_PATH, 'utf8'));
  hub.connections.push({ ...hub.connections[0], id: 'fallback-test', name: 'Fallback' });
  fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify(hub));
  const { NEXUSTAVERN_REFUSAL_FILE } = await import('../server/utils/paths.js');
  fs.writeFileSync(NEXUSTAVERN_REFUSAL_FILE, JSON.stringify({ enabled: true, fallbackEnabled: true,
    fallbackConnectionId: 'fallback-test', fallbackModelId: target.modelId, bannedPhrases: ['I refuse'] }));
  const events = [];
  const done = await streamChatGeneration({ persist: false, cardOverride: { name: 'Character' },
    messagesOverride: [{ role: 'user', text: 'Hello' }], presetOverride: { data: { stream: true }, orderedPrompts: [] },
    onEvent: (event) => events.push(event) });
  assert.equal(requests, 2);
  assert.equal(done.text, 'Fallback answer');
  assert.equal(done.api, 'Fallback');
  assert.equal(events.filter((event) => event.type === 'fallback_reset').length, 1);
  assert.equal(events.some((event) => event.textDelta === 'I refuse'), false);
});

test('assistant prefill is emitted once only after real model text, never by a timed-out retry', async (t) => {
  let requests = 0;
  setup(t, async (_url, { signal }) => {
    requests += 1;
    if (requests === 1) return stalledResponse(signal);
    return new Response(eventText({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Answer' } }),
      { headers: { 'content-type': 'text/event-stream' } });
  });
  const events = [];
  const pending = attempt((event) => events.push(event), { target: { ...target, protocol: 'anthropic' },
    compiled: { ...compiled, assistantPrefill: 'Prefix: ' }, refusalConfig: { enabled: true,
      bannedPhrases: ['refuse'], delayMs: 10000, headWindowChars: 1000 } });
  await flush();
  t.mock.timers.tick(2000);
  t.mock.timers.tick(1000);
  await flush();
  t.mock.timers.tick(5000);
  const result = await pending;
  assert.equal(requests, 2);
  assert.equal(result.generatedText, 'Prefix: Answer');
  assert.equal(events.filter((event) => event.textDelta).map((event) => event.textDelta).join(''), 'Prefix: Answer');
});