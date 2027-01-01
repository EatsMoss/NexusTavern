import { useCallback } from 'react';
import { fetchCharacterCard, createTag, bulkSetCardTags, convertCardToPersona, importEmbeddedCardTags, updateCharacterLoreBindings, importEmbeddedCardLore, isDemoCardId } from '@core/cards/cardsApi.js';
import { serializeCardEditableSnapshot } from '@core/cards/cardEditorModel.js';
import { mergeCardLoreBindings } from '@core/cards/cardLoreBindings.js';

/**
 * Updates card tags, lore bindings, and persona conversion while preserving the draft.
 * Dependencies and returned commands are explicit; no global workspace store.
 * @param {import('./characterWorkspaceContracts.js').CharacterBindingContext} context Shared draft and library owner.
 */
export function useCharacterBindings({ sessionState, library }) {
  const { activeCardFull, onPersonasUpdatedRef, setCardSaveStatus, tags, setActiveCardFull, setCards, setBusyLinksAction, setTags, commitLoadedActiveCard, selectedCardIdRef, cleanCardObjRef, setCleanCardSnapshot, setWorlds } = sessionState;
  const { loadCardsAndPersonas } = library;

  const handleConvertActiveCardToPersona = useCallback(async () => {
      if (!activeCardFull?.avatar) return;
      try {
        const res = await convertCardToPersona(activeCardFull.avatar);
        if (Array.isArray(res?.personas)) {
          onPersonasUpdatedRef.current?.(res.personas);
        }
        setCardSaveStatus(
          `Converted to persona "${res?.createdPersonaAvatar || activeCardFull.name}"`,
        );
        setTimeout(() => setCardSaveStatus(''), 3000);
      } catch (err) {
        setCardSaveStatus(`Convert failed: ${err.message}`);
      }
    }, [activeCardFull?.avatar, activeCardFull?.name, onPersonasUpdatedRef, setCardSaveStatus]);

  const handleAssignTagOnActiveCard = useCallback(
      async (tagId) => {
        if (!activeCardFull?.avatar || tagId == null) return;
        const tid = String(tagId);
        const cardId = activeCardFull.avatar;
        const tagObj = tags.find((t) => String(t.id) === tid);
        setActiveCardFull((prev) => {
          if (!prev) return prev;
          const nextIds = Array.from(new Set([...(prev.tagIds || []).map(String), tid]));
          const nextNames = tagObj?.name
            ? Array.from(new Set([...(prev.tags || []), tagObj.name]))
            : prev.tags || [];
          return { ...prev, tagIds: nextIds, tags: nextNames };
        });
        setCards((prev) =>
          prev.map((c) => {
            if (c.id !== cardId) return c;
            const existing = (c.tagIds || []).map(String);
            return existing.includes(tid) ? c : { ...c, tagIds: [...existing, tid] };
          }),
        );
        if (!isDemoCardId(cardId)) {
          try {
            await bulkSetCardTags([cardId], tid, 'add');
          } catch {
            // ignore
          }
        }
        await loadCardsAndPersonas();
      },
      [activeCardFull?.avatar, tags, setActiveCardFull, setCards, loadCardsAndPersonas],
    );

  const handleRemoveTagOnActiveCard = useCallback(
      async (tagId) => {
        if (!activeCardFull?.avatar || tagId == null) return;
        const tid = String(tagId);
        const cardId = activeCardFull.avatar;
        const tagObj = tags.find((t) => String(t.id) === tid);
        setActiveCardFull((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            tagIds: (prev.tagIds || []).map(String).filter((x) => x !== tid),
            tags: tagObj?.name
              ? (prev.tags || []).filter((n) => n !== tagObj.name)
              : prev.tags || [],
          };
        });
        setCards((prev) =>
          prev.map((c) =>
            c.id !== cardId
              ? c
              : { ...c, tagIds: (c.tagIds || []).map(String).filter((x) => x !== tid) },
          ),
        );
        if (!isDemoCardId(cardId)) {
          try {
            await bulkSetCardTags([cardId], tid, 'remove');
          } catch {
            // ignore
          }
        }
        await loadCardsAndPersonas();
      },
      [activeCardFull?.avatar, tags, setActiveCardFull, setCards, loadCardsAndPersonas],
    );

  const handleCreateAndAssignTagOnActiveCard = useCallback(
      async (rawName) => {
        const clean = String(rawName || '').trim();
        if (!activeCardFull?.avatar || !clean) return;
        setBusyLinksAction(true);
        try {
          const created = await createTag(clean);
          const updatedTags = created?.tags || [];
          setTags(updatedTags);
          const match = updatedTags.find(
            (t) => String(t.name || '').toLowerCase() === clean.toLowerCase(),
          );
          if (match) {
            await bulkSetCardTags([activeCardFull.avatar], match.id, 'add');
            const fresh = await fetchCharacterCard(activeCardFull.avatar);
            if (fresh) {
              commitLoadedActiveCard(fresh);
            }
            await loadCardsAndPersonas();
          }
        } catch (err) {
          setCardSaveStatus(`Tag error: ${err.message}`);
        } finally {
          setBusyLinksAction(false);
        }
      },
      [activeCardFull?.avatar, commitLoadedActiveCard, loadCardsAndPersonas, setBusyLinksAction, setCardSaveStatus, setTags],
    );

  const handleImportEmbeddedTagsOnActiveCard = useCallback(async () => {
      if (!activeCardFull?.avatar) return;
      setBusyLinksAction(true);
      try {
        const res = await importEmbeddedCardTags(activeCardFull.avatar);
        if (Array.isArray(res?.tags)) setTags(res.tags);
        if (res?.card) {
          commitLoadedActiveCard(res.card);
        }
        await loadCardsAndPersonas();
        setCardSaveStatus('Imported embedded tags');
        setTimeout(() => setCardSaveStatus(''), 2200);
      } catch (err) {
        setCardSaveStatus(`Import tags error: ${err.message}`);
      } finally {
        setBusyLinksAction(false);
      }
    }, [activeCardFull?.avatar, commitLoadedActiveCard, loadCardsAndPersonas, setBusyLinksAction, setCardSaveStatus, setTags]);

  const applySavedLoreBindings = useCallback((savedCard) => {
      if (!savedCard || selectedCardIdRef.current !== savedCard.avatar) return;
      setActiveCardFull((prev) => mergeCardLoreBindings(prev, savedCard));
      if (cleanCardObjRef.current?.avatar === savedCard.avatar) {
        const clean = mergeCardLoreBindings(cleanCardObjRef.current, savedCard);
        cleanCardObjRef.current = clean;
        setCleanCardSnapshot(serializeCardEditableSnapshot(clean));
      }
    }, [cleanCardObjRef, selectedCardIdRef, setActiveCardFull, setCleanCardSnapshot]);

  const handleChangePrimaryWorld = useCallback(
      async (worldName) => {
        if (!activeCardFull?.avatar) return;
        setBusyLinksAction(true);
        try {
          const updated = await updateCharacterLoreBindings(activeCardFull.avatar, {
            primaryWorld: worldName || '',
          });
          if (updated) {
            applySavedLoreBindings(updated);
          }
          setCardSaveStatus(
            worldName ? `Primary world set to "${worldName}"` : 'Cleared primary world',
          );
          setTimeout(() => setCardSaveStatus(''), 2000);
        } catch (err) {
          setCardSaveStatus(`Lore error: ${err.message}`);
        } finally {
          setBusyLinksAction(false);
        }
      },
      [activeCardFull?.avatar, applySavedLoreBindings, setBusyLinksAction, setCardSaveStatus],
    );

  const handleUpdateAuxWorlds = useCallback(
      async (nextBooks) => {
        if (!activeCardFull?.avatar) return;
        setBusyLinksAction(true);
        try {
          const updated = await updateCharacterLoreBindings(activeCardFull.avatar, {
            extraBooks: nextBooks,
          });
          if (updated) {
            applySavedLoreBindings(updated);
          }
        } catch (err) {
          setCardSaveStatus(`Aux lore error: ${err.message}`);
        } finally {
          setBusyLinksAction(false);
        }
      },
      [activeCardFull?.avatar, applySavedLoreBindings, setBusyLinksAction, setCardSaveStatus],
    );

  const handleToggleWorldOnCharacter = useCallback(
      async (avatar, worldName, nextBound) => {
        if (!avatar) return false;
        const cleanWorld = String(worldName || '').trim();
        if (!cleanWorld) return false;
        const targetLower = cleanWorld.toLowerCase();

        setBusyLinksAction(true);
        try {
          const targetCard = activeCardFull?.avatar === avatar
            ? activeCardFull : await fetchCharacterCard(avatar);
          if (!targetCard) return false;
          const curPrimary = String(targetCard.extensions?.world || '').trim();
          const curAux = Array.isArray(targetCard.auxWorlds) ? targetCard.auxWorlds : [];
          const isPrimaryMatch = curPrimary.toLowerCase() === targetLower;
          const isAuxMatch = curAux.some((x) => String(x || '').trim().toLowerCase() === targetLower);
          const currentlyBound = isPrimaryMatch || isAuxMatch;
          const desired = typeof nextBound === 'boolean' ? nextBound : !currentlyBound;

          let payload;
          if (desired) {
            const nextAux = isAuxMatch ? curAux : [...curAux, cleanWorld];
            payload = { extraBooks: nextAux };
          } else {
            const nextAux = curAux.filter(
              (x) => String(x || '').trim().toLowerCase() !== targetLower,
            );
            payload = {
              extraBooks: nextAux,
              ...(isPrimaryMatch ? { primaryWorld: '' } : {}),
            };
          }
          const updated = await updateCharacterLoreBindings(avatar, payload);
          if (updated && activeCardFull?.avatar === avatar) {
            applySavedLoreBindings(updated);
          }
          return true;
        } catch (err) {
          setCardSaveStatus(`Lore error: ${err.message}`);
          return false;
        } finally {
          setBusyLinksAction(false);
        }
      },
      [activeCardFull, applySavedLoreBindings, setBusyLinksAction, setCardSaveStatus],
    );

  const handleToggleWorldOnActiveCard = useCallback(
      (worldName, nextBound) =>
        handleToggleWorldOnCharacter(activeCardFull?.avatar, worldName, nextBound),
      [activeCardFull?.avatar, handleToggleWorldOnCharacter],
    );

  const handleImportEmbeddedLoreOnActiveCard = useCallback(async () => {
      if (!activeCardFull?.avatar) return;
      setBusyLinksAction(true);
      try {
        const res = await importEmbeddedCardLore(activeCardFull.avatar);
        if (Array.isArray(res?.worlds)) setWorlds(res.worlds);
        if (res?.card) {
          applySavedLoreBindings(res.card);
        }
        setCardSaveStatus(`Extracted "${res?.worldName}" (${res?.entriesCount} entries)`);
        setTimeout(() => setCardSaveStatus(''), 2500);
        return res;
      } catch (err) {
        setCardSaveStatus(`Import lore error: ${err.message}`);
        return null;
      } finally {
        setBusyLinksAction(false);
      }
    }, [activeCardFull?.avatar, applySavedLoreBindings, setBusyLinksAction, setCardSaveStatus, setWorlds]);

  return {
    handleConvertActiveCardToPersona,
    handleAssignTagOnActiveCard,
    handleRemoveTagOnActiveCard,
    handleCreateAndAssignTagOnActiveCard,
    handleImportEmbeddedTagsOnActiveCard,
    handleChangePrimaryWorld,
    handleUpdateAuxWorlds,
    handleToggleWorldOnCharacter,
    handleToggleWorldOnActiveCard,
    handleImportEmbeddedLoreOnActiveCard,
  };
}
