import React, { useMemo, useRef } from 'react';
import { Button } from '@ui/atoms/Button/Button.jsx';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { ScrollIndicator } from '@ui/atoms/ScrollIndicator/ScrollIndicator.jsx';
import { CharacterCardTile } from '@ui/molecules/CharacterCardTile/CharacterCardTile.jsx';
import { FolderTile } from '@ui/molecules/FolderTile/FolderTile.jsx';
import { EmptyState } from '@ui/molecules/EmptyState/EmptyState.jsx';
import { FolderPopover } from './FolderPopover.jsx';
import './PinnedSection.css';

/**
 * Computes the 2D translation `translate3d(dx, dy, 0)` for tile `index`
 * when tiles smoothly slide apart to open a slot at `targetSlotIndex`.
 */
export function computeSlotDisplacement(index, dragHover, slotMetrics) {
  if (!dragHover || !slotMetrics || !slotMetrics.rects || slotMetrics.rects.length === 0) {
    return undefined;
  }
  const { mode, sourceIndex, targetIndex } = dragHover;
  if (mode !== 'reorder' || typeof targetIndex !== 'number') return undefined;

  const rects = slotMetrics.rects;
  const cols = slotMetrics.cols || 5;
  const stepX = slotMetrics.stepX || 0;
  const stepY = slotMetrics.stepY || 0;
  const currentRect = rects[index];
  if (!currentRect) return undefined;

  let destSlot = index;

  if (typeof sourceIndex === 'number' && sourceIndex >= 0) {
    // Internal reorder within the same grid
    if (index === sourceIndex) return undefined;
    if (sourceIndex < targetIndex && index > sourceIndex && index <= targetIndex) {
      destSlot = index - 1;
    } else if (sourceIndex > targetIndex && index >= targetIndex && index < sourceIndex) {
      destSlot = index + 1;
    }
  } else {
    // External insertion (from All or from folder popover): shift tiles at >= targetIndex forward by 1 slot
    if (index >= targetIndex) {
      destSlot = index + 1;
    }
  }

  if (destSlot === index) return undefined;

  if (rects[destSlot]) {
    const dx = rects[destSlot].left - currentRect.left;
    const dy = rects[destSlot].top - currentRect.top;
    return { transform: `translate3d(${Math.round(dx)}px, ${Math.round(dy)}px, 0)` };
  }

  // Extrapolate when shifting into the newly-created trailing slot (index + 1 === rects.length)
  const fromCol = index % cols;
  const toCol = destSlot % cols;
  const fromRow = Math.floor(index / cols);
  const toRow = Math.floor(destSlot / cols);
  const dx = (toCol - fromCol) * stepX;
  const dy = (toRow - fromRow) * stepY;
  return { transform: `translate3d(${Math.round(dx)}px, ${Math.round(dy)}px, 0)` };
}

/**
 * Computes the position of the dashed insertion slot box relative to the grid container.
 */
