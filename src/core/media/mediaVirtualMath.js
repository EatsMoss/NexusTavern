/**
 * Pure virtualized Pinterest-style masonry layout grouped by date.
 * - Preserves each image's original aspect ratio within safe bounds [9:16 .. 16:9]
 *   so extreme strips/banners are clamped and cleanly cropped via object-fit: cover.
 * - Produces deterministic (left, top, width, height) coordinates per tile and
 *   fast viewport windowing so thousands of items scroll smoothly without pagination.
 */

export const DEFAULT_DATE_HEADER_HEIGHT = 34;
export const DEFAULT_SECTION_GAP = 14;
export const DEFAULT_GRID_GAP = 8;

// Safe aspect-ratio guardrails: 9:16 portrait (0.5625) to 16:9 landscape (1.7778)
export const MIN_MASONRY_RATIO = 9 / 16;
export const MAX_MASONRY_RATIO = 16 / 9;

export function clampMasonryAspectRatio(width, height, fallbackRatio = 1) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (w <= 0 || h <= 0) {
    return Math.max(MIN_MASONRY_RATIO, Math.min(MAX_MASONRY_RATIO, fallbackRatio));
  }
  const raw = w / h;
  if (!Number.isFinite(raw) || raw <= 0) return fallbackRatio;
  return Math.max(MIN_MASONRY_RATIO, Math.min(MAX_MASONRY_RATIO, raw));
}

export function computeGridGeometry({
  containerWidth = 480,
  tileSize = 140,
  gap = DEFAULT_GRID_GAP,
} = {}) {
  const safeWidth = Math.max(120, Number(containerWidth) || 480);
  const safeTile = Math.max(72, Number(tileSize) || 140);
  const safeGap = Math.max(0, Number(gap) || 0);
  const cols = Math.max(1, Math.floor((safeWidth + safeGap) / (safeTile + safeGap)));
  const colWidth = Math.max(56, (safeWidth - (cols - 1) * safeGap) / cols);
  return { cols, colWidth, cellSize: colWidth };
}

export function buildVirtualizedMasonryLayout(
  filteredItems = [],
  {
    cols = 4,
    colWidth = 140,
    gap = DEFAULT_GRID_GAP,
    headerHeight = DEFAULT_DATE_HEADER_HEIGHT,
    sectionGap = DEFAULT_SECTION_GAP,
    ratioOverrides = null,
  } = {},
) {
  const safeCols = Math.max(1, Math.floor(Number(cols) || 1));
  const safeColW = Math.max(56, Number(colWidth) || 140);
  const safeGap = Math.max(0, Number(gap) || 0);
  const safeHeaderH = Math.max(24, Number(headerHeight) || DEFAULT_DATE_HEADER_HEIGHT);
  const safeSectionGap = Math.max(0, Number(sectionGap) || 0);

  if (!Array.isArray(filteredItems) || filteredItems.length === 0) {
    return { nodes: [], totalHeight: 0, indexToNode: new Map() };
  }

  // Group into contiguous date sections (preserving current sort order)
  const sections = [];
  for (let idx = 0; idx < filteredItems.length; idx += 1) {
    const item = filteredItems[idx];
    if (!item) continue;
    const dateKey = item.dateKey || 'unknown';
    const dateLabel = item.dateLabel || 'Undated Media';
    const last = sections[sections.length - 1];
    if (!last || last.dateKey !== dateKey) {
      sections.push({ dateKey, dateLabel, entries: [{ item, index: idx }] });
    } else {
      last.entries.push({ item, index: idx });
    }
  }

  const nodes = [];
  const indexToNode = new Map();
  let y = 0;

  for (let s = 0; s < sections.length; s += 1) {
    const sec = sections[s];
    if (s > 0 && safeSectionGap > 0) {
      y += safeSectionGap;
    }

    nodes.push({
      type: 'date',
      key: `date:${sec.dateKey}:${s}`,
      dateKey: sec.dateKey,
      dateLabel: sec.dateLabel,
      count: sec.entries.length,
      top: y,
      height: safeHeaderH,
      bottom: y + safeHeaderH,
    });
    y += safeHeaderH;

    const colHeights = new Array(safeCols).fill(y);

    for (let i = 0; i < sec.entries.length; i += 1) {
      const { item, index } = sec.entries[i];

      // Pick the shortest column (classic Pinterest masonry)
      let bestCol = 0;
      let minH = colHeights[0];
      for (let c = 1; c < safeCols; c += 1) {
        if (colHeights[c] < minH) {
          minH = colHeights[c];
          bestCol = c;
        }
      }

      const override = ratioOverrides?.get?.(item.url);
      const ratio =
        override && Number.isFinite(override)
          ? clampMasonryAspectRatio(override, 1)
          : clampMasonryAspectRatio(item.width, item.height, item.isVideo ? 16 / 9 : 1);

      const tileHeight = Math.max(48, Math.round(safeColW / ratio));
      const left = bestCol * (safeColW + safeGap);
      const top = colHeights[bestCol];
      const bottom = top + tileHeight;

      const node = {
        type: 'tile',
        key: item.url || `tile:${index}`,
        dateKey: sec.dateKey,
        item,
        index,
        left,
        top,
        width: safeColW,
        height: tileHeight,
        bottom,
      };
      nodes.push(node);
      indexToNode.set(index, node);

      colHeights[bestCol] = bottom + safeGap;
    }

    let sectionBottom = y;
    for (let c = 0; c < safeCols; c += 1) {
      if (colHeights[c] > sectionBottom) sectionBottom = colHeights[c];
    }
    y = Math.max(y, sectionBottom - safeGap);
  }

  return {
    nodes,
    totalHeight: Math.ceil(y + 16),
    indexToNode,
  };
}

export function computeVisibleMasonryNodes(
  nodes = [],
  { scrollTop = 0, viewportHeight = 600, overscanPx = 480 } = {},
) {
  const len = nodes.length;
  if (len === 0) return [];

  const safeScroll = Math.max(0, Number(scrollTop) || 0);
  const safeViewport = Math.max(100, Number(viewportHeight) || 600);
  const safeOverscan = Math.max(0, Number(overscanPx) || 0);

  const minY = Math.max(0, safeScroll - safeOverscan);
  const maxY = safeScroll + safeViewport + safeOverscan;

  const visible = [];
  for (let i = 0; i < len; i += 1) {
    const node = nodes[i];
    if (node.bottom >= minY && node.top <= maxY) {
      visible.push(node);
    }
  }
  return visible;
}
