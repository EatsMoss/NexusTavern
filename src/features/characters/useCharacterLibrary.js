import { useCallback } from 'react';
import { fetchCharacterSummaries, fetchPersonas, fetchTags, fetchGroups, fetchAvailableWorlds, isDemoCardId, applyCardChatSummaryPatch } from '@core/cards/cardsApi.js';
import { isStarterOnlyLibrary } from '@core/session/useSessionBoot.js';

/**
 * Loads library summaries, tags, groups, and personas and updates chat summaries.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useCharacterLibrary({ sessionState, consumeRestoredCardAvatar, pushToast }) {
  const { setLoadingCards, setWorlds, setCards, setTags, setSelectedCardId, setGroups, onPersonasLoadedRef, setActiveCardFull } = sessionState;

  const loadCardsAndPersonas = useCallback(async ({ beforeSelect = null, skipWorlds = false } = {}) => {
      setLoadingCards(true);
      try {
        const [charRes, personaRes, tagRes, groupRes, worldsList] = await Promise.all([
          fetchCharacterSummaries(),
          fetchPersonas(),
          fetchTags().catch(() => ({ tags: [], tagMap: {} })),
          fetchGroups().catch(() => ({ count: 0, groups: [] })),
          skipWorlds ? Promise.resolve(null) : fetchAvailableWorlds().catch(() => []),
        ]);
        if (beforeSelect) {
          await beforeSelect;
        }
        if (worldsList !== null) {
          setWorlds(Array.isArray(worldsList) ? worldsList : []);
        }
        const loadedChars = Array.isArray(charRes?.characters) ? charRes.characters : [];
        const loadedGroups = Array.isArray(groupRes?.groups) ? groupRes.groups : [];
        setCards(loadedChars);
        setGroups(loadedGroups);
        setTags(Array.isArray(tagRes?.tags) ? tagRes.tags : []);

        const allSelectable = [...loadedChars, ...loadedGroups];
        let chosenBootCardId = '';
        if (allSelectable.length > 0) {
          const validRestoredAvatar = consumeRestoredCardAvatar(allSelectable);
          chosenBootCardId = validRestoredAvatar || allSelectable[0].id;
          setSelectedCardId((prev) => {
            if (validRestoredAvatar) {
              return validRestoredAvatar;
            }
            return allSelectable.some((c) => c.id === prev) ? prev : allSelectable[0].id;
          });
        } else {
          setSelectedCardId('');
        }

        const loadedPersonas = Array.isArray(personaRes?.personas) ? personaRes.personas : [];
        onPersonasLoadedRef.current?.(personaRes);

        return {
          count: loadedChars.length,
          personasCount: loadedPersonas.length,
          isStarterLibrary: isStarterOnlyLibrary({
            cards: loadedChars,
            personas: loadedPersonas,
          }),
          selectedId: chosenBootCardId,
        };
      } catch (err) {
        const msg =
          err?.status === 401
            ? 'Remote device is not paired (or QR key changed). Copy or scan the active pairing link from your PC.'
            : `Failed to load library: ${err?.message || 'Connection error'}`;
        pushToast?.({
          variant: 'error',
          duration: 9000,
          message: msg,
        });
        return { count: 0, personasCount: 0, selectedId: '' };
      } finally {
        setLoadingCards(false);
      }
    }, [consumeRestoredCardAvatar, onPersonasLoadedRef, pushToast, setCards, setGroups, setLoadingCards, setSelectedCardId, setTags, setWorlds]);

  const patchCardChatSummary = useCallback((cardId, patch) => {
      if (!cardId || !patch || isDemoCardId(cardId)) return;
      setCards((prev) => applyCardChatSummaryPatch(prev, cardId, patch));
      setGroups((prev) => applyCardChatSummaryPatch(prev, cardId, patch));
      setActiveCardFull((prev) => {
        if (!prev || prev.avatar !== cardId) return prev;
        const prevStats = prev.chatStats || {};
        const nextChatsCount =
          patch.chatsCount !== undefined
            ? Math.max(0, Number(patch.chatsCount) || 0)
            : (prevStats.chatsCount ?? 0);
        const nextPreview =
          patch.latestChatPreview !== undefined
            ? String(patch.latestChatPreview || '')
            : (prevStats.latestChatPreview ?? '');
        const nextSender =
          patch.latestChatSender !== undefined
            ? String(patch.latestChatSender || '')
            : (prevStats.latestChatSender ?? '');
        const nextIsUser =
          patch.latestChatIsUser !== undefined
            ? Boolean(patch.latestChatIsUser)
            : Boolean(prevStats.latestChatIsUser);
        const nextMtime =
          patch.latestChatMtime !== undefined
            ? patch.latestChatMtime
            : (prevStats.latestChatMtime ?? null);

        if (
          prevStats.chatsCount === nextChatsCount &&
          (prevStats.latestChatPreview ?? '') === nextPreview &&
          (prevStats.latestChatSender ?? '') === nextSender &&
          Boolean(prevStats.latestChatIsUser) === nextIsUser &&
          (prevStats.latestChatMtime ?? null) === nextMtime
        ) {
          return prev;
        }

        return {
          ...prev,
          chatStats: {
            ...prevStats,
            chatsCount: nextChatsCount,
            latestChatPreview: nextPreview,
            latestChatSender: nextSender,
            latestChatIsUser: nextIsUser,
            latestChatMtime: nextMtime,
          },
        };
      });
    }, [setActiveCardFull, setCards, setGroups]);

  return {
    loadCardsAndPersonas,
    patchCardChatSummary,
  };
}
