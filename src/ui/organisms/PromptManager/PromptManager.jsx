import React, { useState, useMemo, useRef, useCallback } from 'react';
import { USER_MESSAGE_PROMPT_ID, buildUserMessagePrompt, readUserMessageTemplate, writeUserMessageTemplate } from '@core/presets/userMessageTemplate.js';
import { createPortal } from 'react-dom';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { SearchInput } from '../../atoms/Input/Input.jsx';
import { ModelIcon } from '../../atoms/ModelIcon/ModelIcon.jsx';
import { Tooltip, HelpTooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { BookmarkRibbons } from '../../molecules/BookmarkRibbons/BookmarkRibbons.jsx';
import { IconToggleButton } from '../../molecules/IconToggleGroup/IconToggleGroup.jsx';
import { Dropdown } from '../../molecules/Dropdown/Dropdown.jsx';
import { TokenCountChip } from '../../molecules/TokenCountChip/TokenCountChip.jsx';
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
  computeTotalPromptTokens,
  formatCompactTokens,
  createNewPromptEntry,
  createNewXmlGroupPair,
  resolvePromptCacheStatus,
  resolvePromptItemId,
} from '@core/presets/promptGroupsModel.js';
import { useSortableTreeDrag } from '../../molecules/SortableTree/useSortableTreeDrag.js';
import { VirtualTree } from '../../molecules/VirtualTree/VirtualTree.jsx';
import { computeVerticalSlotDisplacement, computeDropIndicatorBox } from '../../molecules/SortableTree/sortableTreeMath.js';
import './PromptManager.css';
import '../../molecules/SortableTree/SortableTree.css';

