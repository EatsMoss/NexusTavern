/** Natural labelled width, independent of the current icon-only layout. */
export function getCompactTabsWidth(tabs, gap = 0) {
  return tabs.reduce((total, tab) => {
    const parts = [tab.iconWidth, tab.labelWidth, tab.countWidth].filter((width) => width > 0);
    return total + tab.padding + parts.reduce((sum, width) => sum + width, 0)
      + Math.max(0, parts.length - 1) * tab.contentGap + tab.actionWidth;
  }, Math.max(0, tabs.length - 1) * gap);
}