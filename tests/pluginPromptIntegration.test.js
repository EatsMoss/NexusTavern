import { patchGlobalGenerationSettings } from '../server/services/generationSettingsStore.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../server/app.js';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { createPluginContributionHost } from '../src/core/plugins/contributions.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { prepareChatPrompt } from '../server/services/promptPreparation.js';
import { compileChatPrompt } from '../server/services/promptCompiler.js';
import { estimateTokens } from '../server/services/macroResolver.js';
import { pluginContributions } from '../server/services/pluginContributions.js';
import { streamChatGeneration } from '../server/services/llmStreamer.js';
import { API_HUB_FILE_PATH } from '../server/services/apiHubStore.js';
import { DEFAULT_USER_DIR, NEXUSTAVERN_DIR, NEXUSTAVERN_REFUSAL_FILE, NEXUSTAVERN_CUSTOMIZATION_FILE,
  ensureUserDirectories } from '../server/utils/paths.js';
import { writeParsedJsonlChat, readParsedJsonlChat } from '../server/services/chatJsonlCodec.js';
import { appendChatMessage, patchChatMessage } from '../server/services/chatMutations.js';
import { buildProviderRequestPayload } from '../server/services/llmProviderAdapters.js';
import { resolveModelCapabilities } from '../server/services/modelCapabilities.js';
import { manifest, createMemoryContribution } from '../tools/plugin-examples/memory-contribution/index.js';

const preset = { data: { openai_max_context: 2048, openai_max_tokens: 32, squash_system_messages: false },
  orderedPrompts: [{ identifier: 'main', content: 'Instructions', role: 'system', enabled: true },
    { identifier: 'chatHistory', marker: true, enabled: true }] };
const target = { connectionId: 'pl5', connectionName: 'Synthetic', modelId: 'synthetic', upstreamModelId: 'synthetic',
  modelName: 'Synthetic', protocol: 'openai', endpointUrl: 'http://127.0.0.1:1/v1/chat/completions' };
const options = { cardOverride: { name: 'Fixture' }, messagesOverride: [
  { is_user: true, mes: 'Question' }, { is_user: false, mes: 'Answer' }], presetOverride: preset, targetModel: target };
const deferred = () => { let resolve; const promise = new Promise((yes) => { resolve = yes; }); return { promise, resolve }; };
function setup(t, contributions = createPluginContributionHost()) {
  ensureUserDirectories();
  const host = createPluginHost({ contributions, chatContext: {
    getSelection: () => ({ revision: 1, cardId: 'fixture', chatFile: 'first.jsonl' }),
    readStatus: () => ({ loading: false, isGenerating: false }),
  } });
  t.after(() => host.shutdown()); return { host, contributions };
}
async function add(host, id, grants, activate) {
  host.register({ ...manifest, id, permissions: { required: grants } }, { activate });
  host.setGrants(id, grants); await host.enable(id);
}
const semantic = ({ elapsedMs: _elapsed, ...value }) => value;
function seedHub() {
  fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify({ version: 3, activeConnectionId: 'pl5', activeModelId: 'synthetic',
    connections: [{ id: 'pl5', name: 'Synthetic', type: 'custom_endpoint', baseUrl: 'http://127.0.0.1:1/v1', keys: [],
      manualModels: [{ id: 'synthetic', name: 'Synthetic' }, { id: 'fallback', name: 'Fallback' }] }] }));
}
const response = (delta) => new Response(`data: ${JSON.stringify({ choices: [{ delta,
  finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`,
  { headers: { 'content-type': 'text/event-stream' } });

test('empty PL5 composition preserves synchronous compiler messages, budgets and cache configuration', async (t) => {
  const { contributions } = setup(t);
  const baseline = compileChatPrompt(options); assert.equal(typeof baseline.then, 'undefined');
  const prepared = await prepareChatPrompt(options, { contributions });
  assert.deepEqual(prepared.messages, baseline.messages);
  assert.equal(prepared.stats.totalTokens, baseline.stats.totalTokens);
  assert.deepEqual(prepared.promptCaching, baseline.promptCaching);
});

