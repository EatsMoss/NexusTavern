import React, { useState, useRef, useLayoutEffect, useEffect, useCallback, useMemo } from 'react';
import { buildTimelineForest, cleanChatPreview, formatShortChatDate } from '@core/chats/timelineForest.js';
import { useViewport } from '@core/hooks/useViewport.js';
import { Button } from '../../atoms/Button/Button.jsx';
import { SearchInput } from '../../atoms/Input/Input.jsx';
import { Divider } from '../../atoms/Divider/Divider.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { ScrollIndicator } from '../../atoms/ScrollIndicator/ScrollIndicator.jsx';
import { ProgressIndicator } from '../../atoms/ProgressIndicator/ProgressIndicator.jsx';
import { SkeletonTimelineGroup } from '../../atoms/Skeleton/Skeleton.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';
import { PanelScreenHeader } from '../../molecules/PanelScreenHeader/PanelScreenHeader.jsx';
import { IconToggleButton } from '../../molecules/IconToggleGroup/IconToggleGroup.jsx';
import { EmptyState } from '../../molecules/EmptyState/EmptyState.jsx';
import { SettingsGroup, SettingsCard } from '../../molecules/SettingsCard/SettingsCard.jsx';
import { MultiSelectBar } from '../MultiSelectBar/MultiSelectBar.jsx';
import { Modal } from '../Modal/Modal.jsx';
import { TimelineGroupCard } from './TimelineGroupCard.jsx';
import { LegacyBranchBackups } from '../LegacyBranchBackups/LegacyBranchBackups.jsx';
import {
  buildTimelineVirtualLayouts,
  sliceTimelineVirtualWindow,
} from './timelineBranchWindow.js';
import './TimelineBranchList.css';

function nodeMatchesQuery(node, q) {
  if (!q) return true;
  const hay = `${node.fileName || ''} ${node.customTitle || ''} ${node.timelineTitle || ''} ${
    node.introTitle || ''
  } ${node.cleanedFirstPreview || ''} ${node.baseTitle || ''} ${node.branchLabel || ''} ${
    node.lastPreview || ''
  } ${node.personaName || ''}`.toLowerCase();
  return hay.includes(q);
}

function checkpointMatchesQuery(cp, q) {
  if (!q) return true;
  const hay = `${cp.label || ''} ${cp.preview || ''} ${cp.speakerName || ''} #${
    Number(cp.messageIndex || 0) + 1
  }`.toLowerCase();
  return hay.includes(q);
}

function branchMatchesQuery(br, q) {
  if (!q) return true;
  const hay = `branch #${Number(br.forkMessageIndex || 0) + 1} ${br.preview || ''} ${
    br.speakerName || ''
  }`.toLowerCase();
  return hay.includes(q);
}

/**
 * TimelineBranchList — Reusable M3 Organism for navigating a character's chats
 * grouped by Timeline families and displaying only active leaf branches
 * (plus the currently open fork node when the user stepped into an interior fork).
 */
