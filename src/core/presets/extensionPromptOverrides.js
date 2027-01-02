// Overrides are host-owned preset settings, never new plugin registrations.
export function readExtensionPromptOverride(data, source) {
  const value = data?.extension_prompt_overrides?.[source];
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

export function writeExtensionPromptOverride(data, source, patch) {
  return { ...(data?.extension_prompt_overrides || {}),
    [source]: { ...readExtensionPromptOverride(data, source), ...patch } };
}

export function applyExtensionPromptOverride(raw, override = {}) {
  return { ...raw,
    ...(typeof override.content === 'string' ? { content: override.content } : {}),
    ...(['system', 'user', 'assistant'].includes(override.role) ? { role: override.role } : {}),
    ...(['before-history', 'after-history', 'depth'].includes(override.position) ? { position: override.position } : {}),
    ...(Number.isSafeInteger(override.depth) ? { depth: Math.max(0, Math.min(100, override.depth)) } : {}),
  };
}