import React, { useState, useMemo } from 'react';
import {
  AvatarStack,
  Button,
  Dropdown,
  EmptyState,
  FilterChipStrip,
  IconToggleButton,
  KebabMenu,
  LorebookCoverPlaceholder,
  Modal,
  MultiSelectBar,
  PanelScreenHeader,
  ProgressIndicator,
  SafeImage,
  SearchInput,
  Switch,
  Tooltip,
} from '@ui/index.js';
import { LiveScanTesterCard } from './LiveScanTesterCard.jsx';
import { buildWorldEntryHierarchy } from '@core/worlds/worldBookOrganization.js';
import { JournalEntryTree } from './JournalEntryTree.jsx';

const ENTRY_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'constant', label: 'Always Active' },
  { id: 'keyword', label: 'Keywords' },
  { id: 'depth', label: '@Depth' },
  { id: 'disabled', label: 'Disabled' },
];

const EMPTY_ARRAY = Object.freeze([]);

export function JournalBookView({
  bookDoc,
  worlds = [],
  linkedCharacters = [],
  activeCharacter = null,
  bindingBusy = false,
  loading = false,
  isGlobal = false,
  hasActiveChat = false,
  editingEntryUid = null,
  liveScanResult = null,
  scanningPreview = false,
  onBack,
  onToggleBindActiveCharacter,
  onToggleGlobal,
  onStartNewEntry,
  onSelectEntry,
  onToggleEntryEnabled,
  onReorderEntries,
  onDuplicateEntry,
  onDeleteEntries,
  onBulkSetEntriesEnabled,
  onTransferEntries,
  onExportBook,
  onOpenRenameBook,
  onDuplicateBook,
  onOpenDeleteBook,
  onTriggerSetCover,
  onRemoveCover,
  onOpenMoveBookFolder,
  onRunLiveScan,
  onClearLiveScan,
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
  const [testerOpen, setTesterOpen] = useState(false);
  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedUids, setSelectedUids] = useState([]);
  const [draggingEntryUid, setDraggingEntryUid] = useState(null);
  const [transferModal, setTransferModal] = useState(null);

  const handleEntryDragStart = (uid) => {
    setDraggingEntryUid(Number(uid));
  };

  const handleEntryDragEnd = () => {
    setDraggingEntryUid(null);
  };

  const handleEntryDragOver = (e) => {
    e.preventDefault();
  };

  const handleEntryDrop = (targetUid) => {
    if (draggingEntryUid === null || draggingEntryUid === Number(targetUid)) return;
    const fromIdx = entries.findIndex((entry) => Number(entry.uid) === draggingEntryUid);
    const toIdx = entries.findIndex((entry) => Number(entry.uid) === Number(targetUid));
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
    onReorderEntries?.(fromIdx, toIdx, entries);
    setDraggingEntryUid(null);
  };

  const entries = Array.isArray(bookDoc?.entries) ? bookDoc.entries : EMPTY_ARRAY;
  const otherWorlds = useMemo(
    () => worlds.filter((w) => w.name !== bookDoc?.name),
    [worlds, bookDoc?.name],
  );

  const hierarchy = useMemo(
    () => buildWorldEntryHierarchy(entries, bookDoc?.organization || {}),
    [entries, bookDoc?.organization],
  );

  const matchByUid = useMemo(() => {
    const map = new Map();
    if (!liveScanResult?.activated || !bookDoc?.name) return map;
    const bLower = bookDoc.name.toLowerCase();
    for (const hit of liveScanResult.activated) {
      if (String(hit.bookName || '').toLowerCase() === bLower) {
        map.set(Number(hit.entry?.uid ?? hit.uid), {
          matchedKey: hit.matchedKey || '',
          recursionStep: hit.recursionStep || 0,
        });
      }
    }
    return map;
  }, [liveScanResult, bookDoc?.name]);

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

  const handleToggleSelectUid = (uid, nextChecked) => {
    setSelectedUids((prev) => {
      const num = Number(uid);
      if (nextChecked) return prev.includes(num) ? prev : [...prev, num];
      return prev.filter((x) => x !== num);
    });
  };

  const coverImage = bookDoc?.organization?.coverImage || '';
  const libraryFolder = bookDoc?.organization?.libraryFolder || '';
  const headerSubtitle = [
    libraryFolder ? `Folder: ${libraryFolder}` : '',
    `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`,
  ]
    .filter(Boolean)
    .join(' · ');

  const activeAvatar = activeCharacter?.avatar || activeCharacter?.id || '';
  const hasRealActive = Boolean(activeAvatar);
  const isLinkedToActive = Boolean(
    hasRealActive &&
      linkedCharacters.some((ch) => (ch.avatar || ch.id) === activeAvatar),
  );
  const activeName = activeCharacter?.name || 'Current Character';
  const bindTooltip = isLinkedToActive
    ? `Bound to ${activeName} — click to unbind`
    : `Bind "${bookDoc?.name || 'lorebook'}" to ${activeName}`;

  return (
    <div className="bb-journal-book">
      <PanelScreenHeader
        title={bookDoc?.name || 'Lorebook'}
        subtitle={headerSubtitle}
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
            {linkedCharacters.length > 0 && (
              <AvatarStack
                size={20}
                maxVisible={3}
                overlap={0.35}
                items={linkedCharacters.map((ch) => ({
                  id: ch.avatar || ch.id,
                  name: ch.name || ch.avatar,
                  initials: ch.initials,
                  avatarUrl: ch.thumbnailUrl || ch.avatarUrl || null,
                  title: `Bound to ${ch.name || ch.avatar}`,
                }))}
              />
            )}
            {hasRealActive && typeof onToggleBindActiveCharacter === 'function' && (
              <Tooltip content={bindTooltip}>
                <Button
                  variant="b2"
                  size="sm"
                  icon="link"
                  active={isLinkedToActive}
                  disabled={bindingBusy}
                  aria-pressed={isLinkedToActive}
                  aria-label={bindTooltip}
                  onClick={() =>
                    onToggleBindActiveCharacter(bookDoc?.name, !isLinkedToActive)
                  }
                />
              </Tooltip>
            )}
            <Switch
              bare
              size="sm"
              title="Enable this lorebook globally across all chats"
              checked={isGlobal}
              onChange={(val) => onToggleGlobal?.(bookDoc?.name, val)}
            />
            <KebabMenu
              size="sm"
              title={bookDoc?.name || 'Lorebook actions'}
              items={[
                { id: 'new-section', label: 'New Section...', icon: 'bookmark', onSelect: onOpenCreateSection },
                { id: 'new-entry-folder', label: 'New Entry Folder...', icon: 'folder',
                  onSelect: () => onOpenCreateFolder?.() },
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
                  label: libraryFolder ? `Folder (${libraryFolder})...` : 'Move to Folder...',
                  icon: 'folder',
                  onSelect: onOpenMoveBookFolder,
                },
                { type: 'divider', id: 'd0' },
                { id: 'rename', label: 'Rename Book', icon: 'edit', onSelect: onOpenRenameBook },
                { id: 'dup', label: 'Duplicate Book', icon: 'copy', onSelect: onDuplicateBook },
                { id: 'export', label: 'Export .json', icon: 'download', onSelect: onExportBook },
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

      <div className="bb-journal-book__enable-row">
        <div className="bb-journal-book__enable-copy">
          <span className="bb-journal-book__enable-title">Enable lorebook</span>
          <span className="bb-journal-book__enable-desc">Apply world info entries globally across all chat sessions</span>
        </div>
        <Switch
          bare
          size="sm"
          title="Enable this lorebook globally across all chats"
          checked={isGlobal}
          onChange={(val) => onToggleGlobal?.(bookDoc?.name, val)}
        />
      </div>

      <div className="bb-journal-book__toolbar">
        <div className="bb-journal-book__search-row">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search titles, keys, or lore text..."
            className="bb-journal-book__search"
          />
          <IconToggleButton
            icon="bolt"
            size="md"
            active={testerOpen || Boolean(liveScanResult)}
            title="Toggle Live Scan Tester"
            onClick={() => setTesterOpen((v) => !v)}
          />
          <IconToggleButton
            icon="checklist"
            size="md"
            active={multiSelect}
            title="Multi-select entries"
            onClick={() => {
              setMultiSelect((v) => !v);
              setSelectedUids([]);
            }}
          />
          <Button
            variant="b1"
            emphasis="filled"
            size="md"
            pill
            icon="plus"
            onClick={() => onStartNewEntry?.()}
          >
            Entry
          </Button>
        </div>

        <FilterChipStrip
          items={ENTRY_FILTERS}
          activeId={filterId}
          onChange={setFilterId}
        />

        {(testerOpen || liveScanResult) && (
          <LiveScanTesterCard
            bookName={bookDoc?.name || ''}
            hasActiveChat={hasActiveChat}
            liveScanResult={liveScanResult}
            scanning={scanningPreview}
            onRunScan={onRunLiveScan}
            onClearScan={onClearLiveScan}
          />
        )}
      </div>

      {multiSelect && (
        <MultiSelectBar
          count={selectedUids.length}
          totalCount={filteredEntries.length}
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
          onExit={() => {
            setMultiSelect(false);
            setSelectedUids([]);
          }}
          actions={[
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
                    label: 'Move / Copy',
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

      {loading ? (
        <ProgressIndicator variant="linear" size="sm" ariaLabel="Loading entries" />
      ) : filteredEntries.length === 0 && (isFiltered ||
        (hierarchy.sections.length === 0 && hierarchy.rootFolders.length === 0)) ? (
        <EmptyState
          icon="bookAtlas"
          title={entries.length === 0 ? 'Empty Lorebook' : 'No Matching Entries'}
          description={
            entries.length === 0
              ? 'Create your first entry to inject world facts, locations, or character memories.'
              : 'Try clearing the search query or switching the filter chip above.'
          }
          action={
            entries.length === 0 ? (
              <Button
                variant="b1"
                emphasis="filled"
                size="sm"
                pill
                icon="plus"
                onClick={() => onStartNewEntry?.()}
              >
                Create First Entry
              </Button>
            ) : null
          }
        />
      ) : (
        <JournalEntryTree
          hierarchy={hierarchy}
          matchByUid={matchByUid}
          editingEntryUid={editingEntryUid}
          multiSelect={multiSelect}
          selectedUids={selectedUids}
          otherWorlds={otherWorlds}
          isFiltered={isFiltered}
          filteredEntries={filteredEntries}
          onSelectEntry={onSelectEntry}
          onToggleEntryEnabled={onToggleEntryEnabled}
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
          onEntryDragStart={handleEntryDragStart}
          onEntryDragEnd={handleEntryDragEnd}
          onEntryDragOver={handleEntryDragOver}
          onEntryDrop={handleEntryDrop}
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


