export function assertToolProtocol(protocol) {
  if (!['openai', 'anthropic', 'gemini'].includes(protocol)) {
    throw new Error('Unsupported tool protocol');
  }
}

export function buildToolDefinitions(protocol, definitions, enabled = false) {
  if (!enabled || !definitions.length) return {};
  assertToolProtocol(protocol);
  const tools = structuredClone(definitions);
  if (protocol === 'openai') {
    return { tools: tools.map((tool) => ({ type: 'function', function: tool })), tool_choice: 'auto' };
  }
  if (protocol === 'anthropic') {
    return { tools: tools.map(({ name, description, parameters }) =>
      ({ name, description, input_schema: parameters })), tool_choice: { type: 'auto' } };
  }
  return { tools: [{ functionDeclarations: tools.map(({ name, description, parameters }) =>
    ({ name, description, parametersJsonSchema: parameters })) }],
  toolConfig: { functionCallingConfig: { mode: 'AUTO' } } };
}

export function buildToolContinuation(protocol, turn, results) {
  assertToolProtocol(protocol);
  const calls = turn.calls;
  if (!calls.length || results.length !== calls.length) throw new Error('Incomplete tool results');
  const byId = new Map(results.map((result) => [result.id, result]));
  if (byId.size !== results.length || new Set(calls.map((call) => call.id)).size !== calls.length) {
    throw new Error('Duplicate tool call ID');
  }
  const ordered = calls.map((call) => {
    const result = byId.get(call.id);
    if (!result) throw new Error('Missing tool result');
    return { call, result };
  });
  if (protocol === 'openai') {
    return [{ role: 'assistant', content: turn.text || null, tool_calls: calls.map((call) =>
      ({ id: call.id, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.arguments) } })) },
    ...ordered.map(({ call, result }) => ({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result.output) }))];
  }
  if (protocol === 'anthropic') {
    return [{ role: 'assistant', content: structuredClone(turn.blocks) },
      { role: 'user', content: ordered.map(({ call, result }) => ({ type: 'tool_result', tool_use_id: call.id,
        content: JSON.stringify(result.output), ...(result.isError ? { is_error: true } : {}) })) }];
  }
  return [{ role: 'model', parts: structuredClone(turn.parts) },
    { role: 'user', parts: ordered.map(({ call, result }) => ({ functionResponse: {
      ...(call.wireId ? { id: call.wireId } : {}), name: call.name, response: result.output,
    } })) }];
}