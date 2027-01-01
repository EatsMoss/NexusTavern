import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createToolRegistry } from '../src/core/tools/registry.js';
import { resolveWebSearchMode, nextWebSearchMode, webSearchModePatch } from '../src/core/tools/webMode.js';
import { attachWebFetchRuntime, createWebFetchRuntime } from '../server/services/webFetchRuntime.js';
import { createToolExecution, sumToolTurnUsage } from '../server/services/toolExecution.js';
import { buildProviderRequestPayload } from '../server/services/llmProviderAdapters.js';
import { resolveModelCapabilities } from '../server/services/modelCapabilities.js';
import { compileChatPrompt } from '../server/services/promptCompiler.js';
import { createToolTurnTransport } from '../server/services/toolTurnTransport.js';
import { createOrGetGenerationSession, shutdownGenerationSessions, getGenerationSession } from '../server/services/generationSessionHub.js';
import fs from 'node:fs';
import path from 'node:path';
import { streamChatGeneration } from '../server/services/llmStreamer.js';
import { API_HUB_FILE_PATH } from '../server/services/apiHubStore.js';
import { ensureUserDirectories, NEXUSTAVERN_DIR, NEXUSTAVERN_REFUSAL_FILE } from '../server/utils/paths.js';
import { importPresetsToCategory, exportPresetByName, getPresetByName } from '../server/services/presetStore.js';
import { buildCompactOpenaiPresetDraft, applyOpenaiPresetDraftToDiskPreset } from '../src/core/presets/presetDraftHelpers.js';
import { GENERATE_IMAGE_TOOL } from '../src/core/tools/imageTool.js';
import { applyApplicationToolPolicy } from '../src/core/tools/settings.js';
import { patchGlobalGenerationSettings } from '../server/services/generationSettingsStore.js';

const success = (url, text = 'Source text') => ({ status: 'success', url, title: 'Source', text, links: [], truncated: false });
const emptyRuntime = () => ({ registry: createToolRegistry(), handlers: new Map() });
const enabledTools = { read: async () => ({ enabled: true }) };
const compiled = (mode) => ({ samplers: { web_search_mode: mode } });
const call = (id) => ({ id, wireId: id, name: 'fetch_web_content', arguments: { url: `https://example.org/${id}` } });
const turn = (calls) => ({ calls, text: '', blocks: calls.map((item) => ({ type: 'tool_use', id: item.id, name: item.name, input: item.arguments })),
  parts: calls.map((item) => ({ functionCall: { id: item.id, name: item.name, args: item.arguments }, thoughtSignature: 'signed-source' })),
  tokenUsage: { promptTokens: 10, completionTokens: 2 } });

test('web mode migration fails closed and cycles without granting application tools', () => {
  assert.equal(resolveWebSearchMode({}), 'off');
  assert.equal(resolveWebSearchMode({ enable_web_search: true }), 'native');
  assert.equal(resolveWebSearchMode({ enable_web_search: false }), 'off');
  for (const invalid of [null, '', true, 'fetch', 123]) assert.equal(resolveWebSearchMode({ web_search_mode: invalid, enable_web_search: true }), 'off');
  for (const mode of ['off', 'native', 'custom']) {
    assert.equal(resolveWebSearchMode(webSearchModePatch(mode)), mode);
    assert.equal(webSearchModePatch(mode).enable_web_search, mode === 'native');
  }
  assert.equal(nextWebSearchMode('off'), 'native'); assert.equal(nextWebSearchMode('native'), 'custom'); assert.equal(nextWebSearchMode('custom'), 'off');
});

test('compiler maps global legacy and explicit mode consistently', async () => {
  for (const data of [{ enable_web_search: true }, webSearchModePatch('custom'), { web_search_mode: 'broken', enable_web_search: true }]) {
    await patchGlobalGenerationSettings(webSearchModePatch(resolveWebSearchMode(data)));
    const result = compileChatPrompt({ cardOverride: { name: 'Fixture', first_mes: '' }, messagesOverride: [],
      presetOverride: { data, orderedPrompts: [] }, recapOverride: { enabled: false } });
    assert.equal(result.samplers.web_search_mode, resolveWebSearchMode(data));
    assert.equal(result.samplers.enable_web_search, resolveWebSearchMode(data) === 'native');
  }
});

