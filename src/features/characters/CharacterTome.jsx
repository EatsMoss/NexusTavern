import React, { useMemo, useRef, useState, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useViewport } from '@core/hooks/useViewport.js';
import { setPrivacyMode, usePrivacyMode } from '@core/session/privacyStore.js';
import {
  TOUCH_LONG_PRESS_MS,
  MOUSE_DRAG_THRESHOLD_PX,
  resolvePointerDragMode,
  shouldCancelLongPressOnMove,
  triggerDragHaptic,
  installTouchDragGuard,
  swallowNextSyntheticClick,
} from '@core/hooks/touchGestureMath.js';
import {
  Button,
  Input,
  SearchInput,
  IconToggleButton,
  TagChip,
  TagPicker,
  BookmarkRibbons,
  CharacterCardTile,
  FolderTile,
  MultiSelectBar,
  WorkspacePanel,
  TomeResizeCurtain,
  PanelScreenHeader,
  LibraryViewToolbar,
  Divider,
  KebabMenu,
} from '@ui/index.js';
import { AmbientSurfaceLight } from '../../ui/atoms/AmbientStageLights/AmbientSurfaceLight.jsx';
import { PinnedSection } from './PinnedSection.jsx';
import { FolderPopover } from './FolderPopover.jsx';
import { CharacterGallery } from './CharacterGallery.jsx';
import { sortCards, countCardsByTag, filterPinnedEntries, TAG_MODES } from './tagFilters.js';
import { usePinnedSplit } from './usePinnedSplit.js';
import { computeGalleryColumns, resolveGalleryGridGap } from './galleryDensity.js';
import { characterSortOptions } from './gallerySort.js';
import './CharacterTome.css';

const REORDER_DWELL_MS = 45;
const PIN_TAB_SWITCH_DWELL_MS = 340;
const CHAR_AUTO_SCROLL_EDGE_PX = 52;
const CHAR_AUTO_SCROLL_MAX_STEP_PX = 12;

/**
 * Captures the baseline (un-transformed) slot rectangles of a grid container
 * at the start of a drag gesture so slot hit-testing never oscillates while
 * cards animate apart.
 */
function measureGridSlots(gridEl, slotSelector, colsCount) {
  if (!gridEl) return null;
  const gridRect = gridEl.getBoundingClientRect();
  const slotEls = Array.from(gridEl.querySelectorAll(slotSelector));
  const rects = slotEls.map((el) => {
    const r = el.getBoundingClientRect();
    return {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
      cx: r.left + r.width / 2,
      cy: r.top + r.height / 2,
    };
  });

  let cols = Number(colsCount) || 5;
  if (typeof window !== 'undefined' && window.getComputedStyle) {
    const templateCols = window.getComputedStyle(gridEl).gridTemplateColumns;
    if (templateCols && templateCols !== 'none') {
      const tracks = templateCols.trim().split(/\s+/).filter(Boolean);
      if (tracks.length > 0) {
        cols = tracks.length;
      }
    }
  }

  let stepX = 0;
  let stepY = 0;
  const gridStyles = window.getComputedStyle(gridEl);
  const columnGap = parseFloat(gridStyles.columnGap) || 0;
  const rowGap = parseFloat(gridStyles.rowGap) || 0;

  if (rects.length >= 2) {
    stepX = rects[1].left - rects[0].left;
  } else if (rects.length === 1) {
    stepX = rects[0].width + columnGap;
  }

  if (rects.length > cols) {
    stepY = rects[cols].top - rects[0].top;
  } else if (rects.length >= 1) {
    stepY = rects[0].height + rowGap;
  }

  return {
    gridRect,
    scrollTop: gridEl.scrollTop || 0,
    rects,
    cols,
    stepX,
    stepY,
  };
}

/**
 * Resolves the current hover action ('merge' | 'reorder') inside a measured grid.
 * Uses both pointer coordinates and the dragged card ghost rectangle with hysteresis
 * so dropping a card onto another card to form a folder feels effortless and stable.
 */
