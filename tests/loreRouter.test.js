import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import http from 'node:http';
import { createLoreRouter, loreRouter } from '../server/services/loreRouter.js';
import { prepareLoreRetrievalContext, scanWorldInfoForPrompt } from '../server/services/worldInfoScanner.js';
import { prepareChatPrompt } from '../server/services/promptPreparation.js';
import { compileChatPrompt } from '../server/services/promptCompiler.js';
import { createApp } from '../server/app.js';
import { API_HUB_FILE_PATH } from '../server/services/apiHubStore.js';
import { readUserSettings, writeUserSettings } from '../server/services/cardStore.js';
import { resolveModelCapabilities } from '../server/services/modelCapabilities.js';
import { buildProviderRequestPayload } from '../server/services/llmProviderAdapters.js';
import { DEFAULT_GEMINI_SAFETY_SETTINGS } from '../src/core/presets/additionalParameters.js';
import { streamChatGeneration } from '../server/services/llmStreamer.js';

const card = { name: 'Fixture', character_book: { name: 'RouterBook', entries: [
  { uid: 1, key: [], content: 'Noelle lives near the river.' },
  { uid: 2, key: [], content: 'Susie guards a hidden tower.' },
  { uid: 3, key: [], disable: true, content: 'Forbidden gate fixture.' },
] } };
const settings = { world_info: { retrieval: { router: { enabled: true }, topK: 1,
  bm25Weight: 0, routerWeight: 1 } } };
const target = { connectionId: 'router-test', modelId: 'synthetic', upstreamModelId: 'synthetic',
  protocol: 'openai', endpointUrl: 'http://127.0.0.1:1/v1/chat/completions' };
const context = (extra = {}) => prepareLoreRetrievalContext({ card, settings, messages: ['Noelle'], ...extra });
const preset = { data: { openai_max_context: 2048, openai_max_tokens: 32 }, orderedPrompts: [
  { identifier: 'main', content: 'Instructions', role: 'system', enabled: true },
  { identifier: 'worldInfoBefore', marker: true, enabled: true },
  { identifier: 'chatHistory', marker: true, enabled: true },
] };
const args = { cardOverride: card, messagesOverride: [{ is_user: true, mes: 'Noelle' }],
  presetOverride: preset, targetModel: target };
const semantic = ({ elapsedMs: _elapsed, ...value }) => value;

test('Router semantic pick passes gates, uses bounded passages and real scanner budget', async () => {
  let calls = 0;
  const router = createLoreRouter({ resolveTarget: () => target, request: async (_target, messages) => {
    calls += 1;
    assert.doesNotMatch(messages[1].content, /Forbidden gate fixture/);
    return '{"ids":[1,2,1,"0"]}';
  } });
  const result = await router.retrieve(context());
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].entryUid, 2);
  assert.equal(result.entries[0].mechanism, 'router');
  const scanned = scanWorldInfoForPrompt({ card, settings, messages: ['Noelle'], maxContextTokens: 2048,
    precomputedLoreRetrieval: result });
  assert.match(scanned.beforeText, /hidden tower/);
  assert.ok(scanned.totalTokens <= scanned.budgetTokens);
  assert.deepEqual(await router.retrieve(context()), result);
  assert.equal(calls, 1);
});

test('cache invalidates for query, full content, gates, model endpoint and topK; LRU holds 32', async () => {
  let calls = 0; let model = target;
  const router = createLoreRouter({ resolveTarget: () => model, request: async () => { calls += 1; return '[0]'; } });
  await router.retrieve(context()); await router.retrieve(context()); assert.equal(calls, 1);
  await router.retrieve(context({ messages: ['Noelle river'] }));
  const edited = structuredClone(card); edited.character_book.entries[0].content += ' Tail edit beyond preview. '.repeat(10);
  await router.retrieve(context({ card: edited }));
  edited.character_book.entries[0].disable = true;
  await router.retrieve(context({ card: edited }));
  model = { ...target, endpointUrl: 'http://localhost:2/chat/completions' };
  await router.retrieve(context());
  await router.retrieve({ ...context(), topK: 2 });
  assert.equal(calls, 6);
  for (let index = 0; index < 33; index += 1) await router.retrieve(context({ messages: [`Noelle ${index}`] }));
  assert.equal(router.cacheSize, 32);
  router.clear(); assert.equal(router.cacheSize, 0);
});

