const MODES = ['off', 'native', 'custom'];

export function resolveWebSearchMode(data = {}) {
  if (Object.hasOwn(data, 'web_search_mode')) return MODES.includes(data.web_search_mode) ? data.web_search_mode : 'off';
  return data.enable_web_search === true ? 'native' : 'off';
}

export function webSearchModePatch(mode) {
  const value = MODES.includes(mode) ? mode : 'off';
  return { web_search_mode: value, enable_web_search: value === 'native' };
}

export function nextWebSearchMode(mode) {
  return MODES[(Math.max(0, MODES.indexOf(mode)) + 1) % MODES.length];
}

/** Remove hosted search after custom body merging, without widening function permissions. */
export function applyWebSearchModePolicy(payload, mode) {
  if (mode !== 'custom') return payload;
  if (Array.isArray(payload.tools)) {
    payload.tools = payload.tools.filter((tool) => !/^web_search(?:_|$)/.test(tool?.type || '')
      && !Object.hasOwn(tool || {}, 'google_search') && !Object.hasOwn(tool || {}, 'googleSearch')
      && !Object.hasOwn(tool || {}, 'google_search_retrieval') && !Object.hasOwn(tool || {}, 'googleSearchRetrieval'));
    if (!payload.tools.length) delete payload.tools;
  }
  if (Array.isArray(payload.plugins)) {
    payload.plugins = payload.plugins.filter((plugin) => plugin?.id !== 'web');
    if (!payload.plugins.length) delete payload.plugins;
  }
  delete payload.web_search_options;
  delete payload.search_parameters;
  return payload;
}