test('preset overrides edit and disable actual extension blocks without losing inspectable entries', async (t) => {
  const { host, contributions } = setup(t);
  await add(host, 'example.override', ['prompt.contribute'], (api) => api.prompt.register({ id: 'memory' }, () => ({
    content: 'Original memory', role: 'system', position: 'before-history', tokenBudget: 100,
  })));
  const source = 'plugin:example.override/memory';
  const run = (override) => prepareChatPrompt({ ...options, presetOverride: { ...preset, data: { ...preset.data,
    extension_prompt_overrides: { [source]: override },
  } } }, { contributions });
  const edited = await run({ content: 'Edited memory', role: 'user', position: 'depth', depth: 0 });
  assert.ok(edited.messages.some((item) => item.source === source && item.content === 'Edited memory' && item.role === 'user'));
  const disabled = await run({ enabled: false });
  assert.ok(!disabled.messages.some((item) => item.source === source));
  assert.equal(disabled.pluginContributions[0].disabled, true);
  assert.equal(disabled.stats.pluginPromptTokens, 0);
  const enabled = await run({ enabled: true });
  assert.ok(enabled.messages.some((item) => item.content.includes('Original memory')));
});

test('prompt text transformations retain native vision tokens and cannot bypass the context budget', async (t) => {
  const { host, contributions } = setup(t);
  await add(host, 'example.vision', ['prompt.contribute'], (api) => api.text.register('prompt', { id: 'text' }, ({ text }) => text + ' EXTRA'));
  const nativeText = 'Image';
  const nativeTokens = estimateTokens(nativeText) + 256;
  const compile = () => ({ contextTokens: 100, finish: () => ({ messages: [{ role: 'user', content: nativeText,
    images: [{ data: 'synthetic' }], tokens: nativeTokens }], stats: { totalTokens: nativeTokens, tokenBudget: nativeTokens } }) });
  const compiled = await prepareChatPrompt(options, { contributions, compile });
  assert.equal(compiled.messages[0].content, nativeText);
  assert.equal(compiled.messages[0].tokens, nativeTokens);
  assert.equal(compiled.stats.totalTokens, nativeTokens);
  assert.equal(compiled.pluginTrace[0].status, 'budget-skipped');
});

test('deferred compiler finishes once and contribution budget reduces the canonical history tail', async (t) => {
  const { host, contributions } = setup(t);
  await patchGlobalGenerationSettings({ openai_max_context: 2048, openai_max_tokens: 32, squash_system_messages: false });
  const bounded = { ...options, messagesOverride: Array.from({ length: 30 }, (_, index) => ({ is_user: index % 2 === 0,
    mes: `Message ${index} ` + 'word '.repeat(100) })) };
  const plan = compileChatPrompt({ ...bounded, deferPluginPreparation: true });
  const baseline = plan.finish(null);
  assert.throws(() => plan.finish(null), /already finished/);
  await add(host, 'example.budget', ['prompt.contribute'], (api) => api.prompt.register({ id: 'memory' }, () => ({
    content: 'memory '.repeat(100), role: 'system', position: 'before-history', tokenBudget: 256 })));
  const prepared = await prepareChatPrompt(bounded, { contributions });
  assert.ok(prepared.messages.filter((item) => item.source === 'chatHistory').length < baseline.messages.filter((item) => item.source === 'chatHistory').length);
  assert.ok(prepared.stats.totalTokens <= prepared.stats.tokenBudget);
});

for (const position of ['before-history', 'after-history', 'depth']) test(`canonical ${position} uses compiler buckets, trace and token budget`, async (t) => {
  const { host, contributions } = setup(t);
  await add(host, 'example.position', ['prompt.contribute'], (api) => api.prompt.register({ id: 'memory' }, () => ({
    content: 'MEMORY', role: 'user', position, tokenBudget: 10, ...(position === 'depth' ? { depth: 1 } : {}) })));
  const compiled = await prepareChatPrompt(options, { contributions });
  const index = compiled.messages.findIndex((item) => item.content === 'MEMORY');
  const question = compiled.messages.findIndex((item) => item.content.includes('Question'));
  const answer = compiled.messages.findIndex((item) => item.content.includes('Answer'));
  assert.ok(index >= 0); assert.equal(compiled.messages[index].role, 'user');
  if (position === 'before-history') assert.ok(index < question);
  if (position === 'after-history') assert.ok(index > answer);
  if (position === 'depth') assert.ok(index > question && index < answer);
  assert.equal(compiled.pluginTrace[0].status, 'applied');
  assert.equal(compiled.stats.totalTokens, compiled.messages.reduce((sum, item) => sum + item.tokens, 0));
});