test('web modes survive preset import/export and draft restoration without migrating legacy files', async () => {
  ensureUserDirectories();
  const cases = [{ enable_web_search: true }, { enable_web_search: false }, ...['off', 'native', 'custom'].map(webSearchModePatch),
    { web_search_mode: 'invalid', enable_web_search: true }];
  for (const [index, data] of cases.entries()) {
    const name = `Web Mode Roundtrip ${index}`;
    await importPresetsToCategory('openai', [{ name, data: { ...data, temperature: 0.7, prompts: [], prompt_order: [] } }]);
    const exported = exportPresetByName('openai', name);
    assert.equal(resolveWebSearchMode(exported.data), 'off');
    assert.equal(Object.hasOwn(exported.data, 'web_search_mode'), false);
    assert.equal(exported.data.enable_web_search, undefined);
    await importPresetsToCategory('openai', [{ name: `${name} Reimported`, data: JSON.parse(JSON.stringify(exported.data)) }]);
    const disk = getPresetByName('openai', `${name} Reimported`);
    const draft = JSON.parse(JSON.stringify(buildCompactOpenaiPresetDraft({ ...disk, data: { ...disk.data, ...webSearchModePatch('custom') } })));
    const restored = applyOpenaiPresetDraftToDiskPreset(disk, draft);
    assert.equal(resolveWebSearchMode(restored.data), 'off');
    assert.equal(resolveWebSearchMode(disk.data), 'off');
    assert.equal(restored.data.temperature, 0.7);
  }
});

test('native provider search remains unchanged and off adds no fetch or hosted search', () => {
  for (const protocol of ['openai', 'anthropic', 'gemini']) {
    const target = { protocol, upstreamModelId: protocol === 'anthropic' ? 'claude-sonnet-4' : protocol === 'gemini' ? 'gemini-2.5-pro' : 'gpt-4o',
      endpointUrl: protocol === 'openai' ? 'https://openrouter.ai/api/v1/chat/completions' : 'https://provider.example/' };
    target.modelId = target.upstreamModelId;
    const caps = resolveModelCapabilities(target);
    const build = (data) => buildProviderRequestPayload(target, { messages: [{ role: 'user', content: 'Question' }], samplers: { stream: true, ...data } }, caps);
    const native = build(webSearchModePatch('native'));
    assert.deepEqual(native, build({ enable_web_search: true }));
    if (protocol === 'openai') assert.deepEqual(native.plugins, [{ id: 'web' }]);
    if (protocol === 'anthropic') assert.equal(native.tools[0].type, 'web_search_20250305');
    if (protocol === 'gemini') assert.deepEqual(native.tools, [{ google_search: {} }]);
    const off = build(webSearchModePatch('off'));
    assert.equal(off.tools, undefined); assert.equal(off.plugins, undefined);
    assert.deepEqual(off, build({ enable_web_search: false }));
  }
});

test('fetch attachment preserves image/plugin validation, handlers and permission checks', async () => {
  const plugin = { name: 'pl_fixture__recall', description: 'Recall fixture context.', parameters: { type: 'object', properties: {} },
    validateArguments: (args) => { if (Object.keys(args).length) throw new Error('Invalid plugin arguments'); return args; } };
  for (const mode of ['off', 'native', 'custom']) {
    const authorized = []; let granted = true;
    const imageHandler = async () => ({ status: 'success' });
    const pluginHandler = async () => ({ status: 'success' });
    const runtime = { registry: createToolRegistry([GENERATE_IMAGE_TOOL, plugin]),
      handlers: new Map([['generate_image', imageHandler], [plugin.name, pluginHandler]]),
      authorize: (name) => { authorized.push(name); if (!granted) throw new Error('Permission revoked'); } };
    await attachWebFetchRuntime(runtime, { compiled: compiled(mode), tools: enabledTools });
    assert.deepEqual(runtime.getDefinitions().map((tool) => tool.name), ['generate_image', plugin.name, ...(mode === 'custom' ? ['fetch_web_content'] : [])]);
    assert.equal(runtime.handlers.get('generate_image'), imageHandler); assert.equal(runtime.handlers.get(plugin.name), pluginHandler);
    assert.throws(() => runtime.registry.validateCall({ id: 'image', name: 'generate_image', arguments: {} }), /positive prompt/);
    assert.throws(() => runtime.registry.validateCall({ id: 'plugin', name: plugin.name, arguments: { extra: true } }), /Invalid plugin/);
    await runtime.authorize('generate_image'); await runtime.authorize(plugin.name);
    assert.deepEqual(authorized, ['generate_image', plugin.name]);
    granted = false;
    await assert.rejects(runtime.authorize('generate_image'), /revoked/); await assert.rejects(runtime.authorize(plugin.name), /revoked/);
    if (mode === 'custom') await assert.doesNotReject(runtime.authorize('fetch_web_content'));
    else await assert.rejects(runtime.authorize('fetch_web_content'), /disabled/);
  }
});

