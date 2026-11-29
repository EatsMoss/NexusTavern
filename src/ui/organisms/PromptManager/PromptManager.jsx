import React, { useState, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { SearchInput } from '../../atoms/Input/Input.jsx';
import { ModelIcon } from '../../atoms/ModelIcon/ModelIcon.jsx';
import { Tooltip, HelpTooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { FilterChipStrip } from '../../molecules/FilterChipStrip/FilterChipStrip.jsx';
import { IconToggleButton } from '../../molecules/IconToggleGroup/IconToggleGroup.jsx';
import { Dropdown } from '../../molecules/Dropdown/Dropdown.jsx';
import {
  NON_GROUPABLE_PROMPT_IDS,
  UNDELETABLE_SYSTEM_PROMPT_IDS,
  ASSISTANT_PREFILL_PROMPT_ID,
  buildAssistantPrefillPrompt,
  buildExtensionInjectedPrompts,
  normalizePromptNameAndEmoji,
  sanitizeXmlTagName,
  buildPromptTree,
  flattenPromptTree,
  computeTotalEnabledTreeTokens,
  formatCompactTokens,
  createNewPromptEntry,
  createNewXmlGroupPair,
  resolvePromptCacheStatus,
  resolvePromptItemId,
} from './promptGroupsModel.js';
import {
  TOUCH_LONG_PRESS_MS,
  TOUCH_HANDLE_THRESHOLD_PX,
  resolvePointerDragMode,
  shouldCancelLongPressOnMove,
  triggerDragHaptic,
  installTouchDragGuard,
  swallowNextSyntheticClick,
} from '@core/hooks/touchGestureMath.js';
import './PromptManager.css';

const DRAG_THRESHOLD_PX = 5;
const PM_AUTO_SCROLL_EDGE_PX = 52;
const PM_AUTO_SCROLL_MAX_STEP_PX = 12;

function findScrollParent(el) {
  let cur = el?.parentElement || null;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const style = window.getComputedStyle(cur);
    const oy = style.overflowY;
    if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 2) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}
const COLLAPSED_GROUPS_KEY = 'nexustavern_pm_collapsed_groups_v1';
const BULK_SNAPSHOT_KEY = 'nexustavern_pm_bulk_snapshot_v1';
const ORDER_LOCKED_KEY = 'nexustavern_pm_order_locked_v1';

function loadOrderLocked() {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(ORDER_LOCKED_KEY) === '1';
  } catch {
    return false;
  }
}

function saveOrderLocked(locked) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ORDER_LOCKED_KEY, locked ? '1' : '0');
  } catch {
    // ignore
  }
}

