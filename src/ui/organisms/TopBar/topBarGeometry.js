/** Returns whether the edge toggle would intrude into the reading-column actions. */
export function shouldInlineRightToggle({ trackRight, edgeRight, toggleWidth, gap }) {
  if (![trackRight, edgeRight, toggleWidth, gap].every(Number.isFinite)) return true;
  return edgeRight - toggleWidth < trackRight + gap;
}