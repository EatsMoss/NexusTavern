import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Badge } from '@ui/atoms/Badge/Badge.jsx';
import { Button } from '@ui/atoms/Button/Button.jsx';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { SearchInput } from '@ui/atoms/Input/Input.jsx';
import { OverlayScrollArea } from '@ui/atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { CharacterCardTile } from '@ui/molecules/CharacterCardTile/CharacterCardTile.jsx';
import { FolderTile } from '@ui/molecules/FolderTile/FolderTile.jsx';
import { ToggleGroup } from '@ui/molecules/ToggleGroup/ToggleGroup.jsx';
import { EmptyState } from '@ui/molecules/EmptyState/EmptyState.jsx';
import './PinnedLayout.css';

export function PinnedLayout({
  items = [],
  folders = [],
  selectedId,
  onSelect,
  onOpenSelected,
  onTogglePin,
  onMoveToFolder,
  className = '',
}) {
  const [cols, setCols] = useState(4);
  const [aspect, setAspect] = useState('2 / 3');
  const [query, setQuery] = useState('');
  const [openFolderId, setOpenFolderId] = useState(null);
  const [pinnedHeight, setPinnedHeight] = useState(195);
  const [dragItemId, setDragItemId] = useState(null);
  const [dropZoneActive, setDropZoneActive] = useState(false);
  const startYRef = useRef(0);
  const startHRef = useRef(195);
  const folderPopoverRef = useRef(null);

  useEffect(() => {
    if (!openFolderId || typeof document === 'undefined') return undefined;
    const onDocPointerDown = (e) => {
      if (folderPopoverRef.current && folderPopoverRef.current.contains(e.target)) return;
      if (e.target?.closest?.('[data-bb-folder-trigger-key]')) return;
      if (e.target?.closest?.('.bb-kebab-menu__popover')) return;
      setOpenFolderId(null);
    };
    document.addEventListener('pointerdown', onDocPointerDown, true);
    return () => document.removeEventListener('pointerdown', onDocPointerDown, true);
  }, [openFolderId]);

  const filteredItems = items.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      (item.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  });

  const pinnedItems = filteredItems.filter((item) => item.pinned && !item.folderId);
  const activeFolder = folders.find((f) => f.id === openFolderId) || null;
  const folderMembers = activeFolder
    ? items.filter((item) => item.folderId === activeFolder.id)
    : [];

  const handleSplitterMouseDown = (e) => {
    e.preventDefault();
    startYRef.current = e.clientY;
    startHRef.current = pinnedHeight;

    const onMove = (ev) => {
      const delta = ev.clientY - startYRef.current;
      setPinnedHeight(Math.max(96, Math.min(320, startHRef.current + delta)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const buildKebabItems = useCallback(
    (item) => [
      {
        id: 'open',
        label: 'Selected Character',
        icon: 'bookOpen',
        hidden: !onOpenSelected,
        onClick: () => {
          onSelect?.(item.id);
          onOpenSelected?.(item.id);
        },
      },
      {
        id: 'pin',
        label: item.pinned ? 'Unpin Card' : 'Pin to Top',
        icon: 'pin',
        onClick: () => onTogglePin?.(item.id),
      },
      ...folders.map((f) => ({
        id: `folder-${f.id}`,
        label: item.folderId === f.id ? `Remove from ${f.name}` : `Move to ${f.name}`,
        icon: 'folder',
        onClick: () => onMoveToFolder?.(item.id, item.folderId === f.id ? null : f.id),
      })),
    ],
    [folders, onMoveToFolder, onOpenSelected, onSelect, onTogglePin],
  );

  const renderTile = (item, showPinBadge = true) => (
    <CharacterCardTile
      key={item.id}
      item={item}
      selected={item.id === selectedId}
      showPinBadge={showPinBadge}
      draggable
      isDragging={dragItemId === item.id}
      onDragStart={() => setDragItemId(item.id)}
      onDragEnd={() => {
        setDragItemId(null);
        setDropZoneActive(false);
      }}
      onSelect={onSelect}
      onOpen={onOpenSelected}
      onTogglePin={onTogglePin}
      kebabItemsFor={buildKebabItems}
    />
  );

  return (
    <div
      className={`bb-pinned-layout ${className}`.trim()}
      style={{ '--bb-char-cols': cols, '--bb-char-aspect': aspect }}
    >
      <div className="bb-char-section-header">
        <span className="bb-char-section-title">
          <Icon name="pin" size={14} className="bb-pinned-layout__title-icon" />
          <span>Pinned</span>
          <Badge variant="neutral" size="sm" mono>
            {pinnedItems.length + folders.length}
          </Badge>
        </span>
        <div className="bb-card-size-toolbar">
          <ToggleGroup
            size="sm"
            value={String(cols)}
            onChange={(val) => setCols(Number(val))}
            title="Grid columns"
            options={[
              { value: '4', label: '4' },
              { value: '5', label: '5' },
              { value: '6', label: '6' },
            ]}
          />
          <ToggleGroup
            size="sm"
            value={aspect}
            onChange={setAspect}
            title="Portrait aspect ratio"
            options={[
              { value: '1 / 1', label: '1:1' },
              { value: '2 / 3', label: '2:3' },
            ]}
          />
        </div>
      </div>

      <OverlayScrollArea
        style={{ height: pinnedHeight }}
        viewportClassName={`bb-pinned-section ${dropZoneActive ? 'is-drop-target' : ''}`}
        variant="compact"
        onDragOver={(e) => {
          e.preventDefault();
          setDropZoneActive(true);
        }}
        onDragLeave={() => setDropZoneActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDropZoneActive(false);
          if (dragItemId) onTogglePin?.(dragItemId, true);
        }}
      >
        <div className="bb-pinned-grid">
          {folders.map((folder) => {
            const members = items.filter((i) => i.folderId === folder.id);
            const isOpen = openFolderId === folder.id;
            return (
              <div
                key={folder.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.stopPropagation();
                  if (dragItemId) onMoveToFolder?.(dragItemId, folder.id);
                }}
              >
                <FolderTile
                  name={folder.name}
                  icon="folder"
                  items={members.slice(0, 4)}
                  count={members.length}
                  open={isOpen}
                  triggerKey={`demo:${folder.id}`}
                  onClick={() => setOpenFolderId(isOpen ? null : folder.id)}
                />
              </div>
            );
          })}

          {pinnedItems.map((item) => renderTile(item, false))}

          {pinnedItems.length === 0 && folders.length === 0 && (
            <EmptyState
              compact
              icon="pin"
              title="No pinned items"
              description="Drag any card here to pin it for instant access."
            />
          )}
        </div>
      </OverlayScrollArea>

      {activeFolder && (
        <div ref={folderPopoverRef} className="bb-opened-folder-box">
          <div className="bb-char-section-header">
            <span className="bb-char-section-title">
              <Icon name="folder" size={14} className="bb-pinned-layout__title-icon" />
              <span>{activeFolder.name}</span>
              <Badge variant="neutral" size="sm" mono>
                {folderMembers.length}
              </Badge>
            </span>
            <Button
              variant="b2"
              size="sm"
              icon="close"
              title="Close folder"
              aria-label="Close folder"
              onClick={() => setOpenFolderId(null)}
            />
          </div>
          <div className="bb-pinned-grid">
            {folderMembers.map((member) => renderTile(member, false))}
          </div>
        </div>
      )}

      <Tooltip content="Drag to resize Pinned section">
        <div
          className="bb-char-splitter"
          onMouseDown={handleSplitterMouseDown}
        >
          <div className="bb-char-splitter-grip" />
        </div>
      </Tooltip>

      <div className="bb-char-section-header">
        <span className="bb-char-section-title">
          <Icon name="users" size={14} className="bb-pinned-layout__title-icon" />
          <span>All Cards</span>
          <Badge variant="neutral" size="sm" mono>
            {filteredItems.length}
          </Badge>
        </span>
      </div>
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder="Filter cards by name or tag (e.g. fantasy, sci-fi)..."
      />
      <div className="bb-pinned-grid bb-pinned-layout__all-grid">
        {filteredItems.map((item) => renderTile(item, true))}
      </div>
    </div>
  );
}


