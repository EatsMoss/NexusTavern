import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createToolRegistry } from '../src/core/tools/registry.js';
import { GENERATE_IMAGE_TOOL } from '../src/core/tools/imageTool.js';
import { buildToolDefinitions, buildToolContinuation } from '../src/core/tools/protocols.js';
import { createToolCallCollector } from '../src/core/tools/stream.js';

const registry = createToolRegistry([GENERATE_IMAGE_TOOL]);
const call = { id: 'call-1', name: 'generate_image', arguments: { positive_prompt: 'A forest' } };

test('tool registry validates explicit contracts and rejects arbitrary capabilities', () => {
  assert.deepEqual(registry.validateCall(call), call);
  assert.deepEqual(registry.validateCall({ ...call, arguments: JSON.stringify(call.arguments) }), call);
  for (const argumentsValue of [null, [], {}, { positive_prompt: ' ' }, { positive_prompt: 1 },
    { positive_prompt: 'forest', url: 'http://localhost' }, { positive_prompt: 'forest', negative_prompt: null },
    { positive_prompt: 'x'.repeat(16001) }, '{']) {
    assert.throws(() => registry.validateCall({ ...call, arguments: argumentsValue }));
  }
  assert.throws(() => registry.validateCall({ ...call, name: 'execute_command' }), /not registered/);
  assert.throws(() => registry.validateCall({ ...call, id: '' }), /ID/);
  assert.throws(() => createToolRegistry([GENERATE_IMAGE_TOOL, GENERATE_IMAGE_TOOL]), /Duplicate/);
  assert.throws(() => createToolRegistry([{ ...GENERATE_IMAGE_TOOL, validateArguments: undefined }]), /Invalid/);
  const definitions = registry.list();
  definitions[0].parameters.required.length = 0;
  assert.deepEqual(registry.list()[0].parameters.required, ['positive_prompt']);
  assert.deepEqual(registry.validateCall({ ...call, arguments: { positive_prompt: 'forest', negative_prompt: '' } }).arguments,
    { positive_prompt: 'forest', negative_prompt: '' });
});

test('tool definitions are absent when disabled and use provider-specific formats', () => {
  for (const protocol of ['openai', 'anthropic', 'gemini', 'unsupported']) {
    assert.deepEqual(buildToolDefinitions(protocol, registry.list()), {});
    assert.deepEqual(buildToolDefinitions(protocol, [], true), {});
  }
  assert.throws(() => buildToolDefinitions('unsupported', registry.list(), true), /Unsupported/);
  assert.equal(buildToolDefinitions('openai', registry.list(), true).tools[0].function.name, call.name);
  assert.equal(buildToolDefinitions('anthropic', registry.list(), true).tools[0].input_schema.additionalProperties, false);
  assert.equal(buildToolDefinitions('gemini', registry.list(), true).tools[0].functionDeclarations[0].parametersJsonSchema.type, 'object');
});

test('OpenAI collector joins interleaved argument fragments and preserves result order', () => {
  const collector = createToolCallCollector('openai');
  collector.push({ choices: [{ index: 0, delta: { content: 'Preparing.', tool_calls: [
    { index: 1, id: 'call-2', type: 'function', function: { name: call.name, arguments: '{"positive_' } },
    { index: 0, id: call.id, function: { name: call.name, arguments: '{"positive_prompt":"A ' } },
  ] } }] });
  collector.push({ choices: [{ delta: { tool_calls: [
    { index: 0, function: { arguments: 'forest"}' } },
    { index: 1, function: { arguments: 'prompt":"A lake"}' } },
  ] }, finish_reason: 'tool_calls' }] });
  collector.push({ choices: [], usage: { total_tokens: 10 } });
  const turn = collector.finish();
  assert.deepEqual(turn.calls[0], call);
  assert.equal(turn.calls[1].arguments.positive_prompt, 'A lake');
  const messages = buildToolContinuation('openai', turn, [
    { id: 'call-2', output: { status: 'cancelled' } }, { id: call.id, output: { status: 'completed' } },
  ]);
  assert.equal(messages[0].content, 'Preparing.');
  assert.equal(messages[1].tool_call_id, call.id);
  assert.equal(messages[2].tool_call_id, 'call-2');
  assert.equal(messages[0].tool_calls[0].function.arguments, JSON.stringify(call.arguments));
});

test('Anthropic collector retains thinking signatures and reconstructs tool input', () => {
  const collector = createToolCallCollector('anthropic');
  for (const event of [
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Consider image.' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'signed' } },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Preparing.' } },
    { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: call.id, name: call.name, input: {} } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"positive_prompt":' } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '"A forest"}' } },
    { type: 'message_stop' },
  ]) collector.push(event);
  const turn = collector.finish();
  assert.deepEqual(turn.calls, [call]);
  assert.equal(turn.text, 'Preparing.');
  const messages = buildToolContinuation('anthropic', turn, [{ id: call.id, output: { status: 'failed' }, isError: true }]);
  assert.equal(messages[0].content[0].signature, 'signed');
  assert.deepEqual(messages[0].content[2].input, call.arguments);
  assert.equal(messages[1].content[0].tool_use_id, call.id);
  assert.equal(messages[1].content[0].is_error, true);
});

