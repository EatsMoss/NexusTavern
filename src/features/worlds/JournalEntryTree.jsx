import React, { memo, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LoreEntryRow, VirtualTree, CollapsibleTreeGroup, CollapsibleTreeEmptySlot } from '@ui/index.js';
import { buildWorldEntryTree, canMoveWorldTreeNode } from '@core/worlds/worldEntryTree.js';
import { useSortableTreeDrag } from '@ui/molecules/SortableTree/useSortableTreeDrag.js';
import { computeVerticalSlotDisplacement, computeDropIndicatorBox } from '@ui/molecules/SortableTree/sortableTreeMath.js';
import { resolveEntryStrategy, formatEntryPlacementLabel, formatSecondaryLogicShort,
  summarizeEntryAdvancedRules, estimateLoreTokens } from '@core/worlds/worldInfoSerializer.js';
import '@ui/molecules/SortableTree/SortableTree.css';

const JournalEntryItem = memo(function JournalEntryItem({ entry, editing, multiSelect, selected,
  otherWorlds, onPointerDown, onSelectEntry, onToggleEntryEnabled, onUpdateEntryOrder, onToggleSelectUid,
  onDuplicateEntry, onDeleteEntries, onSetTransferModal }) {
  const adv = useMemo(() => summarizeEntryAdvancedRules(entry), [entry]);
  const tokens = useMemo(() => estimateLoreTokens(entry.content), [entry.content]);
  const uid = Number(entry.uid);
  return <LoreEntryRow title={entry.comment} fallbackIndex={0}
    strategy={resolveEntryStrategy(entry)} enabled={!entry.disable} keys={entry.key}
    secondaryCount={entry.selective ? (entry.keysecondary || []).length : 0}
    secondaryLogicLabel={formatSecondaryLogicShort(entry.selectiveLogic)}
    placementLabel={formatEntryPlacementLabel(entry)} order={entry.order ?? 100} tokens={tokens} advancedBadge={adv.badge}
    editing={editing} multiSelect={multiSelect} selected={selected} onPointerDown={onPointerDown} showDragHandle
    onClick={() => onSelectEntry?.(entry)}
    onToggleEnabled={(val) => onToggleEntryEnabled?.(uid, val)}
    onChangeOrder={(val) => onUpdateEntryOrder?.(uid, val)}
    onToggleSelect={(val) => onToggleSelectUid?.(uid, val)}
    kebabItems={[
      { id: 'dup', label: 'Duplicate Entry', icon: 'copy', onSelect: () => onDuplicateEntry?.(uid) },
      ...(otherWorlds.length ? [{ id: 'copy-to', label: 'Copy / Move to Book...', icon: 'folder',
        onSelect: () => onSetTransferModal?.({ uids: [uid], mode: 'copy', targetWorld: otherWorlds[0].name }) }] : []),
      { type: 'divider', id: 'd1' },
      { id: 'del', label: 'Delete Entry', icon: 'trash', danger: true, onSelect: () => onDeleteEntries?.([uid]) },
    ]} />;
});

