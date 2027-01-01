/** Checks whether the complete counter fits inside the tab's padded content area. */
export function isTabCountOverflowing({ countLeft, countRight, tabLeft, tabRight, paddingLeft = 0, paddingRight = 0 }) {
  return countLeft < tabLeft + paddingLeft || countRight > tabRight - paddingRight;
}