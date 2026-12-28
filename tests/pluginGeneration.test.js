import test from 'node:test';
import assert from 'node:assert/strict';
import { createPluginGenerationService } from '../server/services/pluginGeneration.js';
import { runPluginGenerationProvider } from '../server/services/pluginGenerationProvider.js';
import { validatePluginGenerationRequest } from '../src/core/plugins/generationContracts.js';
import { createPluginMessageActionHost } from '../src/core/plugins/messageActions.js';
import { createPluginMessageIdentity } from '../src/core/plugins/messageIdentity.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { packageManifest } from './pluginPackageHelpers.js';

const request = (requestId = 'request-1', patch = {}) => ({ requestId, instruction: 'Own instruction',
  messages: [{ role: 'user', content: 'Selected text' }], maxTokens: 100, stream: true, ...patch });
const target = { connectionId: 'approved-profile', modelId: 'model-a', label: 'Synthetic / model-a', current: true };
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
function service(options = {}) {
  return createPluginGenerationService({ authorizeRuntime(id, token) {
    if (!['one', 'two'].includes(id) || token !== `token-${id}`) throw new Error('Denied');
    return ['generation.request', 'generation.automatic'];
  }, targets: () => [target], run: async (_request, _signal, emit) => { emit('First'); emit('Second'); return { finishReason: 'stop', tokenUsage: { total: 2 } }; }, ...options });
}

test('generation validates exact parameters, role records, accessors and UTF-8 limits', () => {
  assert.deepEqual(validatePluginGenerationRequest(request()), request());
  for (const patch of [{ url: 'secret' }, { maxTokens: 4097 }, { temperature: 3 }, { stop: [''] }, { stream: undefined },
    { messages: [{ role: 'tool', content: 'No' }] }, { messages: [{ role: 'user', content: 'Hi', history: 'secret' }] }]) {
    assert.throws(() => validatePluginGenerationRequest(request('r', patch)), { code: 'PLUGIN_GENERATION_INVALID' });
  }
  let reads = 0;
  const m = { role: 'user' }; Object.defineProperty(m, 'content', { enumerable: true, get() { reads += 1; return 'secret'; } });
  assert.throws(() => validatePluginGenerationRequest(request('r', { messages: [m] })), { code: 'PLUGIN_GENERATION_INVALID' });
  assert.equal(reads, 0);
  assert.throws(() => validatePluginGenerationRequest(request('r', { instruction: 'я'.repeat(7000) })), { code: 'PLUGIN_GENERATION_CONTEXT' });
});

test('consent is required before network, repeated ID is idempotent and output is ordered', async () => {
  let calls = 0;
  const host = service({ run: async (_r, _s, emit) => { calls += 1; emit('a'); emit('b'); return { finishReason: 'stop', tokenUsage: { total: 2 } }; } });
  const review = host.review('one', 'token-one', request());
  assert.equal(calls, 0); assert.equal(review.task.status, 'awaiting-consent');
  assert.equal(host.review('one', 'token-one', request()).task.id, review.task.id);
  assert.throws(() => host.review('one', 'token-one', request('request-1', { instruction: 'Changed' })), { code: 'PLUGIN_GENERATION_INVALID' });
  host.approve('one', 'token-one', review.task.id, target); host.approve('one', 'token-one', review.task.id, target);
  await tick(); assert.equal(calls, 1);
  const result = host.poll('one', 'token-one', review.task.id, 0);
  assert.equal(result.status, 'completed'); assert.deepEqual(result.chunks, [{ index: 0, text: 'a' }, { index: 1, text: 'b' }]);
  assert.equal(result.finishReason, 'stop'); assert.deepEqual(result.tokenUsage, { total: 2 });
  assert.throws(() => host.poll('two', 'token-two', review.task.id, 0), { code: 'PLUGIN_GENERATION_DENIED' });
});
test('two runtime tokens cannot dispatch the same package operation twice or read its output', async () => {
  let calls = 0;
  const host = service({ authorizeRuntime: () => ['generation.request'],
    run: async (_r, _s, emit) => { calls += 1; emit('private result'); return { finishReason: 'stop' }; } });
  const first = host.review('one', 'tab-a', request('event-operation'));
  assert.throws(() => host.review('one', 'tab-b', request('event-operation')), { code: 'PLUGIN_GENERATION_DENIED' });
  host.approve('one', 'tab-a', first.task.id, target); await tick();
  assert.throws(() => host.review('one', 'tab-b', request('event-operation')), { code: 'PLUGIN_GENERATION_DENIED' });
  assert.throws(() => host.poll('one', 'tab-b', first.task.id), { code: 'PLUGIN_GENERATION_DENIED' });
  assert.equal(calls, 1); host.shutdown();
});

