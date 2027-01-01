export function diffMacroVariables(before, after) {
  const set = Object.fromEntries([...after].filter(([key, value]) => !before.has(key) || before.get(key) !== value));
  const remove = [...before.keys()].filter((key) => !after.has(key));
  return { set, remove };
}

export function applyMacroVariableChanges(current = {}, changes = {}) {
  const next = { ...current, ...changes.set };
  for (const key of changes.remove || []) delete next[key];
  return next;
}

export function hasMacroVariableChanges(changes) {
  return Boolean(changes && (Object.keys(changes.set || {}).length || changes.remove?.length));
}