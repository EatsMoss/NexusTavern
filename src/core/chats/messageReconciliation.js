/** Compare JSON-compatible API values without retaining inactive chat snapshots. */
function equalValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => Object.hasOwn(b, key) && equalValue(a[key], b[key]));
}

/** Reuse only fully equivalent records at the same message identity. */
export function reconcileChatMessages(previous, incoming) {
  const byIndex = new Map(previous.map((message) => [message.index, message]));
  return incoming.map((message) => {
    const old = byIndex.get(message.index);
    return old?.id === message.id && equalValue(old, message) ? old : message;
  });
}