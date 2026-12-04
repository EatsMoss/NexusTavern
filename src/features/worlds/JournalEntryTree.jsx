import React from 'react';
import { LoreEntryRow } from '@ui/index.js';
import { CollapsibleTreeGroup } from '@ui/molecules/CollapsibleTreeGroup/CollapsibleTreeGroup.jsx';
import {
  resolveEntryStrategy,
  formatEntryPlacementLabel,
  formatSecondaryLogicShort,
  summarizeEntryAdvancedRules,
  estimateLoreTokens,
} from '@core/worlds/worldInfoSerializer.js';

/**
 * JournalEntryTree — renders the 2-level collapsible hierarchy of a Lorebook
 * (Sections -> Folders -> Entries) using the canonical CollapsibleTreeGroup
 * molecule, matching PromptManager's Level-1/Level-2 visual language.
 */
export function JournalEntryTree({
  hierarchy,
  matchByUid,
  editingEntryUid,
  multiSelect,
  selectedUids,
  otherWorlds,
  isFiltered,
  filteredEntries,
  onSelectEntry,
  onToggleEntryEnabled,
  onToggleSelectUid,
  onDuplicateEntry,
  onDeleteEntries,
  onOpenRenameSection,
  onOpenCreateFolder,
  onDeleteSection,
  onOpenRenameFolder,
  onDeleteFolder,
  onToggleGroupCollapsed,
  onToggleGroupEnabled,
  onSetTransferModal,
  onEntryDragStart,
  onEntryDragEnd,
  onEntryDragOver,
  onEntryDrop,
}) {
  const renderEntryRow = (entry, index) => {
    const adv = summarizeEntryAdvancedRules(entry);
    const uid = Number(entry.uid);
    return (
      <LoreEntryRow
        key={entry.uid}
        title={entry.comment}
        fallbackIndex={0}
        strategy={resolveEntryStrategy(entry)}
        enabled={!entry.disable}
        keys={entry.key}
        secondaryCount={entry.selective ? (entry.keysecondary || []).length : 0}
        secondaryLogicLabel={formatSecondaryLogicShort(entry.selectiveLogic)}
        placementLabel={formatEntryPlacementLabel(entry)}
        tokens={estimateLoreTokens(entry.content)}
        advancedBadge={adv.badge}
        matchInfo={matchByUid.get(uid) || null}
        editing={editingEntryUid !== null && Number(editingEntryUid) === uid}
        multiSelect={multiSelect}
        selected={selectedUids.includes(uid)}
        draggable={!isFiltered && filteredEntries.length > 1}
        isGhost={false}
        onClick={() => onSelectEntry?.(entry)}
        onToggleEnabled={(val) => onToggleEntryEnabled?.(uid, val)}
        onToggleSelect={(val) => onToggleSelectUid?.(uid, val)}
        onDragStart={() => onEntryDragStart?.(uid, index)}
        onDragEnd={onEntryDragEnd}
        onDragOver={onEntryDragOver}
        onDrop={() => onEntryDrop?.(uid, index)}
        kebabItems={[
          {
            id: 'dup',
            label: 'Duplicate Entry',
            icon: 'copy',
            onSelect: () => onDuplicateEntry?.(uid),
          },
          ...(otherWorlds.length > 0
            ? [
                {
                  id: 'copy-to',
                  label: 'Copy / Move to Book...',
                  icon: 'folder',
                  onSelect: () =>
                    onSetTransferModal?.({
                      uids: [uid],
                      mode: 'copy',
                      targetWorld: otherWorlds[0].name,
                    }),
                },
              ]
            : []),
          { type: 'divider', id: 'd1' },
          {
            id: 'del',
            label: 'Delete Entry',
            icon: 'trash',
            danger: true,
            onSelect: () => onDeleteEntries?.([uid]),
          },
        ]}
      />
    );
  };

  const renderFolderGroup = (folder) => (
    <CollapsibleTreeGroup
      key={folder.id}
      variant="folder"
      level={2}
      title={folder.title || 'Unnamed Folder'}
      count={folder.totalEntriesCount}
      metaLabel={`${folder.enabledEntriesCount} active`}
      open={!folder.collapsed}
      enabled={folder.entries.length > 0 ? folder.enabledEntriesCount > 0 : null}
      draggable={false}
      onToggleOpen={(next) =>
        onToggleGroupCollapsed?.({ kind: 'folder', id: folder.id, collapsed: !next })
      }
      onToggleEnabled={(val) =>
        onToggleGroupEnabled?.({ kind: 'folder', id: folder.id, enabled: val })
      }
      kebabItems={[
        {
          id: 'rename',
          label: 'Rename Folder',
          icon: 'edit',
          onSelect: () => onOpenRenameFolder?.(folder.id),
        },
        {
          id: 'ungroup',
          label: 'Ungroup Folder',
          icon: 'folder-open',
          onSelect: () => onDeleteFolder?.(folder.id),
        },
      ]}
    >
      {folder.entries.map(renderEntryRow)}
    </CollapsibleTreeGroup>
  );

  return (
    <>
      {hierarchy.sections.map((section) => (
        <CollapsibleTreeGroup
          key={section.id}
          variant="section"
          level={1}
          title={section.title || 'Unnamed Section'}
          count={section.totalEntriesCount}
          metaLabel={`${section.enabledEntriesCount} active`}
          open={!section.collapsed}
          enabled={section.totalEntriesCount > 0 ? section.enabledEntriesCount > 0 : null}
          draggable={false}
          onToggleOpen={(next) =>
            onToggleGroupCollapsed?.({ kind: 'section', id: section.id, collapsed: !next })
          }
          onToggleEnabled={(val) =>
            onToggleGroupEnabled?.({ kind: 'section', id: section.id, enabled: val })
          }
          kebabItems={[
            {
              id: 'rename',
              label: 'Rename Section',
              icon: 'edit',
              onSelect: () => onOpenRenameSection?.(section.id),
            },
            {
              id: 'add-folder',
              label: 'Add Folder',
              icon: 'plus',
              onSelect: () => onOpenCreateFolder?.({ sectionId: section.id }),
            },
            {
              id: 'ungroup',
              label: 'Ungroup Section',
              icon: 'folder-open',
              onSelect: () => onDeleteSection?.(section.id),
            },
          ]}
        >
          {section.folders.map(renderFolderGroup)}
          {section.entries.map(renderEntryRow)}
        </CollapsibleTreeGroup>
      ))}

      {hierarchy.rootFolders.map((folder) => renderFolderGroup(folder))}

      {hierarchy.rootEntries.map(renderEntryRow)}
    </>
  );
}
