import assert from 'node:assert/strict';
import test from 'node:test';
import { getEventListeners } from 'node:events';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginContributionHost } from '../src/core/plugins/contributions.js';
import { canonicalPromptContribution, pluginToolName } from '../src/core/plugins/contributionContracts.js';
import { validateToolSchema, validateToolArguments } from '../src/core/tools/schema.js';
import { createToolExecution } from '../server/services/toolExecution.js';
import { manifest, createMemoryContribution } from '../tools/plugin-examples/memory-contribution/index.js';

const context = { target: { cardId: 'fixture', chatFile: 'first.jsonl' }, model: { modelId: 'synthetic', protocol: 'openai' },
  mode: 'normal', contextTokens: 1000 };
const estimateTokens = (text) => Math.ceil(text.length / 4);
const prompt = (content = 'Memory', extra = {}) => ({ content, role: 'system', position: 'before-history', tokenBudget: 100, ...extra });
const defer = () => { let resolve; const promise = new Promise((yes) => { resolve = yes; }); return { promise, resolve }; };
function setup(t, options = {}) {
  const contributions = createPluginContributionHost(options);
  const host = createPluginHost({ contributions, chatContext: {
    getSelection: () => ({ revision: 1, cardId: 'fixture', chatFile: 'first.jsonl' }),
    readStatus: () => ({ loading: false, isGenerating: false }),
  } });
  t.after(() => host.shutdown());
  const add = async (id, grants, activate, granted = grants) => {
    host.register({ ...manifest, id, permissions: { required: [], optional: grants } }, { activate });
    host.setGrants(id, granted); await host.enable(id);
  };
  return { host, contributions, add };
}

test('text stages stay independent, ordered by descending priority and lexical identity', async (t) => {
  const { add, contributions } = setup(t);
  for (const id of ['example.z', 'example.a']) await add(id, ['text.display', 'text.permanent', 'prompt.contribute'], (api) => {
    for (const stage of ['display', 'permanent', 'edit', 'prompt']) api.text.register(stage, { id: 'text' }, ({ text }) => `${text}/${id}/${stage}`);
  });
  await add('example.priority', ['text.display'], (api) => api.text.register('display', { id: 'text', priority: 5 }, ({ text }) => `${text}/first`));
  for (const stage of ['display', 'permanent', 'edit', 'prompt']) {
    const result = await contributions.transformText(stage, 'source', context);
    assert.equal(result.text, `source${stage === 'display' ? '/first' : ''}/example.a/${stage}/example.z/${stage}`);
    assert.ok(result.trace.every((item) => item.stage === stage));
  }
});

test('contribution APIs require explicit grants and never receive provider secrets', async (t) => {
  const { add, contributions } = setup(t); let api; let received;
  await add('example.denied', ['text.display'], (value) => { api = value; }, []);
  assert.throws(() => api.text.register('display', { id: 'text' }, () => 'x'), { code: 'PLUGIN_PERMISSION_DENIED' });
  await add('example.allowed', ['prompt.contribute'], (value) => value.prompt.register({ id: 'memory' }, (input) => {
    received = input; return prompt();
  }));
  await contributions.preparePrompt({ ...context, apiKey: 'canary', samplers: { secret: 'canary' },
    model: { ...context.model, endpointUrl: 'private', key: 'canary' } }, { estimateTokens });
  assert.doesNotMatch(JSON.stringify(received), /canary|private|samplers|endpoint/);
  received.target.cardId = 'changed'; assert.equal(context.target.cardId, 'fixture');
});

test('invalid and timed-out hooks skip without raw errors; fail policy closes the operation', async (t) => {
  const { add, contributions } = setup(t, { timeoutMs: 15 });
  await add('example.bad', ['text.display'], (api) => api.text.register('display', { id: 'invalid' }, () => ({ secret: 'canary' })));
  let signal;
  await add('example.hang', ['text.display'], (api) => api.text.register('display', { id: 'hang' }, (_input, options) => {
    signal = options.signal; return new Promise(() => {});
  }));
  await add('example.good', ['text.display'], (api) => api.text.register('display', { id: 'good' }, ({ text }) => `${text}!`));
  const result = await contributions.transformText('display', 'source');
  assert.equal(result.text, 'source!'); assert.equal(signal.aborted, true);
  assert.doesNotMatch(JSON.stringify(result.trace), /canary/);
  await add('example.fail', ['text.display'], (api) => api.text.register('display', { id: 'fail', errorPolicy: 'fail' }, () => { throw new Error('canary'); }));
  await assert.rejects(contributions.transformText('display', 'source'), { code: 'PLUGIN_CONTRIBUTION_FAILED' });
});