const COLLAPSED_GROUPS_KEY = 'nexustavern_pm_collapsed_groups_v1';
const BULK_SNAPSHOT_KEY = 'nexustavern_pm_bulk_snapshot_v1';
const ORDER_LOCKED_KEY = 'nexustavern_pm_order_locked_v1';
const PROMPT_TREE_LAYOUT = { gap: 3, groupGap: 3, itemHeight: 38, headerHeight: 38, groupPadding: 3 };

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
  const [showExtensionPrompts, setShowExtensionPrompts] = useState(() => {
    try { return localStorage.getItem('nexustavern_pm_show_extensions_v1') !== '0'; }
    catch { return true; }
  });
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
  const virtualMetricsRef = useRef(null);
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

  const totalEnabledTokens = useMemo(
    () => computeTotalPromptTokens(promptTree, tokenContext, prefillEntry),
    [promptTree, tokenContext, prefillEntry],
  );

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
    const nextOrdered = [...orderedPrompts, created];
    onChangePrompts?.({ orderedPrompts: nextOrdered, unlinkedPrompts });
    onChangeEditorSelection?.({ mode: 'prompt', id: created.identifier });
  };

  const handleCreateNewGroup = () => {
    const { openPrompt, closePrompt, groupId } = createNewXmlGroupPair(
      orderedPrompts,
      'prompt_group',
    );
    const nextOrdered = [...orderedPrompts, openPrompt, closePrompt];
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

  const handleStartPointerDrag = useSortableTreeDrag({
    rootListRef, groupBodyRefs, suppressNextClickRef, setDragState,
    measureSlots: () => virtualMetricsRef.current?.() || new Map(),
    onMove: moveTreeNode,
    disabled: isOrderLocked || Boolean(searchQuery.trim()) || filterMode !== 'all',
    slotAttribute: 'data-pm-slot',
    handleSelector: '.bb-pm-grip, [data-bb-drag-handle]',
    ignoreSelector: '[data-pm-nodrag]',
    canDrop: (node, targetScopeId) => {
      if (targetScopeId === 'root') return true;
      if (node.type === 'prompt') return !NON_GROUPABLE_PROMPT_IDS.has(node.prompt?.identifier);
      const isLevel2Target = promptTree.some((top) => top.type === 'group'
        && (top.children || []).some((sub) => sub.type === 'group' && sub.groupId === targetScopeId));
      return !isLevel2Target && !node.hasSubgroups;
    },
  });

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

  const virtualNodes = useMemo(() => {
    const filtering = Boolean(searchQuery.trim()) || filterMode !== 'all';
    const query = searchQuery.trim().toLowerCase().replace(/^<+|\/?>+$/g, '');
    const build = (nodes, scopeId = 'root', includeAll = false) => nodes.flatMap((node, index) => {
      if (node.type === 'group') {
        const matchesGroup = Boolean(query) && filterMode === 'all'
          && sanitizeXmlTagName(node.xmlTag || node.groupName).includes(query);
        const children = build(node.children || [], node.groupId, includeAll || matchesGroup);
        if (filtering && !matchesGroup && !includeAll && !children.length) return [];
        return [{ key: node.groupId, node, scopeId, index, children,
          open: filtering || !collapsedGroupIds.has(node.groupId), emptyBodyHeight: 52 }];
      }
      if (filtering && !includeAll && !matchesFilter(node.prompt)) {
        if (node.prompt?.identifier !== 'chatHistory') return [];
        const userVisible = onPatchOaiField && matchesFilter(buildUserMessagePrompt(oaiData || {}));
        const injectsVisible = showExtensionPrompts && [...beforeChatHistoryInjects, ...afterChatHistoryInjects]
          .some((entry) => matchesFilter(entry.prompt));
        if (!userVisible && !injectsVisible) return [];
      }
      return [{ key: node.prompt.identifier, node, scopeId, index,
        estimatedHeight: node.prompt.identifier === 'chatHistory' ? 90 : 38 }];
    });
    return build(promptTree);
  }, [promptTree, searchQuery, filterMode, collapsedGroupIds, matchesFilter, onPatchOaiField, oaiData,
    showExtensionPrompts, beforeChatHistoryInjects, afterChatHistoryInjects]);
  const pinnedPromptKeys = useMemo(() => new Set(dragState?.node
    ? [dragState.node.groupId || dragState.node.prompt?.identifier] : []), [dragState?.node]);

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
    if (!showExtensionPrompts || !entry || !entry.prompt) return null;
    const isFilterActive = Boolean(searchQuery.trim()) || filterMode !== 'all';
    if (isFilterActive && !matchesFilter(entry.prompt)) return null;

    const p = entry.prompt;
    const isEditing =
      activeEditorSelection?.mode === 'prompt' && activeEditorSelection?.id === p.identifier;
    const roleLabel = p.role === 'user' ? 'User' : p.role === 'assistant' ? 'Assistant' : 'System';

    return (
      <div
        key={entry.id}
        style={extraStyle}
        className={`bb-pm-extension-slot ${isSourceDragging ? 'is-dragging-source' : ''}`.trim()}
      >
        <div
          className={`bb-pm-row is-extension-inject ${!p.enabled ? 'is-disabled' : ''} ${isEditing ? 'is-editing' : ''}`.trim()}
          role="button"
          tabIndex={0}
          aria-label={`Edit ${p.name}`}
          onKeyDown={(event) => {
            if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault(); handleOpenEditPrompt(p);
            }
          }}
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
            <Tooltip content={`${entry.tokens || 0} estimated tokens injected by ${entry.extensionName}`}>
              <Badge counter size="sm" mono className="bb-pm-tokens">{formatCompactTokens(entry.tokens)}</Badge>
            </Tooltip>
            <span className="bb-pm-switch-cell">
              <Switch bare size="sm" checked={p.enabled} title={`Enable ${p.name}`}
                onChange={(enabled) => tokenContext?.onSaveExtensionPrompt?.({ ...p, enabled, extensionToggleOnly: true })} />
            </span>
          </div>
        </div>
      </div>
    );
  };

  const renderExtensionInjectFolder = (
    anchorKey,
    title,
    entries = [],
    displacement = undefined,
    isSource = false,
  ) => {
    if (!showExtensionPrompts || !Array.isArray(entries) || entries.length === 0) {
      return null;
    }
    const isFilterActiveLocal = Boolean(searchQuery.trim()) || filterMode !== 'all';
    const visibleEntries = isFilterActiveLocal
      ? entries.filter((entry) => entry?.prompt && matchesFilter(entry.prompt))
      : entries.filter((entry) => Boolean(entry?.prompt));
    if (visibleEntries.length === 0) return null;

    const folderId = `__ext_folder_${anchorKey}__`;
    const isCollapsed = collapsedGroupIds.has(folderId) && !isFilterActiveLocal;
    const enabledEntries = visibleEntries.filter((entry) => entry.prompt.enabled);
    const totalTokens = enabledEntries.reduce((sum, entry) => sum + (entry.tokens || 0), 0);

    return (
      <div
        key={folderId}
        style={displacement}
        className={`bb-pm-slot bb-sortable-tree-slot ${isSource ? 'is-dragging-source' : ''}`.trim()}
      >
        <div className={`bb-pm-group bb-pm-ext-folder ${isCollapsed ? 'is-collapsed' : ''}`}>
          <div
            className="bb-pm-group-header bb-pm-ext-folder__header"
            role="button"
            tabIndex={0}
            aria-expanded={!isCollapsed}
            onClick={() => handleToggleCollapseGroup(folderId)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleToggleCollapseGroup(folderId);
              }
            }}
          >
            <span className="bb-pm-grip is-locked" aria-hidden="true">
              <Icon name="lock" size={13} />
            </span>
            <span className="bb-pm-collapse-chevron" aria-hidden="true">
              <Icon name={isCollapsed ? 'chevronRight' : 'chevronDown'} size={15} />
            </span>
            <div className="bb-pm-main-col">
              <span className="bb-pm-emoji-slot" aria-hidden="true">
                <Icon name="puzzle" size={15} />
              </span>
              <span className="bb-pm-name">{title}</span>
              <Badge size="xs" variant="subtle">
                {enabledEntries.length}/{visibleEntries.length}
              </Badge>
            </div>
            <TokenCountChip tokens={totalTokens} size="xs" />
          </div>
          {!isCollapsed && (
            <div className="bb-pm-group-body bb-pm-ext-folder__body">
              <VirtualTree nodes={visibleEntries.map((entry) => ({ key: entry.id, entry }))}
                layoutOptions={PROMPT_TREE_LAYOUT} resetScroll={false}
                renderItem={(node) => renderExtensionInjectRow(node.entry)} />
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderPromptRow = (node, scopeId, idx, forceVisible = false) => {
    const p = node.prompt;
    const isChatHistory = p.identifier === 'chatHistory';
    const isHistoryCollapsed = isChatHistory && collapsedGroupIds.has('chatHistory') && !searchQuery.trim() && filterMode === 'all';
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
    const userMessagePrompt = isChatHistory ? buildUserMessagePrompt(oaiData || {}) : null;
    const userMessageVisible = isChatHistory && onPatchOaiField &&
      (!isFilterActive || matchesFilter(userMessagePrompt) || matchesFilter(p));
    const selfVisible = !isFilterActive || matchesFilter(p) || userMessageVisible || (!isChatHistory && forceVisible);

    if (!isChatHistory && !selfVisible && !forceVisible) return null;

    const beforeInjectNodes = isChatHistory
      ? renderExtensionInjectFolder(
          'before_chat_history',
          'App & Plugin Injects',
          beforeChatHistoryInjects,
          displacement,
          isSource,
        )
      : null;
    const afterInjectNodes = isChatHistory
      ? renderExtensionInjectFolder(
          'after_chat_history',
          'App & Plugin Injects',
          afterChatHistoryInjects,
          displacement,
          isSource,
        )
      : null;

    if (
      isChatHistory &&
      !selfVisible &&
      !beforeInjectNodes &&
      !afterInjectNodes
    ) {
      return null;
    }

    const rowSlotNode = selfVisible ? (
      <div
        key={p.identifier}
        data-pm-slot={isChatHistory ? undefined : idx}
        style={isChatHistory ? undefined : displacement}
        className={isChatHistory ? 'bb-pm-history-header-slot' : `bb-pm-slot bb-sortable-tree-slot ${isSource ? 'is-dragging-source' : ''}`.trim()}
      >
        <div
          className={`${isChatHistory ? 'bb-pm-group-header' : 'bb-pm-row'} ${!p.enabled ? 'is-disabled' : ''} ${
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

          {isChatHistory && (
            <Tooltip content={isHistoryCollapsed ? 'Expand Chat History' : 'Collapse Chat History'}>
              <button
                type="button"
                className="bb-pm-group-collapse-btn"
                data-pm-nodrag="1"
                aria-expanded={!isHistoryCollapsed}
                aria-controls="bb-pm-chat-history-body"
                onClick={(event) => {
                  event.stopPropagation();
                  handleToggleCollapseGroup('chatHistory');
                }}
              >
                <Icon name="chevronDown" size={15} className={`bb-pm-group-chevron ${isHistoryCollapsed ? 'is-collapsed' : ''}`} />
              </button>
            </Tooltip>
          )}

          <div className="bb-pm-main-col">
            <span className="bb-pm-emoji-slot" aria-hidden={!isChatHistory}>
              {isChatHistory ? (
                <Icon
                  name="folder"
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
                <Badge counter size="sm" mono variant="saved">-{formatCompactTokens(chatHistorySavedTokens)}</Badge>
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
            {isChatHistory ? (
              <>
                {chatHistorySavedTokens > 0 && (
                  <Tooltip
                    triggerClassName="bb-pm-tokens-raw-slot"
                    content={`Raw uncompressed chat tokens without regex/recap: ${chatHistoryRawTokens.toLocaleString('en-US')}`}
                  >
                    <Badge counter size="sm" mono className="bb-pm-tokens-raw">{formatCompactTokens(chatHistoryRawTokens)}</Badge>
                  </Tooltip>
                )}
                <Tooltip
                  content={
                    chatHistorySavedTokens > 0
                      ? `${(node.tokens || 0).toLocaleString('en-US')} active tokens in prompt • ${chatHistoryRawTokens.toLocaleString('en-US')} raw tokens without regex/recap (saved ${chatHistorySavedTokens.toLocaleString('en-US')} tokens / -${chatHistorySavedPct}%)`
                      : `${node.tokens || 0} estimated tokens`
                  }
                >
                  <Badge counter size="sm" mono variant={chatHistorySavedTokens > 0 ? 'saved' : 'neutral'}
                    className={`bb-pm-tokens ${
                      chatHistorySavedTokens > 0 ? 'is-compressed' : ''
                    }`.trim()}
                  >
                    {formatCompactTokens(node.tokens)}
                  </Badge>
                </Tooltip>
                <span className="bb-pm-col-empty" aria-hidden="true" />
              </>
            ) : (
              <>
                <div className="bb-pm-token-action-slot">
                  <div className="bb-pm-token-slot">
                    <Tooltip content={`${node.tokens || 0} estimated tokens`}>
                      <Badge counter size="sm" mono className="bb-pm-tokens">
                        {formatCompactTokens(node.tokens)}
                      </Badge>
                    </Tooltip>
                  </div>
                  <div className="bb-pm-hover-actions">
                    {!p.marker && (
                      <Tooltip content="Duplicate prompt">
                        <button
                          type="button"
                          className="bb-pm-act-btn"
                          onClick={() => handleDuplicatePrompt(p)}
                        >
                          <Icon name="copy" size={14} />
                        </button>
                      </Tooltip>
                    )}
                    <Tooltip content="Unlink from active prompt order">
                      <button
                        type="button"
                        className="bb-pm-act-btn is-danger"
                        onClick={() => handleUnlinkPrompt(p)}
                      >
                        <Icon name="unlink" size={14} />
                      </button>
                    </Tooltip>
                  </div>
                </div>

                <span className="bb-pm-switch-cell">
                  <Switch
                    bare
                    size="sm"
                    checked={Boolean(p.enabled)}
                    title={p.enabled ? 'Disable prompt' : 'Enable prompt'}
                    onChange={(val) => handleTogglePromptEnabled(p.identifier, val)}
                  />
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    ) : null;

    if (!isChatHistory) {
      return rowSlotNode;
    }

    return (
      <React.Fragment key={p.identifier}>
        {beforeInjectNodes}
        <div
          data-pm-slot={idx}
          style={displacement}
          className={`bb-pm-slot bb-sortable-tree-slot ${isSource ? 'is-dragging-source' : ''}`.trim()}
        >
          <div className={`bb-pm-group bb-pm-history-folder ${isHistoryCollapsed ? 'is-collapsed' : ''}`}>
            {rowSlotNode}
            {userMessageVisible && !isHistoryCollapsed && (
              <div id="bb-pm-chat-history-body" className="bb-pm-group-body bb-pm-user-message">
                <div className={`bb-pm-row bb-pm-user-message__row ${activeEditorSelection?.id === USER_MESSAGE_PROMPT_ID ? 'is-editing' : ''}`}>
                  <button
                    type="button"
                    className="bb-pm-user-message__edit"
                    onClick={() => handleOpenEditPrompt(userMessagePrompt)}
                    aria-label="Edit User Message prefix and postfix"
                  >
                    <span className="bb-pm-grip is-locked" aria-hidden="true">
                      <Icon name="lock" size={13} />
                    </span>
                    <span className="bb-pm-emoji-slot" aria-hidden="true">
                      <Icon name="user" size={16} />
                    </span>
                    <span className="bb-pm-name">User Message</span>
                  </button>
                  <HelpTooltip
                    content="Configure the prefix and postfix for the user message here."
                    ariaLabel="User Message prefix and postfix help"
                    size={14}
                  />
                  {renderRoleIndicator(false, 'user')}
                  <span className="bb-pm-user-message__affixes">
                    <Tooltip content="User message prefix and postfix">
                      <Icon name="code" size={16} />
                    </Tooltip>
                    <Switch
                      bare
                      size="sm"
                      checked={readUserMessageTemplate(oaiData || {}).affixesEnabled}
                      title={readUserMessageTemplate(oaiData || {}).affixesEnabled
                        ? 'Disable user message prefix and postfix'
                        : 'Enable user message prefix and postfix'}
                      onChange={(affixesEnabled) => {
                        const template = readUserMessageTemplate(oaiData || {});
                        const nextData = writeUserMessageTemplate(oaiData || {}, { ...template, affixesEnabled });
                        onPatchOaiField?.({ extensions: nextData.extensions });
                      }}
                    />
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
        {afterInjectNodes}
      </React.Fragment>
    );
  };
  const renderGroupNode = (node, scopeId, idx, virtualChildren, headerRef) => {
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

    return (
      <div
        key={node.groupId}
        data-pm-slot={idx}
        style={displacement}
        className={`bb-pm-slot bb-sortable-tree-slot ${isSource ? 'is-dragging-source' : ''}`}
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
            ref={headerRef}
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
                  <Icon name="folder" size={14} className="bb-pm-accent-icon" />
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
            </div>

            <div
              className="bb-pm-cols"
              data-pm-nodrag="1"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bb-pm-token-action-slot">
                <div className="bb-pm-token-slot">
                  <Tooltip content={`${node.tokens || 0} active group tokens`}>
                    <Badge counter size="sm" mono className="bb-pm-tokens">{formatCompactTokens(node.tokens)}</Badge>
                  </Tooltip>
                </div>
                <div className="bb-pm-hover-actions">
                  <Tooltip content="Ungroup folder (keeps child prompts in place)">
                    <button
                      type="button"
                      className="bb-pm-act-btn is-danger"
                      onClick={() => handleUngroupFolder(node)}
                    >
                      <Icon name="unlink" size={14} />
                    </button>
                  </Tooltip>
                </div>
              </div>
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
                  className="bb-pm-drop-indicator bb-sortable-tree-drop-indicator"
                  style={{
                    top: `${dropIndicator.top}px`,
                    height: `${dropIndicator.height}px`,
                  }}
                />
              )}

              {!node.children?.length ? (
                <div className="bb-pm-group-empty">
                  Empty XML group &lt;{groupTag}&gt; — drag prompts here
                </div>
              ) : (
                virtualChildren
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
          <Tooltip content="Show extension prompts (does not change injection)">
            <span className="bb-pm-switch-cell">
              <Icon name="puzzle" size={15} />
              <Switch bare size="sm" checked={showExtensionPrompts} title="Show extension prompts"
                onChange={(visible) => {
                  setShowExtensionPrompts(visible);
                  try { localStorage.setItem('nexustavern_pm_show_extensions_v1', visible ? '1' : '0'); }
                  catch { /* Storage may be unavailable. */ }
                }} />
            </span>
          </Tooltip>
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

            <TokenCountChip tokens={totalEnabledTokens} label="Total enabled tokens (estimated)" />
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

      <BookmarkRibbons
        variant="secondary"
        className="bb-pm-filter-tabs"
        ariaLabel="Filter prompts"
        activeId={filterMode}
        onChange={setFilterMode}
        tabs={[
          { id: 'all', label: 'All' },
          { id: 'enabled', label: 'Enabled' },
          { id: 'depth', label: '@Depth' },
          { id: 'system', label: 'System' },
          { id: 'user', label: 'User' },
          { id: 'assistant', label: 'Assistant' },
        ]}
      />
      <div className="bb-pm-list bb-sortable-tree-list">
        <VirtualTree nodes={virtualNodes} listRef={rootListRef} metricsRef={virtualMetricsRef}
          layoutOptions={PROMPT_TREE_LAYOUT} resetKey={`${searchQuery}:${filterMode}`} resetScroll={false}
          pinnedKeys={pinnedPromptKeys}
          slotProps={(item) => ({ 'data-pm-slot': item.index })}
          renderItem={(item) => renderPromptRow(item.node, item.scopeId, item.index, true)}
          renderGroup={(item, children, headerRef) => renderGroupNode(item.node, item.scopeId, item.index, children, headerRef)}>
        {rootDropIndicator && (
          <div
            className="bb-pm-drop-indicator bb-sortable-tree-drop-indicator"
            style={{
              top: `${rootDropIndicator.top}px`,
              height: `${rootDropIndicator.height}px`,
            }}
          />
        )}

        </VirtualTree>

        {renderExtensionInjectFolder('after_all', 'App & Plugin Injects', tailExtensionInjects)}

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
                <Tooltip content={`${prefillEntry.tokens || 0} estimated prefill tokens`}>
                  <Badge counter size="sm" mono className="bb-pm-tokens">{formatCompactTokens(prefillEntry.tokens)}</Badge>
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
          icon="folderPlus"
          title="Create a new XML prompt group (<tag>...</tag>)"
          aria-label="Create folder"
          className="bb-pm-footer-btn"
          onClick={handleCreateNewGroup}
        />

        <Button
          variant="b1"
          emphasis="filled"
          size="md"
          icon="plusSquare"
          title="Create a new prompt"
          aria-label="Create a new prompt"
          className="bb-pm-footer-btn bb-pm-footer-btn--accent-circle"
          onClick={handleCreateNewPrompt}
        />

      </div>

      {dragState?.active &&
        dragState.ghost &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`bb-pm-drag-ghost bb-sortable-tree-drag-ghost ${dragState.hover?.forbidden ? 'is-forbidden' : ''}`}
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
                        <Icon name="folder" size={15} className="bb-pm-chat-lock-icon" />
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