test('custom mode strips injected native search on all provider payloads', () => {
  for (const protocol of ['openai', 'anthropic', 'gemini']) {
    const target = { protocol, upstreamModelId: protocol === 'anthropic' ? 'claude-sonnet-4' : protocol === 'gemini' ? 'gemini-2.5-pro' : 'gpt-4o', endpointUrl: 'https://openrouter.ai/api/v1/chat/completions' };
    const caps = resolveModelCapabilities(target);
    const request = { ...compiled('custom'), messages: [{ role: 'user', content: 'Read source' }],
      samplers: { ...compiled('custom').samplers, enable_web_search: true, stream: true,
        custom_include_body: JSON.stringify({ tools: [{ type: 'web_search_preview' }, { type: 'web_search_20250305', name: 'web_search' },
          { google_search: {} }, { googleSearchRetrieval: {} }], plugins: [{ id: 'web' }, { id: 'other' }], web_search_options: {}, search_parameters: {} }) } };
    const payload = buildProviderRequestPayload(target, request, caps);
    assert.equal(payload.tools, undefined); assert.deepEqual(payload.plugins, [{ id: 'other' }]);
    assert.equal(payload.web_search_options, undefined); assert.equal(payload.search_parameters, undefined);
  }
});

test('fetch web mode permissions are rechecked at execution', async () => {
  let mode = 'custom'; let reads = 0;
  const runtime = createWebFetchRuntime({ getMode: () => mode, service: { fetchContent: async (args) => { reads++; return success(args.url); } } });
  mode = 'off'; assert.throws(runtime.authorize, /disabled/);
  await assert.rejects(runtime.handlers.get('fetch_web_content')({ url: 'https://example.org' }, {}), /disabled/);
  assert.equal(reads, 0);
  for (const value of ['native', 'off']) {
    const empty = emptyRuntime(); await attachWebFetchRuntime(empty, { compiled: compiled(value), tools: enabledTools });
    assert.equal(empty.registry.list().length, 0); assert.equal(empty.handlers.size, 0);
  }
});

test('Tools off blocks fetch admission and revocation blocks authorization and handler execution', async () => {
  let enabled = false; let reads = 0;
  const tools = { read: async () => ({ enabled }) };
  const options = { tools, compiled: compiled('custom'), service: { fetchContent: async ({ url }) => { reads++; return success(url); } } };
  const disabled = emptyRuntime();
  await attachWebFetchRuntime(disabled, options);
  assert.deepEqual(disabled.getDefinitions(), []);
  assert.equal(disabled.handlers.has('fetch_web_content'), false);
  await assert.rejects(disabled.authorize('fetch_web_content'), /Tools are off/);
  assert.equal(options.compiled.samplers.web_search_mode, 'custom');
  enabled = true;
  const runtime = emptyRuntime();
  await attachWebFetchRuntime(runtime, options);
  assert.equal(runtime.getDefinitions()[0].name, 'fetch_web_content');
  enabled = false;
  await assert.rejects(runtime.authorize('fetch_web_content'), /Tools are off/);
  await assert.rejects(runtime.handlers.get('fetch_web_content')({ url: 'https://example.org' }, {}), /Tools are off/);
  assert.equal(reads, 0);
});