for (const raw of ['nonsense', '{"ids":[]}', '{"ids":[99,"0"]}', 'x'.repeat(65537)]) {
  test(`invalid/empty response falls back without caching (${raw.slice(0, 24)})`, async () => {
    let calls = 0; const warnings = [];
    const router = createLoreRouter({ resolveTarget: () => target, warn: (message) => warnings.push(message),
      request: async () => { calls += 1; return raw; } });
    assert.equal(await router.retrieve(context()), null);
    assert.equal(await router.retrieve(context()), null);
    assert.equal(router.cacheSize, 0); assert.equal(calls, 2); assert.equal(warnings.length, 2);
  });
}

test('unavailable provider and network failures fall back without changing settings', async () => {
  const before = JSON.stringify(settings);
  for (const dependencies of [ { resolveTarget() { throw new Error('unavailable'); } },
    { resolveTarget: () => target, request: async () => { throw new Error('network'); } } ]) {
    const router = createLoreRouter({ ...dependencies, warn() {} });
    assert.equal(await router.retrieve(context()), null);
  }
  assert.equal(JSON.stringify(settings), before);
});

test('timeout bounds even a noncooperative request and propagates abort to transport', async () => {
  let active; const warnings = [];
  const router = createLoreRouter({ timeoutMs: 15, resolveTarget: () => target, warn: (message) => warnings.push(message),
    request: async (_target, _messages, signal) => { active = signal; return new Promise(() => {}); } });
  assert.equal(await router.retrieve(context()), null);
  assert.equal(active.aborted, true); assert.match(warnings[0], /timeout/); assert.equal(router.cacheSize, 0);
});

test('caller cancellation and stale ownership propagate instead of falling back/caching', async () => {
  const controller = new AbortController(); let release; let active;
  const router = createLoreRouter({ resolveTarget: () => target, warn() { assert.fail('no fallback warning'); },
    request: (_target, _messages, signal) => { active = signal; return new Promise((resolve) => { release = resolve; }); } });
  const pending = router.retrieve(context(), { signal: controller.signal });
  controller.abort(); await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(active.aborted, true); release('[0]'); assert.equal(router.cacheSize, 0);
  let current = true;
  const stale = router.retrieve(context(), { assertCurrent() { if (!current) throw new Error('stale'); } });
  current = false; release('[0]'); await assert.rejects(stale, /stale/);
  assert.equal(router.cacheSize, 0);
});

test('disabled retrieval, disabled Router and zero weight do not resolve/contact providers', async () => {
  const router = createLoreRouter({ resolveTarget() { assert.fail('disabled target resolution'); } });
  for (const retrieval of [{ enabled: false, router: { enabled: true } }, { router: { enabled: false } },
    { router: { enabled: true }, routerWeight: 0 }]) {
    assert.equal(await router.retrieve(context({ settings: { world_info: { retrieval } } })), null);
  }
});

test('RRF merges lexical and Router rankings without bypassing disabled entries', async () => {
  const router = createLoreRouter({ resolveTarget: () => target, request: async () => '[1,0,2]' });
  const result = await router.retrieve(context({ settings: { world_info: { retrieval: {
    router: { enabled: true }, topK: 2, bm25Weight: 1, routerWeight: 1 } } } }));
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].entryUid, 1);
  assert.equal(result.entries[0].mechanism, 'bm25+router');
  assert.equal(result.entries[1].mechanism, 'router');
});

test('real async compiler fallback preserves baseline and rejects caller precomputed lore', async () => {
  const previous = readUserSettings();
  try {
    await writeUserSettings({ ...previous, ...settings });
    const baseline = compileChatPrompt(args);
    let calls = 0;
    const prepared = await prepareChatPrompt({ ...args, precomputedLoreRetrieval: { entries: [{ text: 'UNTRUSTED' }] } }, {
      prepareLore: async (ctx) => { calls += 1; assert.equal(ctx.messages.at(-1).rawContent, 'Noelle'); return null; },
    });
    assert.equal(calls, 1);
    assert.deepEqual(prepared.messages, baseline.messages);
    assert.deepEqual(prepared.loreRetrievalDiagnostics, baseline.loreRetrievalDiagnostics);
    await writeUserSettings({ ...previous, world_info: { retrieval: { enabled: false } } });
    const disabled = await prepareChatPrompt(args, { prepareLore() { assert.fail('disabled preparation'); } });
    assert.deepEqual(disabled.messages, compileChatPrompt(args).messages);
  } finally { await writeUserSettings(previous); }
});