test('prompt transformations cannot mutate native history or provider fields; preview matches wire for all protocols', async (t) => {
  const { host, contributions } = setup(t);
  await add(host, 'example.transform', ['prompt.contribute'], (api) => api.text.register('prompt', { id: 'text' }, ({ text, context }) => {
    assert.equal(Object.hasOwn(context, 'samplers'), false); return text.replace('Question', 'Transformed question');
  }));
  const before = structuredClone(options);
  for (const protocol of ['openai', 'anthropic', 'gemini']) {
    const args = { ...options, targetModel: { ...target, protocol } };
    const preview = await prepareChatPrompt(args, { contributions });
    const inference = await prepareChatPrompt(args, { contributions });
    assert.deepEqual(semantic(inference), semantic(preview));
    const payload = buildProviderRequestPayload(args.targetModel, inference,
      resolveModelCapabilities({ modelId: 'synthetic', protocol }), false);
    assert.match(JSON.stringify(payload), /Transformed question/);
    assert.deepEqual(options, before);
  }
});

test('Stop and A to B to A owner replacement invalidate asynchronous prompt preparation', async (t) => {
  for (const stop of [true, false]) {
    const { host, contributions } = setup(t); const started = deferred(); const reply = deferred();
    await add(host, stop ? 'example.stop' : 'example.stale', ['prompt.contribute'], (api) => api.prompt.register({ id: 'memory' }, () => {
      started.resolve(); return reply.promise;
    }));
    const controller = new AbortController(); let epoch = 1;
    const pending = prepareChatPrompt(options, { contributions, signal: controller.signal,
      assertCurrent() { if (epoch !== 1) throw Object.assign(new Error('stale'), { code: 'STALE' }); } });
    await started.promise; if (stop) controller.abort(); else epoch += 2;
    reply.resolve({ content: 'Late', role: 'system', position: 'before-history', tokenBudget: 10 });
    await assert.rejects(pending, stop ? { name: 'AbortError' } : { code: 'STALE' });
  }
});

test('permanent/edit text executes in canonical owner lock; display and prompt do not persist', async (t) => {
  const { host, contributions } = setup(t);
  for (const stage of ['display', 'prompt', 'permanent', 'edit']) await add(host, `example.${stage}`,
    [stage === 'display' ? 'text.display' : stage === 'prompt' ? 'prompt.contribute' : 'text.permanent'], (api) =>
      api.text.register(stage, { id: 'text' }, ({ text }) => `${text}/${stage}`));
  const directory = path.join(DEFAULT_USER_DIR, 'chats', 'text'); fs.mkdirSync(directory, { recursive: true });
  const filename = path.join(directory, 'first.jsonl');
  await writeParsedJsonlChat(filename, { user_name: 'User', chat_metadata: {} }, []);
  const appended = await appendChatMessage('text', 'first.jsonl', { mes: 'Source', is_user: true }, false, { contributions });
  assert.equal(appended.message.mes, 'Source/permanent');
  const edited = await patchChatMessage('text', 'first.jsonl', 0, { mes: 'Edited' }, false, { contributions });
  assert.equal(edited.message.mes, 'Edited/edit');
  const swiped = await patchChatMessage('text', 'first.jsonl', 0, { addSwipeText: 'Variant' }, false, { contributions });
  assert.equal(swiped.message.mes, 'Variant/edit');
  const continued = await patchChatMessage('text', 'first.jsonl', 0, { appendToActiveSwipe: 'Tail', gen_finished: 'now' }, false, { contributions });
  assert.equal(continued.message.mes, 'Variant/editTail/permanent');
  assert.doesNotMatch(fs.readFileSync(filename, 'utf8'), /\/display|\/prompt/);
});

