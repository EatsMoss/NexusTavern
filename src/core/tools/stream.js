import { assertToolProtocol } from './protocols.js';

export function createToolCallCollector(protocol, { maxCalls = 8, maxArgumentBytes = 65536 } = {}) {
  assertToolProtocol(protocol);
  if (!Number.isSafeInteger(maxCalls) || maxCalls < 1
    || !Number.isSafeInteger(maxArgumentBytes) || maxArgumentBytes < 1) {
    throw new Error('Invalid tool stream limits');
  }
  const calls = new Map();
  const blocks = new Map();
  const parts = [];
  let text = '';
  let finished = false;
  let failed = false;
  const encoder = new TextEncoder();

  function getCall(index) {
    if (!Number.isSafeInteger(index) || index < 0) throw new Error('Invalid tool call index');
    if (!calls.has(index)) {
      if (calls.size >= maxCalls) throw new Error('Too many tool calls');
      calls.set(index, { id: '', name: '', raw: '', arguments: undefined });
    }
    return calls.get(index);
  }

  function appendArguments(call, fragment) {
    if (typeof fragment !== 'string') throw new Error('Invalid tool argument fragment');
    call.raw += fragment;
    if (encoder.encode(call.raw).byteLength > maxArgumentBytes) throw new Error('Tool arguments exceed limit');
  }

  function setIdentity(call, id, name) {
    for (const [key, value] of [['id', id], ['name', name]]) {
      if (value === undefined || value === '') continue;
      if (typeof value !== 'string' || value.length > 256 || (call[key] && call[key] !== value)) {
        throw new Error('Conflicting tool call identity');
      }
      call[key] = value;
    }
  }

  function accept(event) {
    if (protocol === 'openai') {
      const choice = event.choices?.find((item) => item.index === 0 || item.index === undefined);
      const delta = choice?.delta ?? choice?.message;
      text += delta?.content || '';
      for (const fragment of delta?.tool_calls || []) {
        const call = getCall(fragment.index ?? delta.tool_calls.indexOf(fragment));
        if (fragment.type && fragment.type !== 'function') throw new Error('Unsupported tool call type');
        setIdentity(call, fragment.id, fragment.function?.name);
        if (fragment.function?.arguments !== undefined) appendArguments(call, fragment.function.arguments);
      }
      if (choice?.finish_reason) finished = true;
    } else if (protocol === 'anthropic') {
      if (Array.isArray(event.content)) {
        event.content.forEach((block, index) => {
          accept({ type: 'content_block_start', index, content_block: block });
        });
        if (event.stop_reason) finished = true;
      } else if (event.type === 'content_block_start') {
        if (blocks.has(event.index)) throw new Error('Duplicate content block');
        blocks.set(event.index, structuredClone(event.content_block));
        if (event.content_block?.type === 'tool_use') {
          const call = getCall(event.index);
          setIdentity(call, event.content_block.id, event.content_block.name);
          call.arguments = structuredClone(event.content_block.input);
        }
      } else if (event.type === 'content_block_delta') {
        const block = blocks.get(event.index);
        if (!block) throw new Error('Missing content block');
        const delta = event.delta;
        if (delta?.type === 'input_json_delta') {
          if (block.type !== 'tool_use') throw new Error('Unexpected tool argument fragment');
          appendArguments(getCall(event.index), delta.partial_json);
        } else if (delta?.type === 'text_delta') {
          block.text = (block.text || '') + delta.text;
        } else if (delta?.type === 'thinking_delta') {
          block.thinking = (block.thinking || '') + delta.thinking;
        } else if (delta?.type === 'signature_delta') {
          block.signature = (block.signature || '') + delta.signature;
        }
      } else if (event.type === 'message_stop') finished = true;
    } else {
      const candidate = event.candidates?.find((item) => item.index === 0 || item.index === undefined);
      for (const part of candidate?.content?.parts || []) {
        const index = parts.length;
        parts.push(structuredClone(part));
        if (part.text && !part.thought) text += part.text;
        if (part.functionCall) {
          const call = getCall(index);
          setIdentity(call, part.functionCall.id || `gemini-call-${index}`, part.functionCall.name);
          call.wireId = part.functionCall.id;
          call.arguments = structuredClone(part.functionCall.args ?? {});
          if (encoder.encode(JSON.stringify(call.arguments)).byteLength > maxArgumentBytes) {
            throw new Error('Tool arguments exceed limit');
          }
        }
      }
      if (candidate?.finishReason) finished = true;
    }
  }

  return {
    push(event) {
      if (failed) throw new Error('Tool stream has failed');
      // Providers may send usage-only events after the final content chunk.
      if (finished) return;
      try { accept(event); } catch (error) { failed = true; throw error; }
    },
    finish() {
      if (failed || !finished) throw new Error('Incomplete tool stream');
      const normalized = Array.from(calls.entries()).sort(([a], [b]) => a - b).map(([index, call]) => {
        if (!call.id || !call.name) throw new Error('Incomplete tool call identity');
        const args = call.raw ? JSON.parse(call.raw) : (call.arguments ?? {});
        if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Invalid tool arguments');
        if (encoder.encode(JSON.stringify(args)).byteLength > maxArgumentBytes) {
          throw new Error('Tool arguments exceed limit');
        }
        if (protocol === 'anthropic') blocks.get(index).input = structuredClone(args);
        return { id: call.id, name: call.name, arguments: args, ...(call.wireId ? { wireId: call.wireId } : {}) };
      });
      if (new Set(normalized.map((call) => call.id)).size !== normalized.length) throw new Error('Duplicate tool call ID');
      const orderedBlocks = Array.from(blocks.entries()).sort(([a], [b]) => a - b).map(([, block]) => block);
      return structuredClone({ calls: normalized, text: protocol === 'anthropic'
        ? orderedBlocks.filter((block) => block.type === 'text').map((block) => block.text).join('') : text,
      blocks: orderedBlocks, parts });
    },
  };
}