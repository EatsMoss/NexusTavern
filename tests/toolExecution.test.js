import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createToolRegistry } from '../src/core/tools/registry.js';
import { GENERATE_IMAGE_TOOL } from '../src/core/tools/imageTool.js';
import { createToolExecution, sumToolTurnUsage } from '../server/services/toolExecution.js';
import { createToolTurnTransport } from '../server/services/toolTurnTransport.js';
import { createOrGetGenerationSession, abortGenerationByRequestId,
  cleanupGenerationSession } from '../server/services/generationSessionHub.js';

const registry = createToolRegistry([GENERATE_IMAGE_TOOL]);

test('tool turns aggregate billed usage across the entire continuation cycle', () => {
  assert.equal(sumToolTurnUsage([{}, {}]), null);
  assert.deepEqual(sumToolTurnUsage([
    { tokenUsage: { promptTokens: 10, completionTokens: 2, cachedTokens: 3, reportedByProvider: true } },
    { tokenUsage: { promptTokens: 20, completionTokens: 4, cacheWriteTokens: 5, breakpointsInjected: 1, serviceTier: 'standard' } },
  ]), { promptTokens: 30, completionTokens: 6, cachedTokens: 3, cacheWriteTokens: 5, breakpointsInjected: 1, reportedByProvider: true, serviceTier: 'standard' });
});
const call = { id: 'image-1', name: 'generate_image', arguments: { positive_prompt: 'A forest' } };
const finalTurn = { calls: [], text: 'Done.', blocks: [], parts: [] };
function toolTurn(calls = [call]) {
  return { calls, text: 'Preparing.', blocks: calls.map((item) =>
    ({ type: 'tool_use', id: item.id, name: item.name, input: item.arguments })),
  parts: calls.map((item) => ({ functionCall: { name: item.name, args: item.arguments,
    ...(item.wireId ? { id: item.wireId } : {}) }, thoughtSignature: 'signature' })) };
}
function setup(handler = async () => ({ status: 'completed' }), limits = {}) {
  return createToolExecution({ registry, handlers: new Map([[call.name, handler]]), ...limits });
}
function options(requestTurn, extra = {}) {
  return { protocol: 'openai', payload: { messages: [{ role: 'user', content: 'Draw a forest.' }] },
    enabled: true, requestTurn, ...extra };
}

test('tool cycle continues every supported protocol without mutating the initial request', async () => {
  for (const protocol of ['openai', 'anthropic', 'gemini']) {
    let executions = 0;
    const execution = setup(async (args) => { executions += 1; assert.deepEqual(args, call.arguments); return { status: 'completed' }; });
    const requests = [];
    const key = protocol === 'gemini' ? 'contents' : 'messages';
    const payload = { [key]: [] };
    const result = await execution.run(options(async (request) => {
      requests.push(request.payload);
      return requests.length === 1 ? toolTurn() : finalTurn;
    }, { protocol, payload }));
    assert.equal(executions, 1);
    assert.deepEqual(payload, { [key]: [] });
    assert.equal(requests[1][key].length, 2);
    assert.equal(result.turn.text, 'Done.');
    assert.equal(result.transcript.length, 1);
    assert.equal(result.executedCalls, 1);
    if (protocol === 'gemini') assert.equal(requests[1].contents[0].parts[0].thoughtSignature, 'signature');
    await assert.rejects(execution.run(options(async () => finalTurn)), /already started/);
  }
});

test('disabled tools remove injected definitions and reject unsolicited execution', async () => {
  let executions = 0;
  const execution = setup(async () => { executions += 1; return {}; });
  await assert.rejects(execution.run(options(async ({ payload }) => {
    assert.equal(Object.hasOwn(payload, 'tools'), false);
    assert.equal(Object.hasOwn(payload, 'tool_choice'), false);
    assert.equal(Object.hasOwn(payload, 'toolConfig'), false);
    return toolTurn();
  }, { enabled: false, payload: { messages: [], tools: ['injected'], tool_choice: 'required', toolConfig: {} } })), /disabled/);
  assert.equal(executions, 0);
  const ordinary = await setup().run(options(async () => finalTurn, { enabled: false }));
  assert.equal(ordinary.executedCalls, 0);
});

test('tool ledger deduplicates replays and rejects altered calls before side effects', async () => {
  let executions = 0;
  let round = 0;
  const result = await setup(async () => { executions += 1; return { status: 'completed' }; }).run(options(async () =>
    ++round <= 2 ? toolTurn() : finalTurn));
  assert.equal(executions, 1);
  assert.equal(result.transcript.length, 2);
  assert.deepEqual(result.transcript[0].results, result.transcript[1].results);
  round = 0;
  await assert.rejects(setup().run(options(async () => ++round === 1 ? toolTurn() :
    toolTurn([{ ...call, arguments: { positive_prompt: 'Changed' } }]))), /Conflicting/);
});