test('stale target and revoked hooks never commit a pending text mutation', async (t) => {
  const { host, contributions } = setup(t); const started = deferred(); const reply = deferred();
  await add(host, 'example.pending', ['text.permanent'], (api) => api.text.register('permanent', { id: 'text' }, () => {
    started.resolve(); return reply.promise;
  }));
  const directory = path.join(DEFAULT_USER_DIR, 'chats', 'stale'); fs.mkdirSync(directory, { recursive: true });
  const filename = path.join(directory, 'first.jsonl'); await writeParsedJsonlChat(filename, {}, []);
  const pending = appendChatMessage('stale', 'first.jsonl', { mes: 'Source' }, false, { contributions });
  await started.promise; host.revoke('example.pending'); reply.resolve('Late');
  await assert.rejects(pending, { code: 'PLUGIN_CONTRIBUTION_STALE' });
  assert.equal(readParsedJsonlChat(filename).messages.length, 0);
});

for (const mode of ['reply', 'swipe', 'continue']) test(`${mode}: actual synthetic generation uses the same Memory Contribution as preview`, async (t) => {
  const { host } = setup(t, pluginContributions); let preparations = 0;
  host.register(manifest, createMemoryContribution({ readMemory: () => { preparations += 1; return 'MEMORY'; } }));
  host.setGrants(manifest.id, manifest.permissions.required); await host.enable(manifest.id);
  fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify({ version: 3, activeConnectionId: 'pl5', activeModelId: 'synthetic',
    connections: [{ id: 'pl5', name: 'Synthetic', type: 'custom_endpoint', baseUrl: 'http://127.0.0.1:1/v1', keys: [],
      manualModels: [{ id: 'synthetic', name: 'Synthetic' }] }] }));
  fs.writeFileSync(path.join(NEXUSTAVERN_DIR, 'tools.json'), '{"version":1,"enabled":false}');
  const args = { ...options, mode, persist: false, generationType: mode === 'reply' ? 'normal' : mode,
    continueMode: mode === 'continue' };
  const preview = await prepareChatPrompt(args);
  let sent;
  t.mock.method(globalThis, 'fetch', async (_url, request) => {
    sent = JSON.parse(request.body);
    return new Response('data: {"choices":[{"delta":{"content":"Synthetic reply"}}]}\n\ndata: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } });
  });
  t.mock.method(console, 'log', () => {});
  const result = await streamChatGeneration(args);
  assert.match(result.text, /Synthetic reply/); assert.equal(preparations, 2);
  const expected = buildProviderRequestPayload(target, preview,
    resolveModelCapabilities({ modelId: 'synthetic', protocol: 'openai' }), mode === 'continue');
  assert.deepEqual(sent.messages, expected.messages); assert.match(JSON.stringify(sent.messages), /MEMORY/);
});

test('actual refusal fallback prepares model-scoped contributions anew, without duplicating primary memory', async (t) => {
  const { host } = setup(t, pluginContributions); seedHub();
  const models = [];
  await add(host, 'example.fallback', ['prompt.contribute'], (api) => api.prompt.register({ id: 'memory' }, ({ model }) => {
    models.push(model.modelId);
    return { content: `MEMORY:${model.modelId}`, role: 'system', position: 'before-history', tokenBudget: 20, models: [model.modelId] };
  }));
  fs.writeFileSync(NEXUSTAVERN_REFUSAL_FILE, JSON.stringify({ schemaVersion: 2, enabled: true, delayMs: 0,
    bannedPhrases: ['I cannot fulfill'], fallbackEnabled: true, fallbackConnectionId: 'pl5', fallbackModelId: 'fallback' }));
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_url, request) => {
    requests.push(JSON.parse(request.body)); return response({ content: requests.length === 1 ? 'I cannot fulfill this request' : 'Fallback reply' });
  });
  t.mock.method(console, 'log', () => {});
  const result = await streamChatGeneration({ ...options, persist: false });
  assert.equal(result.text, 'Fallback reply'); assert.deepEqual(models, ['synthetic', 'fallback']);
  assert.equal(requests.length, 2); assert.match(JSON.stringify(requests[0]), /MEMORY:synthetic/);
  assert.match(JSON.stringify(requests[1]), /MEMORY:fallback/); assert.doesNotMatch(JSON.stringify(requests[1]), /MEMORY:synthetic/);
});

