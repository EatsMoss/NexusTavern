import { useCallback } from 'react';
import { updateCharacterCard, createCharacterCard, importCharacterCards, deleteTag, updateGroupChat, isDemoCardId } from '@core/cards/cardsApi.js';
import { readFileAsBase64 } from '@core/utils/imageCodec.js';

/**
 * Creates, imports, and renames library cards and removes tags.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useCharacterLibraryActions({ sessionState, library, runWithWorkspaceUnsavedGuard, setTimelinesOpen, setEditingPromptSelection, setSheetExpanded, setPersonaModalOpen, isMobile, setLeftOpen, setRightOpen, setLeftTab, setRightTab, isCompact, onNavigateMobileTab, pushToast }) {
  const { setEditingIntroTarget, setCreateCharacterModalMode, setCreateCharacterStatus, setCreateCharacterModalOpen, setCreatingCharacter, setSelectedCardId, commitLoadedActiveCard, setCards, setGroups, activeCardFull, selectedCardId, setActiveCardFull, groups, setTags, setHiddenTagIds, gallery } = sessionState;
  const { loadCardsAndPersonas } = library;

  const handleOpenCreateCharacterModal = useCallback(
      (mode = 'create') => {
        runWithWorkspaceUnsavedGuard(() => {
          setTimelinesOpen(false);
          setEditingPromptSelection(null);
          setEditingIntroTarget(null);
          setSheetExpanded(false);
          setPersonaModalOpen(false);
          if (isMobile) {
            setLeftOpen(false);
            setRightOpen(false);
          }
          setCreateCharacterModalMode(mode);
          setCreateCharacterStatus('');
          setCreateCharacterModalOpen(true);
        });
      },
      [runWithWorkspaceUnsavedGuard, setTimelinesOpen, setEditingPromptSelection, setEditingIntroTarget, setSheetExpanded, setPersonaModalOpen, isMobile, setCreateCharacterModalMode, setCreateCharacterStatus, setCreateCharacterModalOpen, setLeftOpen, setRightOpen],
    );

  const handleCreateCharacter = useCallback(
      async (payload) => {
        setCreatingCharacter(true);
        setCreateCharacterStatus('Creating character card...');
        try {
          const res = await createCharacterCard(payload);
          await loadCardsAndPersonas();
          if (res?.card?.avatar) {
            setSelectedCardId(res.card.avatar);
            commitLoadedActiveCard(res.card);
            setLeftTab('chats');
            setRightTab('selected');
            if (isCompact) {
              onNavigateMobileTab?.('chat');
            }
            pushToast({
              variant: 'success',
              message: `Created character "${res.card.name || res.card.avatar}"`,
            });
          }
          setCreateCharacterStatus('');
          setCreateCharacterModalOpen(false);
        } catch (err) {
          setCreateCharacterStatus(`Error: ${err.message}`);
          pushToast({ variant: 'error', message: `Create failed: ${err.message}` });
        } finally {
          setCreatingCharacter(false);
        }
      },
      [setCreatingCharacter, setCreateCharacterStatus, loadCardsAndPersonas, setCreateCharacterModalOpen, setSelectedCardId, commitLoadedActiveCard, setLeftTab, setRightTab, isCompact, pushToast, onNavigateMobileTab],
    );

  const handleImportCharacterFiles = useCallback(
      async (fileList, { importEmbeddedTags = true } = {}) => {
        const files = Array.from(fileList || []).filter((f) =>
          /\.(png|json)$/i.test(f.name),
        );
        if (files.length === 0) return;

        setCreatingCharacter(true);
        setCreateCharacterStatus(`Importing ${files.length} card file(s)...`);
        try {
          const items = [];
          for (const file of files) {
            const base64 = await readFileAsBase64(file);
            items.push({ fileName: file.name, fileBase64: base64 });
          }
          const res = await importCharacterCards(items, { importEmbeddedTags });
          await loadCardsAndPersonas();
          if (res?.imported?.[0]?.avatar) {
            setSelectedCardId(res.imported[0].avatar);
            commitLoadedActiveCard(res.imported[0]);
          }
          setCreateCharacterStatus(`Imported ${res?.count || items.length} card(s)`);
          pushToast({
            variant: 'success',
            message: `Imported ${res?.count || items.length} character card(s)`,
          });
          setCreateCharacterModalOpen(false);
        } catch (err) {
          setCreateCharacterStatus(`Import failed: ${err.message}`);
          pushToast({ variant: 'error', message: `Import failed: ${err.message}` });
        } finally {
          setCreatingCharacter(false);
        }
      },
      [commitLoadedActiveCard, loadCardsAndPersonas, pushToast, setCreateCharacterModalOpen, setCreateCharacterStatus, setCreatingCharacter, setSelectedCardId],
    );

  const handleRenameCard = useCallback(
      async (id, newName) => {
        const trimmed = String(newName || '').trim();
        if (!id || !trimmed) return;
        const initials = trimmed.slice(0, 2).toUpperCase();
        setCards((prev) =>
          prev.map((c) => (c.id === id ? { ...c, name: trimmed, initials } : c)),
        );
        setGroups((prev) =>
          prev.map((g) => (g.id === id ? { ...g, name: trimmed } : g)),
        );
        if (activeCardFull && selectedCardId === id) {
          setActiveCardFull((prev) => (prev ? { ...prev, name: trimmed } : prev));
        }
        const isGroupTarget = groups.some((g) => g.id === id);
        if (isGroupTarget) {
          if (!String(id).startsWith('group_')) {
            try {
              await updateGroupChat(id, { name: trimmed });
            } catch {
              // ignore
            }
          }
        } else if (!isDemoCardId(id)) {
          try {
            await updateCharacterCard(id, { name: trimmed });
          } catch {
            // ignore
          }
        }
      },
      [setCards, setGroups, activeCardFull, selectedCardId, groups, setActiveCardFull],
    );

  const handleDeleteTag = useCallback(
      async (tagId) => {
        if (tagId == null) return;
        const tid = String(tagId);
        setTags((prev) => prev.filter((t) => String(t.id) !== tid));
        setCards((prev) =>
          prev.map((c) => ({
            ...c,
            tagIds: (c.tagIds || []).map(String).filter((x) => x !== tid),
            tags: (c.tags || []).map(String).filter((x) => x !== tid),
          })),
        );
        setHiddenTagIds((prev) => {
          const next = prev.filter((x) => x !== tid);
          try {
            localStorage.setItem('nexustavern_hidden_tags_v1', JSON.stringify(next));
          } catch {
            // ignore
          }
          return next;
        });
        gallery.removeTagChip?.(tid);
        try {
          await deleteTag(tid);
        } catch {
          // ignore
        }
      },
      [gallery, setCards, setHiddenTagIds, setTags],
    );

  return {
    handleOpenCreateCharacterModal,
    handleCreateCharacter,
    handleImportCharacterFiles,
    handleRenameCard,
    handleDeleteTag,
  };
}