for (const protocol of ['openai', 'anthropic', 'gemini']) test(`${protocol}: real adapter uses nonstream bounded Router payload`, async (t) => {
  const previous = readUserSettings(); const hub = fs.existsSync(API_HUB_FILE_PATH) ? fs.readFileSync(API_HUB_FILE_PATH) : null;
  try {
    await writeUserSettings({ ...previous, ...settings });
    fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify({ version: 3, activeConnectionId: target.connectionId,
      activeModelId: target.modelId, connections: [{ id: target.connectionId, name: 'Synthetic', type: 'custom_endpoint',
        endpointMode: 'oai_compatible', baseUrl: 'http://127.0.0.1:1/v1', keys: [],
        manualModels: [{ id: target.modelId, protocol }] }] }));
    loreRouter.clear(); let calls = 0;
    t.mock.method(globalThis, 'fetch', async (_url, request) => {
      calls += 1; const payload = JSON.parse(request.body);
      assert.ok(request.signal); assert.equal(payload.stream, protocol === 'gemini' ? undefined : false);
      const json = protocol === 'anthropic' ? { content: [{ type: 'text', text: '[1]' }] }
        : protocol === 'gemini' ? { candidates: [{ content: { parts: [{ text: '[1]' }] } }] }
          : { choices: [{ message: { content: '[1]' } }] };
      return new Response(JSON.stringify(json), { headers: { 'content-type': 'application/json' } });
    });
    // Exercise transport and protocol decoding directly with the resolved target override.
    const router = createLoreRouter({ resolveTarget: () => ({ ...target, protocol }) });
    const result = await router.retrieve(context());
    assert.equal(result.entries[0].entryUid, 2); assert.equal(calls, 1);
    const caps = resolveModelCapabilities({ modelId: 'synthetic', protocol });
    const payload = buildProviderRequestPayload({ ...target, protocol }, { messages: [{ role: 'user', content: 'pick' }],
      samplers: { max_tokens: 256, temperature: 0, stream: false, upstream_non_streaming: true } }, caps);
    assert.equal(payload._upstreamStream, false);
    assert.equal(protocol === 'gemini' ? payload.generationConfig.maxOutputTokens : payload.max_tokens, 256);
    if (protocol === 'gemini') assert.deepEqual(payload.safetySettings, DEFAULT_GEMINI_SAFETY_SETTINGS);
  } finally {
    loreRouter.clear(); await writeUserSettings(previous);
    if (hub) fs.writeFileSync(API_HUB_FILE_PATH, hub); else fs.rmSync(API_HUB_FILE_PATH, { force: true });
  }
});