test('rate, concurrency and hourly reservations refuse dispatch without network', async () => {
  let calls = 0;
  const host = service({ run: async () => { calls += 1; return { finishReason: 'stop' }; } });
  for (let index = 0; index < 6; index += 1) {
    const r = host.review('one', 'token-one', request(`r-${index}`)); host.approve('one', 'token-one', r.task.id, target); await tick();
  }
  const r = host.review('one', 'token-one', request('limited'));
  assert.throws(() => host.approve('one', 'token-one', r.task.id, target), { code: 'PLUGIN_GENERATION_LIMIT' }); assert.equal(calls, 6);
  const pending = service({ run: () => new Promise(() => {}) });
  for (let index = 0; index < 2; index += 1) { const p = pending.review('one', 'token-one', request(`p-${index}`)); pending.approve('one', 'token-one', p.task.id, target); }
  const p = pending.review('one', 'token-one', request('p-3'));
  assert.throws(() => pending.approve('one', 'token-one', p.task.id, target), { code: 'PLUGIN_GENERATION_LIMIT' }); pending.shutdown();
  const budget = service();
  for (let index = 0; index < 2; index += 1) { const b = budget.review('one', 'token-one', request(`b-${index}`, { instruction: 'a'.repeat(12000), maxTokens: 4000 })); budget.approve('one', 'token-one', b.task.id, target); await tick(); }
  const b = budget.review('one', 'token-one', request('b-3', { maxTokens: 4000 }));
  assert.throws(() => budget.approve('one', 'token-one', b.task.id, target), { code: 'PLUGIN_GENERATION_LIMIT' });
});

test('automatic generation needs separate grant and exact runtime destination consent', async () => {
  const host = service();
  assert.throws(() => host.review('one', 'token-one', request(), true), { code: 'PLUGIN_GENERATION_DENIED' });
  const r = host.review('one', 'token-one', request()); host.approve('one', 'token-one', r.task.id, target, true); await tick();
  const automatic = host.review('one', 'token-one', request('automatic'), true); await tick();
  assert.equal(host.poll('one', 'token-one', automatic.task.id).status, 'completed');
  host.closeRuntime('one', 'token-one');
  assert.throws(() => host.review('one', 'token-one', request('new'), true), { code: 'PLUGIN_GENERATION_DENIED' });
});

test('cancellation, revoke, timeout and broken stream never count partial output as success', async () => {
  const host = service({ run: async (_r, signal, emit) => { emit('partial'); await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true })); signal.throwIfAborted(); } });
  const r = host.review('one', 'token-one', request()); host.approve('one', 'token-one', r.task.id, target); await tick(); host.cancel('one', 'token-one', r.task.id); await tick();
  assert.equal(host.poll('one', 'token-one', r.task.id).status, 'cancelled');
  const broken = service({ run: async (_r, _s, emit) => { emit('partial'); throw new Error('private-canary'); } });
  const b = broken.review('one', 'token-one', request()); broken.approve('one', 'token-one', b.task.id, target); await tick();
  assert.equal(broken.poll('one', 'token-one', b.task.id).code, 'PLUGIN_GENERATION_INTERRUPTED');
  const timed = service({ timeoutMs: 10, run: async (_r, signal) => { await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true })); signal.throwIfAborted(); } });
  const t = timed.review('one', 'token-one', request()); timed.approve('one', 'token-one', t.task.id, target); await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(timed.poll('one', 'token-one', t.task.id).code, 'PLUGIN_GENERATION_TIMEOUT');
});

test('existing provider transport sees only explicit messages and parameters, no presets or secrets', async () => {
  let payload;
  const output = [];
  const result = await runPluginGenerationProvider({ ...request(), ...target }, new AbortController().signal, (text) => output.push(text), {
    resolveTarget: () => ({ ...target, upstreamModelId: 'model-a', protocol: 'openai' }),
    open: async (_t, body) => { payload = body; return { res: new Response(JSON.stringify({ choices: [{ message: { content: 'answer' }, finish_reason: 'stop' }], usage: { total_tokens: 2 } }), { headers: { 'content-type': 'application/json' } }), onExternalAbort() {} }; },
  });
  assert.deepEqual(payload.messages, [{ role: 'system', content: 'Own instruction' }, ...request().messages]);
  assert.equal(payload.max_tokens, 100); assert.equal(payload.tools, undefined); assert.equal(result.finishReason, 'stop'); assert.deepEqual(output, ['answer']);
  await assert.rejects(runPluginGenerationProvider({ ...request(), ...target }, new AbortController().signal, () => {}, {
    resolveTarget: () => ({ ...target, upstreamModelId: 'o3', protocol: 'openai' }),
    open: async () => { throw new Error('Should not send'); },
  }), { code: 'PLUGIN_GENERATION_INTERRUPTED' });
});

