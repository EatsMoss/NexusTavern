/** Builds nested offsets once per tree/geometry change, not on each scroll event. */
export function buildVirtualTreeLayout(nodes, { measurements = new Map(), itemHeight = 48, headerHeight = 42, gap = 8, groupGap = 4, groupPadding = 4, border = 1 } = {}) {
  const build = (items, spacing) => {
    let top = 0;
    const rows = items.map((node) => {
      const children = node.children && node.open ? build(node.children, groupGap) : null;
      const header = measurements.get(`header:${node.key}`) || node.estimatedHeaderHeight || headerHeight;
      const height = node.children
        ? border * 2 + header + (children ? groupPadding * 2 + (children.height || node.emptyBodyHeight || 0) : 0)
        : measurements.get(`item:${node.key}`) || node.estimatedHeight || itemHeight;
      const row = { node, top, height, children, headerHeight: header, bodyOffset: border + header + groupPadding };
      top += height + spacing;
      return row;
    });
    return { rows, gap: spacing, height: Math.max(0, top - (rows.length ? spacing : 0)) };
  };
  return build(nodes, gap);
}

/** Retains ancestor containers and exact spacer heights for intersecting/pinned rows. */
export function sliceVirtualTree(layout, { scrollTop = 0, viewportHeight = 640, overscan = 400, pinnedKeys = new Set() } = {}) {
  const low = Math.max(0, scrollTop - overscan);
  const high = scrollTop + Math.max(1, viewportHeight) + overscan;
  const containsPinned = (row) => pinnedKeys.has(row.node.key) || Boolean(row.children?.rows.some(containsPinned));
  const visit = (table, offset) => {
    const parts = [];
    let cursor = 0;
    const lowerBound = (predicate) => {
      let start = 0;
      let end = table.rows.length;
      while (start < end) {
        const mid = (start + end) >>> 1;
        if (predicate(table.rows[mid])) end = mid;
        else start = mid + 1;
      }
      return start;
    };
    const start = lowerBound((row) => offset + row.top + row.height > low);
    const end = lowerBound((row) => offset + row.top >= high);
    const indices = new Set();
    for (let index = start; index < end; index += 1) indices.add(index);
    if (pinnedKeys.size) table.rows.forEach((row, index) => { if (containsPinned(row)) indices.add(index); });
    for (const index of [...indices].sort((a, b) => a - b)) {
      const row = table.rows[index];
      const absoluteTop = offset + row.top;
      if (row.top > cursor) parts.push({ spacer: Math.max(0, row.top - cursor - table.gap) });
      const children = row.children ? visit(row.children, absoluteTop + row.bodyOffset) : null;
      parts.push({ ...row, children });
      cursor = row.top + row.height + table.gap;
    }
    if (cursor < table.height) parts.push({ spacer: table.height - cursor });
    return { parts, height: table.height, gap: table.gap };
  };
  return visit(layout, 0);
}

/** Exposes every logical slot to pointer sorting, including unmounted rows. */
export function measureVirtualTreeSlots(layout, rootRect) {
  const metrics = new Map();
  const visit = (table, scopeId, top, left, width) => {
    const containerRect = { top, bottom: top + table.height, left, right: left + width, width, height: table.height };
    const rects = table.rows.map((row) => ({
      top: top + row.top, bottom: top + row.top + row.height, left, right: left + width,
      width, height: row.height, cy: top + row.top + row.height / 2,
    }));
    const headerRects = rects.map((rect, index) => ({ ...rect,
      height: table.rows[index].headerHeight, bottom: rect.top + table.rows[index].headerHeight,
    }));
    metrics.set(scopeId, { scopeId, containerRect, rects, headerRects, gap: table.gap });
    for (const row of table.rows) if (row.children) {
      visit(row.children, row.node.key, top + row.top + row.bodyOffset, left + 6, Math.max(0, width - 12));
      const body = metrics.get(row.node.key);
      if (!body.rects.length && row.node.emptyBodyHeight) {
        body.containerRect.height = row.node.emptyBodyHeight;
        body.containerRect.bottom = body.containerRect.top + row.node.emptyBodyHeight;
      }
    }
  };
  visit(layout, 'root', rootRect.top, rootRect.left, rootRect.width);
  return metrics;
}

/** Returns the visible header/item offset without requiring the row to be mounted. */
export function findVirtualTreeRow(layout, key, offset = 0) {
  for (const row of layout.rows) {
    const top = offset + row.top;
    if (row.node.key === key) return { top, height: row.children ? row.bodyOffset : row.height };
    if (row.children) {
      const found = findVirtualTreeRow(row.children, key, top + row.bodyOffset);
      if (found) return found;
    }
  }
  return null;
}

export function computeVirtualTreeRevealScroll(row, scrollTop, viewportHeight, rootOffset = 0) {
  const top = rootOffset + row.top;
  const bottom = top + row.height;
  if (top < scrollTop) return Math.max(0, top);
  if (bottom > scrollTop + viewportHeight) return Math.max(0, bottom - viewportHeight);
  return scrollTop;
}