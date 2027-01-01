import { useCallback } from 'react';
import { duplicateCharacterCard, deleteCharacterCard, deleteCharacterCards, getCardExportUrl, isDemoCardId } from '@core/cards/cardsApi.js';

/**
 * Coordinates guarded card navigation, duplication, export, and deletion.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useCharacterNavigation({ sessionState, library, libraryView, workspaceGuardBridgeRef, retireRestorePointers, recordSessionPointer, setPersonaModalOpen, isCompact, setTimelinesOpen, onNavigateMobileTab, runWithWorkspaceUnsavedGuard, setSheetExpanded, setEditingPromptSelection, setLeftTab, setRightOpen, setRightTab, forgetDeletedCharactersSession, pushToast }) {
  const { selectedCardIdRef, setEditingIntroTarget, setCreateCharacterModalOpen, setSelectedCardId, setCards, setGalleryStatus, onRefreshOpenaiPresetsRef, cards, setGroups, setMultiSelectedIds, selectedCardId, commitLoadedActiveCard, onResetActiveCardChatSessionRef } = sessionState;
  const { loadCardsAndPersonas } = library;
  const { pinnedLayout } = libraryView;

  const handleSelectCard = useCallback(
      (id) => {
        const isChangingCard = Boolean(id && id !== selectedCardIdRef.current);
        const { activeKind, isCardDirty } = workspaceGuardBridgeRef.current;
        const guardKind =
          isChangingCard &&
          (isCardDirty
            ? 'expandedCharacter'
            : activeKind === 'intro' ||
                activeKind === 'createCharacter' ||
                activeKind === 'persona'
              ? activeKind
              : null);

        const proceed = () => {
          retireRestorePointers();
          if (id && id !== selectedCardIdRef.current) {
            setEditingIntroTarget(null);
            if (!isDemoCardId(id)) {
              recordSessionPointer(id, '');
            }
          }
          setCreateCharacterModalOpen(false);
          setPersonaModalOpen(false);
          setSelectedCardId(id);
          if (isCompact) {
            setTimelinesOpen(false);
            onNavigateMobileTab?.('chat');
          }
        };

        if (guardKind) {
          runWithWorkspaceUnsavedGuard(proceed, { targetKind: guardKind });
          return;
        }
        proceed();
      },
      [selectedCardIdRef, workspaceGuardBridgeRef, retireRestorePointers, setCreateCharacterModalOpen, setPersonaModalOpen, setSelectedCardId, isCompact, setEditingIntroTarget, recordSessionPointer, setTimelinesOpen, onNavigateMobileTab, runWithWorkspaceUnsavedGuard],
    );

  const handleGalleryOpenCard = useCallback(
      (id) => {
        const isChangingCard = Boolean(id && id !== selectedCardIdRef.current);
        const { activeKind, isCardDirty } = workspaceGuardBridgeRef.current;
        const guardKind =
          activeKind || (isChangingCard && isCardDirty ? 'expandedCharacter' : null);

        const proceed = () => {
          retireRestorePointers();
          if (id && id !== selectedCardIdRef.current && !isDemoCardId(id)) {
            recordSessionPointer(id, '');
          }
          setSelectedCardId(id);
          setTimelinesOpen(false);
          setSheetExpanded(false);
          setEditingPromptSelection(null);
          setEditingIntroTarget(null);
          setCreateCharacterModalOpen(false);
          setPersonaModalOpen(false);
          if (isCompact) {
            onNavigateMobileTab?.('chat');
          } else {
            setLeftTab('chats');
          }
        };

        if (guardKind) {
          runWithWorkspaceUnsavedGuard(proceed, { targetKind: guardKind });
          return;
        }
        proceed();
      },
      [selectedCardIdRef, workspaceGuardBridgeRef, retireRestorePointers, setSelectedCardId, setTimelinesOpen, setSheetExpanded, setEditingPromptSelection, setEditingIntroTarget, setCreateCharacterModalOpen, setPersonaModalOpen, isCompact, recordSessionPointer, onNavigateMobileTab, setLeftTab, runWithWorkspaceUnsavedGuard],
    );

  const handleExportCard = useCallback((id, format = 'png') => {
      if (!id || isDemoCardId(id)) return;
      const url = getCardExportUrl(id, format);
      const link = document.createElement('a');
      link.href = url;
      link.download = '';
      document.body.appendChild(link);
      link.click();
      link.remove();
    }, []);

  const handleDuplicateCard = useCallback(
      async (id) => {
        if (!id) return;
        if (isDemoCardId(id)) {
          setCards((prev) => {
            const orig = prev.find((c) => c.id === id);
            if (!orig) return prev;
            const cloneId = `c_${Date.now()}`;
            return [
              ...prev,
              {
                ...orig,
                id: cloneId,
                name: `${orig.name} (Copy)`,
                pinned: false,
                fav: false,
              },
            ];
          });
          return;
        }
        setGalleryStatus(`Duplicating ${id}...`);
        try {
          const cloned = await duplicateCharacterCard(id);
          await Promise.all([
            loadCardsAndPersonas(),
            Promise.resolve(onRefreshOpenaiPresetsRef.current?.()),
          ]);
          setGalleryStatus(cloned ? `Duplicated as ${cloned.avatar}` : 'Duplicated');
        } catch (err) {
          setGalleryStatus(`Duplicate failed: ${err.message}`);
        }
      },
      [loadCardsAndPersonas, onRefreshOpenaiPresetsRef, setCards, setGalleryStatus],
    );

  const handleOpenCardSheetFromGallery = useCallback(
      (id) => {
        if (!id) return;
        const isChangingCard = Boolean(id !== selectedCardIdRef.current);
        const { activeKind, isCardDirty } = workspaceGuardBridgeRef.current;
        const guardKind =
          isChangingCard &&
          (isCardDirty
            ? 'expandedCharacter'
            : activeKind === 'intro' ||
                activeKind === 'createCharacter' ||
                activeKind === 'persona'
              ? activeKind
              : null);

        const proceed = () => {
          retireRestorePointers();
          if (isChangingCard) {
            setEditingIntroTarget(null);
            if (!isDemoCardId(id)) {
              recordSessionPointer(id, '');
            }
          }
          setCreateCharacterModalOpen(false);
          setPersonaModalOpen(false);
          setSelectedCardId(id);
          if (isCompact) {
            onNavigateMobileTab?.('card');
          } else {
            setRightOpen(true);
            setRightTab('selected');
          }
        };

        if (guardKind) {
          runWithWorkspaceUnsavedGuard(proceed, { targetKind: guardKind });
          return;
        }
        proceed();
      },
      [selectedCardIdRef, workspaceGuardBridgeRef, retireRestorePointers, setCreateCharacterModalOpen, setPersonaModalOpen, setSelectedCardId, isCompact, setEditingIntroTarget, recordSessionPointer, onNavigateMobileTab, setRightOpen, setRightTab, runWithWorkspaceUnsavedGuard],
    );

  const handleDeleteCard = useCallback(
      async (id, { deleteChats = true, isGroup = false } = {}) => {
        if (!id) return;
        pinnedLayout.bulkUnpinCards([id], { syncServer: false });
        const remainingCards = cards.filter((c) => c.id !== id);
        setCards(remainingCards);
        setGroups((prev) => prev.filter((g) => g.id !== id));
        setMultiSelectedIds((prev) => prev.filter((x) => x !== id));
        forgetDeletedCharactersSession(id);

        if (selectedCardId === id) {
          const nextCardId = remainingCards[0]?.id || '';
          setSelectedCardId(nextCardId);
          commitLoadedActiveCard(null);
          setSheetExpanded(false);
          setEditingPromptSelection(null);
          setEditingIntroTarget(null);
          setLeftTab('characters');
          onResetActiveCardChatSessionRef.current?.();
        }
        if (!isDemoCardId(id)) {
          try {
            if (isGroup) {
              if (!id.startsWith('group_')) {
                await deleteCharacterCards([], { groupIds: [id], deleteChats });
              }
            } else {
              await deleteCharacterCard(id, { deleteChats });
            }
            await Promise.all([
              loadCardsAndPersonas(),
              Promise.resolve(onRefreshOpenaiPresetsRef.current?.()),
            ]);
            pushToast({
              variant: 'info',
              icon: 'trash',
              message: deleteChats
                ? 'Deleted character and its chats'
                : 'Deleted character card (chats kept on disk)',
            });
          } catch (err) {
            pushToast({
              variant: 'error',
              message: `Delete failed: ${err.message}`,
            });
          }
        }
      },
      [pinnedLayout, cards, setCards, setGroups, setMultiSelectedIds, forgetDeletedCharactersSession, selectedCardId, setSelectedCardId, commitLoadedActiveCard, setSheetExpanded, setEditingPromptSelection, setEditingIntroTarget, setLeftTab, onResetActiveCardChatSessionRef, loadCardsAndPersonas, onRefreshOpenaiPresetsRef, pushToast],
    );

  return {
    handleSelectCard,
    handleGalleryOpenCard,
    handleExportCard,
    handleDuplicateCard,
    handleOpenCardSheetFromGallery,
    handleDeleteCard,
  };
}