test('Tools off omits function tools but preserves native search across provider protocols', async () => {
  for (const protocol of ['openai', 'anthropic', 'gemini']) {
    const target = { protocol, upstreamModelId: protocol === 'anthropic' ? 'claude-sonnet-4' : protocol === 'gemini' ? 'gemini-2.5-pro' : 'gpt-4o',
      endpointUrl: protocol === 'openai' ? 'https://openrouter.ai/api/v1/chat/completions' : 'https://provider.example/' };
    target.modelId = target.upstreamModelId;
    for (const mode of ['off', 'custom', 'native']) {
      const request = { messages: [{ role: 'user', content: 'Question' }], samplers: { stream: true, ...webSearchModePatch(mode) } };
      const runtime = emptyRuntime();
      await attachWebFetchRuntime(runtime, { compiled: request, tools: { read: async () => ({ enabled: false }) } });
      assert.deepEqual(runtime.getDefinitions(), []);
      const payload = buildProviderRequestPayload(target, request, resolveModelCapabilities(target));
      const native = structuredClone(payload);
      applyApplicationToolPolicy(payload, protocol, runtime.getDefinitions(), false);
      if (mode === 'native') assert.deepEqual(payload, native);
      else {
        assert.equal(Object.hasOwn(payload, 'tools'), false);
        assert.equal(Object.hasOwn(payload, 'tool_choice'), false);
        assert.equal(payload.plugins, undefined);
      }
    }
  }
});

for (const protocol of ['openai', 'anthropic', 'gemini']) test(`${protocol}: sequential fetch, replay, source continuation, soft budget and billed usage`, async () => {
  const runtime = emptyRuntime(); const events = []; const readUrls = []; let inFlight = 0;
  await attachWebFetchRuntime(runtime, { tools: enabledTools, requestId: 'generation', compiled: compiled('custom'), onEvent: (event) => events.push(event),
    service: { fetchContent: async ({ url }) => { assert.equal(inFlight++, 0); await Promise.resolve(); readUrls.push(url); inFlight--; return success(url); } } });
  const key = protocol === 'gemini' ? 'contents' : 'messages'; let round = 0;
  const payload = { [key]: [] }; const requests = [];
  const batches = [[call('one'), call('two')], [call('one')], [call('three'), call('four'), call('five')]];
  const result = await createToolExecution(runtime).run({ protocol, payload, enabled: true, requestTurn: async ({ payload: current }) => {
    requests.push(current); return round < batches.length ? turn(batches[round++]) : { ...turn([]), text: 'Final source-based answer' };
  } });
  assert.equal(readUrls.length, 4); assert.equal(events.length, 8);
  assert.equal(requests.at(-1).tools, undefined);
  assert.equal(result.transcript[2].results[2].output.code, 'web_budget');
  assert.equal(result.turn.text, 'Final source-based answer'); assert.deepEqual(payload, { [key]: [] });
  assert.deepEqual(result.transcript[0].results[0], result.transcript[1].results[0]);
  assert.equal(sumToolTurnUsage([...result.transcript.map((entry) => entry.turn), result.turn]).promptTokens, 40);
  if (protocol === 'gemini') assert.equal(requests[1].contents[0].parts[0].thoughtSignature, 'signed-source');
  if (protocol === 'anthropic') assert.equal(requests[1].messages[1].content[0].tool_use_id, 'one');
  if (protocol === 'openai') assert.match(requests[1].messages[1].content, /Source text/);
});

test('web context total is bounded and budget survives separate execution attempts', async () => {
  const runtime = createWebFetchRuntime({ getMode: () => 'custom', service: { fetchContent: async ({ url }) => success(url, '\\'.repeat(12000)) } });
  const handler = runtime.handlers.get('fetch_web_content'); let bytes = 0;
  for (let index = 0; index < 4; index++) {
    const output = await handler({ url: 'https://example.org' }, { callId: String(index) });
    if (output.status === 'success') bytes += Buffer.byteLength(JSON.stringify(output));
  }
  assert.ok(bytes <= 65536); assert.equal(runtime.available(), false);
  assert.equal((await handler({ url: 'https://example.org' }, {})).code, 'web_budget');
});

