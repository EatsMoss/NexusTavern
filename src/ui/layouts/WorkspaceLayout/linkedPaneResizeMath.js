import { clampResizeSize } from '../../molecules/TomeResizeCurtain/resizeCurtainMath.js';

/** Shared total-width bounds include the navigation rail only on the left. */
export function getLinkedPaneResizeBounds({ minWidth, maxLeftWidth, maxRightWidth, leftWidthOffset }) {
  return {
    minWidth: minWidth + leftWidthOffset,
    maxWidth: Math.min(maxLeftWidth + leftWidthOffset, maxRightWidth),
  };
}

export function resolveLinkedPaneWidths(totalWidth, bounds, leftWidthOffset) {
  const width = clampResizeSize(totalWidth, bounds.minWidth, bounds.maxWidth);
  return { leftWidth: width - leftWidthOffset, rightWidth: width };
}