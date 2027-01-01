/** Fits leading sort actions while reserving the display selector and overflow trigger. */
export function visibleSortActionCount(available, widths, displayWidth = 0, menuWidth = 36) {
  const total = widths.reduce((sum, width) => sum + width + 2, 0);
  if (total + displayWidth <= available) return widths.length;
  let remaining = available - displayWidth - menuWidth;
  let count = 0;
  for (const width of widths) {
    if (width + 2 > remaining) break;
    remaining -= width + 2;
    count += 1;
  }
  return count;
}