/** Virtualized lorebook hierarchy using the shared Prompt Manager pointer physics. */
export function JournalEntryTree({ hierarchy, treeOrder, scrollRef, resetKey, onMoveTreeNode, revealRequest,
  loading = false, editingEntryUid, multiSelect, selectedUids, otherWorlds, isFiltered, isSorted = false,
  onSelectEntry, onToggleEntryEnabled, onUpdateEntryOrder, onToggleSelectUid, onDuplicateEntry, onDeleteEntries,
  onOpenRenameSection, onOpenCreateFolder, onDeleteSection, onOpenRenameFolder, onDeleteFolder,
  onToggleGroupCollapsed, onToggleGroupEnabled, onSetTransferModal }) {
  const [dragState, setDragState] = useState(null);
  const rootListRef = useRef(null);
  const groupBodyRefs = useRef(new Map());
  const metricsRef = useRef(null);
  const suppressNextClickRef = useRef(false);
  const nodes = useMemo(() => {
    if (isSorted) {
      return (hierarchy.rootEntries || []).map((entry) => ({
        key: `entry:${entry.uid}`,
        kind: 'entry',
        entry,
      }));
    }
    const tree = buildWorldEntryTree(hierarchy, treeOrder);
    const expand = (list) => list.forEach((node) => {
      if (node.children) {
        node.open = isFiltered || node.open;
        node.emptyBodyHeight = 42;
        expand(node.children);
      }
    });
    expand(tree);
    return tree;
  }, [hierarchy, treeOrder, isFiltered, isSorted]);
  const positions = useMemo(() => {
    const result = new Map();
    const visit = (list, scopeId = 'root') => list.forEach((node, index) => {
      result.set(node.key, { scopeId, index });
      if (node.children) visit(node.children, node.key);
    });
    visit(nodes);
    return result;
  }, [nodes]);
  const disabled = isFiltered || multiSelect || loading || isSorted;
  const startDrag = useSortableTreeDrag({ rootListRef, groupBodyRefs, suppressNextClickRef, setDragState,
    onMove: onMoveTreeNode, disabled, canDrop: canMoveWorldTreeNode,
    measureSlots: () => metricsRef.current?.() || new Map(),
    ignoreSelector: 'input, label, [data-bb-nodrag], .bb-lore-row__controls, .bb-tree-group__controls, .bb-tree-group__collapse-btn',
  });
  const pointerDown = (node) => disabled ? undefined : (event) => startDrag(event, { ...positions.get(node.key), node });
  const indicator = (scopeId) => dragState?.hover?.scopeId === scopeId && !dragState.hover.forbidden
    ? computeDropIndicatorBox(dragState.hover, dragState.metricsMap.get(scopeId), dragState.ghost.height) : null;
  const selectedUidSet = useMemo(() => new Set(selectedUids), [selectedUids]);
  const pinnedKeys = useMemo(() => new Set(dragState?.node ? [dragState.node.key] : []), [dragState?.node]);
  const renderEntryRow = (node) => <JournalEntryItem entry={node.entry}
    editing={editingEntryUid !== null && Number(editingEntryUid) === Number(node.entry.uid)}
    multiSelect={multiSelect} selected={selectedUidSet.has(Number(node.entry.uid))}
    otherWorlds={otherWorlds} onPointerDown={pointerDown(node)}
    onSelectEntry={(entry) => { if (!suppressNextClickRef.current) onSelectEntry?.(entry); }}
    onToggleEntryEnabled={onToggleEntryEnabled} onUpdateEntryOrder={onUpdateEntryOrder} onToggleSelectUid={onToggleSelectUid}
    onDuplicateEntry={onDuplicateEntry} onDeleteEntries={onDeleteEntries} onSetTransferModal={onSetTransferModal} />;
  const renderGroup = (node, children, headerRef) => {
    const group = node.group;
    const section = node.kind === 'section';
    return <CollapsibleTreeGroup headerRef={headerRef} variant={node.kind} level={section ? 1 : 2}
      title={group.title} count={group.totalEntriesCount} metaLabel={`${group.enabledEntriesCount} active`}
      open={!group.collapsed} forceOpen={isFiltered}
      enabled={group.totalEntriesCount > 0 ? group.enabledEntriesCount > 0 : null}
      draggable={!disabled} onHeaderPointerDown={pointerDown(node)} suppressToggleRef={suppressNextClickRef}
      dropTarget={dragState?.hover?.scopeId === node.key && !dragState.hover.forbidden}
      forbiddenTarget={dragState?.hover?.scopeId === node.key && dragState.hover.forbidden}
      dropIndicator={indicator(node.key)}
      onToggleOpen={(next) => onToggleGroupCollapsed?.({ kind: node.kind, id: group.id, collapsed: !next })}
      onToggleEnabled={(enabled) => onToggleGroupEnabled?.({ kind: node.kind, id: group.id, enabled })}
      kebabItems={[
        { id: 'rename', label: section ? 'Rename Section' : 'Rename Folder', icon: 'edit',
          onSelect: () => section ? onOpenRenameSection?.(group.id) : onOpenRenameFolder?.(group.id) },
        ...(section ? [{ id: 'add-folder', label: 'Add Folder', icon: 'plus',
          onSelect: () => onOpenCreateFolder?.({ sectionId: group.id }) }] : []),
        { id: 'ungroup', label: section ? 'Ungroup Section' : 'Ungroup Folder', icon: 'folder-open',
          onSelect: () => section ? onDeleteSection?.(group.id) : onDeleteFolder?.(group.id) },
      ]}>
      {node.children.length ? children : <CollapsibleTreeEmptySlot plain style={{ boxSizing: 'border-box', minHeight: 42 }}>
        {section ? 'Empty section — drag entries or folders here' : 'Empty folder — drag entries here'}
      </CollapsibleTreeEmptySlot>}
    </CollapsibleTreeGroup>;
  };
  const rootIndicator = indicator('root');
  return <>
    <VirtualTree nodes={nodes} scrollRef={scrollRef} resetKey={resetKey} pinnedKeys={pinnedKeys}
      revealRequest={revealRequest}
      listRef={rootListRef} metricsRef={metricsRef}
      slotProps={(node, scopeId, index) => ({
        'data-sortable-tree-slot': index,
        className: `bb-sortable-tree-slot ${dragState?.node.key === node.key ? 'is-dragging-source' : ''}`,
        style: dragState && !dragState.hover?.forbidden
          ? computeVerticalSlotDisplacement(index, dragState.hover, dragState.metricsMap.get(scopeId), dragState.ghost.height) : undefined,
      })}
      renderItem={renderEntryRow} renderGroup={renderGroup}>
      {rootIndicator && <div className="bb-sortable-tree-drop-indicator" style={rootIndicator} />}
    </VirtualTree>
    {dragState?.active && createPortal(<div className="bb-sortable-tree-drag-ghost"
      style={{ left: dragState.ghost.x, top: dragState.ghost.y, width: dragState.ghost.width }}>
      {dragState.node.kind === 'entry' ? <LoreEntryRow title={dragState.node.entry.comment}
        keys={dragState.node.entry.key} strategy={resolveEntryStrategy(dragState.node.entry)} isGhost />
        : <CollapsibleTreeGroup title={dragState.node.group.title} variant={dragState.node.kind} isGhost />}
    </div>, document.body)}
  </>;
}