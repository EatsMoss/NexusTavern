/** PL5 contracts are provider-neutral. No wire payload, credentials or filesystem paths. */
export const TEXT_STAGES = Object.freeze(['display', 'permanent', 'edit', 'prompt']);
export const CONTRIBUTION_CAPABILITIES = Object.freeze({ display: 'text.display', permanent: 'text.permanent',
  edit: 'text.permanent', prompt: 'prompt.contribute', tool: 'tools.execute' });
export function projectContributionContext(raw = {}) {
  return { target: { cardId: String(raw.target?.cardId || ''), chatFile: String(raw.target?.chatFile || '') },
    mode: ['normal', 'swipe', 'continue'].includes(raw.mode) ? raw.mode : 'normal',
    model: { modelId: String(raw.model?.modelId || ''), protocol: String(raw.model?.protocol || '') },
    contextTokens: Math.max(0, Number(raw.contextTokens) || 0),
    isUser: raw.isUser === true, isStreaming: raw.isStreaming === true,
    depth: Number.isSafeInteger(raw.depth) ? raw.depth : 0 };
}
const encoder = new TextEncoder();
export const contributionBytes = (value) => encoder.encode(value).byteLength;
export function contributionError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}
export function contributionId(value) {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(value)) throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
  return value;
}
export function canonicalPromptContribution(raw, pluginId, id, priority, estimateTokens) {
  contributionId(id);
  if (typeof pluginId !== 'string' || !/^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)+$/.test(pluginId)
    || pluginId.length > 128 || !Number.isSafeInteger(priority) || Math.abs(priority) > 1000) {
    throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
  }
  if (!raw || Object.getPrototypeOf(raw) !== Object.prototype
    || Object.keys(raw).some((key) => !['content', 'role', 'position', 'depth', 'tokenBudget', 'models', 'modes', 'conflictKey'].includes(key))
    || typeof raw.content !== 'string' || contributionBytes(raw.content) > 65536
    || !['system', 'user', 'assistant'].includes(raw.role)
    || !['before-history', 'after-history', 'depth'].includes(raw.position)
    || !Number.isSafeInteger(raw.tokenBudget) || raw.tokenBudget < 1 || raw.tokenBudget > 4096
    || raw.position === 'depth' && (!Number.isSafeInteger(raw.depth) || raw.depth < 0 || raw.depth > 100)
    || raw.depth !== undefined && raw.position !== 'depth') throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
  for (const key of ['models', 'modes']) {
    if (raw[key] !== undefined && (!Array.isArray(raw[key]) || raw[key].length > 32
      || raw[key].some((item) => typeof item !== 'string' || !item || item.length > 128)
      || new Set(raw[key]).size !== raw[key].length)) throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
  }
  if (raw.modes?.some((mode) => !['normal', 'swipe', 'continue'].includes(mode))) throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
  if (raw.conflictKey !== undefined) contributionId(raw.conflictKey);
  const tokens = estimateTokens(raw.content);
  if (!Number.isSafeInteger(tokens) || tokens < 0 || tokens > raw.tokenBudget) throw contributionError('PLUGIN_CONTRIBUTION_BUDGET');
  return { ...structuredClone(raw), pluginId, id, priority, tokens, source: `plugin:${pluginId}/${id}` };
}

/** Provider names are bounded, collision-free and independent of registration order. */
export function pluginToolName(pluginId, id) {
  contributionId(id);
  if (typeof pluginId !== 'string' || !/^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)+$/.test(pluginId)) {
    throw contributionError('PLUGIN_TOOL_NAME_INVALID');
  }
  const name = `pl_${pluginId.replaceAll('_', '_u').replaceAll('-', '_h').replaceAll('.', '_d')}__${id}`;
  if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(name)) throw contributionError('PLUGIN_TOOL_NAME_INVALID');
  return name;
}