function hitTestGrid(clientX, clientY, metrics, options) {
  if (!metrics) return null;
  const { rects } = metrics;
  const { isInternalReorder, sourceIndex, canMerge, scope, prevHover } = options;

  if (rects.length === 0) {
    return {
      scope,
      mode: 'reorder',
      sourceIndex: isInternalReorder ? sourceIndex : -1,
      targetIndex: 0,
      onTileEdge: false,
    };
  }

  const getVisualRect = (cardIdx) => {
    const baseRect = rects[cardIdx];
    if (!baseRect) return null;
    if (
      !prevHover ||
      prevHover.scope !== scope ||
      prevHover.mode !== 'reorder' ||
      typeof prevHover.targetIndex !== 'number'
    ) {
      return baseRect;
    }

    const tIdx = prevHover.targetIndex;
    let destSlot = cardIdx;
    if (isInternalReorder && typeof sourceIndex === 'number' && sourceIndex >= 0) {
      if (cardIdx === sourceIndex) return baseRect;
      if (sourceIndex < tIdx && cardIdx > sourceIndex && cardIdx <= tIdx) {
        destSlot = cardIdx - 1;
      } else if (sourceIndex > tIdx && cardIdx >= tIdx && cardIdx < sourceIndex) {
        destSlot = cardIdx + 1;
      }
    } else if (cardIdx >= tIdx) {
      destSlot = cardIdx + 1;
    }

    if (destSlot === cardIdx) return baseRect;
    if (rects[destSlot]) return rects[destSlot];

    const cols = metrics.cols || 5;
    const dx = ((destSlot % cols) - (cardIdx % cols)) * (metrics.stepX || 0);
    const dy = (Math.floor(destSlot / cols) - Math.floor(cardIdx / cols)) * (metrics.stepY || 0);
    return {
      left: baseRect.left + dx,
      right: baseRect.right + dx,
      top: baseRect.top + dy,
      bottom: baseRect.bottom + dy,
      width: baseRect.width,
      height: baseRect.height,
      cx: baseRect.cx + dx,
      cy: baseRect.cy + dy,
    };
  };

  // Helper: converts an insertion boundary `gapIndex` (0 .. rects.length, where `k` means
  // the corridor between slot `k - 1` and slot `k`) into a slot `targetIndex`.
  const gapToTargetIndex = (gapIndex) => {
    const clampedGap = Math.max(0, Math.min(rects.length, gapIndex));
    if (!isInternalReorder || typeof sourceIndex !== 'number' || sourceIndex < 0) {
      return clampedGap;
    }
    if (clampedGap <= sourceIndex) {
      return clampedGap;
    }
    return Math.min(rects.length - 1, clampedGap - 1);
  };

  // 0a. Keep an already-open reorder slot stable while pointer is inside its dashed placeholder
  // (padded by 6px to include the adjacent grid gap so it never flickers).
  if (
    prevHover?.scope === scope &&
    prevHover?.mode === 'reorder' &&
    typeof prevHover.targetIndex === 'number'
  ) {
    const openIdx = prevHover.targetIndex;
    const openRect = rects[openIdx];
    const isDisplacedOpenSlot = !isInternalReorder || openIdx !== sourceIndex;
    if (
      isDisplacedOpenSlot &&
      openRect &&
      clientX >= openRect.left - 6 &&
      clientX <= openRect.right + 6 &&
      clientY >= openRect.top - 4 &&
      clientY <= openRect.bottom + 4
    ) {
      return {
        scope,
        mode: 'reorder',
        sourceIndex: isInternalReorder ? sourceIndex : -1,
        targetIndex: openIdx,
        onTileEdge: false,
      };
    }
  }

  // 0b. Hysteresis: if already merging into slot `lockedIdx`, keep merge locked
  // while pointer stays inside the 60% x 80% retention zone of that card.
  if (
    canMerge &&
    prevHover?.scope === scope &&
    prevHover?.mode === 'merge' &&
    typeof prevHover.targetIndex === 'number'
  ) {
    const lockedIdx = prevHover.targetIndex;
    const lockedRect = rects[lockedIdx];
    if (lockedRect && !(isInternalReorder && lockedIdx === sourceIndex)) {
      const ptrRelX = (clientX - lockedRect.left) / Math.max(1, lockedRect.width);
      const ptrRelY = (clientY - lockedRect.top) / Math.max(1, lockedRect.height);
      const ptrInsideRetention =
        ptrRelX >= 0.2 && ptrRelX <= 0.8 && ptrRelY >= 0.1 && ptrRelY <= 0.9;

      if (ptrInsideRetention) {
        return {
          scope,
          mode: 'merge',
          sourceIndex: isInternalReorder ? sourceIndex : -1,
          targetIndex: lockedIdx,
          onTileEdge: false,
        };
      }
    }
  }

  // 1. Check if pointer hits the current visual position of any card -> merge if inside 52%x76% center
  if (canMerge) {
    for (let i = 0; i < rects.length; i += 1) {
      if (isInternalReorder && i === sourceIndex) continue;
      const vr = getVisualRect(i);
      if (!vr) continue;
      if (clientX >= vr.left && clientX <= vr.right && clientY >= vr.top && clientY <= vr.bottom) {
        const relX = (clientX - vr.left) / Math.max(1, vr.width);
        const relY = (clientY - vr.top) / Math.max(1, vr.height);
        const pointerInMergeZone =
          relX >= 0.24 && relX <= 0.76 && relY >= 0.12 && relY <= 0.88;
        if (pointerInMergeZone) {
          return {
            scope,
            mode: 'merge',
            sourceIndex: isInternalReorder ? sourceIndex : -1,
            targetIndex: i,
            onTileEdge: false,
          };
        }
      }
    }
  }

  // 1b. Direct pointer hit inside a baseline slot rectangle:
  // left half maps to boundary `i` (before slot `i`), right half maps to boundary `i + 1` (after slot `i`).
  // This makes the right 24% of card `k - 1`, the 8px gap, and the left 24% of card `k`
  // one continuous, unified insertion corridor between card `k - 1` and card `k`.
  for (let i = 0; i < rects.length; i += 1) {
    const r = rects[i];
    if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
      if (isInternalReorder && i === sourceIndex) {
        return {
          scope,
          mode: 'reorder',
          sourceIndex,
          targetIndex: sourceIndex,
          onTileEdge: false,
        };
      }

      const relX = (clientX - r.left) / Math.max(1, r.width);
      const gapIndex = relX < 0.5 ? i : i + 1;

      return {
        scope,
        mode: 'reorder',
        sourceIndex: isInternalReorder ? sourceIndex : -1,
        targetIndex: gapToTargetIndex(gapIndex),
        onTileEdge: true,
      };
    }
  }

  // 2. Pointer is in the gap between slots or in the trailing area of the grid
  let bestGapIndex = rects.length;
  let bestDist = Infinity;

  for (let i = 0; i < rects.length; i += 1) {
    const r = rects[i];
    const dx = clientX - r.cx;
    const dy = clientY - r.cy;
    const dist = dx * dx + dy * dy;
    if (dist < bestDist) {
      bestDist = dist;
      bestGapIndex = clientX < r.cx ? i : i + 1;
    }
  }

  return {
    scope,
    mode: 'reorder',
    sourceIndex: isInternalReorder ? sourceIndex : -1,
    targetIndex: gapToTargetIndex(bestGapIndex),
    onTileEdge: false,
  };
}

