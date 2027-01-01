import React, { useMemo, useRef, useState } from 'react';
import { OverlayScrollArea } from '../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { CollapsibleTreeGroup } from '../molecules/CollapsibleTreeGroup/CollapsibleTreeGroup.jsx';
import { LoreEntryRow } from '../molecules/LoreEntryRow/LoreEntryRow.jsx';
import { VirtualTree } from '../molecules/VirtualTree/VirtualTree.jsx';
import { useSortableTreeDrag } from '../molecules/SortableTree/useSortableTreeDrag.js';
import { computeVerticalSlotDisplacement, computeDropIndicatorBox } from '../molecules/SortableTree/sortableTreeMath.js';
import { createPortal } from 'react-dom';
import { Button } from '../atoms/Button/Button.jsx';
import '../molecules/SortableTree/SortableTree.css';

export function VirtualTreeShowcase() {
  const scrollRef = useRef(null);
  const [open, setOpen] = useState(true);
  const [entries, setEntries] = useState(() => Array.from({ length: 3000 }, (_, index) => ({ key: `entry:${index}`, index })));
  const [dragState, setDragState] = useState(null);
  const [revealRequest, setRevealRequest] = useState(null);
  const listRef = useRef(null);
  const metricsRef = useRef(null);
  const groupBodyRefs = useRef(new Map());
  const suppressNextClickRef = useRef(false);
  const nodes = useMemo(() => [{ key: 'section', children: entries, open }], [open, entries]);
  const pinnedKeys = useMemo(() => new Set(dragState ? [dragState.node.key] : []), [dragState]);
  const startDrag = useSortableTreeDrag({ rootListRef: listRef, groupBodyRefs, suppressNextClickRef, setDragState,
    measureSlots: () => metricsRef.current?.() || new Map(), canDrop: (_, scope) => scope === 'section',
    onMove: (_, from, targetScope, to) => {
      if (targetScope !== 'section') return;
      setEntries((prev) => {
        const next = [...prev];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        return next;
      });
    },
  });
  const indicator = dragState?.hover?.scopeId === 'section' && !dragState.hover.forbidden
    ? computeDropIndicatorBox(dragState.hover, dragState.metricsMap.get('section'), dragState.ghost.height) : null;
  return <>
    <Button variant="b2" size="sm" onClick={() => {
      setOpen(true);
      setRevealRequest({ key: entries[entries.length - 1].key });
    }}>Reveal last entry</Button>
    <OverlayScrollArea ref={scrollRef} style={{ height: 260 }}>
    <VirtualTree nodes={nodes} scrollRef={scrollRef} listRef={listRef} metricsRef={metricsRef} pinnedKeys={pinnedKeys}
      revealRequest={revealRequest}
      slotProps={(node, scopeId, index) => ({
        'data-sortable-tree-slot': index,
        className: `bb-sortable-tree-slot ${dragState?.node.key === node.key ? 'is-dragging-source' : ''}`,
        style: dragState && !dragState.hover?.forbidden
          ? computeVerticalSlotDisplacement(index, dragState.hover, dragState.metricsMap.get(scopeId), dragState.ghost.height) : undefined,
      })}
      renderItem={(node) => <LoreEntryRow title={`Entry ${node.index + 1}`} keys={['world']}
        onPointerDown={(event) => startDrag(event, { scopeId: 'section', index: entries.indexOf(node), node })} />}
      renderGroup={(node, children, headerRef) => <CollapsibleTreeGroup variant="section" title="3,000 windowed entries"
        count={3000} open={node.open} onToggleOpen={setOpen} headerRef={headerRef}
        dropIndicator={indicator}>{children}</CollapsibleTreeGroup>} />
    {dragState && createPortal(<div className="bb-sortable-tree-drag-ghost"
      style={{ left: dragState.ghost.x, top: dragState.ghost.y, width: dragState.ghost.width }}>
      <LoreEntryRow title={`Entry ${dragState.node.index + 1}`} keys={['world']} isGhost />
    </div>, document.body)}
  </OverlayScrollArea></>;
}