test('actual HTTP dry-run and async send preparation reuse Router cache and obey budget', async (t) => {
  const previous = readUserSettings(); const hub = fs.existsSync(API_HUB_FILE_PATH) ? fs.readFileSync(API_HUB_FILE_PATH) : null;
  const app = createApp(); const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  try {
    await writeUserSettings({ ...previous, ...settings });
    fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify({ version: 3, activeConnectionId: target.connectionId,
      activeModelId: target.modelId, connections: [{ id: target.connectionId, name: 'Synthetic', type: 'custom_endpoint',
        baseUrl: 'http://127.0.0.1:1/v1', keys: [], manualModels: [{ id: target.modelId }] }] }));
    loreRouter.clear(); let calls = 0; const originalFetch = globalThis.fetch;
    let generationPayload;
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      if (String(url).includes('/api/hub/dry-run')) return originalFetch(url, options);
      const payload = JSON.parse(options.body);
      if (payload.stream) {
        generationPayload = payload;
        return new Response('data: {"choices":[{"delta":{"content":"Synthetic reply"}}]}\n\ndata: [DONE]\n\n',
          { headers: { 'content-type': 'text/event-stream' } });
      }
      calls += 1;
      assert.equal(payload.stream, false); assert.equal(payload.max_tokens, 256); assert.equal(payload.temperature, 0);
      return new Response('{"choices":[{"message":{"content":"[1]"}}]}', { headers: { 'content-type': 'application/json' } });
    });
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/hub/dry-run`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args),
    });
    assert.equal(response.status, 200); const preview = await response.json();
    assert.equal(preview.ok, true); assert.equal(preview.worldInfoInfo.entries[0].uid, 2);
    const send = await prepareChatPrompt(args);
    assert.deepEqual(send.messages, preview.messages); assert.equal(calls, 1);
    assert.ok(send.stats.totalTokens <= send.stats.tokenBudget);
    assert.deepEqual(semantic(await prepareChatPrompt(args)), semantic(send));
    t.mock.method(console, 'log', () => {});
    const generated = await streamChatGeneration({ ...args, persist: false });
    assert.equal(generated.text, 'Synthetic reply'); assert.equal(calls, 1);
    assert.match(JSON.stringify(generationPayload.messages), /hidden tower/);
  } finally {
    loreRouter.clear(); await writeUserSettings(previous);
    if (hub) fs.writeFileSync(API_HUB_FILE_PATH, hub); else fs.rmSync(API_HUB_FILE_PATH, { force: true });
  }
});

test('dedicated Router resolves its own model and never falls back to the active connection', async (t) => {
  const hub = fs.existsSync(API_HUB_FILE_PATH) ? fs.readFileSync(API_HUB_FILE_PATH) : null;
  try {
    fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify({ version: 3, activeConnectionId: 'main', activeModelId: 'costly',
      connections: ['main', 'dedicated'].map((id) => ({ id, name: id, type: 'custom_endpoint',
        baseUrl: 'http://127.0.0.1:1/v1', keys: [], manualModels: [{ id: id === 'main' ? 'costly' : 'small' }] })) }));
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async (_url, request) => {
      calls += 1; assert.equal(JSON.parse(request.body).model, 'small');
      return new Response('{"choices":[{"message":{"content":"[0]"}}]}');
    });
    const router = createLoreRouter({ warn() {} });
    const ctx = context({ settings: { world_info: { retrieval: { router: { enabled: true, useMainModel: false,
      connectionId: 'dedicated', modelId: 'small' } } } } });
    assert.ok(await router.retrieve(ctx)); assert.equal(calls, 1);
    ctx.retrievalSettings.router.connectionId = 'missing';
    assert.equal(await router.retrieve(ctx), null); assert.equal(calls, 1);
  } finally {
    if (hub) fs.writeFileSync(API_HUB_FILE_PATH, hub); else fs.rmSync(API_HUB_FILE_PATH, { force: true });
  }
});

test('actual adapter cancellation interrupts stalled response body and leaves cache empty', async (t) => {
  const hub = fs.existsSync(API_HUB_FILE_PATH) ? fs.readFileSync(API_HUB_FILE_PATH) : null;
  try {
    fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify({ version: 3, activeConnectionId: target.connectionId,
      activeModelId: target.modelId, connections: [{ id: target.connectionId, name: 'Synthetic', type: 'custom_endpoint',
        baseUrl: 'http://127.0.0.1:1/v1', keys: [], manualModels: [{ id: target.modelId }] }] }));
    let started; const entered = new Promise((resolve) => { started = resolve; }); let activeSignal;
    t.mock.method(globalThis, 'fetch', async (_url, request) => {
      activeSignal = request.signal;
      return new Response(new ReadableStream({ start(controller) {
        request.signal.addEventListener('abort', () => controller.error(new DOMException('cancelled', 'AbortError')), { once: true });
        started();
      } }));
    });
    const controller = new AbortController(); const router = createLoreRouter();
    const pending = router.retrieve(context(), { signal: controller.signal });
    await entered; controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(activeSignal.aborted, true); assert.equal(router.cacheSize, 0);
  } finally {
    if (hub) fs.writeFileSync(API_HUB_FILE_PATH, hub); else fs.rmSync(API_HUB_FILE_PATH, { force: true });
  }
});