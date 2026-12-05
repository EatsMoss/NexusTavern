import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  SPLIT_DEFAULTS,
  normalizeSplitRatio,
  computeSplitLayout,
  clampPinnedDrag,
} from './splitGeometry.js';

const RATIO_KEY = 'nexustavern_char_split_ratio';
const GALLERY_MARGINS_H = 10;

function verticalPadding(element) {
  if (!element) return 0;
  const style = getComputedStyle(element);
  return (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0);
}

function readStoredSplitRatio(fallbackRatio = SPLIT_DEFAULTS.ratio) {
  const safeFallback = normalizeSplitRatio(fallbackRatio, SPLIT_DEFAULTS.ratio);
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(RATIO_KEY);
      if (raw !== null && raw.trim() !== '') {
        return normalizeSplitRatio(raw, safeFallback);
      }
    } catch {
      // ignore
    }
  }
  return safeFallback;
}

function persistSplitRatio(ratio) {
  if (typeof localStorage === 'undefined') return;
  try {
    if (ratio === null || ratio === undefined) {
      localStorage.removeItem(RATIO_KEY);
    } else {
      localStorage.setItem(RATIO_KEY, Number(ratio).toFixed(6));
    }
  } catch {
    // ignore
  }
}

export function usePinnedSplit({
  enabled = false,
  rootRef,
  pinnedRef,
  pinnedHeaderRef,
  pinnedGridRef,
  allChromeRef,
  initialRatio = null,
  onRatioChange,
  recomputeKey = '',
}) {
  const resolvedInitialRatio = readStoredSplitRatio(initialRatio);
  const ratioRef = useRef(resolvedInitialRatio);
  const [layout, setLayout] = useState(() =>
    computeSplitLayout({ ratio: resolvedInitialRatio }),
  );
  const isDraggingRef = useRef(false);
  const onRatioChangeRef = useRef(onRatioChange);
  onRatioChangeRef.current = onRatioChange;

  const measure = useCallback(() => {
    if (!enabled) return null;
    const root = rootRef.current;
    if (!root || !root.clientHeight || root.clientHeight <= 120) return null;

    let oneRowH = SPLIT_DEFAULTS.oneRowH;
    const grid = pinnedGridRef.current;
    if (grid) {
      const tile = grid.querySelector('.bb-char-tile, .bb-folder-tile');
      if (tile && tile.offsetHeight > 30) {
        const gap = Number.parseFloat(getComputedStyle(grid).rowGap) || 8;
        oneRowH = tile.offsetHeight + gap;
      }
    }

    return {
      totalH: root.clientHeight,
      pinnedHeaderH: pinnedHeaderRef.current
        ? pinnedHeaderRef.current.offsetHeight + 8
        : SPLIT_DEFAULTS.pinnedHeaderH,
      allChromeH: allChromeRef.current
        ? allChromeRef.current.offsetHeight + GALLERY_MARGINS_H + verticalPadding(allChromeRef.current.closest('.bb-char-tome__all-wrap'))
        : SPLIT_DEFAULTS.allChromeH,
      splitterH: SPLIT_DEFAULTS.splitterH,
      oneRowH,
      ratio: ratioRef.current,
      extraPinnedH: verticalPadding(pinnedRef.current),
    };
  }, [enabled, rootRef, pinnedRef, pinnedHeaderRef, pinnedGridRef, allChromeRef]);

  const apply = useCallback(() => {
    const metrics = measure();
    if (metrics) setLayout(computeSplitLayout(metrics));
  }, [measure]);

  useEffect(() => {
    if (!enabled || initialRatio === null || initialRatio === undefined || isDraggingRef.current) {
      return;
    }
    let hasLocal = false;
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(RATIO_KEY);
        hasLocal = raw !== null && raw.trim() !== '';
      } catch {
        hasLocal = false;
      }
    }
    if (!hasLocal) {
      const normalized = normalizeSplitRatio(initialRatio, SPLIT_DEFAULTS.ratio);
      ratioRef.current = normalized;
      persistSplitRatio(normalized);
      apply();
    }
  }, [enabled, initialRatio, apply]);

  useLayoutEffect(() => {
    if (enabled) apply();
  }, [enabled, apply, recomputeKey]);

  useEffect(() => {
    if (!enabled || !rootRef.current || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    let raf = null;
    const observer = new ResizeObserver(() => {
      if (isDraggingRef.current || raf !== null) return;
      raf = requestAnimationFrame(() => {
        raf = null;
        apply();
      });
    });
    observer.observe(rootRef.current);
    if (pinnedHeaderRef.current) observer.observe(pinnedHeaderRef.current);
    if (allChromeRef.current) observer.observe(allChromeRef.current);
    const firstTile = pinnedGridRef.current?.querySelector('.bb-char-tile, .bb-folder-tile');
    if (firstTile) observer.observe(firstTile);
    return () => {
      observer.disconnect();
      if (raf !== null) cancelAnimationFrame(raf);
    };
  }, [enabled, rootRef, pinnedHeaderRef, pinnedGridRef, allChromeRef, apply, recomputeKey]);

  const setPinnedHeight = useCallback(
    (heightPx) => {
      if (!enabled) return;
      const metrics = measure();
      if (!metrics) return;
      const startPinnedH = pinnedRef.current?.offsetHeight || layout.pinnedH;
      const { minPinnedH, maxPinnedH, availableH } = computeSplitLayout(metrics);
      const next = clampPinnedDrag({
        startPinnedH,
        dy: heightPx - startPinnedH,
        minPinnedH,
        maxPinnedH,
        availableH,
      });
      ratioRef.current = next.ratio;
      const saved = Number(next.ratio.toFixed(6));
      if (!isDraggingRef.current) {
        persistSplitRatio(saved);
        onRatioChangeRef.current?.(saved);
      }
      setLayout((prev) => ({
        ...prev,
        pinnedH: next.pinnedH,
        minPinnedH,
        maxPinnedH,
        availableH,
      }));
    },
    [enabled, measure, layout.pinnedH, pinnedRef],
  );

  const resetSplit = useCallback(() => {
    ratioRef.current = SPLIT_DEFAULTS.ratio;
    persistSplitRatio(null);
    onRatioChangeRef.current?.(null);
    apply();
  }, [apply]);

  const startResize = useCallback(() => { isDraggingRef.current = true; }, []);
  const finishResize = useCallback(() => {
    isDraggingRef.current = false;
    const saved = Number(ratioRef.current.toFixed(6));
    persistSplitRatio(saved);
    onRatioChangeRef.current?.(saved);
  }, []);

  return {
    layout,
    isDragging: isDraggingRef,
    setPinnedHeight,
    startResize,
    finishResize,
    resetSplit,
    apply,
  };
}
