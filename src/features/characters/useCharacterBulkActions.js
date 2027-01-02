import { useEffect, useCallback, useMemo } from 'react';
import { createTag, bulkSetCardTags, createGroupChat, deleteCharacterCards, downloadCharacterCardsZip, isDemoCardId } from '@core/cards/cardsApi.js';
import { formatGroupName } from '@core/groups/groupPromptModel.js';
import { isCardInPinnedEntries } from './usePinnedLayout.js';

/**
 * Coordinates multi-selection, bulk tags/export/delete, and group creation.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useCharacterBulkActions({ sessionState, libraryView, library, libraryActions, pushToast, forgetDeletedCharactersSession, setSheetExpanded, setEditingPromptSelection }) {
  const { setMultiSelectActive, setMultiSelectSubpopover, setMultiSelectedIds, setLastMultiClick, multiSelectActive, renameDialog, deleteDialog, createGroupDialog, bulkDeleteDialog, multiSelectSubpopover, lastMultiClick, cards, multiSelectedIds, setMultiFolderInput, setCards, tags, setTags, setMultiTagInput, exportingCharacters, setExportingCharacters, setGalleryStatus, setCreateGroupDialog, setCreateGroupUnsavedOpen, setGroups, groups, setBulkDeleteDialog, selectedCardId, setSelectedCardId, commitLoadedActiveCard, setEditingIntroTarget, onResetActiveCardChatSessionRef, onRefreshOpenaiPresetsRef, setRenameDialogUnsavedOpen, setRenameDialog } = sessionState;
  const { visibleSelectableIds, pinnedLayout, handleRenameTagFolder } = libraryView;
  const { loadCardsAndPersonas } = library;
  const { handleRenameCard } = libraryActions;

  const handleToggleMultiSelectMode = useCallback((nextActive) => {
      const active = Boolean(nextActive);
      setMultiSelectActive(active);
      setMultiSelectSubpopover(null);
      if (!active) {
        setMultiSelectedIds([]);
        setLastMultiClick({ id: null, selected: true });
      }
    }, [setLastMultiClick, setMultiSelectActive, setMultiSelectSubpopover, setMultiSelectedIds]);

  const handleExitMultiSelect = useCallback(() => {
      setMultiSelectActive(false);
      setMultiSelectSubpopover(null);
      setMultiSelectedIds([]);
      setLastMultiClick({ id: null, selected: true });
    }, [setLastMultiClick, setMultiSelectActive, setMultiSelectSubpopover, setMultiSelectedIds]);

  const handleClearMultiSelect = useCallback(() => {
      setMultiSelectedIds([]);
      setMultiSelectSubpopover(null);
      setLastMultiClick({ id: null, selected: true });
    }, [setLastMultiClick, setMultiSelectSubpopover, setMultiSelectedIds]);

  const handleSelectAllResults = useCallback(() => {
      if (visibleSelectableIds.length === 0) return;
      setMultiSelectedIds((prev) => {
        const set = new Set(prev);
        const everySelected = visibleSelectableIds.every((id) => set.has(id));
        if (everySelected) {
          for (const id of visibleSelectableIds) set.delete(id);
        } else {
          for (const id of visibleSelectableIds) set.add(id);
        }
        return Array.from(set);
      });
    }, [setMultiSelectedIds, visibleSelectableIds]);

  useEffect(() => {
      if (!multiSelectActive) return undefined;
      const onKeyDown = (e) => {
        if (e.key === 'Escape') {
          if (renameDialog || deleteDialog || createGroupDialog || bulkDeleteDialog) return;
          e.preventDefault();
          e.stopPropagation();
          if (multiSelectSubpopover) {
            setMultiSelectSubpopover(null);
          } else {
            handleExitMultiSelect();
          }
        }
      };
      window.addEventListener('keydown', onKeyDown, true);
      return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [multiSelectActive, multiSelectSubpopover, renameDialog, deleteDialog, createGroupDialog, bulkDeleteDialog, handleExitMultiSelect, setMultiSelectSubpopover]);

  const handleToggleMultiSelectCard = useCallback(
      (cardId, event) => {
        if (!cardId) return;
        if (!multiSelectActive) {
          setMultiSelectActive(true);
        }
        setMultiSelectedIds((prev) => {
          const set = new Set(prev);
          const targetState = !set.has(cardId);
          if (event?.shiftKey && lastMultiClick.id && lastMultiClick.id !== cardId) {
            const orderedIds =
              visibleSelectableIds.includes(lastMultiClick.id) &&
              visibleSelectableIds.includes(cardId)
                ? visibleSelectableIds
                : cards.map((c) => c.id);
            const a = orderedIds.indexOf(lastMultiClick.id);
            const b = orderedIds.indexOf(cardId);
            if (a !== -1 && b !== -1) {
              const [start, end] = a < b ? [a, b] : [b, a];
              for (let i = start; i <= end; i += 1) {
                if (lastMultiClick.selected) set.add(orderedIds[i]);
                else set.delete(orderedIds[i]);
              }
              return Array.from(set);
            }
          }
          if (targetState) set.add(cardId);
          else set.delete(cardId);
          setLastMultiClick({ id: cardId, selected: targetState });
          return Array.from(set);
        });
      },
      [multiSelectActive, setMultiSelectedIds, setMultiSelectActive, lastMultiClick.id, lastMultiClick.selected, setLastMultiClick, visibleSelectableIds, cards],
    );

  const allSelectedArePinned = useMemo(() => {
      if (multiSelectedIds.length === 0) return false;
      return multiSelectedIds.every((id) =>
        isCardInPinnedEntries(pinnedLayout.entries, id),
      );
    }, [multiSelectedIds, pinnedLayout.entries]);

  const handleBulkPinToggle = useCallback(() => {
      if (multiSelectedIds.length === 0) return;
      if (allSelectedArePinned) {
        pinnedLayout.bulkUnpinCards(multiSelectedIds);
      } else {
        pinnedLayout.bulkPinCards(multiSelectedIds);
      }
    }, [multiSelectedIds, allSelectedArePinned, pinnedLayout]);

  const selectedCharacterCards = useMemo(() => {
      if (multiSelectedIds.length === 0) return [];
      const set = new Set(multiSelectedIds);
      return cards.filter((c) => set.has(c.id));
    }, [cards, multiSelectedIds]);

  const handleBulkMoveToFolder = useCallback(
      (targetFolderId = null, customName = 'New Folder') => {
        if (multiSelectedIds.length === 0) return;
        pinnedLayout.moveCardsToFolder(multiSelectedIds, targetFolderId, customName);
        setMultiSelectSubpopover(null);
        setMultiFolderInput('New Folder');
      },
      [multiSelectedIds, pinnedLayout, setMultiFolderInput, setMultiSelectSubpopover],
    );

  const handleBulkToggleTagOnSelected = useCallback(
      async (tagId) => {
        if (tagId == null || selectedCharacterCards.length === 0) return;
        const tid = String(tagId);
        const targetCardIds = selectedCharacterCards.map((c) => c.id);
        const targetSet = new Set(targetCardIds);
        const assignedCount = selectedCharacterCards.filter((c) =>
          (c.tagIds || c.tags || []).map(String).includes(tid),
        ).length;
        const mode = assignedCount === selectedCharacterCards.length ? 'remove' : 'add';

        setCards((prev) =>
          prev.map((c) => {
            if (!targetSet.has(c.id)) return c;
            const existing = (c.tagIds || c.tags || []).map(String);
            const nextTagIds =
              mode === 'remove'
                ? existing.filter((x) => x !== tid)
                : existing.includes(tid)
                  ? existing
                  : [...existing, tid];
            return { ...c, tagIds: nextTagIds, tags: nextTagIds };
          }),
        );

        const serverAvatars = targetCardIds.filter((id) => !isDemoCardId(id));
        if (serverAvatars.length > 0) {
          try {
            await bulkSetCardTags(serverAvatars, tid, mode);
          } catch {
            // ignore
          }
        }
      },
      [selectedCharacterCards, setCards],
    );

  const handleBulkCreateAndAssignTag = useCallback(
      async (rawName) => {
        const trimmed = String(rawName || '').trim();
        if (!trimmed || selectedCharacterCards.length === 0) return;
        const existingTag = tags.find(
          (t) => String(t.name || '').toLowerCase() === trimmed.toLowerCase(),
        );

        let resolvedTagId = existingTag ? String(existingTag.id) : null;
        if (!resolvedTagId) {
          try {
            const res = await createTag(trimmed);
            if (Array.isArray(res?.tags) && res.tags.length > 0) {
              setTags(res.tags);
              const created =
                res.tag ||
                res.tags.find(
                  (t) => String(t.name || '').toLowerCase() === trimmed.toLowerCase(),
                );
              if (created) resolvedTagId = String(created.id);
            }
          } catch {
            // fallback to local tag creation below
          }
        }

        if (!resolvedTagId) {
          const localId = `tag_${Date.now()}`;
          resolvedTagId = localId;
          setTags((prev) => [...prev, { id: localId, name: trimmed }]);
        }

        const targetCardIds = selectedCharacterCards.map((c) => c.id);
        const targetSet = new Set(targetCardIds);
        setCards((prev) =>
          prev.map((c) => {
            if (!targetSet.has(c.id)) return c;
            const existing = (c.tagIds || c.tags || []).map(String);
            if (existing.includes(resolvedTagId)) return c;
            const next = [...existing, resolvedTagId];
            return { ...c, tagIds: next, tags: next };
          }),
        );

        const serverAvatars = targetCardIds.filter((id) => !isDemoCardId(id));
        if (serverAvatars.length > 0) {
          try {
            await bulkSetCardTags(serverAvatars, resolvedTagId, 'add');
          } catch {
            // ignore
          }
        }
        setMultiTagInput('');
      },
      [selectedCharacterCards, setCards, setMultiTagInput, setTags, tags],
    );

  const exportCharacterSelection = useCallback(
      async (selection, format = 'png') => {
        const avatars = selection.map((card) => card.id).filter((id) => !isDemoCardId(id));
        if (avatars.length === 0 || exportingCharacters) return;
        setExportingCharacters(true);
        setGalleryStatus(`Packing ${avatars.length} card(s) into ${format.toUpperCase()} ZIP...`);
        try {
          const result = await downloadCharacterCardsZip(avatars, format);
          setGalleryStatus(`Exported ${result.count} card(s) to ${result.fileName}`);
          pushToast?.({ message: `Exported ${result.count} character(s)`, tone: 'success' });
        } catch (err) {
          setGalleryStatus(`ZIP export failed: ${err.message}`);
          pushToast?.({ message: `ZIP export failed: ${err.message}`, tone: 'error' });
        } finally {
          setExportingCharacters(false);
        }
      },
      [exportingCharacters, pushToast, setExportingCharacters, setGalleryStatus],
    );

  const handleExportAllCharacters = useCallback(
      () => exportCharacterSelection(cards, 'png'),
      [cards, exportCharacterSelection],
    );

  const handleBulkExport = useCallback(
      async (format = 'png') => {
        setMultiSelectSubpopover(null);
        await exportCharacterSelection(selectedCharacterCards, format);
      },
      [setMultiSelectSubpopover, exportCharacterSelection, selectedCharacterCards],
    );

  const handleOpenCreateGroupModal = useCallback(() => {
      setMultiSelectSubpopover(null);
      if (selectedCharacterCards.length > 0) {
        const defaultName = formatGroupName({
          scenarioName: '',
          memberNames: selectedCharacterCards.map((c) => c.name),
        });
        setCreateGroupDialog({
          name: defaultName,
          initialName: defaultName,
          scenarioCard: null,
          lorebook: '',
          members: selectedCharacterCards,
          query: '',
        });
        return;
      }
      setCreateGroupDialog({
        name: '',
        initialName: '',
        scenarioCard: null,
        lorebook: '',
        members: [],
        query: '',
      });
    }, [selectedCharacterCards, setCreateGroupDialog, setMultiSelectSubpopover]);

  const handleConfirmCreateGroup = useCallback(async () => {
      if (!createGroupDialog) return;
      const trimmedName = String(createGroupDialog.name || '').trim();
      const scenarioId = createGroupDialog.scenarioCard?.id || '';
      const lorebookName = String(createGroupDialog.lorebook || '').trim();
      const memberIds = (createGroupDialog.members || [])
        .map((m) => m.id)
        .filter((id) => id !== scenarioId);
      if (!trimmedName || memberIds.length === 0) return;

      setCreateGroupUnsavedOpen(false);
      setCreateGroupDialog(null);
      const serverMembers = memberIds.filter((id) => !isDemoCardId(id));
      const serverScenario = scenarioId && !isDemoCardId(scenarioId) ? scenarioId : '';

      if (serverMembers.length > 0) {
        try {
          const res = await createGroupChat({
            name: trimmedName,
            members: serverMembers,
            scenarioCard: serverScenario,
            lorebook: lorebookName,
            fav: false,
          });
          if (Array.isArray(res?.groups)) {
            setGroups(res.groups);
          }
          setGalleryStatus(`Created group "${trimmedName}"`);
        } catch (err) {
          setGalleryStatus(`Create group failed: ${err.message}`);
        }
      } else {
        const localGroupId = `group_${Date.now()}`;
        const leadCard = createGroupDialog.scenarioCard || createGroupDialog.members[0];
        setGroups((prev) => [
          ...prev,
          {
            id: localGroupId,
            name: trimmedName,
            scenarioCard: scenarioId,
            lorebook: lorebookName,
            members: memberIds,
            memberCount: memberIds.length,
            pinned: false,
            fav: false,
            isGroup: true,
            avatarUrl: leadCard?.thumbnailUrl || leadCard?.avatarUrl || null,
          },
        ]);
      }

      handleExitMultiSelect();
    }, [createGroupDialog, handleExitMultiSelect, setCreateGroupDialog, setCreateGroupUnsavedOpen, setGalleryStatus, setGroups]);

  const handleOpenBulkDeleteModal = useCallback(() => {
      if (multiSelectedIds.length === 0) return;
      setMultiSelectSubpopover(null);
      const selectedSet = new Set(multiSelectedIds);
      const matchedCards = cards.filter((c) => selectedSet.has(c.id));
      const matchedGroups = groups
        .filter((g) => selectedSet.has(g.id))
        .map((g) => ({ ...g, isGroup: true }));
      setBulkDeleteDialog({
        items: [...matchedCards, ...matchedGroups],
        deleteChats: true,
      });
    }, [multiSelectedIds, setMultiSelectSubpopover, cards, groups, setBulkDeleteDialog]);

  const handleConfirmBulkDelete = useCallback(async () => {
      if (!bulkDeleteDialog || !Array.isArray(bulkDeleteDialog.items)) return;
      const items = bulkDeleteDialog.items;
      const deleteChats = Boolean(bulkDeleteDialog.deleteChats);
      setBulkDeleteDialog(null);

      const allIds = items.map((it) => it.id);
      const removeSet = new Set(allIds);
      const cardIds = items.filter((it) => !it.isGroup).map((it) => it.id);
      const groupIds = items.filter((it) => it.isGroup).map((it) => it.id);

      pinnedLayout.bulkUnpinCards(allIds, { syncServer: false });

      const remainingCards = cards.filter((c) => !removeSet.has(c.id));
      setCards(remainingCards);
      setGroups((prev) => prev.filter((g) => !removeSet.has(g.id)));
      forgetDeletedCharactersSession(cardIds);

      if (selectedCardId && removeSet.has(selectedCardId)) {
        setSelectedCardId(remainingCards[0]?.id || '');
        commitLoadedActiveCard(null);
        setSheetExpanded(false);
        setEditingPromptSelection(null);
        setEditingIntroTarget(null);
        onResetActiveCardChatSessionRef.current?.();
      }
      handleExitMultiSelect();

      const serverAvatars = cardIds.filter((id) => !isDemoCardId(id));
      const serverGroups = groupIds.filter((id) => !id.startsWith('group_'));

      if (serverAvatars.length > 0 || serverGroups.length > 0) {
        setGalleryStatus(`Deleting ${serverAvatars.length + serverGroups.length} item(s)...`);
        try {
          await deleteCharacterCards(serverAvatars, {
            groupIds: serverGroups,
            deleteChats,
          });
          await Promise.all([
            loadCardsAndPersonas(),
            Promise.resolve(onRefreshOpenaiPresetsRef.current?.()),
          ]);
          setGalleryStatus(`Deleted ${items.length} item(s)`);
        } catch (err) {
          setGalleryStatus(`Bulk delete failed: ${err.message}`);
        }
      }
    }, [bulkDeleteDialog, setBulkDeleteDialog, pinnedLayout, cards, setCards, setGroups, forgetDeletedCharactersSession, selectedCardId, handleExitMultiSelect, setSelectedCardId, commitLoadedActiveCard, setSheetExpanded, setEditingPromptSelection, setEditingIntroTarget, onResetActiveCardChatSessionRef, setGalleryStatus, loadCardsAndPersonas, onRefreshOpenaiPresetsRef]);

  const handleConfirmRenameDialog = useCallback(() => {
      if (!renameDialog) return;
      const nextName = String(renameDialog.name || '').trim();
      if (nextName) {
        if (renameDialog.kind === 'card') {
          handleRenameCard(renameDialog.id, nextName);
        } else if (renameDialog.kind === 'tag') {
          handleRenameTagFolder(renameDialog.id, nextName);
        } else if (renameDialog.kind === 'folder') {
          pinnedLayout.renameFolder(renameDialog.id, nextName);
        }
      }
      setRenameDialogUnsavedOpen(false);
      setRenameDialog(null);
    }, [renameDialog, setRenameDialogUnsavedOpen, setRenameDialog, handleRenameCard, handleRenameTagFolder, pinnedLayout]);

  return {
    handleToggleMultiSelectMode,
    handleExitMultiSelect,
    handleClearMultiSelect,
    handleSelectAllResults,
    handleToggleMultiSelectCard,
    allSelectedArePinned,
    handleBulkPinToggle,
    selectedCharacterCards,
    handleBulkMoveToFolder,
    handleBulkToggleTagOnSelected,
    handleBulkCreateAndAssignTag,
    handleExportAllCharacters,
    handleBulkExport,
    handleOpenCreateGroupModal,
    handleConfirmCreateGroup,
    handleOpenBulkDeleteModal,
    handleConfirmBulkDelete,
    handleConfirmRenameDialog,
  };
}
