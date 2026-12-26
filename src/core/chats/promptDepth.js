// Number gaps from the start at 0 or from the end at -1.
export function promptGap(depth, length) {
  const gap = depth < 0 ? length + depth + 1 : depth;
  return Math.max(0, Math.min(gap, length));
}
