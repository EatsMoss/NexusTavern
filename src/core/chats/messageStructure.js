/** Preserve component identities across an adjacent move so editor drafts stay mounted. */
export function reconcileMovedMessages(previous, incoming, sourceIndex, targetIndex) {
  const byIndex = new Map(previous.map((message) => [message.index, message]));
  const result = incoming.map((message) => {
    const previousIndex = message.index === targetIndex ? sourceIndex
      : message.index === sourceIndex ? targetIndex : message.index;
    const old = byIndex.get(previousIndex);
    return { ...message, id: old?.id || `move-${globalThis.crypto.randomUUID()}` };
  });
  const indices = new Set(result.map((message) => message.index));
  for (const message of previous) {
    const index = message.index === sourceIndex ? targetIndex
      : message.index === targetIndex ? sourceIndex : message.index;
    if (!indices.has(index)) result.push({ ...message, index });
  }
  return result.sort((a, b) => a.index - b.index);
}

/** Insertion shifts indices, not existing component identities. */
export function reconcileDuplicatedMessages(previous, incoming, insertedIndex) {
  const byIndex = new Map(previous.map((message) => [message.index, message]));
  const result = incoming.map((message) => {
    const previousIndex = message.index > insertedIndex ? message.index - 1 : message.index;
    const old = message.index === insertedIndex ? null : byIndex.get(previousIndex);
    return { ...message, id: old?.id || `duplicate-${globalThis.crypto.randomUUID()}` };
  });
  const indices = new Set(result.map((message) => message.index));
  for (const message of previous) {
    const index = message.index >= insertedIndex ? message.index + 1 : message.index;
    if (!indices.has(index)) result.push({ ...message, index });
  }
  return result.sort((a, b) => a.index - b.index);
}