test('Gemini collector preserves original signed parts and optional wire call IDs', () => {
  const collector = createToolCallCollector('gemini');
  const parts = [{ text: 'Hidden', thought: true, thoughtSignature: 'thinking-signature' },
    { functionCall: { id: call.id, name: call.name, args: call.arguments }, thoughtSignature: 'call-signature' },
    { functionCall: { name: call.name, args: { positive_prompt: 'A lake' } } }];
  collector.push({ candidates: [{ index: 0, content: { parts }, finishReason: 'STOP' }] });
  const turn = collector.finish();
  assert.equal(turn.text, '');
  assert.deepEqual(turn.parts, parts);
  const messages = buildToolContinuation('gemini', turn, turn.calls.map((item) => ({ id: item.id, output: { status: 'completed' } })));
  assert.deepEqual(messages[0].parts, parts);
  assert.equal(messages[1].parts[0].functionResponse.id, call.id);
  assert.equal(Object.hasOwn(messages[1].parts[1].functionResponse, 'id'), false);
  parts[0].thoughtSignature = 'changed';
  assert.equal(collector.finish().parts[0].thoughtSignature, 'thinking-signature');
});

test('tool streams reject truncated JSON, duplicate IDs, conflicting identity and limits', () => {
  assert.throws(() => createToolCallCollector('unsupported'), /Unsupported/);
  assert.throws(() => createToolCallCollector('openai', { maxCalls: 0 }), /limits/);
  assert.throws(() => createToolCallCollector('openai').finish(), /Incomplete/);
  function event(toolCalls, final = false) {
    return { choices: [{ delta: { tool_calls: toolCalls }, ...(final ? { finish_reason: 'tool_calls' } : {}) }] };
  }
  const fragment = { index: 0, id: call.id, function: { name: call.name, arguments: '{' } };
  const truncated = createToolCallCollector('openai');
  truncated.push(event([fragment], true));
  assert.throws(() => truncated.finish(), SyntaxError);
  const duplicate = createToolCallCollector('openai');
  duplicate.push(event([0, 1].map((index) => ({ ...fragment, index, function: { name: call.name, arguments: '{}' } })), true));
  assert.throws(() => duplicate.finish(), /Duplicate/);
  const conflict = createToolCallCollector('openai');
  conflict.push(event([fragment]));
  assert.throws(() => conflict.push(event([{ index: 0, id: 'changed' }])), /Conflicting/);
  assert.throws(() => conflict.finish(), /Incomplete/);
  const limited = createToolCallCollector('openai', { maxCalls: 1 });
  assert.throws(() => limited.push(event([{ ...fragment, index: 0 }, { ...fragment, index: 1 }])), /Too many/);
  const bytes = createToolCallCollector('openai', { maxArgumentBytes: 3 });
  assert.throws(() => bytes.push(event([{ ...fragment, function: { name: call.name, arguments: '🌲' } }])), /limit/);
  const missing = createToolCallCollector('openai');
  missing.push(event([{ index: 0, function: { arguments: '{}' } }], true));
  assert.throws(() => missing.finish(), /identity/);
});

test('continuation requires exactly one result for every unique call', () => {
  const turn = { calls: [call], text: '', blocks: [], parts: [] };
  assert.throws(() => buildToolContinuation('openai', turn, []), /Incomplete/);
  assert.throws(() => buildToolContinuation('openai', turn, [{ id: 'other', output: {} }]), /Missing/);
  assert.throws(() => buildToolContinuation('openai', { ...turn, calls: [call, call] },
    [{ id: call.id, output: {} }, { id: call.id, output: {} }]), /Duplicate/);
});

test('collector ignores other candidates and bounds non-fragmented Anthropic inputs', () => {
  const openai = createToolCallCollector('openai');
  openai.push({ choices: [{ index: 1, delta: { content: 'Other candidate' }, finish_reason: 'stop' }] });
  assert.throws(() => openai.finish(), /Incomplete/);
  openai.push({ choices: [{ index: 0, delta: { content: 'Selected' }, finish_reason: 'stop' }] });
  assert.equal(openai.finish().text, 'Selected');
  const gemini = createToolCallCollector('gemini');
  gemini.push({ candidates: [{ index: 1, content: { parts: [{ text: 'Other' }] }, finishReason: 'STOP' }] });
  assert.throws(() => gemini.finish(), /Incomplete/);
  const anthropic = createToolCallCollector('anthropic', { maxArgumentBytes: 4 });
  anthropic.push({ type: 'content_block_start', index: 0,
    content_block: { type: 'tool_use', id: call.id, name: call.name, input: call.arguments } });
  anthropic.push({ type: 'message_stop' });
  assert.throws(() => anthropic.finish(), /limit/);
});