import { buildToolDefinitions } from './protocols.js';

export const DEFAULT_TOOLS_CONFIG = Object.freeze({ version: 1, enabled: false });

export function normalizeToolsConfig(raw) {
  return { version: 1, enabled: raw?.enabled === true };
}

// Provider-hosted search is independent from application function tools.
export function applyApplicationToolPolicy(payload, protocol, definitions = [], enabled = false) {
  const hosted = Array.isArray(payload.tools) ? payload.tools.filter((tool) => {
    if (protocol === 'anthropic') return tool?.type === 'web_search_20250305' && tool.name === 'web_search';
    if (protocol === 'gemini') return tool && typeof tool === 'object'
      && Object.keys(tool).length === 1 && Object.hasOwn(tool, 'google_search');
    return false;
  }) : [];
  delete payload.tools;
  delete payload.tool_choice;
  delete payload.toolConfig;
  delete payload.functions;
  delete payload.function_call;
  delete payload.parallel_tool_calls;
  const allowed = buildToolDefinitions(protocol, definitions, enabled);
  Object.assign(payload, allowed);
  if (hosted.length) payload.tools = [...hosted, ...(payload.tools || [])];
  return payload;
}