test('provider SSE preserves fragments, usage and finish marker and rejects a truncated stream', async () => {
  const make = (tail) => `data: ${JSON.stringify({ choices: [{ delta: { content: 'one' } }] })}\n\n`
    + `data: ${JSON.stringify({ choices: [{ delta: { content: 'two' } }] })}\n\n${tail}`;
  const output = [];
  const result = await runPluginGenerationProvider({ ...request(), ...target }, new AbortController().signal, (text) => output.push(text), {
    resolveTarget: () => ({ ...target, upstreamModelId: 'model-a', protocol: 'openai' }),
    open: async () => ({ res: new Response(make(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'length' }], usage: { total_tokens: 4 } })}\n\ndata: [DONE]\n\n`),
      { headers: { 'content-type': 'text/event-stream' } }), onExternalAbort() {} }),
  });
  assert.deepEqual(output, ['one', 'two']); assert.equal(result.finishReason, 'length'); assert.ok(result.tokenUsage);
  await assert.rejects(runPluginGenerationProvider({ ...request(), ...target }, new AbortController().signal, () => {}, {
    resolveTarget: () => ({ ...target, upstreamModelId: 'model-a', protocol: 'openai' }),
    open: async () => ({ res: new Response(make(''), { headers: { 'content-type': 'text/event-stream' } }), onExternalAbort() {} }),
  }), { code: 'PLUGIN_GENERATION_INTERRUPTED' });
});

test('server grant revoke cancels dispatched work without accepting late output', async () => {
  let permitted = true;
  const host = service({ authorizeRuntime() { if (!permitted) throw new Error('Revoked'); return ['generation.request']; },
    run: async (_r, signal, emit) => { emit('partial'); await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true })); signal.throwIfAborted(); } });
  const r = host.review('one', 'token-one', request()); host.approve('one', 'token-one', r.task.id, target); await tick();
  permitted = false; await new Promise((resolve) => setTimeout(resolve, 130)); permitted = true;
  assert.equal(host.poll('one', 'token-one', r.task.id).status, 'cancelled'); host.shutdown();
});

test('message owner issues opaque IDs/revisions and rejects old results without history changes', async () => {
  const identity = createPluginMessageIdentity(); let messages = [{ id: 'ui-a', index: 0, text: 'Source', swipeId: 0 }];
  identity.update(messages, 'chat-a'); const before = identity.read('ui-a');
  identity.update(messages, 'chat-a'); assert.deepEqual(identity.read('ui-a'), before);
  messages = [{ ...messages[0], text: 'Edited' }]; identity.update(messages, 'chat-a');
  assert.equal(identity.read('ui-a').id, before.id); assert.equal(identity.read('ui-a').revision, 1);
  const port = { getSelection: () => ({ revision: 1, cardId: 'a', chatFile: 'a.jsonl' }), readStatus: () => ({ loading: false, isGenerating: true }), readMessage: identity.read };
  const actions = createPluginMessageActionHost({ chatContext: port }); let api;
  const host = createPluginHost({ chatContext: port, messageActions: actions });
  host.register(packageManifest({ id: 'test.actions', permissions: { required: ['messages.selected.read'] } }), { activate(context) { api = context.messageActions; } });
  host.setGrants('test.actions', ['messages.selected.read']); await host.enable('test.actions');
  api.register({ id: 'process', label: 'Process' }); const id = actions.invoke('test.actions:process', 'ui-a');
  assert.equal(actions.invoke('test.actions:process', 'ui-a'), id);
  const invocation = api.next(); assert.deepEqual(Object.keys(invocation.message).sort(), ['id', 'revision', 'role', 'text', 'variantId']);
  messages = [{ ...messages[0], swipeId: 1 }]; identity.update(messages, 'chat-a'); actions.invalidate();
  assert.throws(() => api.result(id, 'Late')); assert.equal(actions.getTasks('ui-a')[0].status, 'cancelled');
  assert.equal(messages[0].text, 'Edited');
  await host.disable('test.actions'); assert.deepEqual(actions.list(), []); assert.deepEqual(actions.getTasks('ui-a'), []); await host.shutdown();
});