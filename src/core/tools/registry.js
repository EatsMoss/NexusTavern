const TOOL_NAME = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/;
const encoder = new TextEncoder();

export function createToolRegistry(definitions = []) {
  const tools = new Map();
  for (const definition of definitions) {
    const { name, description, parameters, validateArguments } = definition;
    if (!TOOL_NAME.test(name) || typeof description !== 'string' || !description.trim()
      || parameters?.type !== 'object' || typeof validateArguments !== 'function') {
      throw new Error('Invalid tool definition');
    }
    if (tools.has(name)) throw new Error('Duplicate tool definition');
    tools.set(name, { name, description, parameters: structuredClone(parameters), validateArguments });
  }
  return {
    list() {
      return Array.from(tools.values(), ({ name, description, parameters }) =>
        ({ name, description, parameters: structuredClone(parameters) }));
    },
    validateCall(call) {
      const tool = tools.get(call?.name);
      if (!tool) throw new Error('Tool is not registered');
      if (typeof call.id !== 'string' || !call.id.trim() || call.id.length > 256) {
        throw new Error('Invalid tool call ID');
      }
      const raw = typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments);
      if (typeof raw !== 'string' || raw.length > 65536 || encoder.encode(raw).byteLength > 65536) throw new Error('Tool arguments exceed limit');
      const args = typeof call.arguments === 'string' ? JSON.parse(raw) : call.arguments;
      if (!args || typeof args !== 'object' || Array.isArray(args)) {
        throw new Error('Tool arguments must be an object');
      }
      const validated = tool.validateArguments(structuredClone(args));
      return { id: call.id, name: tool.name, arguments: structuredClone(validated) };
    },
  };
}
