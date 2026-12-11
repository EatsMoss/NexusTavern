export function intersectMessageViewport(rect, viewport) {
  const left = Math.max(rect.left, viewport.left, 0);
  const top = Math.max(rect.top, viewport.top, 0);
  const right = Math.min(rect.right, viewport.right);
  const bottom = Math.min(rect.bottom, viewport.bottom);
  return right > left && bottom > top ? { left, top, right, bottom,
    width: right - left, height: bottom - top } : null;
}

/** Remove deleted indices while retaining identities and previously loaded history. */
export function reconcileDeletedMessages(previous, incoming, deletedIndices) {
  const deleted = [...new Set(deletedIndices)].sort((a, b) => a - b);
  const removed = new Set(deleted);
  const countBefore = (index) => {
    let low = 0;
    let high = deleted.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (deleted[middle] < index) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  const retained = previous.filter((message) => !removed.has(message.index)).map((message) => ({
    ...message, index: message.index - countBefore(message.index),
  }));
  const byIndex = new Map(retained.map((message) => [message.index, message]));
  for (const message of incoming) {
    byIndex.set(message.index, { ...message, id: byIndex.get(message.index)?.id || message.id });
  }
  return [...byIndex.values()].sort((a, b) => a.index - b.index);
}