export function TimelineBranchList({
  chatCardId = '',
  isDemoCard = false,
  chats = [],
  forest: externalForest = null,
  activeChatFile = '',
  activeCheckpointId = '',
  focusedTreeFile = '',
  characterName = 'Character',
  characterAvatarUrl = null,
  characterInitials = 'CH',
  personaName = 'User',
  personaAvatarUrl = null,
  loadingChat = false,
  loadingList = false,
  timelinesOpen = false,
  onToggleTimelines,
  onFocusNodeOnTree,
  onCreateNewChat,
  onSelectChatFile,
  onBranchChatFile,
  onSelectBranch,
  onSelectCheckpoint,
  onRenameCheckpoint,
  onRemoveCheckpoint,
  onDeleteChatFiles,
  onImportChats,
  onExportAllChats,
  onDeleteAllChats,
  onRemoveDuplicateBranches,
  onCleanDeadEndBranches,
  onMergeLegacyBranches,
  legacyBackups = null,
  onRestoreLegacyBackup,
  onDeleteLegacyBackup,
  onRenameBranch,
  onRenameTimeline,
  busyBulkAction = false,
}) {
  const { isMobile, layoutMode } = useViewport();
  const scrollRef = useRef(null);
  const importInputRef = useRef(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedRoots, setCollapsedRoots] = useState(() => new Set());
  const [multiSelectActive, setMultiSelectActive] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [lastClick, setLastClick] = useState({ fileName: null, selected: true });
  const [deleteConfirm, setDeleteConfirm] = useState(null); // { files: string[], timelineTitle?: string } | null
  const [deleteAllConfirm, setDeleteAllConfirm] = useState(null); // { deleteCharacter: boolean } | null
  const [deleting, setDeleting] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const measuredGroupHeightsRef = useRef(new Map());
  const [measuredGroupHeights, setMeasuredGroupHeights] = useState(() => new Map());
  const measureDeltaRef = useRef(0);
  const measureRafRef = useRef(0);

  useLayoutEffect(() => {
    setMultiSelectActive(false);
    setSelectedFiles([]);
    setDeleteConfirm(null);
    setDeleteAllConfirm(null);
    setSearchQuery('');
    setCollapsedRoots(new Set());
    measuredGroupHeightsRef.current = new Map();
    setMeasuredGroupHeights(new Map());
    measureDeltaRef.current = 0;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [characterName]);

  useEffect(
    () => () => {
      if (measureRafRef.current) {
        window.cancelAnimationFrame(measureRafRef.current);
        measureRafRef.current = 0;
      }
    },
    [],
  );

  const handleMeasureGroupHeight = useCallback((rootFile, isCollapsed, px) => {
    if (!rootFile || !(px > 0)) return;
    const key = isCollapsed ? `collapsed:${rootFile}` : rootFile;
    const prev = measuredGroupHeightsRef.current.get(key);
    const diff = prev === undefined ? Math.abs(px - 100) : Math.abs(prev - px);
    if (prev !== undefined && diff < 1.5) return;

    measuredGroupHeightsRef.current.set(key, px);
    measureDeltaRef.current += diff;
    if (measureDeltaRef.current >= 6 && !measureRafRef.current && typeof window !== 'undefined') {
      measureRafRef.current = window.requestAnimationFrame(() => {
        measureRafRef.current = 0;
        measureDeltaRef.current = 0;
        setMeasuredGroupHeights(new Map(measuredGroupHeightsRef.current));
      });
    }
  }, []);

  const forest = useMemo(
    () => externalForest || buildTimelineForest(chats),
    [externalForest, chats],
  );

  const visibleGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const out = [];

    for (const grp of forest.groups) {
      const activeNodeInGroup =
        activeChatFile && grp.allNodes.find((n) => n.fileName === activeChatFile);
      const isInteriorActive = Boolean(activeNodeInGroup && !activeNodeInGroup.isLeaf);

      // Visible rows inside each timeline:
      // 1) If the user is currently standing on an interior fork node, keep it visible at top of its timeline
      // 2) All leaf endpoints (filtered by search query if active)
      const baseRows = isInteriorActive
        ? [activeNodeInGroup, ...grp.leafNodes]
        : grp.leafNodes;

      const expandedRows = [];
      let totalCheckpoints = 0;
      let totalBranches = 0;

      for (const node of baseRows) {
        const rawCheckpoints = Array.isArray(node.checkpoints) ? node.checkpoints : [];
        const sortedCheckpoints =
          rawCheckpoints.length > 1
            ? rawCheckpoints
                .slice()
                .sort(
                  (a, b) =>
                    (a.messageIndex || 0) - (b.messageIndex || 0) ||
                    (a.createdAt || 0) - (b.createdAt || 0),
                )
            : rawCheckpoints;
        totalCheckpoints += sortedCheckpoints.length;

        const rawBranches = Array.isArray(node.branches) ? node.branches : [];
        // Hide an auto-branch if a pinned manual save already sits on its exact endpoint.
        const cpPathKeys = new Set(
          sortedCheckpoints.map((cp) =>
            `${cp.messageIndex}:${(cp.path || []).map((s) => `${s.index}_${s.swipeId}`).join('|')}`,
          ),
        );
        const visibleAutoBranches = rawBranches.filter((br) => {
          const key = `${br.endMessageIndex}:${(br.path || []).map((s) => `${s.index}_${s.swipeId}`).join('|')}`;
          return !cpPathKeys.has(key);
        });
        totalBranches += visibleAutoBranches.length;

        const nodeDirectMatch = !q || nodeMatchesQuery(node, q) || nodeMatchesQuery(grp.rootNode, q);
        const matchingCheckpoints = q
          ? sortedCheckpoints.filter((cp) => nodeDirectMatch || checkpointMatchesQuery(cp, q))
          : sortedCheckpoints;
        const matchingBranches = q
          ? visibleAutoBranches.filter((br) => nodeDirectMatch || branchMatchesQuery(br, q))
          : visibleAutoBranches;

        if (!nodeDirectMatch && matchingCheckpoints.length === 0 && matchingBranches.length === 0) {
          continue;
        }

        expandedRows.push(node);
        for (const cp of matchingCheckpoints) {
          expandedRows.push({
            rowKey: `cp:${node.fileName}:${cp.id}`,
            isCheckpointRow: true,
            parentFileName: node.fileName,
            checkpoint: cp,
            isMatchedByActiveHead: node.activeHead?.matchingCheckpointId === cp.id,
            cleanedPreview: cleanChatPreview(cp.preview || ''),
            lastPreview: cp.preview || '',
            lastSendDate: cp.sendDate || '',
            shortDateLabel: formatShortChatDate({
              sortTimestampMs: cp.createdAt || 0,
              lastSendDate: cp.sendDate || '',
            }),
          });
        }
        for (const br of matchingBranches) {
          expandedRows.push({
            rowKey: `br:${node.fileName}:${br.id}`,
            isBranchRow: true,
            parentFileName: node.fileName,
            autoBranch: br,
            cleanedPreview: cleanChatPreview(br.preview || ''),
            lastPreview: br.preview || '',
            lastSendDate: br.sendDate || '',
            shortDateLabel: formatShortChatDate({
              lastSendDate: br.sendDate || '',
            }),
          });
        }
      }

      if (expandedRows.length === 0) continue;

      out.push({
        ...grp,
        containsActiveChat: Boolean(activeNodeInGroup),
        totalCheckpoints,
        totalBranches,
        visibleRows: expandedRows,
      });
    }
    return out;
  }, [forest.groups, activeChatFile, searchQuery]);

  const allVisibleRowFiles = useMemo(
    () =>
      visibleGroups.flatMap((g) =>
        g.visibleRows.filter((r) => !r.isCheckpointRow && !r.isBranchRow).map((r) => r.fileName),
      ),
    [visibleGroups],
  );
  const handleToggleCollapse = useCallback((rootFile) => {
    setCollapsedRoots((prev) => {
      const next = new Set(prev);
      if (next.has(rootFile)) next.delete(rootFile);
      else next.add(rootFile);
      return next;
    });
  }, []);

  const handleExitMultiSelect = useCallback(() => {
    setMultiSelectActive(false);
    setSelectedFiles([]);
    setLastClick({ fileName: null, selected: true });
  }, []);

  const handleToggleMultiSelectMode = useCallback(() => {
    if (multiSelectActive) {
      handleExitMultiSelect();
    } else {
      setMultiSelectActive(true);
    }
  }, [multiSelectActive, handleExitMultiSelect]);

  useEffect(() => {
    if (!multiSelectActive || deleteConfirm) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleExitMultiSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [multiSelectActive, deleteConfirm, handleExitMultiSelect]);

  const handleToggleMultiSelectFile = useCallback(
    (fileName, event) => {
      if (!fileName) return;
      if (!multiSelectActive) setMultiSelectActive(true);
      setSelectedFiles((prev) => {
        const set = new Set(prev);
        const targetState = !set.has(fileName);
        if (event?.shiftKey && lastClick.fileName && lastClick.fileName !== fileName) {
          const a = allVisibleRowFiles.indexOf(lastClick.fileName);
          const b = allVisibleRowFiles.indexOf(fileName);
          if (a !== -1 && b !== -1) {
            const [start, end] = a < b ? [a, b] : [b, a];
            for (let i = start; i <= end; i += 1) {
              if (lastClick.selected) set.add(allVisibleRowFiles[i]);
              else set.delete(allVisibleRowFiles[i]);
            }
            return Array.from(set);
          }
        }
        if (targetState) set.add(fileName);
        else set.delete(fileName);
        setLastClick({ fileName, selected: targetState });
        return Array.from(set);
      });
    },
    [multiSelectActive, lastClick, allVisibleRowFiles],
  );

  const selectedFilesSet = useMemo(() => new Set(selectedFiles), [selectedFiles]);

  const allVisibleSelected = useMemo(() => {
    if (allVisibleRowFiles.length === 0) return false;
    return allVisibleRowFiles.every((f) => selectedFilesSet.has(f));
  }, [allVisibleRowFiles, selectedFilesSet]);

  const handleToggleSelectAll = useCallback(() => {
    setSelectedFiles(allVisibleSelected ? [] : [...allVisibleRowFiles]);
  }, [allVisibleSelected, allVisibleRowFiles]);

  // Stable refs so branch row & group card callbacks never recreate across renders.
  const latestRowActionsRef = useRef({
    multiSelectActive,
    timelinesOpen,
    activeChatFile,
    onFocusNodeOnTree,
    onSelectChatFile,
    onBranchChatFile,
    onRenameBranch,
    onRenameTimeline,
    onRemoveDuplicateBranches,
    onCleanDeadEndBranches,
    handleToggleMultiSelectFile,
  });
  latestRowActionsRef.current = {
    multiSelectActive,
    timelinesOpen,
    activeChatFile,
    onFocusNodeOnTree,
    onSelectChatFile,
    onBranchChatFile,
    onRenameBranch,
    onRenameTimeline,
    onRemoveDuplicateBranches,
    onCleanDeadEndBranches,
    handleToggleMultiSelectFile,
  };

  const handleRowPrimaryClick = useCallback((fileName, e) => {
    const cur = latestRowActionsRef.current;
    if (cur.multiSelectActive || e?.ctrlKey || e?.metaKey || e?.shiftKey) {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      cur.handleToggleMultiSelectFile(fileName, e);
      return;
    }
    if (cur.timelinesOpen && cur.onFocusNodeOnTree) {
      cur.onFocusNodeOnTree(fileName, { openTree: true });
      return;
    }
    cur.onSelectChatFile?.(fileName);
  }, []);

  const handleRowDoubleClickStable = useCallback((fileName) => {
    const cur = latestRowActionsRef.current;
    if (cur.multiSelectActive) return;
    cur.onSelectChatFile?.(fileName);
  }, []);

  const handleRowEnterKeyStable = useCallback((fileName) => {
    latestRowActionsRef.current.onSelectChatFile?.(fileName);
  }, []);

  const handleRowBranchStable = useCallback((fileName) => {
    latestRowActionsRef.current.onBranchChatFile?.(fileName);
  }, []);

  const handleRowRenameStable = useCallback((fileName) => {
    latestRowActionsRef.current.onRenameBranch?.(fileName);
  }, []);

  const handleRowStartSelectStable = useCallback((fileName) => {
    setMultiSelectActive(true);
    setSelectedFiles([fileName]);
    setLastClick({ fileName, selected: true });
  }, []);

  const handleRowRequestDeleteStable = useCallback((fileName) => {
    setDeleteConfirm({ files: [fileName] });
  }, []);

  const handleGroupRenameTimelineStable = useCallback((rootFile) => {
    latestRowActionsRef.current.onRenameTimeline?.(rootFile);
  }, []);

  const handleGroupFocusOnTreeStable = useCallback((grp) => {
    const cur = latestRowActionsRef.current;
    const targetFile =
      (grp.containsActiveChat && cur.activeChatFile) ||
      grp.leafNodes[0]?.fileName ||
      grp.rootFile;
    cur.onFocusNodeOnTree?.(targetFile, { openTree: true });
  }, []);

  const handleGroupSelectLeavesStable = useCallback((grp) => {
    const leafNames = grp.visibleRows
      .filter((r) => !r.isCheckpointRow && !r.isBranchRow)
      .map((r) => r.fileName);
    setMultiSelectActive(true);
    setSelectedFiles((prev) => Array.from(new Set([...prev, ...leafNames])));
  }, []);

  const handleGroupRemoveDuplicatesStable = useCallback((grp) => {
    latestRowActionsRef.current.onRemoveDuplicateBranches?.({
      rootFile: grp.rootFile,
      scopeTitle: grp.title,
    });
  }, []);

  const handleGroupCleanDeadEndsStable = useCallback((grp) => {
    latestRowActionsRef.current.onCleanDeadEndBranches?.({
      rootFile: grp.rootFile,
      scopeTitle: grp.title,
    });
  }, []);

  const handleGroupRequestDeleteStable = useCallback((grp) => {
    setDeleteConfirm({
      files: grp.allNodes.map((n) => n.fileName),
      timelineTitle: grp.title,
    });
  }, []);

  // Precomputed group layout table + O(log G) rAF-coalesced scroll window state.
  const [scrollWindowState, setScrollWindowState] = useState({
    scrollTop: 0,
    viewportHeight: 640,
  });
  const scrollRafRef = useRef(0);
  const hasSearchQuery = Boolean(searchQuery.trim());

  const layoutTable = useMemo(
    () =>
      buildTimelineVirtualLayouts({
        groups: visibleGroups,
        collapsedRoots,
        hasSearchQuery,
        measuredGroupHeights,
      }),
    [visibleGroups, collapsedRoots, hasSearchQuery, measuredGroupHeights],
  );

  const virtualSlice = useMemo(
    () =>
      sliceTimelineVirtualWindow(layoutTable, {
        scrollTop: scrollWindowState.scrollTop,
        viewportHeight: scrollWindowState.viewportHeight,
      }),
    [layoutTable, scrollWindowState.scrollTop, scrollWindowState.viewportHeight],
  );

  const layoutTableRef = useRef(layoutTable);
  layoutTableRef.current = layoutTable;
  const lastSliceSigRef = useRef(virtualSlice.signature);
  lastSliceSigRef.current = virtualSlice.signature;

  const syncScrollWindow = useCallback(() => {
    scrollRafRef.current = 0;
    const el = scrollRef.current;
    if (!el) return;
    const nextScrollTop = el.scrollTop || 0;
    const nextViewportH = el.clientHeight > 0 ? el.clientHeight : 640;

    const nextSlice = sliceTimelineVirtualWindow(layoutTableRef.current, {
      scrollTop: nextScrollTop,
      viewportHeight: nextViewportH,
    });
    if (nextSlice.signature === lastSliceSigRef.current) {
      return;
    }
    lastSliceSigRef.current = nextSlice.signature;
    setScrollWindowState((prev) => {
      if (prev.scrollTop === nextScrollTop && prev.viewportHeight === nextViewportH) {
        return prev;
      }
      return {
        scrollTop: nextScrollTop,
        viewportHeight: nextViewportH,
      };
    });
  }, []);

  const scheduleScrollSync = useCallback(() => {
    if (!scrollRafRef.current) {
      scrollRafRef.current = window.requestAnimationFrame(syncScrollWindow);
    }
  }, [syncScrollWindow]);

  useEffect(() => {
    scheduleScrollSync();
  }, [layoutTable, scheduleScrollSync]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;

    syncScrollWindow();

    el.addEventListener('scroll', scheduleScrollSync, { passive: true });
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(scheduleScrollSync)
        : null;
    if (ro) ro.observe(el);

    return () => {
      el.removeEventListener('scroll', scheduleScrollSync);
      if (ro) ro.disconnect();
      if (scrollRafRef.current) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = 0;
      }
    };
  }, [syncScrollWindow, scheduleScrollSync]);

  const activeGroupRootFile = useMemo(
    () => (activeChatFile && forest.byFile.get(activeChatFile)?.rootFile) || '',
    [forest.byFile, activeChatFile],
  );
  const focusedGroupRootFile = useMemo(
    () =>
      (timelinesOpen && focusedTreeFile && forest.byFile.get(focusedTreeFile)?.rootFile) || '',
    [timelinesOpen, forest.byFile, focusedTreeFile],
  );

  const renderedGroups = useMemo(
    () =>
      virtualSlice.endGroupIndex >= virtualSlice.startGroupIndex
        ? visibleGroups.slice(virtualSlice.startGroupIndex, virtualSlice.endGroupIndex + 1)
        : [],
    [visibleGroups, virtualSlice.startGroupIndex, virtualSlice.endGroupIndex],
  );

  const contentSpacerStyle = useMemo(() => {
    if (visibleGroups.length === 0) return undefined;
    return {
      paddingTop: `${Math.round(virtualSlice.topSpacerPx)}px`,
      paddingBottom: `${Math.round(virtualSlice.bottomSpacerPx)}px`,
    };
  }, [
    visibleGroups.length,
    virtualSlice.topSpacerPx,
    virtualSlice.bottomSpacerPx,
  ]);

  const handleConfirmDelete = useCallback(async () => {
    const files = deleteConfirm?.files || [];
    if (files.length === 0 || !onDeleteChatFiles || deleting) return;
    setDeleting(true);
    try {
      await onDeleteChatFiles(files);
      const removed = new Set(files);
      setSelectedFiles((prev) => prev.filter((name) => !removed.has(name)));
      if (multiSelectActive && selectedFiles.every((f) => removed.has(f))) {
        setMultiSelectActive(false);
      }
      setDeleteConfirm(null);
    } finally {
      setDeleting(false);
    }
  }, [deleteConfirm, onDeleteChatFiles, deleting, multiSelectActive, selectedFiles]);

  const totalTimelines = forest.groups.length;
  const totalChatFilesCount = Array.isArray(chats) ? chats.length : 0;

  const handleConfirmDeleteAll = useCallback(async () => {
    if (!deleteAllConfirm || !onDeleteAllChats || deletingAll) return;
    setDeletingAll(true);
    try {
      await onDeleteAllChats({ deleteCharacter: Boolean(deleteAllConfirm.deleteCharacter) });
      setMultiSelectActive(false);
      setSelectedFiles([]);
      setDeleteAllConfirm(null);
    } finally {
      setDeletingAll(false);
    }
  }, [deleteAllConfirm, onDeleteAllChats, deletingAll]);

  const headerKebabItems = useMemo(
    () => [
      {
        id: 'merge-legacy', label: 'Merge Legacy Branches', icon: 'codeBranch',
        hidden: !onMergeLegacyBranches,
        disabled: busyBulkAction || loadingChat || totalChatFilesCount < 2,
        onClick: () => onMergeLegacyBranches?.({ rootFile: null }),
      },
      {
        id: 'select-multiple',
        label: multiSelectActive ? 'Exit Multi-Select' : 'Select Multiple',
        icon: 'selectAll',
        active: multiSelectActive,
        hidden: allVisibleRowFiles.length === 0 && !multiSelectActive,
        onClick: handleToggleMultiSelectMode,
      },
      {
        id: 'import-chats',
        label: 'Import Chats (.jsonl / .zip)',
        icon: 'fileImport',
        disabled: Boolean(busyBulkAction || loadingChat),
        hidden: !onImportChats,
        onClick: () => importInputRef.current?.click(),
      },
      {
        id: 'export-all-chats',
        label:
          totalChatFilesCount > 0
            ? `Export All Chats (${totalChatFilesCount})`
            : 'Export All Chats',
        icon: 'fileExport',
        disabled: Boolean(totalChatFilesCount === 0 || busyBulkAction),
        hidden: !onExportAllChats,
        onClick: () => onExportAllChats?.(),
      },
      {
        id: 'remove-duplicate-branches',
        label: 'Remove Duplicate Branches',
        icon: 'deduplicate',
        disabled: Boolean(totalChatFilesCount < 2 || busyBulkAction || loadingChat),
        hidden: !onRemoveDuplicateBranches,
        onClick: () => onRemoveDuplicateBranches?.({ rootFile: null }),
      },
      {
        id: 'clean-dead-end-branches',
        label: 'Clean Dead-End Branches',
        icon: 'cleanBranches',
        disabled: Boolean(totalChatFilesCount < 2 || busyBulkAction || loadingChat),
        hidden: !onCleanDeadEndBranches,
        onClick: () => onCleanDeadEndBranches?.({ rootFile: null }),
      },
      { id: 'div-danger-all', divider: true, hidden: !onDeleteAllChats },
      {
        id: 'delete-all-chats',
        label:
          totalChatFilesCount > 0
            ? `Delete All Chats (${totalChatFilesCount})`
            : 'Delete Character',
        icon: 'trash',
        danger: true,
        disabled: Boolean(busyBulkAction || loadingChat),
        hidden: !onDeleteAllChats,
        onClick: () =>
          setDeleteAllConfirm({ deleteCharacter: totalChatFilesCount === 0 }),
      },
    ],
    [
      allVisibleRowFiles.length,
      busyBulkAction,
      handleToggleMultiSelectMode,
      loadingChat,
      multiSelectActive,
      onImportChats,
      onExportAllChats,
      onDeleteAllChats,
      onRemoveDuplicateBranches,
      onCleanDeadEndBranches,
      onMergeLegacyBranches,
      totalChatFilesCount,
    ],
  );

  const pageActions = (
    <>
      {!isDemoCard && (
        <div className="bb-tl-branch-list__top-actions">
          <Button
            variant="b1"
            size={isMobile ? 'md' : 'sm'}
            emphasis="outlined"
            icon="timeline"
            onClick={onToggleTimelines}
            title="Open interactive timeline graph in center column"
            aria-label="Tree"
          >
            {isMobile ? null : 'Tree'}
          </Button>
          {layoutMode !== 'expanded-dual' && <Button
            variant="b1"
            size={isMobile ? 'md' : 'sm'}
            emphasis="filled"
            icon="chatPlus"
            disabled={loadingChat}
            onClick={onCreateNewChat}
            title="Start a new chat"
            aria-label="New Chat"
          >
            {isMobile ? null : 'New Chat'}
          </Button>}
          <KebabMenu
            size={isMobile ? 'md' : 'sm'}
            title="Character chat actions"
            items={headerKebabItems}
          />
        </div>
      )}
    </>
  );

  return (
    <div
      className={`bb-tl-branch-list ${
        multiSelectActive ? 'is-multi-select-active' : ''
      }`.trim()}
    >
      <input
        ref={importInputRef}
        type="file"
        accept=".jsonl,.json,.zip,application/zip,application/json"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          e.target.value = '';
          if (picked.length > 0) {
            onImportChats?.(picked);
          }
        }}
      />
      {!isMobile && (
        <PanelScreenHeader
          title="Chats"
          variant="page"
          actions={pageActions}
          badge={
            <span className="bb-tl-branch-list__counts">
              <Badge counter size="sm" mono icon="comments" title={`Stories: ${totalTimelines}`} aria-label={`Stories: ${totalTimelines}`}>
                {totalTimelines}
              </Badge>
            </span>
          }
        />
      )}
      <div className="bb-tl-branch-list__header">
        <Divider fullBleed />
        <div className="bb-tl-branch-list__search-row">
          <SearchInput
            value={searchQuery}
            onChange={(val) => setSearchQuery(val)}
            placeholder="Search stories, saves & branches..."
            size="md"
          />
        </div>
        <Divider fullBleed />
        <div className="bb-tl-branch-list__title-row">
          <div className="bb-tl-branch-list__title-info">
            <span className="bb-tl-branch-list__char-name">{characterName}</span>
          </div>
          <div className="bb-tl-branch-list__title-actions">
            {!isDemoCard && (allVisibleRowFiles.length > 0 || multiSelectActive) && (
              <IconToggleButton
                variant="ghost"
                size={isMobile ? 'md' : 'sm'}
                icon="selectAll"
                active={multiSelectActive}
                label={multiSelectActive ? 'Exit multi-select' : 'Select multiple'}
                tooltip={
                  multiSelectActive
                    ? 'Exit multi-select mode'
                    : 'Select multiple branches'
                }
                onToggle={handleToggleMultiSelectMode}
              />
            )}
            {isMobile && pageActions}
          </div>
        </div>
      </div>

      <div className="bb-tl-branch-list__stage">
        {(loadingChat || (loadingList && visibleGroups.length > 0)) && (
          <ProgressIndicator
            variant="linear"
            size="sm"
            overlay="top"
            ariaLabel="Loading timeline"
          />
        )}
        <div
          ref={scrollRef}
          className="bb-tl-branch-list__scroll bb-scrollbar--hidden"
        >
          {loadingList && visibleGroups.length === 0 ? (
            <div className="bb-tl-branch-list__skeleton-stack">
              <SkeletonTimelineGroup branches={2} />
              <SkeletonTimelineGroup branches={1} />
            </div>
          ) : isDemoCard ? (
            <EmptyState
              icon="addressCard"
              title="No character selected"
              description="Select a character card in Characters to view its timelines."
            />
          ) : visibleGroups.length === 0 ? (
            <EmptyState
              icon={hasSearchQuery ? 'search' : 'comments'}
              title={hasSearchQuery ? 'No matching branches' : 'No saved timelines yet'}
              description={
                hasSearchQuery
                  ? `No timelines or branches match "${searchQuery.trim()}".`
                  : `No saved timelines yet for ${characterName}.`
              }
              actions={
                hasSearchQuery ? (
                  <Button
                    variant="b1"
                    size="sm"
                    emphasis="tonal"
                    icon="close"
                    onClick={() => setSearchQuery('')}
                  >
                    Clear Search
                  </Button>
                ) : onCreateNewChat && layoutMode !== 'expanded-dual' ? (
                  <Button
                    variant="b1"
                    size="sm"
                    emphasis="tonal"
                    icon="chatPlus"
                    disabled={loadingChat}
                    onClick={onCreateNewChat}
                  >
                    New Chat
                  </Button>
                ) : null
              }
            />
          ) : (
            <div className="bb-tl-branch-list__content" style={contentSpacerStyle}>
              {renderedGroups.map((grp, localGroupIdx) => {
              const isCollapsed = collapsedRoots.has(grp.rootFile) && !hasSearchQuery;
              const branchRange = virtualSlice.branchRanges[localGroupIdx] || {
                startIndex: 0,
                endIndex: grp.visibleRows.length,
                topPadPx: 2,
                bottomPadPx: 2,
              };

              return (
                <TimelineGroupCard
                  key={grp.rootFile}
                  group={grp}
                  chatCardId={chatCardId}
                  isCollapsed={isCollapsed}
                  startIndex={branchRange.startIndex}
                  endIndex={branchRange.endIndex}
                  topPadPx={branchRange.topPadPx}
                  bottomPadPx={branchRange.bottomPadPx}
                  activeChatFileInGroup={
                    grp.rootFile === activeGroupRootFile ? activeChatFile : ''
                  }
                  activeCheckpointIdInGroup={
                    grp.rootFile === activeGroupRootFile ? activeCheckpointId : ''
                  }
                  focusedTreeFileInGroup={
                    grp.rootFile === focusedGroupRootFile ? focusedTreeFile : ''
                  }
                  multiSelectActive={multiSelectActive}
                  selectedFilesSet={multiSelectActive ? selectedFilesSet : null}
                  timelinesOpen={timelinesOpen}
                  isMobile={isMobile}
                  characterName={characterName}
                  characterAvatarUrl={characterAvatarUrl}
                  characterInitials={characterInitials}
                  personaName={personaName}
                  personaAvatarUrl={personaAvatarUrl}
                  busyBulkAction={busyBulkAction}
                  loadingChat={loadingChat}
                  hasRenameTimeline={Boolean(onRenameTimeline)}
                  hasRenameBranch={Boolean(onRenameBranch)}
                  hasRemoveDuplicateBranches={Boolean(onRemoveDuplicateBranches)}
                  hasCleanDeadEndBranches={Boolean(onCleanDeadEndBranches)}
                  onMergeLegacyBranches={onMergeLegacyBranches}
                  onToggleCollapse={handleToggleCollapse}
                  onRenameTimeline={handleGroupRenameTimelineStable}
                  onFocusGroupOnTree={handleGroupFocusOnTreeStable}
                  onSelectGroupLeaves={handleGroupSelectLeavesStable}
                  onRemoveGroupDuplicates={handleGroupRemoveDuplicatesStable}
                  onCleanGroupDeadEnds={handleGroupCleanDeadEndsStable}
                  onRequestDeleteTimeline={handleGroupRequestDeleteStable}
                  onRowPrimaryClick={handleRowPrimaryClick}
                  onRowDoubleClick={handleRowDoubleClickStable}
                  onRowEnterKey={handleRowEnterKeyStable}
                  onRowBranch={onBranchChatFile ? handleRowBranchStable : null}
                  onSelectBranch={onSelectBranch}
                  onRowRename={handleRowRenameStable}
                  onRowStartSelect={handleRowStartSelectStable}
                  onRowRequestDelete={handleRowRequestDeleteStable}
                  onSelectCheckpoint={onSelectCheckpoint}
                  onRenameCheckpoint={onRenameCheckpoint}
                  onRemoveCheckpoint={onRemoveCheckpoint}
                  onMeasureHeight={handleMeasureGroupHeight}
                />
              );
            })}
            </div>
          )}
          {!isDemoCard && !loadingList && <LegacyBranchBackups key={legacyBackups?.chatFolder || 'empty'} backups={legacyBackups}
            busy={busyBulkAction || loadingChat} onRestore={onRestoreLegacyBackup} onDelete={onDeleteLegacyBackup} />}
        </div>

        <ScrollIndicator
          scrollRef={scrollRef}
          watchValue={layoutTable.totalHeight}
          className="bb-scroll-indicator--panel"
        />
      </div>

      <MultiSelectBar
        open={multiSelectActive}
        count={selectedFiles.length}
        totalSelectable={allVisibleRowFiles.length}
        allSelected={allVisibleSelected}
        onSelectAll={handleToggleSelectAll}
        onClear={() => setSelectedFiles([])}
        onClose={handleExitMultiSelect}
        actions={[
          {
            id: 'delete',
            label: 'Delete',
            icon: 'trash',
            danger: true,
            title: 'Delete selected branches',
            onClick: () => setDeleteConfirm({ files: selectedFiles }),
          },
        ]}
      />

      <Modal
        open={Boolean(deleteConfirm?.files?.length)}
        onClose={() => !deleting && setDeleteConfirm(null)}
        title={
          deleteConfirm?.timelineTitle
            ? `Delete Timeline "${deleteConfirm.timelineTitle}"`
            : deleteConfirm?.files?.length === 1
              ? 'Delete Branch'
              : `Delete ${deleteConfirm?.files?.length || 0} Selected Branches`
        }
        subtitle="This action permanently deletes the .jsonl chat file(s)"
        icon="trash"
        width={440}
        footer={
          <>
            <Button
              variant="b1"
              emphasis="outlined"
              disabled={deleting}
              onClick={() => setDeleteConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              variant="b4"
              icon="trash"
              disabled={deleting}
              onClick={handleConfirmDelete}
            >
              {deleting
                ? 'Deleting...'
                : deleteConfirm?.files?.length === 1
                  ? 'Delete'
                  : `Delete (${deleteConfirm?.files?.length || 0})`}
            </Button>
          </>
        }
      >
        {deleteConfirm?.files && (
          <div className="bb-modal-message">
            {deleteConfirm.timelineTitle ? (
              <>
                Delete the entire timeline{' '}
                <strong>&ldquo;{deleteConfirm.timelineTitle}&rdquo;</strong> including all{' '}
                <strong>{deleteConfirm.files.length}</strong> chat files?
              </>
            ) : deleteConfirm.files.length === 1 ? (
              <>
                Permanently delete{' '}
                <strong>
                  &ldquo;{deleteConfirm.files[0].replace(/\.jsonl$/i, '')}&rdquo;
                </strong>
                ?
              </>
            ) : (
              <>
                Permanently delete <strong>{deleteConfirm.files.length}</strong> selected chat
                files?
              </>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(deleteAllConfirm)}
        onClose={() => !deletingAll && setDeleteAllConfirm(null)}
        title={
          totalChatFilesCount === 0
            ? 'Delete Character'
            : deleteAllConfirm?.deleteCharacter
              ? 'Delete Character & All Chats'
              : 'Delete All Chats'
        }
        subtitle="This action cannot be undone"
        icon="trash"
        width={440}
        footer={
          <>
            <Button
              variant="b1"
              emphasis="outlined"
              disabled={deletingAll}
              onClick={() => setDeleteAllConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              variant="b4"
              icon="trash"
              disabled={deletingAll}
              onClick={handleConfirmDeleteAll}
            >
              {deletingAll
                ? 'Deleting...'
                : totalChatFilesCount === 0
                  ? 'Delete Character'
                  : deleteAllConfirm?.deleteCharacter
                    ? 'Delete Character & Chats'
                    : `Delete All (${totalChatFilesCount})`}
            </Button>
          </>
        }
      >
        {deleteAllConfirm && (
          <>
            <div className="bb-modal-message">
              {totalChatFilesCount === 0 ? (
                <>
                  Permanently delete character <strong>&ldquo;{characterName}&rdquo;</strong>? The
                  character card will be removed from Characters.
                </>
              ) : deleteAllConfirm.deleteCharacter ? (
                <>
                  Delete character <strong>&ldquo;{characterName}&rdquo;</strong> together with all{' '}
                  <strong>{totalChatFilesCount}</strong> of its{' '}
                  <code>.jsonl</code> chat file{totalChatFilesCount === 1 ? '' : 's'}?
                </>
              ) : (
                <>
                  Delete all <strong>{totalChatFilesCount}</strong>{' '}
                  <code>.jsonl</code> chat file{totalChatFilesCount === 1 ? '' : 's'} for{' '}
                  <strong>&ldquo;{characterName}&rdquo;</strong>? The character card itself will
                  remain intact.
                </>
              )}
            </div>

            {totalChatFilesCount > 0 && (
              <SettingsGroup>
                <SettingsCard
                  icon="addressCard"
                  title="Also delete character card"
                  description={`Permanently remove "${characterName}" card from Characters as well`}
                  disabled={deletingAll}
                  checked={Boolean(deleteAllConfirm.deleteCharacter)}
                  onToggle={(checked) =>
                    setDeleteAllConfirm((prev) =>
                      prev ? { ...prev, deleteCharacter: Boolean(checked) } : null,
                    )
                  }
                />
              </SettingsGroup>
            )}
          </>
        )}
      </Modal>
    </div>
  );
}