test('server streaming retry reuses exactly one prepared contribution snapshot', async (t) => {
  const { host } = setup(t, pluginContributions); seedHub(); let preparations = 0;
  host.register(manifest, createMemoryContribution({ readMemory: () => { preparations += 1; return 'STABLE MEMORY'; } }));
  host.setGrants(manifest.id, manifest.permissions.required); await host.enable(manifest.id);
  fs.writeFileSync(NEXUSTAVERN_REFUSAL_FILE, '{"schemaVersion":2,"enabled":false}');
  fs.writeFileSync(NEXUSTAVERN_CUSTOMIZATION_FILE, JSON.stringify({ chatAndAi: { streamingInitialWaitSeconds: 2,
    streamingRetryCountdownSeconds: 1, streamingMaxRetries: 1, streamingInactivityTimeoutSeconds: 3 } }));
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1000 });
  const requests = []; const events = []; let cancelled = false;
  t.mock.method(globalThis, 'fetch', async (_url, request) => {
    requests.push(JSON.parse(request.body));
    if (requests.length > 1) { assert.equal(cancelled, true); return response({ content: 'Retried reply' }); }
    return new Response(new ReadableStream({ cancel() { cancelled = true; } }), { headers: { 'content-type': 'text/event-stream' } });
  });
  t.mock.method(console, 'log', () => {});
  const pending = streamChatGeneration({ ...options, persist: false, onEvent: (event) => events.push(event) });
  const flush = async () => { for (let i = 0; i < 32; i += 1) await Promise.resolve(); await nextTurn(); };
  for (let i = 0; i < 12 && !requests.length; i += 1) await flush();
  assert.equal(requests.length, 1); t.mock.timers.tick(2000); t.mock.timers.tick(1000); await flush();
  assert.equal(events.at(-1).phase, 'retry_wait'); t.mock.timers.tick(5000);
  assert.equal((await pending).text, 'Retried reply'); assert.equal(preparations, 1);
  assert.deepEqual(requests[0].messages, requests[1].messages);
});

test('synthetic tool runs in the actual provider continuation, once across replay, with global availability', async (t) => {
  const { host } = setup(t, pluginContributions); seedHub();
  host.register(manifest, createMemoryContribution()); host.setGrants(manifest.id, manifest.permissions.required); await host.enable(manifest.id);
  fs.writeFileSync(path.join(NEXUSTAVERN_DIR, 'tools.json'), '{"enabled":true}');
  fs.writeFileSync(NEXUSTAVERN_REFUSAL_FILE, '{"schemaVersion":2,"enabled":false}');
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_url, request) => {
    const payload = JSON.parse(request.body); requests.push(payload);
    if (requests.length > 2) return response({ content: 'Tool reply' });
    const name = payload.tools[0].function.name;
    return response({ tool_calls: [{ index: 0, id: 'recall-1', type: 'function',
      function: { name, arguments: '{"topic":"sunset"}' } }] });
  });
  t.mock.method(console, 'log', () => {});
  const result = await streamChatGeneration({ ...options, requestId: 'pl5-tool', persist: false });
  assert.equal(result.text, 'Tool reply'); assert.equal(requests.length, 3);
  assert.match(JSON.stringify(requests[1].messages), /Synthetic memory: sunset/);
  assert.match(JSON.stringify(requests[0].tools), /pl_example_dmemory__recall/);
});

test('real HTTP dry-run strips caller-provided contributions/tools and never contacts a provider', async (t) => {
  setup(t); seedHub();
  const app = createApp(); const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  let calls = 0; t.mock.method(globalThis, 'fetch', async () => { calls += 1; throw new Error('No provider'); });
  const reply = await new Promise((resolve, reject) => {
    const request = http.request(`http://127.0.0.1:${server.address().port}/api/hub/dry-run`,
      { method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
        let text = ''; res.setEncoding('utf8'); res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(text) }));
      });
    request.on('error', reject); request.end(JSON.stringify({ ...options,
      preparedPrompt: { contributions: [{ content: 'INJECTED CONTRIBUTION' }] },
      applicationToolDefinitions: [{ name: 'generate_image' }], imagePromptInstruction: 'INJECTED TOOL' }));
  });
  assert.equal(reply.status, 200); assert.equal(calls, 0); assert.deepEqual(reply.json.pluginTrace, []);
  assert.doesNotMatch(JSON.stringify(reply.json.messages), /INJECTED|applicationToolInstructions/);
});
