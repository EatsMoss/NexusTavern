import React, { useState, useMemo, useCallback, useRef, useLayoutEffect, useEffect } from 'react';
import {
  Badge,
  BookmarkRibbons,
  Button,
  CharacterBindingBar,
  Divider,
  Dropdown,
  EmptyState,
  Icon,
  IconToggleButton,
  KebabMenu,
  LorebookCoverPlaceholder,
  Modal,
  MultiSelectBar,
  OverlayScrollArea,
  PanelScreenHeader,
  ProgressIndicator,
  SafeImage,
  SearchInput,
  SectionHeading,
  Switch,
  Tooltip,
  TokenCountChip,
} from '@ui/index.js';
import { buildWorldEntryHierarchy, filterWorldEntryHierarchy } from '@core/worlds/worldBookOrganization.js';
import {
  WORLD_ENTRY_SORT_OPTIONS,
  getDefaultSortDirection,
  sortWorldEntries,
} from '@core/worlds/worldEntrySort.js';
import { JournalEntryTree } from './JournalEntryTree.jsx';
import { estimateLoreTokens } from '@core/worlds/worldInfoModel.js';
import { JournalBookEmbeddingStatus } from './JournalBookEmbeddingStatus.jsx';

const ENTRY_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'constant', label: 'Permanent' },
  { id: 'keyword', label: 'Keywords' },
  { id: 'depth', label: '@Depth' },
  { id: 'disabled', label: 'Disabled' },
];

const EMPTY_ARRAY = Object.freeze([]);