export function computeDropSlotBox(dragHover, slotMetrics) {
  if (!dragHover || dragHover.mode !== 'reorder' || !slotMetrics) return null;
  const { targetIndex } = dragHover;
  if (typeof targetIndex !== 'number' || targetIndex < 0) return null;

  const { rects, gridRect, cols = 5, stepX = 0, stepY = 0 } = slotMetrics;
  if (!gridRect || !rects || rects.length === 0) return null;

  if (rects[targetIndex]) {
    const r = rects[targetIndex];
    return {
      left: Math.round(r.left - gridRect.left),
      top: Math.round(r.top - gridRect.top + slotMetrics.scrollTop),
      width: Math.round(r.width),
      height: Math.round(r.height),
    };
  }

  // Trailing slot after the last item
  const first = rects[0];
  const col = targetIndex % cols;
  const row = Math.floor(targetIndex / cols);
  return {
    left: Math.round(first.left - gridRect.left + col * stepX),
    top: Math.round(first.top - gridRect.top + slotMetrics.scrollTop + row * stepY),
    width: Math.round(first.width),
    height: Math.round(first.height),
  };
}
export function PinnedSection({
  entries = [],
  filteredEntries = null,
  entityFilter = 'scenarios',
  isSplitMode = false,
  onResetFilters,
  showHeader = false,
  headerActions = null,
  selectedId,
  openFolderId,
  multiSelectActive = false,
  multiSelectedIds = [],
  onToggleMultiSelect,
  onSelect,
  onOpen,
  onTogglePin,
  onOpenFolder,
  onRenameFolder,
  onRemoveCardFromFolder,
  onStartPointerDrag,
  kebabItemsFor,
  kebabItemsForFolder,
  dragState = null,
  gridStyle,
  headerRef,
  anchorHeaderRef,
  gridRef,
  popoverRef,
  popoverGridRef,
}) {
  const sectionRef = useRef(null);
  const internalHeaderRef = useRef(null);
  const resolvedHeaderRef = headerRef || internalHeaderRef;
  const internalGridRef = useRef(null);
  const resolvedGridRef = gridRef || internalGridRef;

  const multiSelectedSet = useMemo(
    () => new Set(multiSelectedIds || []),
    [multiSelectedIds],
  );

  const displayedEntries = Array.isArray(filteredEntries) ? filteredEntries : entries;
  const isFilteredSubset = displayedEntries !== entries;

  const activeFolder = useMemo(
    () =>
      displayedEntries.find(
        (e) => (e.type === 'folder' || e.type === 'tag-folder') && e.id === openFolderId,
      ) ||
      entries.find(
        (e) => (e.type === 'folder' || e.type === 'tag-folder') && e.id === openFolderId,
      ) ||
      null,
    [displayedEntries, entries, openFolderId],
  );

  const isPinnedSlotDragActive = Boolean(dragState?.active && !isFilteredSubset);
  const isExternalDropHighlight = Boolean(
    dragState?.active && isFilteredSubset && dragState.hover?.scope === 'pinned',
  );
  const isUnpinWarning = Boolean(
    isPinnedSlotDragActive && dragState.hover?.mode === 'unpin',
  );

  const mainHover =
    isPinnedSlotDragActive && dragState.hover?.scope === 'pinned' ? dragState.hover : null;

  const mainDropSlotBox = computeDropSlotBox(mainHover, dragState?.pinnedMetrics);

  const emptyMeta = useMemo(() => {
    if (isSplitMode && entityFilter === 'groups' && !entries.some((e) => e.card?.isGroup || (e.items || []).some((m) => m?.isGroup))) {
      return {
        title: 'No starred groups yet',
        desc: 'Star any group scenario via its ★ badge, ⋮ menu, or by dragging it here.',
        canReset: false,
      };
    }
    if (isSplitMode && entityFilter === 'tags' && !entries.some((e) => e.type === 'tag-folder')) {
      return {
        title: 'No starred tag folders yet',
        desc: 'Star any tag folder from the Tags section below for quick access.',
        canReset: false,
      };
    }
    if (isFilteredSubset) {
      return {
        title: 'No matching starred items',
        desc: 'No starred items match the current search and tag filters.',
        canReset: true,
      };
    }
    return {
      title: 'No starred characters yet',
      desc: 'Star any card, use its ⋮ menu, or drag it here. Drop one card onto another to create a folder.',
      canReset: false,
    };
  }, [isSplitMode, entityFilter, entries, isFilteredSubset]);

  return (
    <div
      ref={sectionRef}
      className={[
        'bb-pinned-section',
        (isPinnedSlotDragActive && mainHover) || isExternalDropHighlight ? 'is-drop-active' : '',
        isUnpinWarning ? 'is-unpin-warning' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {showHeader && (
        <div className="bb-char-section-header" ref={resolvedHeaderRef}>
          <span className="bb-char-section-title">
            <Icon name="star" size={13} className="bb-char-section-title__icon" />
            <span>Starred</span>
            <span className="bb-char-section-count">
              (
              {displayedEntries.length !== entries.length
                ? `${displayedEntries.length} / ${entries.length}`
                : `${entries.length}`}
              )
            </span>
          </span>
          {headerActions && (
            <div className="bb-char-section-header__actions">{headerActions}</div>
          )}
        </div>
      )}

      <div className="bb-pinned-grid-wrap">
        <div
          className={[
            'bb-pinned-grid',
            'bb-scrollbar--hidden',
            isPinnedSlotDragActive ? 'is-drag-active' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={gridStyle}
          ref={resolvedGridRef}
        >
        {mainDropSlotBox && (
          <div
            className="bb-pinned-drop-slot-indicator"
            style={{
              left: `${mainDropSlotBox.left}px`,
              top: `${mainDropSlotBox.top}px`,
              width: `${mainDropSlotBox.width}px`,
              height: `${mainDropSlotBox.height}px`,
            }}
          />
        )}

        {displayedEntries.map((entry, index) => {
          const isSourceTile =
            isPinnedSlotDragActive &&
            dragState.sourceOrigin === 'pinned' &&
            dragState.sourceIndex === index;

          const isMergeTarget =
            mainHover?.mode === 'merge' && mainHover.targetIndex === index && !isSourceTile;

          const displacementStyle = isPinnedSlotDragActive
            ? computeSlotDisplacement(
                index,
                mainHover,
                dragState?.pinnedMetrics,
              )
            : undefined;

          if (entry.type === 'folder' || entry.type === 'tag-folder') {
            const members = entry.items || [];
            const previewMembers =
              isMergeTarget && dragState?.draggedCard
                ? [...members.slice(0, 3), dragState.draggedCard]
                : members.slice(0, 4);
            const incomingSlot =
              isMergeTarget && dragState?.draggedCard ? Math.min(3, members.length) : -1;
            const folderKebabItems = kebabItemsForFolder ? kebabItemsForFolder(entry) : [];

            return (
              <div
                key={entry.id}
                data-bb-pinned-slot={index}
                data-bb-slot-type={entry.type}
                data-bb-folder-id={entry.id}
                style={displacementStyle}
                className={[
                  'bb-pinned-slot',
                  isSourceTile ? 'is-dragging-source' : '',
                  isMergeTarget ? 'is-merge-target' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <FolderTile
                  name={entry.name}
                  icon={entry.type === 'tag-folder' ? 'tags' : 'folder'}
                  items={previewMembers}
                  count={members.length}
                  open={openFolderId === entry.id}
                  hidden={Boolean(entry.isHidden)}
                  incomingIndex={incomingSlot}
                  kebabItems={folderKebabItems}
                  hideKebab={multiSelectActive}
                  triggerKey={`pinned:${entry.id}`}
                  onClick={() => onOpenFolder?.(entry.id)}
                  onPointerDown={(e) => {
                    if (e.target.closest('.bb-folder-tile__actions, .bb-kebab-menu')) return;
                    if (isFilteredSubset) {
                      onOpenFolder?.(entry.id);
                      return;
                    }
                    onStartPointerDrag?.(e, {
                      sourceOrigin: 'pinned',
                      sourceType: entry.type,
                      sourceIndex: index,
                      folderEntry: entry,
                      onClick: () => onOpenFolder?.(entry.id),
                    });
                  }}
                />
              </div>
            );
          }

          const card = entry.card;
          if (!card) return null;

          return (
            <div
              key={card.id}
              data-bb-pinned-slot={index}
              data-bb-slot-type="item"
              style={displacementStyle}
              className={[
                'bb-pinned-slot',
                isSourceTile ? 'is-dragging-source' : '',
                isMergeTarget ? 'is-merge-target' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onPointerDown={(e) => {
                if (
                  e.target.closest(
                    '.bb-char-tile__actions, .bb-char-tile__pin--btn, .bb-kebab-menu',
                  )
                ) {
                  return;
                }
                if (multiSelectActive || e.ctrlKey || e.metaKey || e.shiftKey) return;
                if (isFilteredSubset) {
                  onSelect?.(card.id);
                  return;
                }
                onStartPointerDrag?.(e, {
                  sourceOrigin: 'pinned',
                  sourceType: 'item',
                  sourceIndex: index,
                  card,
                  onClick: () => onSelect?.(card.id),
                  onDoubleClick: () => {
                    onSelect?.(card.id);
                    onOpen?.(card.id);
                  },
                });
              }}
            >
              <CharacterCardTile
                item={card}
                showPinBadge={false}
                selected={card.id === selectedId}
                multiSelectActive={multiSelectActive}
                multiSelected={multiSelectedSet.has(card.id)}
                onToggleMultiSelect={onToggleMultiSelect}
                onSelect={onSelect}
                onOpen={onOpen}
                onTogglePin={onTogglePin}
                kebabItemsFor={kebabItemsFor}
              />

              {/* Live 2x2 folder morph preview when dragging another card onto the center of this card */}
              {isMergeTarget && dragState?.draggedCard && (
                <div className="bb-temp-folder-preview">
                  <FolderTile
                    interactive={false}
                    name="New Folder"
                    icon="folder"
                    items={[card, dragState.draggedCard]}
                    count={2}
                    incomingIndex={1}
                  />
                </div>
              )}
            </div>
          );
        })}

        {displayedEntries.length === 0 && (
          <EmptyState
            compact={showHeader}
            icon="star"
            title={emptyMeta.title}
            description={emptyMeta.desc}
            actions={
              emptyMeta.canReset && onResetFilters ? (
                <Button variant="b2" size="sm" icon="close" onClick={onResetFilters}>
                  Reset filters
                </Button>
              ) : null
            }
          />
        )}
        </div>
        <ScrollIndicator scrollRef={resolvedGridRef} className="bb-scroll-indicator--panel" />
      </div>

      {/* Expanded Folder Popover Overlay — portaled so Pinned height never clips it */}
      <FolderPopover
        activeFolder={activeFolder}
        triggerKey={activeFolder ? `pinned:${activeFolder.id}` : ''}
        anchorSectionRef={sectionRef}
        anchorHeaderRef={showHeader ? resolvedHeaderRef : anchorHeaderRef}
        popoverRef={popoverRef}
        popoverGridRef={popoverGridRef}
        gridStyle={gridStyle}
        selectedId={selectedId}
        multiSelectActive={multiSelectActive}
        multiSelectedIds={multiSelectedIds}
        onToggleMultiSelect={onToggleMultiSelect}
        onSelect={onSelect}
        onOpen={onOpen}
        onClose={() => onOpenFolder?.(null)}
        onRenameFolder={onRenameFolder}
        onRemoveCardFromFolder={onRemoveCardFromFolder}
        onStartPointerDrag={onStartPointerDrag}
        kebabItemsFor={kebabItemsFor}
        dragState={dragState}
      />
    </div>
  );
}