test('invalid, unknown, duplicate and excessive calls never reach handlers', async () => {
  for (const calls of [[call, call], [call, { ...call, id: 'other', name: 'shell' }],
    [{ ...call, arguments: { positive_prompt: 'forest', url: 'secret' } }],
    [call, { ...call, id: 'other' }]]) {
    let executions = 0;
    await assert.rejects(setup(async () => { executions += 1; return {}; }, { maxCalls: 1 })
      .run(options(async () => toolTurn(calls))));
    assert.equal(executions, 0);
  }
  await assert.rejects(createToolExecution({ registry }).run(options(async () => toolTurn())), /unavailable/);
  let round = 0;
  await assert.rejects(setup(undefined, { maxRounds: 1 }).run(options(async () => {
    round += 1; return toolTurn();
  })), /round limit/);
  assert.equal(round, 2);
});

test('handler failures, invalid outputs and timeouts return sanitized results', async () => {
  for (const handler of [async () => { throw new Error('C:\\private\\key secret://address'); },
    async () => undefined, async () => ({ data: 'x'.repeat(100) }),
    async () => new Promise(() => {})]) {
    let round = 0;
    const result = await setup(handler, { timeoutMs: 10, maxResultBytes: 64 })
      .run(options(async () => ++round === 1 ? toolTurn() : finalTurn));
    const failure = result.transcript[0].results[0];
    assert.equal(failure.isError, true);
    assert.equal(failure.output.status, 'failed');
    assert.doesNotMatch(JSON.stringify(failure), /private|secret/);
  }
});

test('generation session cancellation aborts handler and prevents LLM continuation', async () => {
  const id = 'tool-cancellation-test';
  const { session } = createOrGetGenerationSession(id);
  let announceStart;
  const started = new Promise((resolve) => { announceStart = resolve; });
  let handlerSignal;
  let requests = 0;
  try {
    const running = setup(async (_args, { signal }) => {
      handlerSignal = signal; announceStart();
      return new Promise(() => {});
    }).run(options(async () => { requests += 1; return toolTurn(); }, { signal: session.abortCtrl.signal }));
    await started;
    assert.equal(abortGenerationByRequestId(id), 1);
    await assert.rejects(running, { name: 'AbortError' });
    assert.equal(handlerSignal.aborted, true);
    assert.equal(requests, 1);
    await assert.rejects(setup().run(options(async () => finalTurn, { signal: session.abortCtrl.signal })), { name: 'AbortError' });
  } finally { cleanupGenerationSession(id); }
});

test('Gemini calls without wire IDs are independent across turns', async () => {
  let executions = 0;
  let round = 0;
  await setup(async () => { executions += 1; return { status: 'completed' }; }).run(options(async () =>
    ++round <= 2 ? toolTurn([{ ...call, id: 'gemini-call-0' }]) : finalTurn,
  { protocol: 'gemini', payload: { contents: [] } }));
  assert.equal(executions, 2);
});

test('tool turn transport reuses SSE reader for fragmented OpenAI and full Anthropic JSON', async () => {
  const chunks = [
    { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: call.id,
      function: { name: call.name, arguments: '{"positive_prompt":' } }] } }] },
    { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '"A forest"}' } }] }, finish_reason: 'tool_calls' }] },
  ];
  const text = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n';
  const encoder = new TextEncoder();
  const body = new ReadableStream({ start(controller) {
    for (let index = 0; index < text.length; index += 11) controller.enqueue(encoder.encode(text.slice(index, index + 11)));
    controller.close();
  } });
  const transport = createToolTurnTransport({ target: { protocol: 'openai' }, openStream: async () =>
    ({ res: new Response(body, { headers: { 'content-type': 'text/event-stream' } }) }) });
  assert.deepEqual((await transport({ protocol: 'openai', payload: {} })).calls, [call]);
  const anthropic = createToolTurnTransport({ target: { protocol: 'anthropic' }, openStream: async () =>
    ({ res: Response.json({ content: toolTurn().blocks, stop_reason: 'tool_use' }) }) });
  assert.deepEqual((await anthropic({ protocol: 'anthropic', payload: {} })).calls, [call]);
});

test('tool transport rejects malformed/truncated SSE and provider errors', async () => {
  for (const text of ['data: {broken}\n\n', 'data: {broken',
    `data: ${JSON.stringify({ error: { message: 'Provider failure' } })}`, 'data: [DONE]\n\n']) {
    const transport = createToolTurnTransport({ target: { protocol: 'openai' }, openStream: async () =>
      ({ res: new Response(text, { headers: { 'content-type': 'text/event-stream' } }) }) });
    await assert.rejects(transport({ protocol: 'openai', payload: {} }));
  }
});

test('conversation and complete call batch are validated before any side effects', async () => {
  let executions = 0;
  let requests = 0;
  const handler = async () => { executions += 1; return {}; };
  await assert.rejects(setup(handler).run(options(async () => { requests += 1; return toolTurn(); },
    { payload: {} })), /conversation/);
  assert.equal(requests, 0);
  for (const invalid of [{ ...call, id: 'other', name: 'shell' },
    { ...call, id: 'other', arguments: { positive_prompt: '' } }, call]) {
    await assert.rejects(setup(handler).run(options(async () => toolTurn([call, invalid]))));
  }
  assert.equal(executions, 0);
});