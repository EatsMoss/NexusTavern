function normalizeTargets(raw) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((value) => typeof value === 'string')
    .map((value) => value.trim()).filter(Boolean))];
}

/** Native binding metadata is stored separately from SillyTavern script data. */
export function normalizeRegexBinding(raw = {}) {
  return {
    characters: normalizeTargets(raw?.characters),
    presets: normalizeTargets(raw?.presets),
  };
}

export function toggleRegexBinding(raw, type, target) {
  if (type !== 'characters' && type !== 'presets') {
    throw new Error('Unknown Regex binding type');
  }
  const binding = normalizeRegexBinding(raw);
  const cleanTarget = typeof target === 'string' ? target.trim() : '';
  if (!cleanTarget) return binding;
  binding[type] = binding[type].includes(cleanTarget)
    ? binding[type].filter((value) => value !== cleanTarget)
    : [...binding[type], cleanTarget];
  return binding;
}

export function matchesRegexBinding(raw, { cardAvatar = '', cardAvatars = [], presetName = '' } = {}) {
  const { characters, presets } = normalizeRegexBinding(raw);
  if (characters.length === 0 && presets.length === 0) return true;
  if (cardAvatar && characters.includes(cardAvatar)) return true;
  if (Array.isArray(cardAvatars) && cardAvatars.some((av) => av && characters.includes(av))) return true;
  return Boolean(presetName && presets.includes(presetName));
}

/** Keeps shared list order; matching both targets never runs a rule twice. */
export function resolveBoundRegexScripts(scripts = [], bindings = {}, context = {}) {
  return scripts.filter((script) => matchesRegexBinding(bindings?.[script.id], context));
}