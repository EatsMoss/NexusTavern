const hidden = new Set(['model', 'stream', 'safetySettings', 'safety_settings']);
const aliases = { max_tokens: 'maxOutputTokens', top_p: 'topP', top_k: 'topK' };
const fallbackKeys = [
  'max_context', 'max_tokens', 'temperature', 'top_p', 'top_k', 'min_p',
  'top_a', 'frequency_penalty', 'presence_penalty', 'repetition_penalty',
  'seed', 'reasoning_effort', 'verbosity', 'show_thoughts', 'enable_web_search',
];

// Prefer the values on the wire, including Gemini's equivalent field names.
export function buildSamplerEntriesForLog(wire, compiled) {
  const pairs = new Map(Object.entries(wire ?? {}).filter(
    ([key]) => key && !hidden.has(key),
  ));
  for (const key of fallbackKeys) {
    if (compiled?.[key] !== undefined && !pairs.has(key) && !pairs.has(aliases[key])) {
      pairs.set(key, compiled[key]);
    }
  }
  return [...pairs];
}

function systemPromptLabel({ compiledSamplers, rawPayload }) {
  let native = compiledSamplers?.use_sysprompt;
  if (typeof native !== 'boolean') {
    if (!rawPayload) return '(unknown)';
    native = rawPayload.system || rawPayload.systemInstruction ||
      rawPayload.messages?.some((message) => message?.role === 'system');
  }
  return native ? 'On (Native API system)' : 'Off (Converted to user)';
}

export function consoleFooter(details, fallback = '', colors) {
  const { dim = '', reset = '', cyan = '', bold = '' } = colors ?? {};
  const { streaming, wireSamplers, compiledSamplers, mode } = details;
  const requested = details.requestedModel || details.modelId ||
    details.modelName || '(unknown)';
  const responded = details.respondedModel || (streaming?.status === 'in_progress'
    ? '(pending...)' : '(not reported by provider)');
  const stream = streaming?.modeLabel ||
    (wireSamplers?.stream === false ? 'Off (No SSE)' : 'On (SSE)');
  const status = streaming?.statusText || fallback;
  const label = (key) => `  ${dim}${key}:${reset}`;
  const lines = [
    `${label('Requested model')} ${requested}`,
    `${label('Responded model')} ${responded}`,
  ];

  const pairs = buildSamplerEntriesForLog(wireSamplers, compiledSamplers);
  if (pairs.length) {
    lines.push(label('Samplers'));
    for (const [key, value] of pairs) {
      const text = typeof value === 'object' ? JSON.stringify(value) : value;
      lines.push(`  ${label(key)} ${text ?? 'null'}`);
    }
  } else if (colors && mode !== 'decision') {
    lines.push(`${label('Samplers')} (none)`);
  }
  if (mode !== 'decision') {
    lines.push(`${label('System Prompt')} ${systemPromptLabel(details)}`);
  }
  lines.push(`${label('Streaming')} ${stream}`);
  if (status) lines.push('', `  ${cyan}${bold}${status}${reset}`);
  return lines;
}