test('revoke, disable and registration replacement invalidate in-flight results and release registrations', async (t) => {
  const { host, add, contributions } = setup(t); const started = defer(); const result = defer(); let api;
  await add('example.pending', ['prompt.contribute'], (value) => {
    api = value; api.prompt.register({ id: 'pending' }, async () => { started.resolve(); return result.promise; });
  });
  const pending = contributions.preparePrompt(context, { estimateTokens }); await started.promise;
  host.revoke('example.pending'); result.resolve(prompt('late'));
  await assert.rejects(pending, { code: 'PLUGIN_CONTRIBUTION_STALE' });
  assert.equal((await contributions.preparePrompt(context, { estimateTokens })).contributions.length, 0);
  assert.throws(() => api.prompt.register({ id: 'new' }, () => prompt()), { code: 'PLUGIN_PERMISSION_DENIED' });
  await host.disable('example.pending'); host.setGrants('example.pending', ['prompt.contribute']); await host.enable('example.pending');
  assert.equal((await contributions.preparePrompt(context, { estimateTokens })).contributions.length, 1);
  await host.disable('example.pending'); await host.unregister('example.pending');
  assert.equal((await contributions.preparePrompt(context, { estimateTokens })).contributions.length, 0);
});

test('Stop and stale owner epoch discard late text rather than return a partial mutation', async (t) => {
  for (const kind of ['stop', 'stale']) {
    const { add, contributions } = setup(t); const started = defer(); const result = defer(); let hookSignal;
    await add(`example.${kind}`, ['text.permanent'], (api) => api.text.register('permanent', { id: 'text' }, (_input, options) => {
      hookSignal = options.signal; started.resolve(); return result.promise;
    }));
    const controller = new AbortController(); let current = true;
    const pending = contributions.transformText('permanent', 'source', {}, { signal: controller.signal,
      assertCurrent() { if (!current) throw Object.assign(new Error('stale'), { code: 'STALE' }); } });
    await started.promise;
    if (kind === 'stop') controller.abort(); else current = false;
    result.resolve('late');
    await assert.rejects(pending, kind === 'stop' ? { name: 'AbortError' } : { code: 'STALE' });
    if (kind === 'stop') assert.equal(hookSignal.aborted, true);
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  }
});

test('canonical contributions enforce role/position/depth, model/mode scope, conflict and token budgets', async (t) => {
  const { add, contributions } = setup(t, { maxPromptTokens: 5 });
  await add('example.winner', ['prompt.contribute'], (api) => api.prompt.register({ id: 'memory', priority: 5 }, () => prompt('winner', { conflictKey: 'memory' })));
  await add('example.loser', ['prompt.contribute'], (api) => api.prompt.register({ id: 'memory' }, () => prompt('loser', { conflictKey: 'memory' })));
  await add('example.scope', ['prompt.contribute'], (api) => api.prompt.register({ id: 'memory' }, () => prompt('scope', { models: ['other'] })));
  await add('example.budget', ['prompt.contribute'], (api) => api.prompt.register({ id: 'memory' }, () => prompt('x'.repeat(40))));
  const result = await contributions.preparePrompt(context, { estimateTokens });
  assert.deepEqual(result.contributions.map((item) => item.content), ['winner']);
  assert.deepEqual(result.trace.map((item) => item.status), ['applied', 'skipped', 'conflict', 'out-of-scope']);
  for (const extra of [{ role: 'tool' }, { position: 'wire' }, { position: 'depth', depth: -1 }, { depth: 1 },
    { tokenBudget: 0 }, { tokenBudget: 1 }, { apiKey: 'secret' }, { modes: ['retry'] }]) {
    assert.throws(() => canonicalPromptContribution(prompt('memory', extra), 'example.memory', 'memory', 0, estimateTokens));
  }
});

test('bounded tool schema validates nested values without coercion, refs or prototype properties', () => {
  const schema = validateToolSchema({ type: 'object', properties: { names: { type: 'array', maxItems: 2,
    items: { type: 'string', minLength: 1, maxLength: 5 } }, count: { type: 'integer', minimum: 0, maximum: 3 } },
  required: ['names'], additionalProperties: false });
  assert.deepEqual(validateToolArguments(schema, { names: ['hello'], count: 2 }), { names: ['hello'], count: 2 });
  for (const raw of [{}, { names: ['too long'] }, { names: ['a', 'b', 'c'] }, { names: ['a'], count: '2' },
    { names: ['a'], count: 4 }, { names: ['a'], other: true }]) assert.throws(() => validateToolArguments(schema, raw));
  for (const extra of [{ $ref: 'https://invalid' }, { additionalProperties: true }, { required: ['unknown'] }]) {
    assert.throws(() => validateToolSchema({ ...schema, ...extra }));
  }
  assert.notEqual(pluginToolName('example.a-b', 'recall'), pluginToolName('example.a_b', 'recall'));
});