export function CharacterTome({
  pinnedLayout,
  cards,
  groups,
  tags,
  gallery,
  selectedCardId,
  hiddenTagIds,
  visibleCards = null,
  visibleGroups = null,
  multiSelectActive = false,
  multiSelectedIds = [],
  onToggleMultiSelect,
  onToggleMultiSelectMode,
  onSelectAllResults,
  onClearMultiSelect,
  onExitMultiSelect,
  totalSelectableCount = 0,
  allResultsSelected = false,
  multiSelectActions = [],
  multiSelectActiveActionId = null,
  multiSelectPopover = null,
  onSelect,
  onOpen,
  onTogglePin,
  onOpenTag,
  onCreateTag,
  onOpenCreateModal,
  onOpenCreateGroup,
  onDropImportFiles,
  onExportAllCharacters,
  exportingCharacters = false,
  kebabItemsFor,
  kebabItemsForFolder,
  kebabItemsForTagFolder,
  userName = 'User',
  loading = false,
  splitRatio = null,
  onSplitRatioChange,
}) {
  const tomeRef = useRef(null);
  const topChromeRef = useRef(null);
  const rootRef = useRef(null);
  const pinnedRef = useRef(null);
  const pinnedHeaderRef = useRef(null);
  const pinnedGridRef = useRef(null);
  const popoverRef = useRef(null);
  const popoverGridRef = useRef(null);
  const allWrapRef = useRef(null);
  const allChromeRef = useRef(null);
  const allScrollRef = useRef(null);
  const importFileInputRef = useRef(null);

  const [dragState, setDragState] = useState(null);
  const [openAllTagId, setOpenAllTagId] = useState(null);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [viewOptionsOpen, setViewOptionsOpen] = useState(false);
  const [newTagBarOpen, setNewTagBarOpen] = useState(false);
  const [newTagDraft, setNewTagDraft] = useState('');
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const newTagInputRef = useRef(null);
  const { isMobile } = useViewport();
  const latestPinnedRef = useRef(pinnedLayout);
  latestPinnedRef.current = pinnedLayout;
  const latestGalleryRef = useRef(gallery);
  latestGalleryRef.current = gallery;
  const canSplitView = Boolean(gallery?.setSplitView && !isMobile);
  const privacyMode = usePrivacyMode();
  const isSplitMode = Boolean(gallery?.splitView && !isMobile);
  const isPinnedMode = !isSplitMode && gallery?.entityFilter === 'pinned';

  const tagById = useMemo(() => {
    const map = new Map();
    for (const tag of tags || []) map.set(String(tag.id), tag);
    return map;
  }, [tags]);

  const tagNameById = useMemo(() => {
    const map = new Map();
    for (const tag of tags || []) map.set(String(tag.id), String(tag.name || ''));
    return map;
  }, [tags]);

  const filteredPinnedEntries = useMemo(
    () =>
      filterPinnedEntries(pinnedLayout?.resolvedEntries || [], {
        query: gallery.query,
        chipState: gallery.chipState,
        entityFilter: gallery.entityFilter,
        isSplitMode,
        tagNameById,
      }),
    [
      pinnedLayout?.resolvedEntries,
      gallery.query,
      gallery.chipState,
      gallery.entityFilter,
      isSplitMode,
      tagNameById,
    ],
  );
  const matchingTagsCount = useMemo(() => {
    const q = String(gallery.query || '').trim().toLowerCase();
    if (!q) return (tags || []).length;
    return (tags || []).filter((t) => String(t.name || '').toLowerCase().includes(q)).length;
  }, [tags, gallery.query]);

  const isPinnedSubset = filteredPinnedEntries !== (pinnedLayout?.resolvedEntries || []);
  const isPinnedSubsetRef = useRef(isPinnedSubset);
  isPinnedSubsetRef.current = isPinnedSubset;

  const tagCounts = useMemo(() => countCardsByTag(cards || []), [cards]);

  const pickerTags = useMemo(
    () =>
      (tags || []).map((tag) => ({
        id: tag.id,
        name: tag.name,
        count: tagCounts[String(tag.id)] || 0,
      })),
    [tags, tagCounts],
  );

  const activeChips = useMemo(
    () =>
      (gallery?.activeChipIds || [])
        .map((id) => {
          const tag = tagById.get(String(id));
          if (!tag) return null;
          const rawMode = gallery?.chipState?.[id];
          return {
            id,
            name: tag.name,
            mode: TAG_MODES.includes(rawMode) ? rawMode : 'or',
            count: tagCounts[String(id)] || 0,
          };
        })
        .filter(Boolean),
    [gallery?.activeChipIds, gallery?.chipState, tagById, tagCounts],
  );

  useEffect(() => {
    if (gallery.entityFilter !== 'tags') {
      if (openAllTagId !== null) setOpenAllTagId(null);
      if (newTagBarOpen) {
        setNewTagBarOpen(false);
        setNewTagDraft('');
      }
    }
  }, [gallery.entityFilter, openAllTagId, newTagBarOpen]);

  const handleCommitQuickTag = useCallback(() => {
    const trimmed = newTagDraft.trim();
    if (!trimmed) return;
    onCreateTag?.(trimmed);
    setNewTagDraft('');
    setNewTagBarOpen(false);
  }, [newTagDraft, onCreateTag]);

  const activeAllTagFolder = useMemo(() => {
    if (!openAllTagId || gallery.entityFilter !== 'tags') return null;
    const tag = (tags || []).find((t) => String(t.id) === String(openAllTagId));
    if (!tag) return null;
    const rawMembers = (cards || []).filter((c) =>
      (c.tagIds || c.tags || []).map(String).includes(String(tag.id)),
    );
    const sortedMembers = sortCards(rawMembers, gallery.sortMode);
    return {
      type: 'tag-folder',
      id: `tag:${tag.id}`,
      tagId: String(tag.id),
      name: tag.name,
      items: sortedMembers,
    };
  }, [openAllTagId, gallery.entityFilter, gallery.sortMode, tags, cards]);

  const handleOpenPinnedFolder = useCallback(
    (id) => {
      setOpenAllTagId(null);
      pinnedLayout?.setOpenFolderId?.((prev) => (prev === id ? null : id));
    },
    [pinnedLayout],
  );

  const handleToggleAllTagFolder = useCallback(
    (tagId) => {
      if (tagId == null) {
        setOpenAllTagId(null);
        return;
      }
      const key = String(tagId);
      pinnedLayout?.setOpenFolderId?.(null);
      setOpenAllTagId((prev) => (prev === key ? null : key));
    },
    [pinnedLayout],
  );

  const [measuredGridWidth, setMeasuredGridWidth] = useState(0);

  useEffect(() => {
    const targetEl = pinnedGridRef.current || allScrollRef.current || rootRef.current;
    if (!targetEl || typeof ResizeObserver === 'undefined') return undefined;

    const updateWidth = () => {
      const w =
        pinnedGridRef.current?.clientWidth ||
        allScrollRef.current?.clientWidth ||
        rootRef.current?.clientWidth ||
        0;
      if (w > 0) setMeasuredGridWidth(w);
    };

    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(targetEl);
    if (rootRef.current && rootRef.current !== targetEl) {
      ro.observe(rootRef.current);
    }
    return () => ro.disconnect();
  }, [gallery.entityFilter]);

  const gridGap = resolveGalleryGridGap(isMobile);
  const colsCount = useMemo(() => {
    const targetCardSize = Number(gallery.cardSize) || 88;
    const width = measuredGridWidth || 480;
    return computeGalleryColumns(width, targetCardSize, gridGap);
  }, [measuredGridWidth, gallery.cardSize, gridGap]);

  const pinnedEntriesCount = pinnedLayout?.resolvedEntries?.length || 0;
  const splitRecomputeKey = `${isSplitMode}:${pinnedEntriesCount}:${colsCount}:${gallery.cardSize}:${gallery.entityFilter}:${gallery.activeChipIds?.length || 0}`;

  const { layout, setPinnedHeight, startResize, finishResize, resetSplit } = usePinnedSplit({
    enabled: isSplitMode,
    rootRef,
    pinnedRef,
    pinnedHeaderRef,
    pinnedGridRef,
    allChromeRef,
    initialRatio: splitRatio,
    onRatioChange: onSplitRatioChange,
    recomputeKey: splitRecomputeKey,
  });

  const gridStyle = useMemo(
    () => ({
      ...gallery.gridStyle,
      '--bb-char-cols': colsCount,
      '--bb-char-grid-gap': `${gridGap}px`,
    }),
    [gallery.gridStyle, colsCount, gridGap],
  );

  useEffect(() => {
    return () => {
      document.body.classList.remove('bb-char-dragging');
    };
  }, []);

  const handleStartPointerDrag = useCallback(
    (e, meta) => {
      if (e.button !== undefined && e.button !== 0) return;
      const targetEl = e.currentTarget;
      if (!targetEl) return;

      const dragMode = resolvePointerDragMode({
        pointerType: e.pointerType,
        onHandle: false,
      });

      const startX = e.clientX;
      const startY = e.clientY;
      const tileRect = targetEl.getBoundingClientRect();
      let ghostW = tileRect.width;
      let ghostH = tileRect.height;
      let offsetX = startX - tileRect.left;
      let offsetY = startY - tileRect.top;

      if (meta.fromRow) {
        const sampleSlot = pinnedGridRef.current?.querySelector('[data-bb-pinned-slot]');
        if (sampleSlot) {
          const sampleRect = sampleSlot.getBoundingClientRect();
          if (sampleRect.width > 24 && sampleRect.height > 24) {
            ghostW = sampleRect.width;
            ghostH = sampleRect.height;
          }
        }
        if (ghostW === tileRect.width) {
          ghostW = Number(gallery.cardSize) || 88;
          ghostH = Math.round(ghostW * 1.5);
        }
        offsetX = Math.round(ghostW / 2);
        offsetY = Math.round(ghostH / 2);
      }

      let active = false;
      let pinnedMetrics = null;
      let popoverMetrics = null;
      let currentHover = null;
      let pendingRawHover = null;
      let pendingReorderKey = null;
      let reorderDwellTimer = null;
      let pinTabSwitchTimer = null;
      let longPressTimer = null;
      let autoScrollRaf = null;
      let lastGhost = null;
      let outsidePopover = false;
      let latestClientX = startX;
      let latestClientY = startY;

      const disposeTouchGuard =
        dragMode !== 'threshold' ? installTouchDragGuard(() => active) : () => {};

      const clearReorderTimer = () => {
        if (reorderDwellTimer !== null) {
          clearTimeout(reorderDwellTimer);
          reorderDwellTimer = null;
        }
        pendingReorderKey = null;
        pendingRawHover = null;
      };

      let topBarHoverOpenTimer = null;
      let lastGroupHoverKey = null;
      const isDraggableGroupMember = Boolean(
        meta.card &&
          !meta.card.isGroup &&
          meta.sourceType !== 'folder' &&
          meta.sourceType !== 'tag-folder',
      );

      const clearTopBarHoverTimer = () => {
        if (topBarHoverOpenTimer !== null) {
          clearTimeout(topBarHoverOpenTimer);
          topBarHoverOpenTimer = null;
        }
      };

      const emitGroupDragHover = (detail) => {
        const nextKey = detail ? `${detail.target}:${detail.insertIndex ?? 'none'}` : null;
        if (nextKey === lastGroupHoverKey) return;
        lastGroupHoverKey = nextKey;
        window.dispatchEvent(new CustomEvent('nexustavern:group-drag-hover', { detail }));
      };

      const computeGroupDropTarget = (clientX, clientY) => {
        const hitEl = document.elementFromPoint(clientX, clientY);
        if (!hitEl) return null;
        const scenarioDropEl = hitEl.closest?.('[data-group-scenario-dropzone="true"]');
        if (scenarioDropEl) {
          return { cardId: meta.card.id, target: 'scenario', insertIndex: null };
        }
        const dropZoneEl = hitEl.closest?.('[data-group-dropzone="true"]');
        if (!dropZoneEl) return null;
        const rosterListEl = dropZoneEl.querySelector?.('[data-group-roster-list="true"]');
        const rows = rosterListEl
          ? Array.from(rosterListEl.querySelectorAll('[data-group-member-index]'))
          : [];
        let insertIndex = rows.length;
        for (let i = 0; i < rows.length; i += 1) {
          const rect = rows[i].getBoundingClientRect();
          if (clientY < rect.top + rect.height / 2) {
            insertIndex = i;
            break;
          }
        }
        return { cardId: meta.card.id, target: 'member', insertIndex };
      };

      const clearPinTabTimer = () => {
        if (pinTabSwitchTimer !== null) {
          clearTimeout(pinTabSwitchTimer);
          pinTabSwitchTimer = null;
        }
      };

      const clearLongPressTimer = () => {
        if (longPressTimer !== null) {
          clearTimeout(longPressTimer);
          longPressTimer = null;
        }
      };

      const pushDragState = () => {
        if (!active || !lastGhost) return;
        setDragState({
          active: true,
          sourceOrigin: meta.sourceOrigin,
          sourceType: meta.sourceType,
          sourceIndex: meta.sourceIndex,
          sourceFolderId: meta.sourceFolderId,
          draggedCard: meta.card || null,
          folderEntry: meta.folderEntry || null,
          tagId: meta.tagId || null,
          ghost: lastGhost,
          outsidePopover,
          pinnedMetrics,
          popoverMetrics,
          hover: currentHover,
        });
      };

      const runAutoScrollLoop = () => {
        if (!active) {
          autoScrollRaf = null;
          return;
        }
        const candidates = [
          popoverGridRef.current,
          latestGalleryRef.current?.splitView ? pinnedGridRef.current : null,
          allScrollRef.current,
        ].filter(Boolean);

        for (const scrollEl of candidates) {
          if (scrollEl.scrollHeight <= scrollEl.clientHeight + 2) continue;
          const spRect = scrollEl.getBoundingClientRect();
          if (
            latestClientX < spRect.left - 12 ||
            latestClientX > spRect.right + 12 ||
            latestClientY < spRect.top - 12 ||
            latestClientY > spRect.bottom + 12
          ) {
            continue;
          }
          let delta = 0;
          if (latestClientY < spRect.top + CHAR_AUTO_SCROLL_EDGE_PX) {
            const ratio =
              (spRect.top + CHAR_AUTO_SCROLL_EDGE_PX - latestClientY) /
              CHAR_AUTO_SCROLL_EDGE_PX;
            delta = -Math.ceil(Math.min(1, ratio) * CHAR_AUTO_SCROLL_MAX_STEP_PX);
          } else if (latestClientY > spRect.bottom - CHAR_AUTO_SCROLL_EDGE_PX) {
            const ratio =
              (latestClientY - (spRect.bottom - CHAR_AUTO_SCROLL_EDGE_PX)) /
              CHAR_AUTO_SCROLL_EDGE_PX;
            delta = Math.ceil(Math.min(1, ratio) * CHAR_AUTO_SCROLL_MAX_STEP_PX);
          }
          if (delta !== 0) {
            const prevScroll = scrollEl.scrollTop;
            scrollEl.scrollTop += delta;
            if (scrollEl.scrollTop !== prevScroll) {
              if (pinnedGridRef.current) {
                pinnedMetrics = measureGridSlots(
                  pinnedGridRef.current,
                  '[data-bb-pinned-slot]',
                  colsCount,
                );
              }
              if (popoverGridRef.current && meta.sourceFolderType === 'folder') {
                popoverMetrics = measureGridSlots(
                  popoverGridRef.current,
                  '[data-bb-popover-slot]',
                  colsCount,
                );
              }
              pushDragState();
            }
            break;
          }
        }
        autoScrollRaf = requestAnimationFrame(runAutoScrollLoop);
      };

      const activateDrag = () => {
        if (active) return;
        active = true;
        if (dragMode !== 'threshold') {
          triggerDragHaptic(10);
        }
        document.body.classList.add('bb-char-dragging');
        if (meta.sourceType === 'folder' || meta.sourceType === 'tag-folder') {
          latestPinnedRef.current?.setOpenFolderId?.(null);
          setOpenAllTagId(null);
        }
        pinnedMetrics = measureGridSlots(
          pinnedGridRef.current,
          '[data-bb-pinned-slot]',
          colsCount,
        );
        if (popoverGridRef.current && meta.sourceFolderType === 'folder') {
          popoverMetrics = measureGridSlots(
            popoverGridRef.current,
            '[data-bb-popover-slot]',
            colsCount,
          );
        }
        lastGhost = {
          x: latestClientX - offsetX,
          y: latestClientY - offsetY,
          width: ghostW,
          height: ghostH,
        };
        if (!autoScrollRaf) {
          autoScrollRaf = requestAnimationFrame(runAutoScrollLoop);
        }
        pushDragState();
      };

      const cleanupListeners = () => {
        clearLongPressTimer();
        clearReorderTimer();
        clearPinTabTimer();
        clearTopBarHoverTimer();
        emitGroupDragHover(null);
        disposeTouchGuard();
        if (autoScrollRaf !== null) {
          cancelAnimationFrame(autoScrollRaf);
          autoScrollRaf = null;
        }
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        document.body.classList.remove('bb-char-dragging');
      };

      if (dragMode === 'long-press') {
        longPressTimer = setTimeout(() => {
          longPressTimer = null;
          activateDrag();
        }, TOUCH_LONG_PRESS_MS);
      }

      const onPointerMove = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        latestClientX = ev.clientX;
        latestClientY = ev.clientY;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;

        if (!active) {
          if (dragMode === 'long-press') {
            if (shouldCancelLongPressOnMove(dx, dy)) {
              cleanupListeners();
            }
            return;
          }
          if (Math.hypot(dx, dy) < MOUSE_DRAG_THRESHOLD_PX) return;
          activateDrag();
        }

        if (ev.cancelable) {
          ev.preventDefault();
        }

        const ghostX = ev.clientX - offsetX;
        const ghostY = ev.clientY - offsetY;
        lastGhost = {
          x: ghostX,
          y: ghostY,
          width: ghostW,
          height: ghostH,
        };
        const ghostRect = {
          left: ghostX,
          top: ghostY,
          right: ghostX + ghostW,
          bottom: ghostY + ghostH,
          width: ghostW,
          height: ghostH,
        };

        const pinnedBox =
          (latestGalleryRef.current?.splitView ? pinnedRef.current : pinnedGridRef.current)?.getBoundingClientRect() ||
          null;
        const popoverBox = popoverRef.current?.getBoundingClientRect() || null;
        const pinTabEl = tomeRef.current?.querySelector('[data-bb-pin-drop-tab="true"]');
        const pinTabBox = pinTabEl?.getBoundingClientRect() || null;
        const pinTabViewportBox = pinTabEl?.closest('[role="tablist"]')?.getBoundingClientRect() || pinTabBox;

        if (isDraggableGroupMember) {
          const topBarTriggerEl = document.querySelector('[data-topbar-chat-trigger="true"]');
          const topBarRect = topBarTriggerEl?.getBoundingClientRect() || null;
          const overTopBarTrigger =
            topBarRect &&
            ev.clientX >= topBarRect.left - 8 &&
            ev.clientX <= topBarRect.right + 8 &&
            ev.clientY >= topBarRect.top - 8 &&
            ev.clientY <= topBarRect.bottom + 8;

          if (overTopBarTrigger && !document.querySelector('[data-topbar-chat-popover="true"]')) {
            if (topBarHoverOpenTimer === null) {
              topBarHoverOpenTimer = setTimeout(() => {
                topBarHoverOpenTimer = null;
                window.dispatchEvent(new CustomEvent('nexustavern:topbar-group-hover-open'));
              }, 300);
            }
          } else {
            clearTopBarHoverTimer();
          }

          const groupTarget = computeGroupDropTarget(ev.clientX, ev.clientY);
          emitGroupDragHover(groupTarget);
        }

        // 1. Dragging from inside an open folder popover:
        //    As soon as the pointer leaves the folder bounds, close the folder immediately
        //    so the card can be placed freely into Pinned or dropped out of the folder.
        if (meta.sourceOrigin === 'folder-popover' && !outsidePopover) {
          const insidePop =
            popoverBox &&
            ev.clientX >= popoverBox.left - 8 &&
            ev.clientX <= popoverBox.right + 8 &&
            ev.clientY >= popoverBox.top - 8 &&
            ev.clientY <= popoverBox.bottom + 8;

          if (insidePop) {
            clearReorderTimer();
            clearPinTabTimer();
            currentHover =
              meta.sourceFolderType === 'folder' && popoverMetrics
                ? hitTestGrid(ev.clientX, ev.clientY, popoverMetrics, {
                    isInternalReorder: true,
                    sourceIndex: meta.sourceIndex,
                    canMerge: false,
                    scope: 'popover',
                    ghostRect,
                    prevHover: currentHover,
                  })
                : null;
            outsidePopover = false;
            pushDragState();
            return;
          }

          outsidePopover = true;
          currentHover = null;
          latestPinnedRef.current?.setOpenFolderId?.(null);
          setOpenAllTagId(null);
          pinnedMetrics = measureGridSlots(
            pinnedGridRef.current,
            '[data-bb-pinned-slot]',
            colsCount,
          );
        }

        const overPinTab =
          (meta.sourceOrigin === 'all' ||
            meta.sourceOrigin === 'all-tag' ||
            meta.sourceOrigin === 'folder-popover') &&
          pinTabBox &&
          ev.clientX >= pinTabViewportBox.left &&
          ev.clientX <= pinTabViewportBox.right &&
          ev.clientX >= pinTabBox.left - 6 &&
          ev.clientX <= pinTabBox.right + 6 &&
          ev.clientY >= pinTabBox.top - 6 &&
          ev.clientY <= pinTabBox.bottom + 6;

        if (overPinTab && latestGalleryRef.current?.entityFilter !== 'pinned') {
          clearReorderTimer();
          currentHover = { scope: 'pin-tab', mode: 'pin' };
          if (pinTabSwitchTimer === null) {
            pinTabSwitchTimer = setTimeout(() => {
              pinTabSwitchTimer = null;
              latestGalleryRef.current?.setEntityFilter?.('pinned');
              window.requestAnimationFrame(() => {
                pinnedMetrics = measureGridSlots(
                  pinnedGridRef.current,
                  '[data-bb-pinned-slot]',
                  colsCount,
                );
                currentHover = null;
                pushDragState();
              });
            }, PIN_TAB_SWITCH_DWELL_MS);
          }
          pushDragState();
          return;
        }
        clearPinTabTimer();

        if (
          latestGalleryRef.current?.splitView &&
          (meta.sourceOrigin === 'pinned' ||
            (meta.sourceOrigin === 'folder-popover' &&
              outsidePopover &&
              meta.sourceFolderType === 'folder')) &&
          pinnedBox &&
          ev.clientY > pinnedBox.bottom + 24
        ) {
          clearReorderTimer();
          currentHover = {
            scope: 'pinned',
            mode: 'unpin',
            sourceIndex: meta.sourceOrigin === 'pinned' ? meta.sourceIndex : -1,
            targetIndex: meta.sourceOrigin === 'pinned' ? meta.sourceIndex : -1,
          };
        } else if (
          pinnedBox &&
          ev.clientY >= pinnedBox.top - 16 &&
          ev.clientY <= pinnedBox.bottom + 28 &&
          ev.clientX >= pinnedBox.left - 16 &&
          ev.clientX <= pinnedBox.right + 16
        ) {
          if (!pinnedMetrics) {
            pinnedMetrics = measureGridSlots(
              pinnedGridRef.current,
              '[data-bb-pinned-slot]',
              colsCount,
            );
          }
          // Hovering over the Pinned section
          const rawHover = hitTestGrid(ev.clientX, ev.clientY, pinnedMetrics, {
            isInternalReorder: meta.sourceOrigin === 'pinned',
            sourceIndex: meta.sourceOrigin === 'pinned' ? meta.sourceIndex : -1,
            canMerge: meta.sourceType === 'item',
            scope: 'pinned',
            ghostRect,
            prevHover: currentHover,
          });

          const isNeutralSelfSlot =
            rawHover?.mode === 'reorder' &&
            meta.sourceOrigin === 'pinned' &&
            rawHover.targetIndex === meta.sourceIndex;

          const isTrailingEmptySlot =
            rawHover?.mode === 'reorder' &&
            pinnedMetrics &&
            (pinnedMetrics.rects.length === 0 ||
              (!rawHover.onTileEdge && rawHover.targetIndex >= pinnedMetrics.rects.length));

          if (!rawHover || rawHover.mode === 'merge' || isNeutralSelfSlot || isTrailingEmptySlot) {
            clearReorderTimer();
            currentHover = rawHover;
          } else if (meta.sourceType === 'item') {
            // Delay slot displacement briefly when moving across cards/gaps so target cards
            // stay still when the user is aiming to drop one card onto another.
            const key = `${rawHover.scope}:${rawHover.mode}:${rawHover.targetIndex}`;
            if (
              currentHover?.mode === 'reorder' &&
              currentHover?.targetIndex === rawHover.targetIndex
            ) {
              clearReorderTimer();
              currentHover = rawHover;
            } else if (pendingReorderKey !== key) {
              clearReorderTimer();
              pendingReorderKey = key;
              pendingRawHover = rawHover;
              reorderDwellTimer = setTimeout(() => {
                reorderDwellTimer = null;
                pendingReorderKey = null;
                currentHover = pendingRawHover;
                pendingRawHover = null;
                pushDragState();
              }, REORDER_DWELL_MS);
            } else {
              pendingRawHover = rawHover;
            }
          } else {
            clearReorderTimer();
            currentHover = rawHover;
          }
        } else {
          clearReorderTimer();
          currentHover = null;
        }

        pushDragState();
      };

      const onPointerCancel = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        cleanupListeners();
        setDragState(null);
      };

      const onPointerUp = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        const effectiveHover = currentHover || pendingRawHover;
        cleanupListeners();

        if (!active) {
          if (meta.sourceType === 'folder' || meta.sourceType === 'tag-folder') {
            meta.onClick?.(ev);
          }
          return;
        }

        if (ev.cancelable) {
          ev.preventDefault();
        }
        swallowNextSyntheticClick();
        setDragState(null);

        if (isDraggableGroupMember) {
          const dropTarget = computeGroupDropTarget(ev.clientX, ev.clientY);
          if (dropTarget) {
            window.dispatchEvent(
              new CustomEvent('nexustavern:card-drop-to-group', {
                detail: dropTarget,
              }),
            );
            return;
          }
        }

        const ctrl = latestPinnedRef.current;
        if (!ctrl) return;

        if (effectiveHover?.scope === 'pin-tab') {
          const endIdx = (ctrl.resolvedEntries || []).length;
          if (meta.card) {
            ctrl.pinOrMoveItemToIndex?.(meta.card.id, endIdx);
          } else if (meta.sourceOrigin === 'all-tag' && meta.tagId != null) {
            ctrl.pinTagFolderToIndex?.(meta.tagId, endIdx);
          }
          return;
        }

        if (!effectiveHover) {
          if (
            meta.sourceOrigin === 'folder-popover' &&
            outsidePopover &&
            meta.sourceFolderType === 'folder' &&
            meta.card
          ) {
            ctrl.removeCardFromFolder?.(meta.sourceFolderId, meta.card.id, false);
          }
          return;
        }

        if (effectiveHover.scope === 'popover' && effectiveHover.mode === 'reorder') {
          ctrl.reorderFolderMember?.(
            meta.sourceFolderId,
            meta.sourceIndex,
            effectiveHover.targetIndex,
          );
          return;
        }

        if (effectiveHover.scope === 'pinned') {
          if (isPinnedSubsetRef.current) {
            const endIdx = (ctrl.resolvedEntries || []).length;
            if (meta.card) {
              ctrl.pinOrMoveItemToIndex?.(meta.card.id, endIdx);
            } else if (meta.sourceOrigin === 'all-tag' && meta.tagId != null) {
              ctrl.pinTagFolderToIndex?.(meta.tagId, endIdx);
            }
            return;
          }

          if (effectiveHover.mode === 'unpin') {
            if (meta.sourceOrigin === 'pinned') {
              ctrl.unpinEntryAt?.(meta.sourceIndex);
            } else if (
              meta.sourceOrigin === 'folder-popover' &&
              meta.sourceFolderType === 'folder' &&
              meta.card
            ) {
              ctrl.removeCardFromFolder?.(meta.sourceFolderId, meta.card.id, true);
            }
            return;
          }

          if (effectiveHover.mode === 'merge' && meta.card) {
            ctrl.mergeCardIntoEntry?.(
              meta.card.id,
              effectiveHover.targetIndex,
              meta.sourceFolderId || null,
            );
            return;
          }

          if (effectiveHover.mode === 'reorder') {
            if (meta.sourceOrigin === 'pinned') {
              ctrl.reorderEntry?.(meta.sourceIndex, effectiveHover.targetIndex);
            } else if (
              (meta.sourceOrigin === 'all' || meta.sourceOrigin === 'folder-popover') &&
              meta.card
            ) {
              ctrl.pinOrMoveItemToIndex?.(meta.card.id, effectiveHover.targetIndex);
            } else if (meta.sourceOrigin === 'all-tag' && meta.tagId != null) {
              ctrl.pinTagFolderToIndex?.(meta.tagId, effectiveHover.targetIndex);
            }
          }
        }
      };

      window.addEventListener('pointermove', onPointerMove, { passive: false });
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
    },
    [colsCount, gallery.cardSize],
  );
  const pinnedDropHovered = Boolean(
    dragState?.active && dragState.hover?.scope === 'pin-tab',
  );
  const supportsTagFilter =
    gallery.entityFilter === 'characters' ||
    gallery.entityFilter === 'pinned' ||
    gallery.entityFilter === 'groups';

  const handleOpenNewTagBar = useCallback(() => {
    setNewTagBarOpen(true);
    requestAnimationFrame(() => newTagInputRef.current?.focus());
  }, []);

  const handleResetSearchAndFilters = useCallback(() => {
    gallery.setQuery('');
    gallery.clearTagChips();
  }, [gallery]);

  const pinnedSectionNode = (
    <PinnedSection
      entries={pinnedLayout?.resolvedEntries || []}
      filteredEntries={filteredPinnedEntries}
      entityFilter={gallery.entityFilter}
      isSplitMode={isSplitMode}
      onResetFilters={handleResetSearchAndFilters}
      showHeader={isSplitMode}
      selectedId={selectedCardId}
      openFolderId={pinnedLayout?.openFolderId || null}
      multiSelectActive={multiSelectActive}
      multiSelectedIds={multiSelectedIds}
      onToggleMultiSelect={onToggleMultiSelect}
      onSelect={onSelect}
      onOpen={onOpen}
      onTogglePin={onTogglePin}
      onOpenFolder={handleOpenPinnedFolder}
      onRenameFolder={pinnedLayout?.renameFolder}
      onStartPointerDrag={handleStartPointerDrag}
      kebabItemsFor={kebabItemsFor}
      kebabItemsForFolder={kebabItemsForFolder}
      dragState={dragState}
      gridStyle={gridStyle}
      headerRef={pinnedHeaderRef}
      anchorHeaderRef={topChromeRef}
      gridRef={pinnedGridRef}
      popoverRef={popoverRef}
      popoverGridRef={popoverGridRef}
    />
  );

  const primaryActions = (
    <>
      {gallery.entityFilter !== 'groups' &&
        gallery.entityFilter !== 'tags' &&
        onDropImportFiles && (
          isMobile ? <IconToggleButton
            variant="tonal"
            size={isMobile ? 'md' : 'sm'}
            icon="fileImport"
            active={false}
            label="Import cards"
            tooltip="Import cards (.png / .json)"
            onToggle={() => importFileInputRef.current?.click()}
          /> : <Button
            variant="b1"
            emphasis="outlined"
            size="sm"
            icon="fileImport"
            title="Import cards (.png / .json)"
            onClick={() => importFileInputRef.current?.click()}
          >
            Import
          </Button>
        )}

      {gallery.entityFilter === 'tags' && onCreateTag ? (
        <Button
          variant="b1"
          emphasis={newTagBarOpen ? 'tonal' : 'filled'}
          size={isMobile ? 'md' : 'sm'}
          icon={newTagBarOpen ? 'close' : 'plus'}
          className="bb-char-tome__primary-cta"
          title={newTagBarOpen ? 'Cancel creating tag' : 'Create a new tag'}
          aria-label={newTagBarOpen ? 'Cancel creating tag' : 'Create a new tag'}
          onClick={() => {
            setNewTagBarOpen((prev) => {
              const next = !prev;
              if (next) {
                requestAnimationFrame(() => newTagInputRef.current?.focus());
              } else {
                setNewTagDraft('');
              }
              return next;
            });
          }}
        >
          {newTagBarOpen ? 'Cancel' : 'New Tag'}
        </Button>
      ) : gallery.entityFilter === 'groups' && onOpenCreateGroup ? (
        <Button
          variant="b1"
          emphasis="filled"
          size={isMobile ? 'md' : 'sm'}
          icon="users"
          className="bb-char-tome__primary-cta"
          title="Create a new group chat"
          aria-label="Create a new group chat"
          onClick={onOpenCreateGroup}
        >
          New Group
        </Button>
      ) : (
        onOpenCreateModal &&
        gallery.entityFilter !== 'groups' && (
          <Button
            variant="b1"
            emphasis="filled"
            size={isMobile ? 'md' : 'sm'}
            icon="plus"
            className="bb-char-tome__primary-cta"
            title="Create or import character"
            aria-label="Create or import character"
            onClick={() => onOpenCreateModal('create')}
          >
            New
          </Button>
        )
      )}
      {!isMobile && (
        <KebabMenu size="sm" title="Character library actions" items={[
          {
            id: 'export-all-characters',
            label: 'Export All Characters',
            icon: 'fileExport',
            disabled: exportingCharacters || !cards?.length,
            onClick: onExportAllCharacters,
          },
        ]} />
      )}
    </>
  );

  return (
    <div
      ref={tomeRef}
      className={[
        'bb-char-tome',
        isSplitMode ? 'bb-char-tome--split-windows' : '',
        multiSelectActive ? 'is-multi-select-active' : '',
        isDraggingFiles ? 'is-dropping-files' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          e.stopPropagation();
          if (!isDraggingFiles) setIsDraggingFiles(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setIsDraggingFiles(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer?.files?.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          setIsDraggingFiles(false);
          onDropImportFiles?.(e.dataTransfer.files);
        }
      }}
    >
      <div className="bb-char-tome__top-chrome" ref={topChromeRef}>
        {isSplitMode && <AmbientSurfaceLight />}
        {!isMobile && (
          <PanelScreenHeader title="Characters" count={cards?.length || 0} variant="page" fullBleed actions={primaryActions} />
        )}
        <div className="bb-char-tome__search-bar">
          <div className="bb-char-tome__search-field">
            <SearchInput
              size="md"
              value={gallery.query}
              onChange={(next) => {
                gallery.setQuery(next);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && tagPickerOpen) setTagPickerOpen(false);
              }}
              placeholder={
                gallery.entityFilter === 'tags'
                  ? 'Search tags...'
                  : gallery.entityFilter === 'groups'
                    ? 'Search groups...'
                    : isPinnedMode
                      ? 'Search starred...'
                      : 'Search characters...'
              }
              trailing={
                supportsTagFilter ? (
                  <TagPicker
                    compact
                    inline
                    open={tagPickerOpen}
                    onOpenChange={(open) => {
                      setTagPickerOpen(open);
                      if (open) setViewOptionsOpen(false);
                    }}
                    tags={pickerTags}
                    chipState={gallery.chipState}
                    selectedIds={gallery.activeChipIds}
                    onSelectMode={gallery.setTagChipMode}
                    onToggleTag={(id) =>
                      gallery.chipState[id] ? gallery.removeTagChip(id) : gallery.toggleTagChip(id)
                    }
                    onClearAll={gallery.clearTagChips}
                    onCreateTag={onCreateTag}
                  />
                ) : null
              }
            />
          </div>

          {isMobile && <div className="bb-char-tome__create-actions">{primaryActions}</div>}

          {onDropImportFiles && (
            <input
              ref={importFileInputRef}
              type="file"
              accept=".png,.json,image/png,application/json"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files?.length > 0) onDropImportFiles(e.target.files);
                e.target.value = '';
              }}
            />
          )}
        </div>

        <LibraryViewToolbar
          navigation={
            <BookmarkRibbons
              variant="secondary"
              ariaLabel="Library view"
              hideOverflowCounts
              compact
              scrollable
              fadeBg="var(--bb-tome-surface-bg, var(--md-sys-color-background))"
              activeId={gallery.entityFilter}
              onChange={(nextId) => {
                setTagPickerOpen(false);
                setViewOptionsOpen(false);
                gallery.setEntityFilter(nextId);
              }}
              tabs={[
                {
                  id: 'characters',
                  label: 'All',
                  icon: 'gridView',
                  count: Array.isArray(visibleCards)
                    ? visibleCards.length
                    : (cards?.length || 0) + (groups?.length || 0),
                },
                !isSplitMode && {
                  id: 'pinned',
                  label: 'Starred',
                  icon: 'star',
                  count: filteredPinnedEntries.length,
                  highlighted: pinnedDropHovered,
                  dataAttrs: { 'data-bb-pin-drop-tab': 'true' },
                },
                {
                  id: 'groups',
                  label: 'Groups',
                  icon: 'users',
                  count: Array.isArray(visibleGroups) ? visibleGroups.length : groups?.length || 0,
                },
                { id: 'tags', label: 'Tags', icon: 'tags', count: matchingTagsCount },
              ].filter(Boolean)}
            />
          }
          viewOpen={viewOptionsOpen}
          onViewOpenChange={(open) => {
            setViewOptionsOpen(open);
            if (open) setTagPickerOpen(false);
          }}
          cardSizePreset={gallery.cardSizePreset}
          onCardSizeChange={gallery.setCardSizePreset}
          layoutMode={gallery.layoutMode}
          onLayoutChange={gallery.setLayoutMode}
          showDisplay={gallery.entityFilter === 'characters' || gallery.entityFilter === 'groups'}
          sortOptions={isPinnedMode ? [] : characterSortOptions(gallery.sortMode, gallery.setSortMode)}
          sortHint={isPinnedMode ? 'Starred items use your custom order. Drag to arrange them.' : ''}
          privacyMode={privacyMode}
          onPrivacyChange={setPrivacyMode}
          splitView={isSplitMode}
          onSplitViewChange={gallery.setSplitView}
          canSplitView={canSplitView}
          multiSelectActive={multiSelectActive}
          onMultiSelectChange={gallery.entityFilter !== 'tags' ? onToggleMultiSelectMode : undefined}
        />

        {gallery.entityFilter === 'tags' && newTagBarOpen && onCreateTag && (
          <div className="bb-char-tome__new-tag-bar">
            <Input
              size="sm"
              inputRef={newTagInputRef}
              value={newTagDraft}
              placeholder="New tag name..."
              maxLength={40}
              onChange={(val) => setNewTagDraft(typeof val === 'string' ? val : val?.target?.value || '')}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCommitQuickTag();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setNewTagBarOpen(false);
                  setNewTagDraft('');
                }
              }}
            />
            <Button
              variant="b1"
              emphasis="filled"
              size="sm"
              icon="check"
              disabled={!newTagDraft.trim()}
              onClick={handleCommitQuickTag}
            >
              Create
            </Button>
          </div>
        )}

        {supportsTagFilter && activeChips.length > 0 && (
          <div className="bb-char-tome__active-tags">
            {activeChips.map((chip) => (
              <TagChip
                key={chip.id}
                label={chip.name}
                state={chip.mode}
                count={chip.count}
                onCycle={() => gallery.toggleTagChip(chip.id)}
                onRemove={() => gallery.removeTagChip(chip.id)}
              />
            ))}
            <Button
              variant="b2"
              size="sm"
              icon="close"
              title="Clear all tag filters"
              onClick={gallery.clearTagChips}
            >
              Clear
            </Button>
          </div>
        )}
        <Divider fullBleed />
      </div>

      <div className={isSplitMode ? 'bb-char-tome__split' : 'bb-char-tome__stage'} ref={rootRef}>
        {isSplitMode && (
          <>
            <WorkspacePanel
              className="bb-char-tome__pinned"
              ref={pinnedRef}
              style={{ height: layout.pinnedH, minHeight: layout.minPinnedH }}
            >
              {pinnedSectionNode}
            </WorkspacePanel>

            <TomeResizeCurtain
              orientation="horizontal"
              placement="gutter"
              label="Starred section"
              width={layout.pinnedH}
              minWidth={layout.minPinnedH}
              maxWidth={layout.maxPinnedH}
              onChangeWidth={setPinnedHeight}
              onResizeStart={startResize}
              onResizeEnd={finishResize}
              onReset={resetSplit}
            />
          </>
        )}

        <WorkspacePanel
          rounded={isSplitMode}
          className="bb-char-tome__all-wrap"
          ref={allWrapRef}
          style={isSplitMode ? { minHeight: layout.minAllH } : undefined}
        >
          <CharacterGallery
            cards={cards}
            groups={groups}
            visibleCards={visibleCards}
            visibleGroups={visibleGroups}
            tags={tags}
            pinnedEntries={pinnedLayout?.resolvedEntries || []}
            visiblePinnedCount={filteredPinnedEntries.length}
            gallery={gallery}
            gridStyle={gridStyle}
            selectedId={selectedCardId}
            multiSelectActive={multiSelectActive}
            multiSelectedIds={multiSelectedIds}
            onToggleMultiSelect={onToggleMultiSelect}
            onTriggerImportFiles={
              onDropImportFiles ? () => importFileInputRef.current?.click() : null
            }
            onOpenCreateModal={onOpenCreateModal}
            onOpenCreateGroup={onOpenCreateGroup}
            onStartCreateTag={onCreateTag ? handleOpenNewTagBar : null}
            onResetFilters={handleResetSearchAndFilters}
            hiddenTagIds={hiddenTagIds}
            onSelect={onSelect}
            onOpen={onOpen}
            onTogglePin={onTogglePin}
            openTagFolderId={openAllTagId}
            onOpenTag={(tagId) => {
              handleToggleAllTagFolder(tagId);
              onOpenTag?.(tagId);
            }}
            onStartPointerDrag={handleStartPointerDrag}
            dragState={dragState}
            kebabItemsFor={kebabItemsFor}
            kebabItemsForTagFolder={kebabItemsForTagFolder}
            userName={userName}
            pinnedSlot={isSplitMode ? null : pinnedSectionNode}
            isSplitMode={isSplitMode}
            chromeRef={allChromeRef}
            scrollRef={allScrollRef}
            loading={loading}
          />

            {/* Expanded Tag Folder Popover inside Characters / All / Tags */}
            <FolderPopover
              activeFolder={activeAllTagFolder}
              triggerKey={activeAllTagFolder ? `all:tag:${activeAllTagFolder.tagId}` : ''}
              anchorSectionRef={allWrapRef}
              anchorHeaderRef={isSplitMode ? allChromeRef : topChromeRef}
              popoverRef={popoverRef}
              popoverGridRef={popoverGridRef}
              gridStyle={gridStyle}
              selectedId={selectedCardId}
              multiSelectActive={multiSelectActive}
              multiSelectedIds={multiSelectedIds}
              onToggleMultiSelect={onToggleMultiSelect}
              onSelect={onSelect}
              onOpen={onOpen}
              onClose={() => setOpenAllTagId(null)}
              onRenameFolder={pinnedLayout?.renameFolder}
              onStartPointerDrag={handleStartPointerDrag}
              kebabItemsFor={kebabItemsFor}
              dragState={dragState}
            />
          </WorkspacePanel>

          {/* Floating M3 Contextual Action Bar at the bottom of the Left Tome */}
          <MultiSelectBar
            open={multiSelectActive}
            count={multiSelectedIds.length}
            totalSelectable={totalSelectableCount}
            allSelected={allResultsSelected}
            onSelectAll={onSelectAllResults}
            onClear={onClearMultiSelect}
            onClose={onExitMultiSelect}
            actions={multiSelectActions}
            activeActionId={multiSelectActiveActionId}
            popover={multiSelectPopover}
          />
        </div>

      {/* Floating Drag Ghost following pointer */}
      {dragState?.active &&
        dragState.ghost &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`bb-pinned-drag-ghost ${dragState.hover?.mode === 'merge' ? 'is-merging' : ''}`}
            style={{
              ...gridStyle,
              left: `${Math.round(dragState.ghost.x)}px`,
              top: `${Math.round(dragState.ghost.y)}px`,
              width: `${Math.round(dragState.ghost.width)}px`,
              height: `${Math.round(dragState.ghost.height)}px`,
            }}
          >
            {dragState.draggedCard ? (
              <CharacterCardTile item={dragState.draggedCard} showPinBadge={false} />
            ) : dragState.folderEntry ? (
              <FolderTile
                interactive={false}
                name={dragState.folderEntry.name}
                icon={dragState.folderEntry.type === 'tag-folder' ? 'tags' : 'folder'}
                items={dragState.folderEntry.items || []}
              />
            ) : null}
          </div>,
          document.body,
        )}
    </div>
  );
}