function loadCollapsedSet() {
  try {
    const raw = localStorage.getItem(COLLAPSED_GROUPS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveCollapsedSet(set) {
  try {
    localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

/**
 * Measures the baseline vertical rectangles of all `[data-pm-slot]` children
 * inside a container (root list or an open group body) at drag start.
 */
function measureContainerSlots(containerEl, scopeId) {
  if (!containerEl) return null;
  const containerRect = containerEl.getBoundingClientRect();
  const slotEls = Array.from(containerEl.children).filter((el) =>
    el.hasAttribute('data-pm-slot'),
  );
  const rects = slotEls.map((el) => {
    const r = el.getBoundingClientRect();
    return {
      top: r.top,
      bottom: r.bottom,
      left: r.left,
      right: r.right,
      width: r.width,
      height: r.height,
      cy: r.top + r.height / 2,
    };
  });
  const stepY =
    rects.length >= 2
      ? rects[1].top - rects[0].top
      : rects.length === 1
        ? rects[0].height + 6
        : 48;
  return {
    scopeId,
    containerRect,
    rects,
    stepY,
  };
}

/**
 * Computes the smooth vertical `translate3d(0, dy, 0)` displacement for slot `index`
 * inside `scopeId` when items slide apart to make room at `targetIndex`.
 */
function computeVerticalSlotDisplacement(index, hover, metrics, draggedHeight = 42) {
  if (!hover || !metrics || hover.scopeId !== metrics.scopeId) return undefined;
  const { sourceScopeId, sourceIndex, targetIndex } = hover;
  if (typeof targetIndex !== 'number') return undefined;

  const rects = metrics.rects || [];
  const currentRect = rects[index];
  if (!currentRect) return undefined;

  const shiftPx = Math.round((draggedHeight || currentRect.height) + 6);

  if (sourceScopeId === metrics.scopeId && typeof sourceIndex === 'number' && sourceIndex >= 0) {
    // Reorder within the same container
    if (index === sourceIndex) return undefined;
    if (sourceIndex < targetIndex && index > sourceIndex && index <= targetIndex) {
      return { transform: `translate3d(0, ${-shiftPx}px, 0)` };
    }
    if (sourceIndex > targetIndex && index >= targetIndex && index < sourceIndex) {
      return { transform: `translate3d(0, ${shiftPx}px, 0)` };
    }
    return undefined;
  }

  // External insertion into this container: shift items at >= targetIndex down
  if (index >= targetIndex) {
    return { transform: `translate3d(0, ${shiftPx}px, 0)` };
  }
  return undefined;
}

/**
 * Computes the dashed drop indicator box `{ top, height }` relative to the container.
 */
function computeDropIndicatorBox(hover, metrics, draggedHeight = 42) {
  if (!hover || !metrics || hover.scopeId !== metrics.scopeId) return null;
  const { sourceScopeId, sourceIndex, targetIndex } = hover;
  if (typeof targetIndex !== 'number') return null;

  const { rects, containerRect } = metrics;
  const h = Math.max(38, Math.round(draggedHeight || 42));

  if (rects.length === 0) {
    return { top: 6, height: h };
  }

  if (sourceScopeId === metrics.scopeId && typeof sourceIndex === 'number' && sourceIndex >= 0) {
    if (targetIndex === sourceIndex) {
      return {
        top: Math.round(rects[sourceIndex].top - containerRect.top),
        height: Math.round(rects[sourceIndex].height),
      };
    }
    if (targetIndex < sourceIndex) {
      return {
        top: Math.round(rects[targetIndex].top - containerRect.top),
        height: h,
      };
    }
    // targetIndex > sourceIndex
    const targetRect = rects[targetIndex] || rects[rects.length - 1];
    return {
      top: Math.round(targetRect.bottom - containerRect.top - h),
      height: h,
    };
  }

  // External insertion
  if (targetIndex < rects.length) {
    return {
      top: Math.round(rects[targetIndex].top - containerRect.top),
      height: h,
    };
  }
  const lastRect = rects[rects.length - 1];
  return {
    top: Math.round(lastRect.bottom - containerRect.top + 6),
    height: h,
  };
}
export function PromptManager({
  orderedPrompts = [],
  unlinkedPrompts = [],
  oaiData = null,
  onPatchOaiField = null,
  onChangePrompts,
  tokenContext = null,
  activeEditorSelection = null,
  onChangeEditorSelection,
  orderLocked: controlledOrderLocked,
  onChangeOrderLocked,
}) {
  const [collapsedGroupIds, setCollapsedGroupIds] = useState(() => loadCollapsedSet());
  const [uncontrolledOrderLocked, setUncontrolledOrderLocked] = useState(() =>
    loadOrderLocked(),
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState('all');
  const [dragState, setDragState] = useState(null);

  const isOrderLocked =
    controlledOrderLocked !== undefined
      ? Boolean(controlledOrderLocked)
      : uncontrolledOrderLocked;

  const handleToggleOrderLocked = useCallback(
    (nextVal) => {
      const resolved = Boolean(nextVal);
      if (controlledOrderLocked === undefined) {
        setUncontrolledOrderLocked(resolved);
        saveOrderLocked(resolved);
      }
      onChangeOrderLocked?.(resolved);
    },
    [controlledOrderLocked, onChangeOrderLocked],
  );

  const rootListRef = useRef(null);
  const groupBodyRefs = useRef(new Map());
  const treeRef = useRef([]);
  const suppressNextClickRef = useRef(false);

  const promptTree = useMemo(
    () => buildPromptTree(orderedPrompts, tokenContext),
    [orderedPrompts, tokenContext],
  );
  treeRef.current = promptTree;

  const prefillEntry = useMemo(
    () => (onPatchOaiField ? buildAssistantPrefillPrompt(oaiData || {}, tokenContext) : null),
    [oaiData, tokenContext, onPatchOaiField],
  );

  const extensionInjectEntries = useMemo(
    () => buildExtensionInjectedPrompts(tokenContext),
    [tokenContext],
  );

  const hasChatHistoryInTree = useMemo(
    () =>
      promptTree.some(
        (node) => node.type === 'prompt' && node.prompt?.identifier === 'chatHistory',
      ),
    [promptTree],
  );

  const beforeChatHistoryInjects = useMemo(
    () =>
      hasChatHistoryInTree
        ? extensionInjectEntries.filter((e) => e.slotAnchor === 'before_chat_history')
        : [],
    [extensionInjectEntries, hasChatHistoryInTree],
  );

  const afterChatHistoryInjects = useMemo(
    () =>
      hasChatHistoryInTree
        ? extensionInjectEntries.filter((e) => e.slotAnchor === 'after_chat_history')
        : [],
    [extensionInjectEntries, hasChatHistoryInTree],
  );

  const tailExtensionInjects = useMemo(
    () =>
      hasChatHistoryInTree
        ? extensionInjectEntries.filter((e) => e.slotAnchor === 'after_all')
        : extensionInjectEntries,
    [extensionInjectEntries, hasChatHistoryInTree],
  );

  const totalEnabledTokens = useMemo(() => {
    const base = computeTotalEnabledTreeTokens(promptTree, tokenContext);
    const prefillTok =
      prefillEntry && prefillEntry.prompt.enabled && !prefillEntry.isModelFilteredOut
        ? prefillEntry.tokens || 0
        : 0;
    return base + prefillTok;
  }, [promptTree, tokenContext, prefillEntry]);

  const chatHistoryRawTokens = Math.max(
    Number(tokenContext?.chatHistoryTokens) || 0,
    Number(tokenContext?.chatHistoryRawTokens) || 0,
  );
  const chatHistorySavedTokens = Math.max(
    0,
    chatHistoryRawTokens - (Number(tokenContext?.chatHistoryTokens) || 0),
  );
  const chatHistorySavedPct =
    chatHistoryRawTokens > 0 && chatHistorySavedTokens > 0
      ? Math.max(1, Math.round((chatHistorySavedTokens / chatHistoryRawTokens) * 100))
      : 0;

  const cacheStatus = useMemo(
    () => resolvePromptCacheStatus(tokenContext?.promptCacheInfo || null),
    [tokenContext?.promptCacheInfo],
  );

  const cacheTooltipNode = useMemo(() => {
    if (!cacheStatus) return null;
    return (
      <div className="bb-m3-tooltip-detail bb-pm-cache-tooltip">
        <div className="bb-m3-tooltip-detail__head">
          <Icon name="bolt" size={13} />
          <span>{cacheStatus.headline}</span>
        </div>
        <div className="bb-m3-tooltip-detail__row">
          <span className="bb-m3-tooltip-detail__label">Status</span>
          <span className="bb-m3-tooltip-detail__value">{cacheStatus.statusText}</span>
        </div>
        {cacheStatus.cachedTokens > 0 && (
          <div className="bb-m3-tooltip-detail__row">
            <span className="bb-m3-tooltip-detail__label">Cached</span>
            <span className="bb-m3-tooltip-detail__value bb-m3-tooltip-detail__value--mono">
              {cacheStatus.cachedTokens.toLocaleString('en-US')} /{' '}
              {cacheStatus.promptTokens.toLocaleString('en-US')} tok ({cacheStatus.hitPct}%)
            </span>
          </div>
        )}
        {cacheStatus.cacheWriteTokens > 0 && (
          <div className="bb-m3-tooltip-detail__row">
            <span className="bb-m3-tooltip-detail__label">Warmed</span>
            <span className="bb-m3-tooltip-detail__value bb-m3-tooltip-detail__value--mono">
              +{cacheStatus.cacheWriteTokens.toLocaleString('en-US')} tok written to cache
            </span>
          </div>
        )}
        {cacheStatus.promptTokens > 0 && (
          <div className="bb-m3-tooltip-detail__row">
            <span className="bb-m3-tooltip-detail__label">Uncached</span>
            <span className="bb-m3-tooltip-detail__value bb-m3-tooltip-detail__value--mono">
              {cacheStatus.uncachedTokens.toLocaleString('en-US')} tok
            </span>
          </div>
        )}
        <div className="bb-m3-tooltip-detail__row">
          <span className="bb-m3-tooltip-detail__label">Mode</span>
          <span className="bb-m3-tooltip-detail__value">{cacheStatus.modeSummary}</span>
        </div>
        {cacheStatus.sourceModel && (
          <div className="bb-m3-tooltip-detail__row">
            <span className="bb-m3-tooltip-detail__label">Model</span>
            <span className="bb-m3-tooltip-detail__value bb-m3-tooltip-detail__value--mono">
              {cacheStatus.sourceModel}
            </span>
          </div>
        )}
      </div>
    );
  }, [cacheStatus]);

  const nonHistoryEnabledCount = useMemo(() => {
    return orderedPrompts.filter((p) => p.identifier !== 'chatHistory' && p.enabled).length;
  }, [orderedPrompts]);

  const isBulkOff = nonHistoryEnabledCount === 0 && orderedPrompts.length > 1;

  const emitUpdatedTree = useCallback(
    (nextTree, nextUnlinked = unlinkedPrompts) => {
      const nextOrdered = flattenPromptTree(nextTree, 1, null);
      onChangePrompts?.({
        orderedPrompts: nextOrdered,
        unlinkedPrompts: nextUnlinked,
      });
    },
    [onChangePrompts, unlinkedPrompts],
  );

  const handleToggleCollapseGroup = (groupId) => {
    setCollapsedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      saveCollapsedSet(next);
      return next;
    });
  };

  const handleMasterToggleAll = () => {
    if (!isBulkOff) {
      const snapshot = orderedPrompts
        .filter((p) => p.enabled && p.identifier !== 'chatHistory')
        .map((p) => p.identifier);
      try {
        localStorage.setItem(BULK_SNAPSHOT_KEY, JSON.stringify(snapshot));
      } catch {
        // ignore
      }
      const nextOrdered = orderedPrompts.map((p) => ({
        ...p,
        enabled: p.identifier === 'chatHistory',
      }));
      onChangePrompts?.({ orderedPrompts: nextOrdered, unlinkedPrompts });
    } else {
      let snapshotSet = new Set();
      try {
        const raw = localStorage.getItem(BULK_SNAPSHOT_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) snapshotSet = new Set(parsed);
        }
      } catch {
        // ignore
      }
      const enableAll = snapshotSet.size === 0;
      const nextOrdered = orderedPrompts.map((p) => ({
        ...p,
        enabled:
          p.identifier === 'chatHistory' || enableAll || snapshotSet.has(p.identifier),
      }));
      onChangePrompts?.({ orderedPrompts: nextOrdered, unlinkedPrompts });
    }
  };
  const handleTogglePromptEnabled = (identifier, nextEnabled) => {
    if (identifier === 'chatHistory') return;
    const nextOrdered = orderedPrompts.map((p, idx) => {
      const pId = resolvePromptItemId(p, idx);
      return pId === identifier
        ? { ...p, identifier: pId, enabled: Boolean(nextEnabled) }
        : p;
    });
    onChangePrompts?.({ orderedPrompts: nextOrdered, unlinkedPrompts });
  };

  const handleToggleGroupEnabled = (groupId, nextEnabled) => {
    const updateNodes = (nodes) =>
      nodes.map((node) => {
        if (node.type !== 'group') return node;
        if (node.groupId === groupId) {
          const toggleChildren = (chList) =>
            chList.map((ch) =>
              ch.type === 'group'
                ? { ...ch, enabled: nextEnabled, children: toggleChildren(ch.children || []) }
                : {
                    ...ch,
                    prompt: {
                      ...ch.prompt,
                      enabled:
                        ch.prompt.identifier === 'chatHistory' ? true : Boolean(nextEnabled),
                    },
                  },
            );
          return {
            ...node,
            enabled: Boolean(nextEnabled),
            children: toggleChildren(node.children || []),
          };
        }
        return { ...node, children: updateNodes(node.children || []) };
      });

    emitUpdatedTree(updateNodes(promptTree));
  };

  const handleDuplicatePrompt = (promptObj) => {
    if (!promptObj || promptObj.marker) return;
    const cloned = createNewPromptEntry({
      ...promptObj,
      identifier: undefined,
      defaultName: null,
      name: `${promptObj.name} (Copy)`,
      system_prompt: false,
      marker: false,
    });
    const idx = orderedPrompts.findIndex(
      (p, i) => resolvePromptItemId(p, i) === promptObj.identifier,
    );
    const nextOrdered = [...orderedPrompts];
    if (idx !== -1) {
      nextOrdered.splice(idx + 1, 0, cloned);
    } else {
      nextOrdered.unshift(cloned);
    }
    onChangePrompts?.({ orderedPrompts: nextOrdered, unlinkedPrompts });
  };

  const handleUnlinkPrompt = (promptObj) => {
    if (!promptObj || promptObj.identifier === 'chatHistory') return;
    if (
      activeEditorSelection?.mode === 'prompt' &&
      activeEditorSelection?.id === promptObj.identifier
    ) {
      onChangeEditorSelection?.(null);
    }
    const nextOrdered = orderedPrompts.filter(
      (p, i) => resolvePromptItemId(p, i) !== promptObj.identifier,
    );
    const alreadyInUnlinked = unlinkedPrompts.some(
      (u, i) => resolvePromptItemId(u, i) === promptObj.identifier,
    );
    const nextUnlinked = alreadyInUnlinked
      ? unlinkedPrompts
      : [{ ...promptObj, enabled: false }, ...unlinkedPrompts];
    onChangePrompts?.({ orderedPrompts: nextOrdered, unlinkedPrompts: nextUnlinked });
  };

  const handleUngroupFolder = (groupNode) => {
    if (!groupNode) return;
    if (
      activeEditorSelection?.mode === 'group' &&
      activeEditorSelection?.id === groupNode.groupId
    ) {
      onChangeEditorSelection?.(null);
    }
    const rescuedSystem = [];
    const ungroupInList = (nodes) => {
      const out = [];
      for (const n of nodes) {
        if (n.type === 'group') {
          if (n.groupId === groupNode.groupId) {
            for (const boundary of [n.openPrompt, n.closePrompt]) {
              if (boundary && UNDELETABLE_SYSTEM_PROMPT_IDS.has(boundary.identifier)) {
                rescuedSystem.push({
                  ...boundary,
                  name: boundary.defaultName || boundary.identifier,
                  enabled: false,
                });
              }
            }
            out.push(...(n.children || []));
          } else {
            out.push({ ...n, children: ungroupInList(n.children || []) });
          }
        } else {
          out.push(n);
        }
      }
      return out;
    };
    const nextTree = ungroupInList(promptTree);
    const nextUnlinked = [
      ...rescuedSystem.filter((r) => !unlinkedPrompts.some((u) => u.identifier === r.identifier)),
      ...unlinkedPrompts,
    ];
    emitUpdatedTree(nextTree, nextUnlinked);
  };

  const handleRestoreRemovedPrompt = (identifier) => {
    const target = unlinkedPrompts.find((u) => u.identifier === identifier);
    if (!target) return;
    const restored = { ...target, enabled: true };
    const nextOrdered = [restored, ...orderedPrompts];
    const nextUnlinked = unlinkedPrompts.filter((u) => u.identifier !== identifier);
    onChangePrompts?.({ orderedPrompts: nextOrdered, unlinkedPrompts: nextUnlinked });
  };

  const handleDeleteRemovedPromptPermanently = (identifier) => {
    if (UNDELETABLE_SYSTEM_PROMPT_IDS.has(identifier)) return;
    const nextUnlinked = unlinkedPrompts.filter((u) => u.identifier !== identifier);
    onChangePrompts?.({ orderedPrompts, unlinkedPrompts: nextUnlinked });
  };

  const handleOpenEditPrompt = (promptObj) => {
    if (!promptObj?.identifier) return;
    const isAlreadyOpen =
      activeEditorSelection?.mode === 'prompt' &&
      activeEditorSelection?.id === promptObj.identifier;
    onChangeEditorSelection?.(
      isAlreadyOpen ? null : { mode: 'prompt', id: promptObj.identifier },
    );
  };

  const handleOpenEditGroup = (groupNode) => {
    if (!groupNode?.groupId) return;
    const isAlreadyOpen =
      activeEditorSelection?.mode === 'group' &&
      activeEditorSelection?.id === groupNode.groupId;
    onChangeEditorSelection?.(
      isAlreadyOpen ? null : { mode: 'group', id: groupNode.groupId },
    );
  };

  const handleCreateNewPrompt = () => {
    const created = createNewPromptEntry({ name: 'New Prompt', enabled: true });
    const nextOrdered = [created, ...orderedPrompts];
    onChangePrompts?.({ orderedPrompts: nextOrdered, unlinkedPrompts });
    onChangeEditorSelection?.({ mode: 'prompt', id: created.identifier });
  };

  const handleCreateNewGroup = () => {
    const { openPrompt, closePrompt, groupId } = createNewXmlGroupPair(
      orderedPrompts,
      'prompt_group',
    );
    const nextOrdered = [openPrompt, closePrompt, ...orderedPrompts];
    onChangePrompts?.({ orderedPrompts: nextOrdered, unlinkedPrompts });
    onChangeEditorSelection?.({ mode: 'group', id: groupId });
  };
  const moveTreeNode = useCallback(
    (sourceScopeId, sourceIdx, targetScopeId, targetIdx) => {
      const currentTree = structuredClone(treeRef.current);

      const getScopeArray = (nodes, scopeId) => {
        if (scopeId === 'root') return { list: nodes, level: 0 };
        for (const n of nodes) {
          if (n.type === 'group') {
            if (n.groupId === scopeId) return { list: n.children, level: n.level };
            const sub = getScopeArray(n.children || [], scopeId);
            if (sub) return sub;
          }
        }
        return null;
      };

      const srcScope = getScopeArray(currentTree, sourceScopeId);
      const dstScope = getScopeArray(currentTree, targetScopeId);
      if (!srcScope || !dstScope) return;

      const draggedNode = srcScope.list[sourceIdx];
      if (!draggedNode) return;

      if (
        targetScopeId !== 'root' &&
        draggedNode.type === 'prompt' &&
        NON_GROUPABLE_PROMPT_IDS.has(draggedNode.prompt?.identifier)
      ) {
        return;
      }

      if (draggedNode.type === 'group') {
        if (targetScopeId === draggedNode.groupId) return;
        if (dstScope.level >= 2) return;
        if (dstScope.level >= 1 && draggedNode.hasSubgroups) return;
      }

      if (sourceScopeId === targetScopeId) {
        if (sourceIdx === targetIdx) return;
        const [removed] = srcScope.list.splice(sourceIdx, 1);
        srcScope.list.splice(targetIdx, 0, removed);
      } else {
        const [removed] = srcScope.list.splice(sourceIdx, 1);
        const clampedIdx = Math.max(0, Math.min(dstScope.list.length, targetIdx));
        dstScope.list.splice(clampedIdx, 0, removed);
      }

      emitUpdatedTree(currentTree);
    },
    [emitUpdatedTree],
  );

  const handleStartPointerDrag = (e, { scopeId, index, node }) => {
    if (isOrderLocked) return;
    if (e.button !== undefined && e.button !== 0) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    const onHandle = Boolean(e.target.closest('.bb-pm-grip, [data-bb-drag-handle]'));
    if (!onHandle && e.target.closest('[data-pm-nodrag]')) return;
    const isFilterActive = Boolean(searchQuery.trim()) || filterMode !== 'all';
    if (isFilterActive) return;

    const slotEl = e.currentTarget.closest('[data-pm-slot]');
    if (!slotEl) return;
    const slotRect = slotEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const offsetY = startY - slotRect.top;

    const dragMode = resolvePointerDragMode({
      pointerType: e.pointerType,
      onHandle,
    });

    let started = false;
    let metricsMap = new Map();
    let latestHover = null;
    let latestClientX = startX;
    let latestClientY = startY;
    let scrollParent = null;
    let rafId = null;
    let longPressTimer = null;

    const disposeTouchGuard =
      dragMode !== 'threshold' ? installTouchDragGuard(() => started) : () => {};

    const captureAllMetrics = () => {
      const m = new Map();
      if (rootListRef.current) {
        m.set('root', measureContainerSlots(rootListRef.current, 'root'));
      }
      for (const [gId, bodyEl] of groupBodyRefs.current.entries()) {
        if (bodyEl && bodyEl.isConnected) {
          m.set(gId, measureContainerSlots(bodyEl, gId));
        }
      }
      return m;
    };

    const resolveHover = (clientX, clientY) => {
      let targetMetrics = metricsMap.get('root') || null;
      let forbidden = false;

      for (const [gId, m] of metricsMap.entries()) {
        if (gId === 'root' || !m) continue;
        if (node.type === 'group' && node.groupId === gId) continue;
        const r = m.containerRect;
        if (
          clientY >= r.top - 6 &&
          clientY <= r.bottom + 6 &&
          clientX >= r.left - 12 &&
          clientX <= r.right + 12
        ) {
          targetMetrics = m;
        }
      }

      if (!targetMetrics) return null;
      const tScopeId = targetMetrics.scopeId;

      if (tScopeId !== 'root') {
        if (
          node.type === 'prompt' &&
          NON_GROUPABLE_PROMPT_IDS.has(node.prompt?.identifier)
        ) {
          forbidden = true;
        } else if (node.type === 'group') {
          const isLevel2Target = promptTree.some(
            (top) =>
              top.type === 'group' &&
              (top.children || []).some((sub) => sub.type === 'group' && sub.groupId === tScopeId),
          );
          if (isLevel2Target || node.hasSubgroups) {
            forbidden = true;
          }
        }
      }

      const rects = targetMetrics.rects;
      let targetIndex = rects.length;
      for (let i = 0; i < rects.length; i += 1) {
        if (clientY < rects[i].cy) {
          targetIndex = i;
          break;
        }
      }

      if (tScopeId === scopeId && targetIndex >= rects.length) {
        targetIndex = Math.max(0, rects.length - 1);
      }

      return {
        scopeId: tScopeId,
        sourceScopeId: scopeId,
        sourceIndex: tScopeId === scopeId ? index : -1,
        targetIndex,
        forbidden,
      };
    };

    const pushHoverAndGhost = () => {
      if (!started) return;
      latestHover = resolveHover(latestClientX, latestClientY);
      setDragState({
        active: true,
        sourceScopeId: scopeId,
        sourceIndex: index,
        node,
        metricsMap,
        hover: latestHover,
        ghost: {
          x: slotRect.left,
          y: latestClientY - offsetY,
          width: slotRect.width,
          height: slotRect.height,
        },
      });
    };

    const runAutoScrollLoop = () => {
      if (!started || !scrollParent) {
        rafId = null;
        return;
      }
      const spRect = scrollParent.getBoundingClientRect();
      let delta = 0;
      if (latestClientY < spRect.top + PM_AUTO_SCROLL_EDGE_PX) {
        const ratio =
          (spRect.top + PM_AUTO_SCROLL_EDGE_PX - latestClientY) / PM_AUTO_SCROLL_EDGE_PX;
        delta = -Math.ceil(Math.min(1, ratio) * PM_AUTO_SCROLL_MAX_STEP_PX);
      } else if (latestClientY > spRect.bottom - PM_AUTO_SCROLL_EDGE_PX) {
        const ratio =
          (latestClientY - (spRect.bottom - PM_AUTO_SCROLL_EDGE_PX)) / PM_AUTO_SCROLL_EDGE_PX;
        delta = Math.ceil(Math.min(1, ratio) * PM_AUTO_SCROLL_MAX_STEP_PX);
      }

      if (delta !== 0) {
        const prevScroll = scrollParent.scrollTop;
        scrollParent.scrollTop += delta;
        const actualDelta = scrollParent.scrollTop - prevScroll;
        if (actualDelta !== 0) {
          metricsMap = captureAllMetrics();
          pushHoverAndGhost();
        }
      }
      rafId = requestAnimationFrame(runAutoScrollLoop);
    };

    const activateDrag = () => {
      if (started) return;
      started = true;
      if (dragMode !== 'threshold') {
        triggerDragHaptic(10);
      }
      document.body.classList.add('bb-char-dragging');
      metricsMap = captureAllMetrics();
      scrollParent = findScrollParent(rootListRef.current);
      if (scrollParent && !rafId) {
        rafId = requestAnimationFrame(runAutoScrollLoop);
      }
      pushHoverAndGhost();
    };

    const cleanup = () => {
      if (longPressTimer !== null) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
      disposeTouchGuard();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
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

      if (!started) {
        if (dragMode === 'long-press') {
          if (shouldCancelLongPressOnMove(dx, dy)) {
            cleanup();
          }
          return;
        }
        const minMove = dragMode === 'handle' ? TOUCH_HANDLE_THRESHOLD_PX : DRAG_THRESHOLD_PX;
        if (Math.hypot(dx, dy) < minMove) return;
        activateDrag();
      }

      if (ev.cancelable) {
        ev.preventDefault();
      }
      pushHoverAndGhost();
    };

    const onPointerUp = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      cleanup();
      if (started) {
        suppressNextClickRef.current = true;
        swallowNextSyntheticClick();
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 80);
        if (latestHover && !latestHover.forbidden) {
          moveTreeNode(scopeId, index, latestHover.scopeId, latestHover.targetIndex);
        }
      }
      setDragState(null);
    };

    const onPointerCancel = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      cleanup();
      setDragState(null);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  };
  const matchesFilter = useCallback(
    (p) => {
      if (!p) return false;
      const q = searchQuery.trim().toLowerCase();
      if (q) {
        const matchName = String(p.name || '').toLowerCase().includes(q);
        const matchContent = String(p.content || '').toLowerCase().includes(q);
        if (!matchName && !matchContent) return false;
      }
      if (filterMode === 'enabled' && !p.enabled) return false;
      if (filterMode === 'depth' && Number(p.injection_position) !== 1) return false;
      if (filterMode === 'system' && (p.marker || (p.role || 'system') !== 'system')) return false;
      if (filterMode === 'user' && (p.marker || p.role !== 'user')) return false;
      if (filterMode === 'assistant' && (p.marker || p.role !== 'assistant')) return false;
      return true;
    },
    [searchQuery, filterMode],
  );

  const renderRoleIndicator = (isMarker, role) => {
    if (isMarker) {
      return (
        <Tooltip content="System Marker">
          <span className="bb-pm-role-icon is-marker">
            <Icon name="pin" size={14} />
          </span>
        </Tooltip>
      );
    }
    const normRole = String(role || 'system').toLowerCase();
    if (normRole === 'user') {
      return null;
    }
    if (normRole === 'assistant') {
      return (
        <Tooltip content="Role: Assistant">
          <span className="bb-pm-role-icon is-assistant">
            <Icon name="robot" size={15} />
          </span>
        </Tooltip>
      );
    }
    return (
      <Tooltip content="Role: System">
        <span className="bb-pm-role-icon is-system">
          <Icon name="terminal" size={14} />
        </span>
      </Tooltip>
    );
  };

  const renderModelFilterBadge = (badgeMeta) => {
    if (!badgeMeta || !badgeMeta.hasFilter) return null;
    return (
      <Tooltip content={badgeMeta.tooltipText}>
        <span
          className={`bb-pm-model-badge ${
            badgeMeta.isMatch ? 'is-active' : 'is-standby'
          }`.trim()}
        >
          <span className="bb-pm-model-badge__icons">
            {badgeMeta.icons.map((ic) => (
              <ModelIcon
                key={ic.key}
                icon={ic.api || ic.key}
                model={ic.model}
                size={13}
              />
            ))}
          </span>
        </span>
      </Tooltip>
    );
  };

  const renderExtensionInjectRow = (entry, extraStyle = undefined, isSourceDragging = false) => {
    if (!entry || !entry.prompt) return null;
    const isFilterActive = Boolean(searchQuery.trim()) || filterMode !== 'all';
    if (isFilterActive && !matchesFilter(entry.prompt)) return null;

    const p = entry.prompt;
    const isEditing =
      activeEditorSelection?.mode === 'prompt' && activeEditorSelection?.id === p.identifier;
    const roleLabel =
      String(p.role || 'system').toLowerCase() === 'user' ? 'User' : 'System';

    return (
      <div
        key={entry.id}
        style={extraStyle}
        className={`bb-pm-extension-slot ${isSourceDragging ? 'is-dragging-source' : ''}`.trim()}
      >
        <div
          className={`bb-pm-row is-extension-inject ${isEditing ? 'is-editing' : ''}`.trim()}
          onClick={() => handleOpenEditPrompt(p)}
        >
          <Tooltip content={`Injected automatically by ${entry.extensionName}`}>
            <span
              className="bb-pm-grip is-locked"
              aria-hidden="true"
            >
              <Icon name="lock" size={13} />
            </span>
          </Tooltip>

          <div className="bb-pm-main-col">
            <Tooltip content={`${entry.extensionName} Extension`}>
              <span
                className="bb-pm-emoji-slot"
                aria-hidden="true"
              >
                <Icon
                  name={entry.extensionIcon || 'puzzle'}
                  size={15}
                  className="bb-pm-extension-icon"
                />
              </span>
            </Tooltip>
            <Tooltip content={`Click to edit ${p.name} (${entry.extensionName})`}>
              <span className="bb-pm-name">{p.name}</span>
            </Tooltip>
            <HelpTooltip
              placement="top"
              size={14}
              ariaLabel={`About ${p.name}`}
              className="bb-pm-ext-help-btn"
              content={
                <div className="bb-m3-tooltip-detail bb-pm-ext-tooltip">
                  <div className="bb-m3-tooltip-detail__head">
                    <Icon name={entry.extensionIcon || 'puzzle'} size={13} />
                    <span>{entry.extensionName} • Extension Inject</span>
                  </div>
                  <div className="bb-m3-tooltip-detail__row">
                    <span className="bb-m3-tooltip-detail__label">Position</span>
                    <span className="bb-m3-tooltip-detail__value bb-m3-tooltip-detail__value--mono">
                      {entry.placementSummary} ({roleLabel})
                    </span>
                  </div>
                  <div className="bb-m3-tooltip-detail__row">
                    <span className="bb-m3-tooltip-detail__label">Purpose</span>
                    <span className="bb-m3-tooltip-detail__value">{entry.purposeText}</span>
                  </div>
                  <div className="bb-m3-tooltip-detail__row">
                    <span className="bb-m3-tooltip-detail__label">Manage</span>
                    <span className="bb-m3-tooltip-detail__value">{entry.configPath}</span>
                  </div>
                </div>
              }
            />
            {renderRoleIndicator(false, p.role)}
            {Number(p.injection_position) === 1 && (
              <Tooltip content="In-chat injection depth">
                <span className="bb-pm-badge is-depth">
                  @D{p.injection_depth ?? 0}
                </span>
              </Tooltip>
            )}
          </div>

          <div className="bb-pm-cols" data-pm-nodrag="1" onClick={(e) => e.stopPropagation()}>
            <span className="bb-pm-col-empty" aria-hidden="true" />
            <span className="bb-pm-col-empty" aria-hidden="true" />
            <Tooltip content={`${entry.tokens || 0} estimated tokens injected by ${entry.extensionName}`}>
              <span className="bb-pm-tokens">
                {formatCompactTokens(entry.tokens)}
              </span>
            </Tooltip>
            <span className="bb-pm-col-empty" aria-hidden="true" />
          </div>
        </div>
      </div>
    );
  };

  const renderPromptRow = (node, scopeId, idx) => {
    const p = node.prompt;
    const isChatHistory = p.identifier === 'chatHistory';
    const isEditing =
      !isChatHistory &&
      activeEditorSelection?.mode === 'prompt' &&
      activeEditorSelection?.id === p.identifier;
    const isSource =
      dragState?.active &&
      dragState.sourceScopeId === scopeId &&
      dragState.sourceIndex === idx;
    const scopeMetrics = dragState?.metricsMap?.get(scopeId);
    const displacement =
      dragState?.active && !dragState.hover?.forbidden
        ? computeVerticalSlotDisplacement(
            idx,
            dragState.hover,
            scopeMetrics,
            dragState.ghost?.height,
          )
        : undefined;

    const isFilterActive = Boolean(searchQuery.trim()) || filterMode !== 'all';
    const selfVisible = !isFilterActive || matchesFilter(p);

    if (!isChatHistory && !selfVisible) return null;

    const beforeInjectNodes = isChatHistory
      ? beforeChatHistoryInjects
          .map((entry) => renderExtensionInjectRow(entry, displacement, isSource))
          .filter(Boolean)
      : [];
    const afterInjectNodes = isChatHistory
      ? afterChatHistoryInjects
          .map((entry) => renderExtensionInjectRow(entry, displacement, isSource))
          .filter(Boolean)
      : [];

    if (
      isChatHistory &&
      !selfVisible &&
      beforeInjectNodes.length === 0 &&
      afterInjectNodes.length === 0
    ) {
      return null;
    }

    const rowSlotNode = selfVisible ? (
      <div
        key={p.identifier}
        data-pm-slot={idx}
        style={displacement}
        className={`bb-pm-slot ${isSource ? 'is-dragging-source' : ''}`.trim()}
      >
        <div
          className={`bb-pm-row ${!p.enabled ? 'is-disabled' : ''} ${
            p.enabled && node.isModelFilteredOut ? 'is-model-standby' : ''
          } ${isChatHistory ? 'is-chat-history' : ''} ${
            isEditing ? 'is-editing' : ''
          }`.trim()}
          onPointerDown={(e) => handleStartPointerDrag(e, { scopeId, index: idx, node })}
          onClick={() => {
            if (suppressNextClickRef.current) return;
            if (!isChatHistory) handleOpenEditPrompt(p);
          }}
        >
          <Tooltip
            content={
              isOrderLocked
                ? 'Prompt order locked — unlock in header to reorder'
                : isChatHistory
                  ? 'Chat History (Locked & always active — drag to reorder)'
                  : 'Drag to reorder'
            }
          >
            <span
              className={`bb-pm-grip ${isOrderLocked ? 'is-locked' : ''}`.trim()}
              data-bb-drag-handle={isOrderLocked ? undefined : 'true'}
              aria-hidden="true"
            >
              <Icon
                name={isOrderLocked ? 'lock' : 'gripVertical'}
                size={isOrderLocked ? 13 : 15}
              />
            </span>
          </Tooltip>

          <div className="bb-pm-main-col">
            <span className="bb-pm-emoji-slot" aria-hidden={!isChatHistory}>
              {isChatHistory ? (
                <Icon
                  name="chatHistory"
                  size={16}
                  className="bb-pm-chat-lock-icon"
                />
              ) : p.bb_icon ? (
                <span className="bb-pm-emoji">{p.bb_icon}</span>
              ) : null}
            </span>
            <Tooltip
              content={
                isChatHistory
                  ? isOrderLocked
                    ? 'Chat History (Locked & always active • Prompt order is locked)'
                    : 'Chat History (Locked & always active — drag anywhere to reorder)'
                  : isOrderLocked
                    ? `${p.name} — Click to edit prompt`
                    : `${p.name} — Click to edit prompt • Drag to reorder`
              }
            >
              <span className="bb-pm-name">{p.name}</span>
            </Tooltip>
            {isChatHistory && chatHistorySavedTokens > 0 && (
              <Tooltip
                content={`Saved ~${chatHistorySavedTokens.toLocaleString('en-US')} tokens (-${chatHistorySavedPct}%) via Message Recap / Regex (${(node.tokens || 0).toLocaleString('en-US')} active vs ${chatHistoryRawTokens.toLocaleString('en-US')} raw)`}
              >
                <span className="bb-pm-badge is-saved">
                  -{formatCompactTokens(chatHistorySavedTokens)} tok
                </span>
              </Tooltip>
            )}
            {!isChatHistory && renderRoleIndicator(p.marker, p.role)}
            {!isChatHistory && renderModelFilterBadge(node.modelBadgeMeta)}
            {!p.marker && Number(p.injection_position) === 1 && (
              <Tooltip content="In-chat injection depth">
                <span className="bb-pm-badge is-depth">
                  @D{p.injection_depth ?? 4}
                </span>
              </Tooltip>
            )}
          </div>

          <div
            className="bb-pm-cols"
            data-pm-nodrag="1"
            onClick={(e) => e.stopPropagation()}
          >
            {isChatHistory && chatHistorySavedTokens > 0 ? (
              <Tooltip
                content={`Raw uncompressed chat tokens without regex/recap: ${chatHistoryRawTokens.toLocaleString('en-US')}`}
              >
                <span className="bb-pm-tokens-raw">
                  {formatCompactTokens(chatHistoryRawTokens)}
                </span>
              </Tooltip>
            ) : (
              <>
                {!p.marker ? (
                  <Tooltip content="Duplicate prompt">
                    <button
                      type="button"
                      className="bb-pm-act-btn"
                      onClick={() => handleDuplicatePrompt(p)}
                    >
                      <Icon name="copy" size={15} />
                    </button>
                  </Tooltip>
                ) : (
                  <span className="bb-pm-col-empty" aria-hidden="true" />
                )}

                {!isChatHistory ? (
                  <Tooltip content="Unlink from active prompt order">
                    <button
                      type="button"
                      className="bb-pm-act-btn is-danger"
                      onClick={() => handleUnlinkPrompt(p)}
                    >
                      <Icon name="unlink" size={15} />
                    </button>
                  </Tooltip>
                ) : (
                  <span className="bb-pm-col-empty" aria-hidden="true" />
                )}
              </>
            )}

            <Tooltip
              content={
                isChatHistory && chatHistorySavedTokens > 0
                  ? `${(node.tokens || 0).toLocaleString('en-US')} active tokens in prompt • ${chatHistoryRawTokens.toLocaleString('en-US')} raw tokens without regex/recap (saved ${chatHistorySavedTokens.toLocaleString('en-US')} tokens / -${chatHistorySavedPct}%)`
                  : `${node.tokens || 0} estimated tokens`
              }
            >
              <span
                className={`bb-pm-tokens ${
                  isChatHistory && chatHistorySavedTokens > 0 ? 'is-compressed' : ''
                }`.trim()}
              >
                {formatCompactTokens(node.tokens)}
              </span>
            </Tooltip>

            {!isChatHistory ? (
              <span className="bb-pm-switch-cell">
                <Switch
                  bare
                  size="sm"
                  checked={Boolean(p.enabled)}
                  title={p.enabled ? 'Disable prompt' : 'Enable prompt'}
                  onChange={(val) => handleTogglePromptEnabled(p.identifier, val)}
                />
              </span>
            ) : (
              <span className="bb-pm-col-empty" aria-hidden="true" />
            )}
          </div>
        </div>
      </div>
    ) : null;

    if (!isChatHistory || (beforeInjectNodes.length === 0 && afterInjectNodes.length === 0)) {
      return rowSlotNode;
    }

    return (
      <React.Fragment key={p.identifier}>
        {beforeInjectNodes}
        {rowSlotNode}
        {afterInjectNodes}
      </React.Fragment>
    );
  };
  const renderGroupNode = (node, scopeId, idx) => {
    const isFilterActive = Boolean(searchQuery.trim()) || filterMode !== 'all';
    const isCollapsed = collapsedGroupIds.has(node.groupId) && !isFilterActive;
    const isSource =
      dragState?.active &&
      dragState.sourceScopeId === scopeId &&
      dragState.sourceIndex === idx;
    const scopeMetrics = dragState?.metricsMap?.get(scopeId);
    const displacement =
      dragState?.active && !dragState.hover?.forbidden
        ? computeVerticalSlotDisplacement(
            idx,
            dragState.hover,
            scopeMetrics,
            dragState.ghost?.height,
          )
        : undefined;

    const isDropTarget =
      dragState?.active && dragState.hover?.scopeId === node.groupId && !dragState.hover?.forbidden;
    const isForbiddenTarget =
      dragState?.active && dragState.hover?.scopeId === node.groupId && dragState.hover?.forbidden;
    const bodyMetrics = dragState?.metricsMap?.get(node.groupId);
    const dropIndicator =
      isDropTarget && bodyMetrics
        ? computeDropIndicatorBox(dragState.hover, bodyMetrics, dragState.ghost?.height)
        : null;

    const groupTag = sanitizeXmlTagName(node.xmlTag || node.groupName);
    const queryLower = searchQuery.trim().toLowerCase();
    const groupMatchesSearch =
      Boolean(queryLower) &&
      filterMode === 'all' &&
      groupTag.includes(queryLower.replace(/^<+|\/?>+$/g, ''));

    const visibleChildren =
      isFilterActive && !groupMatchesSearch
        ? (node.children || []).filter((ch) =>
            ch.type === 'group'
              ? sanitizeXmlTagName(ch.xmlTag || ch.groupName).includes(
                  queryLower.replace(/^<+|\/?>+$/g, ''),
                ) ||
                (ch.children || []).some((sub) => sub.type === 'prompt' && matchesFilter(sub.prompt))
              : matchesFilter(ch.prompt),
          )
        : node.children || [];

    if (isFilterActive && !groupMatchesSearch && visibleChildren.length === 0) return null;

    return (
      <div
        key={node.groupId}
        data-pm-slot={idx}
        style={displacement}
        className={`bb-pm-slot ${isSource ? 'is-dragging-source' : ''}`}
      >
        <div
          className={`bb-pm-group ${node.level >= 2 ? 'is-level-2' : ''} ${
            isCollapsed ? 'is-collapsed' : ''
          } ${!node.enabled ? 'is-disabled' : ''} ${
            node.enabled && node.isModelFilteredOut ? 'is-model-standby' : ''
          } ${
            activeEditorSelection?.mode === 'group' && activeEditorSelection?.id === node.groupId
              ? 'is-editing'
              : ''
          } ${isDropTarget ? 'is-drop-target' : ''} ${
            isForbiddenTarget ? 'is-forbidden-target' : ''
          }`.trim()}
        >
          <div
            className="bb-pm-group-header"
            onPointerDown={(e) => handleStartPointerDrag(e, { scopeId, index: idx, node })}
            onClick={() => {
              if (suppressNextClickRef.current) return;
              handleOpenEditGroup(node);
            }}
          >
            <Tooltip
              content={
                isOrderLocked
                  ? 'Prompt order locked — unlock in header to reorder'
                  : 'Drag to reorder'
              }
            >
              <span
                className={`bb-pm-grip ${isOrderLocked ? 'is-locked' : ''}`.trim()}
                data-bb-drag-handle={isOrderLocked ? undefined : 'true'}
                aria-hidden="true"
              >
                <Icon
                  name={isOrderLocked ? 'lock' : 'gripVertical'}
                  size={isOrderLocked ? 13 : 15}
                />
              </span>
            </Tooltip>

            <Tooltip content={isCollapsed ? 'Expand group' : 'Collapse group'}>
              <button
                type="button"
                className="bb-pm-group-collapse-btn"
                data-pm-nodrag="1"
                aria-expanded={!isCollapsed}
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleCollapseGroup(node.groupId);
                }}
              >
                <Icon
                  name="chevronDown"
                  size={15}
                  className={`bb-pm-group-chevron ${isCollapsed ? 'is-collapsed' : ''}`}
                />
              </button>
            </Tooltip>

            <div className="bb-pm-main-col">
              <span className="bb-pm-emoji-slot" aria-hidden="true">
                {node.bb_icon ? (
                  <span className="bb-pm-emoji">{node.bb_icon}</span>
                ) : (
                  <Icon name="folder" size={15} className="bb-pm-accent-icon" />
                )}
              </span>
              <Tooltip
                content={
                  isOrderLocked
                    ? `XML Group <${groupTag}> — Click to edit group`
                    : `XML Group <${groupTag}> — Click to edit group • Drag to reorder`
                }
              >
                <span className="bb-pm-group-tag-chip">
                  &lt;{groupTag}&gt;
                </span>
              </Tooltip>
              {Boolean(String(node.preamble || '').trim()) && (
                <Tooltip content={`Prefix prompt (before <${groupTag}>):\n${String(node.preamble).trim().slice(0, 180)}`}>
                  <span className="bb-pm-affix-icon">
                    <Icon name="prefixPrompt" size={14} />
                  </span>
                </Tooltip>
              )}
              {Boolean(String(node.postamble || '').trim()) && (
                <Tooltip content={`Postfix prompt (after </${groupTag}>):\n${String(node.postamble).trim().slice(0, 180)}`}>
                  <span className="bb-pm-affix-icon">
                    <Icon name="suffixPrompt" size={14} />
                  </span>
                </Tooltip>
              )}
              {renderRoleIndicator(false, node.role)}
              {renderModelFilterBadge(node.modelBadgeMeta)}
              <span className="bb-pm-badge">
                {node.enabledChildrenCount}/{node.children.length}
              </span>
            </div>

            <div
              className="bb-pm-cols"
              data-pm-nodrag="1"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="bb-pm-col-empty" aria-hidden="true" />
              <Tooltip content="Ungroup folder (keeps child prompts in place)">
                <button
                  type="button"
                  className="bb-pm-act-btn is-danger"
                  onClick={() => handleUngroupFolder(node)}
                >
                  <Icon name="unlink" size={15} />
                </button>
              </Tooltip>
              <Tooltip content={`${node.tokens || 0} active group tokens`}>
                <span className="bb-pm-tokens">
                  {formatCompactTokens(node.tokens)}
                </span>
              </Tooltip>
              <span className="bb-pm-switch-cell">
                <Switch
                  bare
                  size="sm"
                  checked={Boolean(node.enabled)}
                  title={node.enabled ? 'Disable group' : 'Enable group'}
                  onChange={(val) => handleToggleGroupEnabled(node.groupId, val)}
                />
              </span>
            </div>
          </div>

          {!isCollapsed && (
            <div
              ref={(el) => {
                if (el) groupBodyRefs.current.set(node.groupId, el);
                else groupBodyRefs.current.delete(node.groupId);
              }}
              className="bb-pm-group-body"
            >
              {dropIndicator && (
                <div
                  className="bb-pm-drop-indicator"
                  style={{
                    top: `${dropIndicator.top}px`,
                    height: `${dropIndicator.height}px`,
                  }}
                />
              )}

              {visibleChildren.length === 0 ? (
                <div className="bb-pm-group-empty">
                  Empty XML group &lt;{groupTag}&gt; — drag prompts here
                </div>
              ) : (
                visibleChildren.map((child, chIdx) =>
                  child.type === 'group'
                    ? renderGroupNode(child, node.groupId, chIdx)
                    : renderPromptRow(child, node.groupId, chIdx),
                )
              )}
            </div>
          )}
        </div>
      </div>
    );
  };
  const isFilterActive = Boolean(searchQuery.trim()) || filterMode !== 'all';
  const rootMetrics = dragState?.metricsMap?.get('root');
  const rootDropIndicator =
    dragState?.active &&
    dragState.hover?.scopeId === 'root' &&
    !dragState.hover?.forbidden &&
    rootMetrics
      ? computeDropIndicatorBox(dragState.hover, rootMetrics, dragState.ghost?.height)
      : null;

  const unlinkedDropdownOptions = useMemo(
    () =>
      unlinkedPrompts.map((u) => {
        const normU = normalizePromptNameAndEmoji(u.name, u.bb_icon);
        const displayUnlinkedName = normU.name || u.identifier;
        return {
          value: u.identifier,
          label: normU.bb_icon ? `${normU.bb_icon} ${displayUnlinkedName}` : displayUnlinkedName,
          displayName: displayUnlinkedName,
          canDelete: !UNDELETABLE_SYSTEM_PROMPT_IDS.has(u.identifier),
        };
      }),
    [unlinkedPrompts],
  );

  return (
    <div className={`bb-pm-root ${isOrderLocked ? 'is-order-locked' : ''}`.trim()}>
      <div className="bb-pm-header">
        <div className="bb-pm-header-title-row">
          <Icon name="bookOpen" size={17} className="bb-pm-accent-icon" />
          <span>Prompts</span>
        </div>

        <div className="bb-pm-header-right">
          {cacheStatus && (
            <Tooltip content={cacheTooltipNode} rich placement="bottom">
              <span
                tabIndex={0}
                className={`bb-pm-cache-chip is-${cacheStatus.tone}`}
                aria-label={`${cacheStatus.headline}: ${cacheStatus.statusText}`}
              >
                <Icon name="bolt" size={12} className="bb-pm-cache-chip__icon" />
                <span>{cacheStatus.label}</span>
              </span>
            </Tooltip>
          )}

          <div className="bb-pm-cols bb-pm-cols--header">
            <IconToggleButton
              size="sm"
              variant="standard"
              className="bb-pm-lock-btn"
              icon={isOrderLocked ? 'lock' : 'lockOpen'}
              active={isOrderLocked}
              label="Lock prompt order"
              tooltip={
                isOrderLocked
                  ? 'Prompt order locked (editing still enabled) — click to unlock reordering'
                  : 'Lock prompt order to prevent accidental drag & drop'
              }
              onToggle={handleToggleOrderLocked}
            />

            <Tooltip content={`${totalEnabledTokens.toLocaleString('en-US')} total enabled tokens`}>
              <span className="bb-pm-tokens is-header">
                {formatCompactTokens(totalEnabledTokens)}
              </span>
            </Tooltip>
            <span className="bb-pm-switch-cell">
              <Switch
                bare
                size="sm"
                checked={!isBulkOff}
                title={
                  isBulkOff
                    ? 'Restore previously enabled prompts'
                    : 'Disable all prompts except Chat History'
                }
                onChange={handleMasterToggleAll}
              />
            </span>
          </div>
        </div>
      </div>

      <SearchInput
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder="Search prompts by title or content..."
        className="bb-pm-search"
      />

      <FilterChipStrip
        ariaLabel="Filter prompts"
        value={filterMode}
        onChange={setFilterMode}
        items={[
          { id: 'all', label: 'All' },
          { id: 'enabled', label: 'Enabled' },
          { id: 'depth', label: '@Depth' },
          { id: 'system', label: 'System' },
          { id: 'user', label: 'User' },
          { id: 'assistant', label: 'Assistant' },
        ]}
      />
      <div ref={rootListRef} className="bb-pm-list">
        {rootDropIndicator && (
          <div
            className="bb-pm-drop-indicator"
            style={{
              top: `${rootDropIndicator.top}px`,
              height: `${rootDropIndicator.height}px`,
            }}
          />
        )}

        {promptTree.map((node, idx) => {
          if (node.type === 'group') {
            return renderGroupNode(node, 'root', idx);
          }
          if (
            isFilterActive &&
            node.prompt?.identifier !== 'chatHistory' &&
            !matchesFilter(node.prompt)
          ) {
            return null;
          }
          return renderPromptRow(node, 'root', idx);
        })}

        {tailExtensionInjects.map((entry) => renderExtensionInjectRow(entry))}

        {prefillEntry && (!isFilterActive || matchesFilter(prefillEntry.prompt)) && (
          <div className="bb-pm-pinned-tail">
            <div
              className={[
                'bb-pm-row',
                'is-pinned-prefill',
                !prefillEntry.prompt.enabled ? 'is-disabled' : '',
                prefillEntry.prompt.enabled && prefillEntry.isModelFilteredOut
                  ? 'is-model-standby'
                  : '',
                activeEditorSelection?.mode === 'prompt' &&
                activeEditorSelection?.id === ASSISTANT_PREFILL_PROMPT_ID
                  ? 'is-editing'
                  : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => handleOpenEditPrompt(prefillEntry.prompt)}
            >
              <Tooltip content="Pinned at the very end of the prompt">
                <span
                  className="bb-pm-grip is-locked"
                  aria-hidden="true"
                >
                  <Icon name="lock" size={13} />
                </span>
              </Tooltip>

              <div className="bb-pm-main-col">
                <span className="bb-pm-emoji-slot" aria-hidden="true">
                  <Icon
                    name="editNote"
                    size={16}
                    className="bb-pm-chat-lock-icon"
                  />
                </span>
                <Tooltip content="Click to edit Assistant Prefill (pinned at the very end of the prompt)">
                  <span className="bb-pm-name">{prefillEntry.prompt.name}</span>
                </Tooltip>
                <HelpTooltip
                  placement="top"
                  size={14}
                  ariaLabel="About Assistant Prefill"
                  className="bb-pm-ext-help-btn"
                  content={
                    <div className="bb-m3-tooltip-detail bb-pm-ext-tooltip">
                      <div className="bb-m3-tooltip-detail__head">
                        <Icon name="editNote" size={13} />
                        <span>Assistant Prefill • Final Prompt</span>
                      </div>
                      <div className="bb-m3-tooltip-detail__row">
                        <span className="bb-m3-tooltip-detail__label">Position</span>
                        <span className="bb-m3-tooltip-detail__value bb-m3-tooltip-detail__value--mono">
                          Pinned at End (Assistant)
                        </span>
                      </div>
                      <div className="bb-m3-tooltip-detail__row">
                        <span className="bb-m3-tooltip-detail__label">Purpose</span>
                        <span className="bb-m3-tooltip-detail__value">
                          Pre-fills the opening words of the AI&apos;s reply to steer tone, format, or
                          language and bypass introductory filler.
                        </span>
                      </div>
                      <div className="bb-m3-tooltip-detail__row">
                        <span className="bb-m3-tooltip-detail__label">Manage</span>
                        <span className="bb-m3-tooltip-detail__value">
                          Click row to edit prefill text, or toggle switch to enable/disable.
                        </span>
                      </div>
                    </div>
                  }
                />
                {renderRoleIndicator(false, 'assistant')}
                {renderModelFilterBadge(prefillEntry.modelBadgeMeta)}
              </div>

              <div
                className="bb-pm-cols"
                data-pm-nodrag="1"
                onClick={(e) => e.stopPropagation()}
              >
                <span className="bb-pm-col-empty" aria-hidden="true" />
                <span className="bb-pm-col-empty" aria-hidden="true" />
                <Tooltip content={`${prefillEntry.tokens || 0} estimated prefill tokens`}>
                  <span className="bb-pm-tokens">
                    {formatCompactTokens(prefillEntry.tokens)}
                  </span>
                </Tooltip>
                <span className="bb-pm-switch-cell">
                  <Switch
                    bare
                    size="sm"
                    checked={Boolean(prefillEntry.prompt.enabled)}
                    title={
                      prefillEntry.prompt.enabled
                        ? 'Disable Assistant Prefill'
                        : 'Enable Assistant Prefill'
                    }
                    onChange={(val) =>
                      onPatchOaiField?.({ assistant_prefill_enabled: val })
                    }
                  />
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="bb-pm-footer">
        <Dropdown
          options={unlinkedDropdownOptions}
          value=""
          onChange={(identifier) => handleRestoreRemovedPrompt(identifier)}
          allowStars={false}
          searchable={unlinkedDropdownOptions.length > 5}
          placeholder={`Unlinked Prompts (${unlinkedPrompts.length})`}
          searchPlaceholder="Filter unlinked prompts..."
          className="bb-pm-unlinked-dropdown"
          renderOptionTail={(opt) => (
            <div className="bb-pm-removed-actions">
              <Button
                variant="b1"
                size="sm"
                icon="plus"
                title="Restore to active prompt list"
                onClick={() => handleRestoreRemovedPrompt(opt.value)}
              >
                Add
              </Button>
              {opt.canDelete && (
                <Button
                  variant="b4"
                  size="sm"
                  icon="trash"
                  title="Permanently delete prompt from preset file"
                  aria-label={`Delete ${opt.displayName}`}
                  onClick={() => handleDeleteRemovedPromptPermanently(opt.value)}
                />
              )}
            </div>
          )}
        />

        <Button
          variant="b1"
          size="md"
          icon="plus"
          title="Create a new prompt"
          className="bb-pm-footer-btn"
          onClick={handleCreateNewPrompt}
        >
          Add New
        </Button>

        <Button
          variant="b1"
          size="md"
          icon="folderPlus"
          title="Create a new XML prompt group (<tag>...</tag>)"
          className="bb-pm-footer-btn"
          onClick={handleCreateNewGroup}
        >
          Add Group
        </Button>
      </div>

      {dragState?.active &&
        dragState.ghost &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`bb-pm-drag-ghost ${dragState.hover?.forbidden ? 'is-forbidden' : ''}`}
            style={{
              left: `${Math.round(dragState.ghost.x)}px`,
              top: `${Math.round(dragState.ghost.y)}px`,
              width: `${Math.round(dragState.ghost.width)}px`,
            }}
          >
            <div className="bb-pm-row">
              <span className="bb-pm-grip">
                <Icon name="gripVertical" size={15} />
              </span>
              <div className="bb-pm-main-col">
                {dragState.node.type === 'group' ? (
                  <>
                    <span className="bb-pm-emoji-slot" aria-hidden="true">
                      {dragState.node.bb_icon ? (
                        <span className="bb-pm-emoji">{dragState.node.bb_icon}</span>
                      ) : (
                        <Icon name="folder" size={13} className="bb-pm-accent-icon" />
                      )}
                    </span>
                    <span className="bb-pm-group-tag-chip">
                      &lt;
                      {sanitizeXmlTagName(
                        dragState.node.xmlTag || dragState.node.groupName,
                      )}
                      &gt;
                    </span>
                  </>
                ) : (
                  <>
                    <span className="bb-pm-emoji-slot" aria-hidden="true">
                      {dragState.node.prompt?.identifier === 'chatHistory' ? (
                        <Icon name="chatHistory" size={15} className="bb-pm-chat-lock-icon" />
                      ) : dragState.node.prompt?.bb_icon ? (
                        <span className="bb-pm-emoji">{dragState.node.prompt.bb_icon}</span>
                      ) : null}
                    </span>
                    <span className="bb-pm-name">{dragState.node.prompt?.name}</span>
                  </>
                )}
              </div>
              {dragState.hover?.forbidden && (
                <span className="bb-pm-badge is-forbidden">
                  Cannot Nest
                </span>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