test('Memory Contribution and synthetic tool use existing execution in all protocols with replay once', async (t) => {
  const { host, contributions } = setup(t);
  host.register(manifest, createMemoryContribution()); host.setGrants(manifest.id, manifest.permissions.required); await host.enable(manifest.id);
  assert.equal((await contributions.preparePrompt(context, { estimateTokens })).contributions[0].content, 'The library closes at sunset.');
  assert.deepEqual(contributions.createToolRuntime().registry.list(), []);
  for (const protocol of ['openai', 'anthropic', 'gemini']) {
    let executions = 0; const runtime = contributions.createToolRuntime({ enabled: true, markSideEffect: () => { executions += 1; } });
    const name = runtime.registry.list()[0].name; let turns = 0;
    const call = { id: 'recall-1', wireId: 'recall-1', name, arguments: { topic: 'sunset' } };
    const requests = [];
    const result = await createToolExecution(runtime).run({ protocol, payload: { [protocol === 'gemini' ? 'contents' : 'messages']: [] },
      enabled: true, requestTurn: async ({ payload }) => {
        requests.push(payload); if (++turns > 2) return { calls: [], text: 'Done' };
        return { calls: [call], text: '', blocks: [{ type: 'tool_use', id: call.id, name, input: call.arguments }],
          parts: [{ functionCall: { id: call.id, name, args: call.arguments } }] };
      } });
    assert.equal(executions, 1); assert.equal(result.executedCalls, 1);
    assert.match(JSON.stringify(requests[1]), /Synthetic memory: sunset/);
  }
});

test('tool availability/grants recheck before transport, entire batch and replay', async (t) => {
  const { host, contributions } = setup(t);
  host.register(manifest, createMemoryContribution()); host.setGrants(manifest.id, manifest.permissions.required); await host.enable(manifest.id);
  let effects = 0; const runtime = contributions.createToolRuntime({ enabled: true, markSideEffect: () => { effects += 1; } });
  const name = runtime.registry.list()[0].name;
  await assert.rejects(createToolExecution(runtime).run({ protocol: 'openai', payload: { messages: [] }, enabled: true,
    requestTurn: async () => ({ calls: [{ id: 'valid', name, arguments: { topic: 'x' } }, { id: 'bad', name, arguments: { topic: 42 } }] }) }));
  assert.equal(effects, 0);
  host.revoke(manifest.id); let requests = 0;
  await assert.rejects(createToolExecution(runtime).run({ protocol: 'openai', payload: { messages: [] }, enabled: true,
    requestTurn: async () => { requests += 1; return { calls: [] }; } }), { code: 'PLUGIN_TOOL_UNAVAILABLE' });
  assert.equal(requests, 0);
});

test('synthetic tool combines generation cancellation with the executor signal', async (t) => {
  const { add, contributions } = setup(t); const started = defer(); const reply = defer();
  await add('example.cancel', ['tools.execute'], (api) => api.tools.register({ id: 'wait', definition: {
    description: 'Wait for a synthetic result.', parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
  } }, (_input, { signal }) => { started.resolve(signal); return reply.promise; }));
  const controller = new AbortController();
  const runtime = contributions.createToolRuntime({ enabled: true, signal: controller.signal });
  const pending = runtime.handlers.values().next().value({}, { signal: new AbortController().signal });
  const rejected = assert.rejects(pending);
  const handlerSignal = await started.promise; controller.abort();
  assert.equal(handlerSignal.aborted, true); reply.resolve({ status: 'completed' }); await rejected;
});

for (const boundary of ['batch', 'replay', 'safe-mode']) test(`live tool authorization rejects ${boundary} before further side effects or transport`, async (t) => {
  const { host, contributions } = setup(t);
  let effects = 0;
  host.register(manifest, createMemoryContribution()); host.setGrants(manifest.id, manifest.permissions.required); await host.enable(manifest.id);
  const runtime = contributions.createToolRuntime({ enabled: true, markSideEffect: () => { effects += 1; } });
  const name = runtime.registry.list()[0].name;
  if (boundary === 'safe-mode') await host.setSafeMode(true);
  let turns = 0;
  await assert.rejects(createToolExecution(runtime).run({ protocol: 'openai', payload: { messages: [] }, enabled: true,
    requestTurn: async () => {
      turns += 1;
      if (boundary === 'batch') host.revoke(manifest.id);
      return { calls: [{ id: 'one', name, arguments: { topic: 'sunset' } },
        ...(boundary === 'batch' ? [{ id: 'two', name, arguments: { topic: 'library' } }] : [])] };
    }, stopAfterTools: () => { host.revoke(manifest.id); return false; } }), { code: 'PLUGIN_TOOL_UNAVAILABLE' });
  assert.equal(effects, boundary === 'replay' ? 1 : 0);
  assert.equal(turns, boundary === 'safe-mode' ? 0 : 1);
});