export function JournalBookView({
  bookDoc,
  onNotifyToast,
  revealGroup = null,
  worlds = [],
  linkedCharacters = [],
  availableCharacters = [],
  activeCharacter = null,
  bindingBusy = false,
  loading = false,
  saving = false,
  isDirty = false,
  isGlobal = false,
  editingEntryUid = null,
  onBack,
  onSaveBook,
  onRevertBook,
  onBindCharacter,
  onUnbindCharacter,
  onSelectCharacter,
  onToggleGlobal,
  onStartNewEntry,
  onSelectEntry,
  onToggleEntryEnabled,
  onUpdateEntryOrder,
  onMoveTreeNode,
  onDuplicateEntry,
  onDeleteEntries,
  onBulkSetEntriesEnabled,
  onBulkSetEntriesStrategy,
  onTransferEntries,
  onExportBook,
  onOpenRenameBook,
  onDuplicateBook,
  onOpenDeleteBook,
  onTriggerSetCover,
  onRemoveCover,
  onOpenMoveBookFolder,
  onOpenCreateSection,
  onOpenRenameSection,
  onDeleteSection,
  onOpenCreateFolder,
  onOpenRenameFolder,
  onDeleteFolder,
  onToggleGroupEnabled,
  onToggleGroupCollapsed,
}) {
  const [query, setQuery] = useState('');
  const [filterId, setFilterId] = useState('all');
  const [sortId, setSortId] = useState('manual');
  const [sortDir, setSortDir] = useState('asc');
  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedUids, setSelectedUids] = useState([]);
  const [transferModal, setTransferModal] = useState(null);
  const [isStickyBarDetached, setIsStickyBarDetached] = useState(false);
  const entriesScrollRef = useRef(null);
  const stickySentinelRef = useRef(null);

  useEffect(() => {
    const sentinel = stickySentinelRef.current;
    const scrollRoot = entriesScrollRef.current;
    if (!sentinel || !scrollRoot || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsStickyBarDetached(!entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0) + 12);
      },
      { root: scrollRoot, threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [bookDoc?.name]);
  useLayoutEffect(() => {
    if (!revealGroup) return;
    setQuery('');
    setFilterId('all');
    setSortId('manual');
    setSortDir('asc');
  }, [revealGroup]);

  const entries = Array.isArray(bookDoc?.entries) ? bookDoc.entries : EMPTY_ARRAY;
  const enabledTokens = useMemo(() => entries.reduce((sum, entry) =>
    sum + (entry.disable ? 0 : estimateLoreTokens(entry.content)), 0), [entries]);
  const otherWorlds = useMemo(
    () => worlds.filter((w) => w.name !== bookDoc?.name),
    [worlds, bookDoc?.name],
  );

  const hierarchy = useMemo(
    () => buildWorldEntryHierarchy(entries, bookDoc?.organization || {}),
    [entries, bookDoc?.organization],
  );

  const qLower = query.trim().toLowerCase();
  const isFiltered = Boolean(qLower || filterId !== 'all');

  const filteredEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (filterId === 'active' && entry.disable) return false;
      if (filterId === 'disabled' && !entry.disable) return false;
      if (filterId === 'constant' && !entry.constant) return false;
      if (filterId === 'keyword' && entry.constant) return false;
      if (filterId === 'depth' && Number(entry.position) !== 4) return false;

      if (qLower) {
        const hay = `${entry.comment || ''} ${(entry.key || []).join(' ')} ${(
          entry.keysecondary || []
        ).join(' ')} ${entry.content || ''}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
  }, [entries, filterId, qLower]);

  const isSorted = sortId !== 'manual';

  const visibleHierarchy = useMemo(() => {
    if (isSorted) {
      return {
        sections: [],
        rootFolders: [],
        rootEntries: sortWorldEntries(filteredEntries, sortId, sortDir),
      };
    }
    return isFiltered
      ? filterWorldEntryHierarchy(hierarchy, new Set(filteredEntries.map((entry) => Number(entry.uid))))
      : hierarchy;
  }, [hierarchy, filteredEntries, isFiltered, isSorted, sortId, sortDir]);

  const handleChangeSortId = useCallback((nextSortId) => {
    setSortId(nextSortId);
    setSortDir(getDefaultSortDirection(nextSortId));
  }, []);

  const handleToggleSortDir = useCallback(() => {
    setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
  }, []);

  const handleToggleSelectUid = useCallback((uid, nextChecked) => {
    setSelectedUids((prev) => {
      const num = Number(uid);
      if (nextChecked) return prev.includes(num) ? prev : [...prev, num];
      return prev.filter((x) => x !== num);
    });
  }, []);

  const coverImage = bookDoc?.organization?.coverImage || '';
  return (
    <div className="bb-journal-book">
      {saving && (
        <ProgressIndicator
          variant="linear"
          size="sm"
          overlay="top"
          ariaLabel="Saving lorebook"
        />
      )}
      <OverlayScrollArea
        className="bb-journal-book__entries-scroll-wrap"
        viewportClassName="bb-journal-book__entries-scroll"
        watchValue={`${query}:${filterId}:${sortId}:${sortDir}:${entries.length}`}
        ref={entriesScrollRef}
      >
      <div ref={stickySentinelRef} className="bb-journal-book__sticky-sentinel" aria-hidden="true" />
      <div className={`bb-journal-book__sticky-bar ${isStickyBarDetached ? 'is-stuck' : ''}`.trim()}>
      <PanelScreenHeader
        title={bookDoc?.name || 'Lorebook'}
        subtitle={isDirty ? 'Unsaved edits' : ''}
        backLabel="Back to Journal"
        onBack={onBack}
        leadingVisual={
          <Tooltip content={coverImage ? 'Click to change cover image' : 'Click to set cover image'}>
            <button
              type="button"
              className="bb-journal-book__cover-btn"
              aria-label="Set lorebook cover image"
              onClick={onTriggerSetCover}
            >
              <SafeImage
                src={coverImage}
                alt={bookDoc?.name || 'Cover'}
                className="bb-journal-book__cover-img"
                fallback={<LorebookCoverPlaceholder compact />}
              />
            </button>
          </Tooltip>
        }
        actions={
          <div className="bb-journal-book__head-actions">
            <Switch
              bare
              size="sm"
              inlineLabel={<Icon name="globe" size={16} />}
              title="Enable this lorebook globally across all chats"
              checked={isGlobal}
              onChange={(val) => onToggleGlobal?.(bookDoc?.name, val)}
            />
            {isDirty && (
              <Tooltip content="Revert unsaved edits">
                <Button
                  variant="b2"
                  size="sm"
                  icon="undo"
                  disabled={saving || loading}
                  aria-label="Revert unsaved edits"
                  onClick={onRevertBook}
                />
              </Tooltip>
            )}
            <Tooltip
              content={
                saving
                  ? 'Saving lorebook...'
                  : 'Save changes to lorebook file'
              }
            >
              <Button
                variant="b1"
                emphasis="filled"
                size="sm"
                icon="save"
                disabled={saving || loading}
                aria-label={
                  saving
                    ? 'Saving lorebook'
                    : 'Save changes to lorebook file'
                }
                onClick={onSaveBook}
              />
            </Tooltip>
            <KebabMenu
              size="sm"
              title={bookDoc?.name || 'Lorebook actions'}
              items={[
                {
                  id: 'cover',
                  label: coverImage ? 'Change Cover Image...' : 'Set Cover Image...',
                  icon: 'image',
                  onSelect: onTriggerSetCover,
                },
                ...(coverImage
                  ? [
                      {
                        id: 'remove-cover',
                        label: 'Remove Cover Image',
                        icon: 'close',
                        onSelect: onRemoveCover,
                      },
                    ]
                  : []),
                {
                  id: 'move-folder',
                  label: 'Move to folder...',
                  icon: 'folder',
                  onSelect: onOpenMoveBookFolder,
                },
                { type: 'divider', id: 'd0' },
                { id: 'rename', label: 'Rename Book', icon: 'edit', onSelect: onOpenRenameBook },
                { id: 'dup', label: 'Duplicate Book', icon: 'copy', onSelect: onDuplicateBook },
                { id: 'export', label: 'Export .json', icon: 'download', onSelect: onExportBook },
                ...(isDirty
                  ? [
                      {
                        id: 'revert',
                        label: 'Revert Unsaved Edits',
                        icon: 'undo',
                        onSelect: onRevertBook,
                      },
                    ]
                  : []),
                { type: 'divider', id: 'd1' },
                {
                  id: 'delete',
                  label: 'Delete Book',
                  icon: 'trash',
                  danger: true,
                  onSelect: onOpenDeleteBook,
                },
              ]}
            />
          </div>
        }
      />
      </div>
      <Divider fullBleed />
      <div className="bb-journal-book__bindings">
        <CharacterBindingBar
          inline
          entityLabel="lorebook"
          entityName={bookDoc?.name || 'Lorebook'}
          description=""
          showAvatarStack
          linkedCharacters={linkedCharacters}
          availableCharacters={availableCharacters}
          activeCharacter={activeCharacter}
          disabled={bindingBusy}
          onBindCharacter={onBindCharacter}
          onUnbindCharacter={onUnbindCharacter}
          onSelectCharacter={onSelectCharacter}
        />
        <Divider fullBleed />
        <JournalBookEmbeddingStatus key={bookDoc?.name} bookDoc={bookDoc} loading={loading} onNotifyToast={onNotifyToast} />
      </div>
      <Divider fullBleed />

      <div className="bb-journal-book__toolbar">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search titles, keys, or lore text..."
          className="bb-journal-book__search"
        />
        <BookmarkRibbons
          tabs={ENTRY_FILTERS}
          variant="secondary"
          ariaLabel="Lorebook entry filters"
          activeId={filterId}
          onChange={setFilterId}
        />
        <Divider fullBleed />
        <div className="bb-journal-book__entries-header">
          <SectionHeading as="h2" title="Lorebook Entries" icon="bookOpen">
            <Badge counter size="sm" mono>
              {isFiltered ? `${filteredEntries.length} / ${entries.length}` : entries.length}
            </Badge>
            <TokenCountChip tokens={enabledTokens} variant="tonal" label="Total enabled lorebook tokens (estimated)" />
          </SectionHeading>
          <div className="bb-journal-book__entries-actions">
            <div className="bb-journal-book__sort-controls">
              <Dropdown
                size="sm"
                searchable={false}
                allowStars={false}
                ariaLabel="Sort lorebook entries"
                className="bb-journal-book__sort-dropdown"
                value={sortId}
                onChange={handleChangeSortId}
                options={WORLD_ENTRY_SORT_OPTIONS.map((opt) => ({
                  value: opt.id,
                  label: opt.label,
                  description: opt.description,
                }))}
              />
              {isSorted && (
                <Tooltip content={sortDir === 'asc' ? 'Ascending — click to reverse' : 'Descending — click to reverse'}>
                  <Button
                    variant="b2"
                    size="sm"
                    icon={sortDir === 'asc' ? 'arrowUp' : 'arrowDown'}
                    aria-label={sortDir === 'asc' ? 'Sort ascending' : 'Sort descending'}
                    onClick={handleToggleSortDir}
                  />
                </Tooltip>
              )}
            </div>
            <IconToggleButton
              variant="ghost"
              icon="selectAll"
              size="sm"
              active={multiSelect}
              label={multiSelect ? 'Exit multi-select' : 'Select multiple'}
              tooltip={multiSelect ? 'Exit multi-select mode' : 'Select multiple entries'}
              onToggle={(next) => {
                setMultiSelect(next);
                setSelectedUids([]);
              }}
            />
          </div>
        </div>
      </div>

      <div className="bb-journal-book__entries-list">
      {loading ? (
        <ProgressIndicator variant="linear" size="sm" ariaLabel="Loading entries" />
      ) : filteredEntries.length === 0 && (isFiltered ||
        (hierarchy.sections.length === 0 && hierarchy.rootFolders.length === 0)) ? (
        <EmptyState
          icon="bookAtlas"
          title={entries.length === 0 ? 'Empty Lorebook' : 'No Matching Entries'}
          description={entries.length === 0
            ? 'Create your first entry to inject world facts, locations, or character memories.'
            : 'Try clearing the search query or switching the filter tab above.'}
          action={entries.length === 0 ? (
            <Button variant="b1" emphasis="filled" size="sm" pill icon="plus"
              onClick={() => onStartNewEntry?.()}>
              Create First Entry
            </Button>
          ) : null}
        />
      ) : (
        <JournalEntryTree
          hierarchy={visibleHierarchy}
          revealRequest={revealGroup}
          scrollRef={entriesScrollRef}
          resetKey={`${bookDoc?.name}:${query}:${filterId}:${sortId}:${sortDir}`}
          treeOrder={bookDoc?.organization?.treeOrder}
          onMoveTreeNode={onMoveTreeNode}
          loading={loading}
          editingEntryUid={editingEntryUid}
          multiSelect={multiSelect}
          selectedUids={selectedUids}
          otherWorlds={otherWorlds}
          isFiltered={isFiltered}
          isSorted={isSorted}
          onSelectEntry={onSelectEntry}
          onToggleEntryEnabled={onToggleEntryEnabled}
          onUpdateEntryOrder={onUpdateEntryOrder}
          onToggleSelectUid={handleToggleSelectUid}
          onDuplicateEntry={onDuplicateEntry}
          onDeleteEntries={onDeleteEntries}
          onOpenRenameSection={onOpenRenameSection}
          onOpenCreateFolder={onOpenCreateFolder}
          onDeleteSection={onDeleteSection}
          onOpenRenameFolder={onOpenRenameFolder}
          onDeleteFolder={onDeleteFolder}
          onToggleGroupCollapsed={onToggleGroupCollapsed}
          onToggleGroupEnabled={onToggleGroupEnabled}
          onSetTransferModal={setTransferModal}
        />
      )}
      </div>

      {!multiSelect && (
        <div className="bb-journal-book__footer" role="toolbar" aria-label="Create lorebook items">
          <div className="bb-journal-book__footer-dock">
            <Tooltip content="New section">
              <Button
                variant="b1"
                size="md"
                icon="bookmark"
                aria-label="New section"
                onClick={() => onOpenCreateSection?.()}
              />
            </Tooltip>
            <Tooltip content="New entry folder">
              <Button
                variant="b1"
                size="md"
                icon="folderPlus"
                aria-label="New entry folder"
                onClick={() => onOpenCreateFolder?.()}
              />
            </Tooltip>
            <Tooltip content="New entry">
              <Button
                variant="b1"
                emphasis="filled"
                size="md"
                icon="plusSquare"
                aria-label="New entry"
                className="bb-journal-book__new-btn"
                onClick={() => onStartNewEntry?.()}
              />
            </Tooltip>
          </div>
        </div>
      )}
      </OverlayScrollArea>

      {multiSelect && (
        <MultiSelectBar
          open={multiSelect}
          count={selectedUids.length}
          totalSelectable={filteredEntries.length}
          allSelected={
            filteredEntries.length > 0 && selectedUids.length >= filteredEntries.length
          }
          onSelectAll={() =>
            setSelectedUids(
              selectedUids.length >= filteredEntries.length
                ? []
                : filteredEntries.map((e) => Number(e.uid)),
            )
          }
          onClear={() => setSelectedUids([])}
          onClose={() => {
            setMultiSelect(false);
            setSelectedUids([]);
          }}
          actions={[
            ...['auto', 'keywords_only', 'constant'].map((strategy) => ({
              id: strategy,
              label: strategy === 'auto' ? 'Auto' : strategy === 'constant' ? 'Always' : 'Keys',
              title: strategy === 'auto' ? 'Set Auto (Keys + Smart)' : strategy === 'constant' ? 'Set Always Active' : 'Set Keywords Only',
              icon: strategy === 'constant' ? 'pin' : 'key',
              disabled: loading || !onBulkSetEntriesStrategy,
              onClick: () => onBulkSetEntriesStrategy?.(selectedUids, strategy),
            })),
            {
              id: 'enable',
              label: 'Enable',
              icon: 'check',
              disabled: selectedUids.length === 0,
              onClick: () => onBulkSetEntriesEnabled?.(selectedUids, true),
            },
            {
              id: 'disable',
              label: 'Disable',
              icon: 'eyeOff',
              disabled: selectedUids.length === 0,
              onClick: () => onBulkSetEntriesEnabled?.(selectedUids, false),
            },
            ...(otherWorlds.length > 0
              ? [
                  {
                    id: 'transfer',
                    label: 'Transfer',
                    title: 'Move or copy to another lorebook',
                    icon: 'folder',
                    disabled: selectedUids.length === 0,
                    onClick: () =>
                      setTransferModal({
                        uids: selectedUids,
                        mode: 'copy',
                        targetWorld: otherWorlds[0].name,
                      }),
                  },
                ]
              : []),
            {
              id: 'delete',
              label: 'Delete',
              icon: 'trash',
              danger: true,
              disabled: selectedUids.length === 0,
              onClick: () => {
                onDeleteEntries?.(selectedUids);
                setSelectedUids([]);
              },
            },
          ]}
        />
      )}

      <Modal
        open={Boolean(transferModal)}
        onClose={() => setTransferModal(null)}
        title="Transfer Lore Entries"
        size="sm"
        footer={
          <div className="bb-journal-modal-footer">
            <Button variant="b2" size="sm" onClick={() => setTransferModal(null)}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              size="sm"
              icon="check"
              onClick={async () => {
                if (!transferModal?.targetWorld) return;
                await onTransferEntries?.({
                  targetWorld: transferModal.targetWorld,
                  entryUids: transferModal.uids,
                  mode: transferModal.mode,
                });
                setTransferModal(null);
                setSelectedUids([]);
              }}
            >
              {transferModal?.mode === 'move' ? 'Move Entries' : 'Copy Entries'}
            </Button>
          </div>
        }
      >
        {transferModal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Dropdown
              label="Action"
              searchable={false}
              allowStars={false}
              value={transferModal.mode}
              onChange={(val) => setTransferModal((prev) => ({ ...prev, mode: val }))}
              options={[
                { value: 'copy', label: 'Copy to another lorebook' },
                { value: 'move', label: 'Move to another lorebook' },
              ]}
            />
            <Dropdown
              label="Destination Lorebook"
              allowStars={false}
              value={transferModal.targetWorld}
              onChange={(val) => setTransferModal((prev) => ({ ...prev, targetWorld: val }))}
              options={otherWorlds.map((w) => ({
                value: w.name,
                label: w.name,
                meta: `${w.entriesCount ?? 0}`,
              }))}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}


