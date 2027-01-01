import React, { useCallback, useMemo } from 'react';
import { isCardInPinnedEntries } from './usePinnedLayout.js';
import { MultiSelectPopoverContent } from './MultiSelectPopoverContent.jsx';
import { buildCardExportKebabItems } from './cardKebabActions.js';

/**
 * Builds presentation-facing library menus and multi-select popovers.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useCharacterMenus({ sessionState, libraryView, navigation, bulkActions }) {
  const { multiSelectActive, multiSelectedIds, setMultiSelectActive, setMultiSelectedIds, setLastMultiClick, setRenameDialog, setDeleteDialog, multiSelectSubpopover, multiFolderInput, setMultiFolderInput, multiTagInput, setMultiTagInput, tags, setMultiSelectSubpopover, hiddenTagIds } = sessionState;
  const { pinnedLayout, handleToggleTagHidden } = libraryView;
  const { handleOpenCardSheetFromGallery, handleDuplicateCard, handleExportCard } = navigation;
  const { handleToggleMultiSelectCard, handleBulkMoveToFolder, selectedCharacterCards, handleBulkCreateAndAssignTag, handleBulkToggleTagOnSelected, handleBulkExport, allSelectedArePinned, handleBulkPinToggle, handleOpenCreateGroupModal, handleOpenBulkDeleteModal } = bulkActions;

  const kebabItemsForCard = useCallback(
      (card) => {
        if (!card) return [];
        const isSelectedInMulti = multiSelectActive && multiSelectedIds.includes(card.id);
        const isPinned =
          Boolean(card.pinned) || isCardInPinnedEntries(pinnedLayout.entries, card.id);
        return [
          {
            id: 'open-sheet',
            label: 'Character Sheet',
            icon: 'bookOpen',
            hidden: Boolean(card.isGroup),
            onClick: () => handleOpenCardSheetFromGallery(card.id),
          },
          {
            id: 'toggle-pin',
            label: isPinned ? 'Unstar' : 'Add to Starred',
            icon: 'star',
            onClick: () => {
              if (isPinned) {
                pinnedLayout.bulkUnpinCards([card.id]);
              } else {
                pinnedLayout.pinOrMoveItemToIndex(card.id);
              }
            },
          },
          {
            id: 'select',
            label: isSelectedInMulti ? 'Deselect' : 'Select',
            icon: 'selectAll',
            onClick: () => {
              if (!multiSelectActive) {
                setMultiSelectActive(true);
                setMultiSelectedIds([card.id]);
                setLastMultiClick({ id: card.id, selected: true });
              } else {
                handleToggleMultiSelectCard(card.id);
              }
            },
          },
          {
            id: 'rename',
            label: 'Rename',
            icon: 'edit',
            onClick: () =>
              setRenameDialog({
                kind: 'card',
                id: card.id,
                name: card.name || '',
                initialName: card.name || '',
              }),
          },
          {
            id: 'duplicate',
            label: 'Duplicate',
            icon: 'copy',
            hidden: Boolean(card.isGroup),
            onClick: () => handleDuplicateCard(card.id),
          },
          ...buildCardExportKebabItems(card, handleExportCard),
          { id: 'div-danger', divider: true },
          {
            id: 'delete',
            label: 'Delete',
            icon: 'trash',
            danger: true,
            onClick: () =>
              setDeleteDialog({
                kind: 'card',
                id: card.id,
                name: card.name || card.id,
                isGroup: Boolean(card.isGroup),
                deleteChats: true,
              }),
          },
        ];
      },
      [multiSelectActive, multiSelectedIds, pinnedLayout, handleExportCard, handleOpenCardSheetFromGallery, setMultiSelectActive, setMultiSelectedIds, setLastMultiClick, handleToggleMultiSelectCard, setRenameDialog, handleDuplicateCard, setDeleteDialog],
    );

  const multiSelectPopover = useMemo(() => {
      if (!multiSelectActive || !multiSelectSubpopover || multiSelectedIds.length === 0) {
        return null;
      }
      const userFolders = (pinnedLayout.resolvedEntries || []).filter(
        (e) => e.type === 'folder',
      );
      return React.createElement(MultiSelectPopoverContent, {
        subpopover: multiSelectSubpopover,
        selectedCount: multiSelectedIds.length,
        userFolders,
        folderInput: multiFolderInput,
        onChangeFolderInput: setMultiFolderInput,
        onMoveToFolder: handleBulkMoveToFolder,
        tagInput: multiTagInput,
        onChangeTagInput: setMultiTagInput,
        tags,
        selectedCharacterCards,
        onCreateAndAssignTag: handleBulkCreateAndAssignTag,
        onToggleTagOnSelected: handleBulkToggleTagOnSelected,
        onBulkExport: handleBulkExport,
        onClose: () => setMultiSelectSubpopover(null),
      });
    }, [multiSelectActive, multiSelectSubpopover, multiSelectedIds.length, pinnedLayout.resolvedEntries, multiFolderInput, setMultiFolderInput, handleBulkMoveToFolder, multiTagInput, setMultiTagInput, tags, selectedCharacterCards, handleBulkCreateAndAssignTag, handleBulkToggleTagOnSelected, handleBulkExport, setMultiSelectSubpopover]);

  const multiSelectActions = useMemo(
      () => [
        {
          id: 'pin',
          label: allSelectedArePinned ? 'Unstar' : 'Star',
          icon: 'star',
          title: allSelectedArePinned
            ? 'Remove selected characters from Starred'
            : 'Add selected characters to Starred',
          onClick: handleBulkPinToggle,
        },
        {
          id: 'folder',
          label: 'Folder',
          icon: 'folderPlus',
          title: 'Move selected characters into a new or existing folder',
          onClick: () =>
            setMultiSelectSubpopover((prev) => (prev === 'folder' ? null : 'folder')),
        },
        {
          id: 'group',
          label: 'Group',
          icon: 'users',
          disabled: selectedCharacterCards.length === 0,
          title: 'Create a group chat from selected characters',
          onClick: handleOpenCreateGroupModal,
        },
        {
          id: 'tags',
          label: 'Tags',
          icon: 'tags',
          disabled: selectedCharacterCards.length === 0,
          title: 'Manage tags on selected characters',
          onClick: () =>
            setMultiSelectSubpopover((prev) => (prev === 'tags' ? null : 'tags')),
        },
        {
          id: 'export',
          label: 'Export',
          icon: 'fileExport',
          disabled: selectedCharacterCards.length === 0,
          title: 'Export selected characters as a ZIP archive (PNG or JSON)',
          onClick: () =>
            setMultiSelectSubpopover((prev) => (prev === 'export' ? null : 'export')),
        },
        {
          id: 'delete',
          label: 'Delete',
          icon: 'trash',
          danger: true,
          title: 'Delete selected characters',
          onClick: handleOpenBulkDeleteModal,
        },
      ],
      [allSelectedArePinned, handleBulkPinToggle, selectedCharacterCards.length, handleOpenCreateGroupModal, handleOpenBulkDeleteModal, setMultiSelectSubpopover],
    );

  const kebabItemsForTagFolder = useCallback(
      (tag) => {
        if (!tag) return [];
        const tid = String(tag.id);
        const isHidden = hiddenTagIds.includes(tid);
        const isTagPinned = (pinnedLayout.entries || []).some(
          (e) => e.type === 'tag-folder' && String(e.tagId) === tid,
        );
        return [
          {
            id: 'pin-tag-folder',
            label: isTagPinned ? 'Unstar folder' : 'Add to Starred',
            icon: 'star',
            onClick: () => {
              if (isTagPinned) {
                pinnedLayout.unpinTagFolder(tid);
              } else {
                pinnedLayout.pinTagFolderToIndex(tid);
              }
            },
          },
          {
            id: 'rename-tag',
            label: 'Rename tag',
            icon: 'edit',
            onClick: () =>
              setRenameDialog({
                kind: 'tag',
                id: tid,
                name: tag.name || '',
                initialName: tag.name || '',
              }),
          },
          {
            id: 'toggle-hide-tag',
            label: isHidden ? 'Show tag' : 'Hide tag',
            icon: isHidden ? 'eye' : 'eyeSlash',
            onClick: () => handleToggleTagHidden(tid),
          },
          { id: 'div-tag-danger', divider: true },
          {
            id: 'delete-tag',
            label: 'Delete tag',
            icon: 'trash',
            danger: true,
            onClick: () => setDeleteDialog({ kind: 'tag', id: tid, name: tag.name || tid }),
          },
        ];
      },
      [hiddenTagIds, pinnedLayout, setRenameDialog, handleToggleTagHidden, setDeleteDialog],
    );

  const kebabItemsForPinnedFolder = useCallback(
      (entry) => {
        if (!entry) return [];
        if (entry.type === 'tag-folder') {
          const tid = String(entry.tagId);
          const isHidden = hiddenTagIds.includes(tid);
          return [
            {
              id: 'rename-tag',
              label: 'Rename tag',
              icon: 'edit',
              onClick: () =>
                setRenameDialog({
                  kind: 'tag',
                  id: tid,
                  name: entry.name || '',
                  initialName: entry.name || '',
                }),
            },
            {
              id: 'toggle-hide-tag',
              label: isHidden ? 'Show tag' : 'Hide tag',
              icon: isHidden ? 'eye' : 'eyeSlash',
              onClick: () => handleToggleTagHidden(tid),
            },
            {
              id: 'unpin-tag-folder',
              label: 'Unstar folder',
              icon: 'star',
              onClick: () => pinnedLayout.unpinTagFolder(tid),
            },
            {
              id: 'delete-tag',
              label: 'Delete tag',
              icon: 'trash',
              danger: true,
              onClick: () =>
                setDeleteDialog({ kind: 'tag', id: tid, name: entry.name || tid }),
            },
          ];
        }

        const memberIds = (entry.items || []).map((m) => m.id).filter(Boolean);
        return [
          {
            id: 'select-folder',
            label: 'Select',
            icon: 'selectAll',
            onClick: () => {
              setMultiSelectActive(true);
              setMultiSelectedIds((prev) => Array.from(new Set([...prev, ...memberIds])));
              if (memberIds[0]) {
                setLastMultiClick({ id: memberIds[0], selected: true });
              }
            },
          },
          {
            id: 'rename-folder',
            label: 'Rename',
            icon: 'edit',
            onClick: () =>
              setRenameDialog({
                kind: 'folder',
                id: entry.id,
                name: entry.name || 'Folder',
                initialName: entry.name || 'Folder',
              }),
          },
          {
            id: 'ungroup-folder',
            label: 'Ungroup folder',
            icon: 'folder',
            onClick: () => pinnedLayout.dissolveFolder(entry.id),
          },
        ];
      },
      [hiddenTagIds, setRenameDialog, handleToggleTagHidden, pinnedLayout, setDeleteDialog, setMultiSelectActive, setMultiSelectedIds, setLastMultiClick],
    );

  return {
    kebabItemsForCard,
    multiSelectPopover,
    multiSelectActions,
    kebabItemsForTagFolder,
    kebabItemsForPinnedFolder,
  };
}
