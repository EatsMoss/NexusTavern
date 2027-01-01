/** Find the first intersecting slot without measuring virtualized card descendants. */
export function findTopVisibleMessageSlot(slots, { top, bottom }) {
  if (!(bottom > top)) return null;
  let low = 0;
  let high = slots.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (slots[middle].getBoundingClientRect().bottom <= top) low = middle + 1;
    else high = middle;
  }
  const slot = slots[low];
  return slot && slot.getBoundingClientRect().top < bottom ? slot : null;
}

/** Ignore layout/automatic scrolls and the latest-message resting position. */
export function shouldRevealChatScrollDate({
  scrollTop, previousScrollTop, scrollHeight, clientHeight,
  programmatic = false, hasMoreNewer = false,
}) {
  if (programmatic || clientHeight <= 0 || scrollHeight <= clientHeight + 1) return false;
  const top = Math.max(0, scrollTop);
  const previousTop = Math.max(0, previousScrollTop);
  const distanceFromBottom = Math.max(0, scrollHeight - top - clientHeight);
  return Math.abs(top - previousTop) > 1 && (hasMoreNewer || distanceFromBottom > 20);
}