export const TL_GROUP_GAP = 8;
export const TL_GROUP_PAD_Y = 3;
export const TL_GROUP_HEAD_HEIGHT = 44;
export const TL_BRANCHES_PAD_Y = 2;
export const TL_LEAF_ROW_HEIGHT = 84;
export const TL_LEAF_ROW_COMPACT_HEIGHT = 54;
export const TL_CHECKPOINT_ROW_HEIGHT = 72;
export const TL_CHECKPOINT_ROW_COMPACT_HEIGHT = 48;
export const TL_LEAF_ROW_GAP = 2;
export const TL_LEAF_STRIDE = TL_LEAF_ROW_HEIGHT + TL_LEAF_ROW_GAP;
export const TL_BRANCH_WINDOW_THRESHOLD = 12;
export const TL_OVERSCAN_PX = 560;

export function estimateTimelineLeafRowHeight(row) {
  if (!row || typeof row !== 'object') return TL_LEAF_ROW_HEIGHT;
  const rawPreview =
    typeof row.cleanedPreview === 'string' ? row.cleanedPreview : row.lastPreview;
  const hasPreview = Boolean(rawPreview && String(rawPreview).trim().length > 0);
  if (row.isCheckpointRow || row.isBranchRow) {
    return hasPreview ? TL_CHECKPOINT_ROW_HEIGHT : TL_CHECKPOINT_ROW_COMPACT_HEIGHT;
  }
  return hasPreview ? TL_LEAF_ROW_HEIGHT : TL_LEAF_ROW_COMPACT_HEIGHT;
}

/**
 * Precomputes cumulative Y offsets for all timeline groups (and cumulative
 * per-branch offsets inside large multi-branch groups) once per list mutation
 * so per-frame scroll slicing runs in `O(log G)` binary search time.
 */
export function buildTimelineVirtualLayouts({
  groups = [],
  collapsedRoots = null,
  hasSearchQuery = false,
  measuredGroupHeights = null,
} = {}) {
  const totalGroups = Array.isArray(groups) ? groups.length : 0;
  if (totalGroups === 0) {
    return { totalGroups: 0, totalHeight: 0, layouts: [] };
  }

  const layouts = new Array(totalGroups);
  const outerPad = TL_GROUP_PAD_Y * 2 + 2; // top/bottom pad + 1px top/bottom border
  const collapsedHeight = TL_GROUP_HEAD_HEIGHT + outerPad;
  let cursorY = 0;

  for (let i = 0; i < totalGroups; i += 1) {
    const grp = groups[i];
    const rows = grp?.visibleRows || [];
    const rowsCount = rows.length;
    const isCollapsed =
      Boolean(collapsedRoots && collapsedRoots.has(grp.rootFile)) && !hasSearchQuery;

    let height;
    let rowTops = null;
    let rowHeights = null;
    let branchesContentHeight = 0;

    if (isCollapsed) {
      const measuredCollapsed = measuredGroupHeights?.get?.(`collapsed:${grp.rootFile}`);
      height = measuredCollapsed > 0 ? measuredCollapsed : collapsedHeight;
    } else if (rowsCount > TL_BRANCH_WINDOW_THRESHOLD) {
      rowTops = new Float64Array(rowsCount);
      rowHeights = new Float64Array(rowsCount);
      let rowCursor = 0;
      for (let r = 0; r < rowsCount; r += 1) {
        const rh = estimateTimelineLeafRowHeight(rows[r]);
        rowTops[r] = rowCursor;
        rowHeights[r] = rh;
        rowCursor += rh + (r < rowsCount - 1 ? TL_LEAF_ROW_GAP : 0);
      }
      branchesContentHeight = rowCursor;
      height =
        TL_GROUP_HEAD_HEIGHT + outerPad + TL_BRANCHES_PAD_Y * 2 + branchesContentHeight;
    } else {
      const measuredExpanded = measuredGroupHeights?.get?.(grp.rootFile);
      if (measuredExpanded > 0) {
        height = measuredExpanded;
      } else {
        let sumRows = 0;
        for (let r = 0; r < rowsCount; r += 1) {
          sumRows +=
            estimateTimelineLeafRowHeight(rows[r]) + (r < rowsCount - 1 ? TL_LEAF_ROW_GAP : 0);
        }
        branchesContentHeight = sumRows;
        height = TL_GROUP_HEAD_HEIGHT + outerPad + TL_BRANCHES_PAD_Y * 2 + sumRows;
      }
    }

    const top = cursorY;
    const bottom = top + height;
    layouts[i] = {
      top,
      bottom,
      height,
      isCollapsed,
      rowsCount,
      rowTops,
      rowHeights,
      branchesContentHeight,
    };
    cursorY = bottom + (i < totalGroups - 1 ? TL_GROUP_GAP : 0);
  }

  return {
    totalGroups,
    totalHeight: layouts[totalGroups - 1].bottom,
    layouts,
  };
}