test('Stop cancels reading and ignores late results, without requesting continuation', async () => {
  const runtime = emptyRuntime(); const events = []; let release; let announce;
  const started = new Promise((resolve) => { announce = resolve; });
  await attachWebFetchRuntime(runtime, { tools: enabledTools, requestId: 'stopped-generation', compiled: compiled('custom'), onEvent: (event) => events.push(event),
    service: { fetchContent: async (_args, { signal }) => { announce(signal); return new Promise((resolve) => { release = resolve; }); } } });
  const controller = new AbortController(); let turns = 0;
  const run = createToolExecution(runtime).run({ protocol: 'openai', payload: { messages: [] }, enabled: true, signal: controller.signal,
    requestTurn: async () => { turns++; return turn([call('one')]); } });
  const signal = await started; controller.abort(); await assert.rejects(run, { name: 'AbortError' });
  assert.equal(signal.aborted, true); release(success('https://example.org')); await new Promise((resolve) => setImmediate(resolve));
  assert.equal(turns, 1); assert.equal(events.length, 1); assert.equal(events[0].status, 'reading');
});

for (const protocol of ['openai', 'anthropic', 'gemini']) for (const streaming of [true, false]) {
  test(`${protocol}: fetch continuations through ${streaming ? 'SSE' : 'JSON'} transport`, async () => {
    const runtime = emptyRuntime(); const item = call('wire-one');
    await attachWebFetchRuntime(runtime, { tools: enabledTools, compiled: compiled('custom'), service: { fetchContent: async ({ url }) => success(url) } });
    const requests = []; let round = 0;
    const transport = createToolTurnTransport({ target: { protocol }, openStream: async (_target, payload) => {
      requests.push(payload); const first = round++ === 0;
      let event;
      if (protocol === 'openai') event = { choices: [{ index: 0, message: { content: first ? '' : 'Final answer',
        ...(first ? { tool_calls: [{ id: item.id, type: 'function', function: { name: item.name, arguments: JSON.stringify(item.arguments) } }] } : {}) },
        finish_reason: first ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2 } };
      else if (protocol === 'anthropic') event = { content: first ? turn([item]).blocks : [{ type: 'text', text: 'Final answer' }],
        stop_reason: first ? 'tool_use' : 'end_turn', usage: { input_tokens: 10, output_tokens: 2 } };
      else event = { candidates: [{ content: { parts: first ? turn([item]).parts : [{ text: 'Final answer' }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2 } };
      let res;
      if (!streaming) res = Response.json(event);
      else if (protocol === 'anthropic') {
        const events = [{ type: 'message_start', message: { usage: { input_tokens: 10 } } },
          { type: 'content_block_start', index: 0, content_block: event.content[0] },
          { type: 'message_delta', delta: { stop_reason: event.stop_reason }, usage: { output_tokens: 2 } }, { type: 'message_stop' }];
        res = new Response(events.map((value) => `data: ${JSON.stringify(value)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
      } else res = new Response(`data: ${JSON.stringify(event)}\n\n${protocol === 'openai' ? 'data: [DONE]\n\n' : ''}`, { headers: { 'content-type': 'text/event-stream' } });
      return { res };
    } });
    const result = await createToolExecution(runtime).run({ protocol, enabled: true,
      payload: { [protocol === 'gemini' ? 'contents' : 'messages']: [] }, requestTurn: transport });
    assert.equal(requests.length, 2); assert.equal(result.turn.text, 'Final answer');
    assert.match(JSON.stringify(requests[1]), /Source text/);
    assert.equal(sumToolTurnUsage([...result.transcript.map((entry) => entry.turn), result.turn]).promptTokens, 20);
  });
}

test('server session shutdown aborts fetch and waits for tool work without late continuation', async () => {
  const requestId = 'web-fetch-shutdown-fixture';
  const { session } = createOrGetGenerationSession(requestId);
  const runtime = emptyRuntime(); let announce; let turns = 0;
  const started = new Promise((resolve) => { announce = resolve; });
  await attachWebFetchRuntime(runtime, { tools: enabledTools, requestId, compiled: compiled('custom'), service: { fetchContent: async (_args, { signal }) => {
    announce(); return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')), { once: true }));
  } } });
  session.work = createToolExecution(runtime).run({ protocol: 'openai', payload: { messages: [] }, enabled: true,
    signal: session.abortCtrl.signal, requestTurn: async () => { turns++; return turn([call('shutdown')]); } });
  const rejected = assert.rejects(session.work, { name: 'AbortError' });
  await started; await shutdownGenerationSessions(); await rejected;
  assert.equal(session.abortCtrl.signal.aborted, true); assert.equal(turns, 1); assert.equal(getGenerationSession(requestId), null);
});

for (const streaming of [true, false]) for (const enabled of [true, false]) test(`actual chat ${streaming ? 'streaming' : 'non-streaming'} with Tools ${enabled ? 'on uses fetch' : 'off omits tools'}`, async (t) => {
  ensureUserDirectories();
  fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify({ version: 3, activeConnectionId: 'web-fixture', activeModelId: 'synthetic',
    connections: [{ id: 'web-fixture', name: 'Synthetic', type: 'custom_endpoint', baseUrl: 'http://127.0.0.1:1/v1', keys: [],
      manualModels: [{ id: 'synthetic', name: 'Synthetic' }] }] }));
  fs.writeFileSync(path.join(NEXUSTAVERN_DIR, 'tools.json'), JSON.stringify({ enabled }));
  fs.writeFileSync(NEXUSTAVERN_REFUSAL_FILE, '{"schemaVersion":2,"enabled":false}');
  await patchGlobalGenerationSettings({ ...webSearchModePatch('custom'), stream_openai: streaming, upstream_non_streaming: !streaming,
    custom_include_body: '{"plugins":[{"id":"web"}],"tools":[{"type":"function","function":{"name":"injected"}}],"tool_choice":"auto"}' });
  const requests = []; const events = [];
  t.mock.method(console, 'log', () => {});
  t.mock.method(globalThis, 'fetch', async (_url, request) => {
    const payload = JSON.parse(request.body); requests.push(payload);
    if (enabled) assert.deepEqual(payload.tools.map((tool) => tool.function.name), ['fetch_web_content']);
    else {
      assert.equal(Object.hasOwn(payload, 'tools'), false);
      assert.equal(Object.hasOwn(payload, 'tool_choice'), false);
      assert.equal(Object.hasOwn(payload, 'functions'), false);
    }
    assert.equal(payload.plugins, undefined);
    const message = enabled && requests.length === 1 ? { tool_calls: [{ index: 0, id: 'denied', type: 'function',
      function: { name: 'fetch_web_content', arguments: '{"url":"http://127.0.0.1/"}' } }] } : { content: 'The source could not be read.' };
    const event = { choices: [{ index: 0, [streaming ? 'delta' : 'message']: message, finish_reason: enabled && requests.length === 1 ? 'tool_calls' : 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 2 } };
    return streaming ? new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } }) : Response.json(event);
  });
  const result = await streamChatGeneration({ requestId: `actual-fetch-${streaming}`, persist: false,
    cardOverride: { name: 'Fixture' }, messagesOverride: [{ is_user: true, mes: 'Read this URL' }],
    presetOverride: { data: { ...webSearchModePatch('custom'), openai_max_context: 2048, openai_max_tokens: 32,
      stream_openai: streaming, upstream_non_streaming: !streaming, custom_include_body: '{"plugins":[{"id":"web"}],"tools":[{"type":"function","function":{"name":"injected"}}],"tool_choice":"auto"}' },
      orderedPrompts: [{ identifier: 'chatHistory', marker: true, enabled: true }] }, onEvent: (event) => events.push(event) });
  assert.equal(requests.length, enabled ? 2 : 1);
  if (enabled) assert.match(JSON.stringify(requests[1].messages), /url_denied/);
  assert.equal(result.text, 'The source could not be read.'); assert.equal(result.tokenUsage.promptTokens, enabled ? 20 : 10);
  assert.deepEqual(events.filter((event) => event.type === 'web_fetch').map((event) => event.status), enabled ? ['reading', 'failed'] : []);
});