/**
 * Slices a prebuilt timeline layout table in `O(log G + log B)` time using binary search.
 */
export function sliceTimelineVirtualWindow(
  layoutTable,
  { scrollTop = 0, viewportHeight = 640, overscanPx = TL_OVERSCAN_PX } = {},
) {
  const layouts = layoutTable?.layouts;
  const totalGroups = layouts?.length || 0;
  if (totalGroups === 0) {
    return {
      startGroupIndex: 0,
      endGroupIndex: -1,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      branchRanges: [],
      signature: 'empty',
    };
  }

  const totalHeight = layoutTable.totalHeight;
  const safeScrollTop = Math.max(0, Number(scrollTop) || 0);
  const safeViewportH = viewportHeight > 0 ? viewportHeight : 640;
  const winTop = Math.max(0, safeScrollTop - overscanPx);
  const winBottom = safeScrollTop + safeViewportH + overscanPx;

  let lo = 0;
  let hi = totalGroups - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (layouts[mid].bottom < winTop) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  const startGroupIndex = lo;

  lo = startGroupIndex;
  hi = totalGroups - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (layouts[mid].top <= winBottom) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  const endGroupIndex = lo;

  const topSpacerPx = layouts[startGroupIndex].top;
  const bottomSpacerPx = Math.max(0, totalHeight - layouts[endGroupIndex].bottom);

  const visibleCount = endGroupIndex - startGroupIndex + 1;
  const branchRanges = new Array(visibleCount);
  let signature = `${startGroupIndex}:${endGroupIndex}`;

  for (let idx = 0; idx < visibleCount; idx += 1) {
    const i = startGroupIndex + idx;
    const layout = layouts[i];
    if (layout.isCollapsed || layout.rowsCount <= TL_BRANCH_WINDOW_THRESHOLD) {
      branchRanges[idx] = {
        startIndex: 0,
        endIndex: layout.rowsCount,
        topPadPx: TL_BRANCHES_PAD_Y,
        bottomPadPx: TL_BRANCHES_PAD_Y,
      };
      signature += `|${i}:a:${layout.rowsCount}:${layout.isCollapsed ? 1 : 0}`;
      continue;
    }

    const branchesOriginY =
      layout.top + TL_GROUP_PAD_Y + 1 + TL_GROUP_HEAD_HEIGHT + TL_BRANCHES_PAD_Y;
    const relTop = Math.max(0, winTop - branchesOriginY);
    const relBottom = Math.max(0, winBottom - branchesOriginY);
    const { rowTops, rowHeights, rowsCount, branchesContentHeight } = layout;

    let rLo = 0;
    let rHi = rowsCount - 1;
    while (rLo < rHi) {
      const mid = (rLo + rHi) >>> 1;
      if (rowTops[mid] + rowHeights[mid] < relTop) {
        rLo = mid + 1;
      } else {
        rHi = mid;
      }
    }
    const startIndex = rLo;

    rLo = startIndex;
    rHi = rowsCount - 1;
    while (rLo < rHi) {
      const mid = (rLo + rHi + 1) >>> 1;
      if (rowTops[mid] <= relBottom) {
        rLo = mid;
      } else {
        rHi = mid - 1;
      }
    }
    const endRowInclusive = rLo;
    const endIndex = endRowInclusive + 1;

    const topPadPx = TL_BRANCHES_PAD_Y + rowTops[startIndex];
    const usedBottom = rowTops[endRowInclusive] + rowHeights[endRowInclusive];
    const bottomPadPx = TL_BRANCHES_PAD_Y + Math.max(0, branchesContentHeight - usedBottom);

    branchRanges[idx] = {
      startIndex,
      endIndex,
      topPadPx,
      bottomPadPx,
    };
    signature += `|${i}:${startIndex}-${endIndex}`;
  }

  return {
    startGroupIndex,
    endGroupIndex,
    topSpacerPx,
    bottomSpacerPx,
    branchRanges,
    signature,
  };
}

/**
 * Computes exact virtualized group & nested leaf-branch slices for TimelineBranchList
 * so characters with 500–3,000+ `.jsonl` chats mount only ~15–25 branch rows at a time.
 */
export function computeTimelineVirtualSlice({
  groups = [],
  collapsedRoots = null,
  hasSearchQuery = false,
  measuredGroupHeights = null,
  scrollTop = 0,
  viewportHeight = 640,
  overscanPx = TL_OVERSCAN_PX,
} = {}) {
  const layoutTable = buildTimelineVirtualLayouts({
    groups,
    collapsedRoots,
    hasSearchQuery,
    measuredGroupHeights,
  });
  return sliceTimelineVirtualWindow(layoutTable, {
    scrollTop,
    viewportHeight,
    overscanPx,
  });
}
