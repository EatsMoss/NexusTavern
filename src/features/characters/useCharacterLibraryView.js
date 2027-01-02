import { useCallback, useMemo } from 'react';
import { updateCharacterCard, createTag, renameTag, bulkSetCardTags, updateGroupChat, isDemoCardId } from '@core/cards/cardsApi.js';
import { serializeCardEditableSnapshot } from '@core/cards/cardEditorModel.js';
import { usePinnedLayout } from './usePinnedLayout.js';
import { filterCards, filterPinnedEntries, sortCards } from './tagFilters.js';

/**
 * Filters the library and coordinates pinned folders and tag operations.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useCharacterLibraryView({ sessionState, isMobile }) {
  const { groups, setGroups, cards, setCards, activeCardFull, setActiveCardFull, cleanCardObjRef, setCleanCardSnapshot, setHiddenTagIds, tags, hiddenTagIds, gallery, setTags, multiSelectedIds } = sessionState;

  const handleGalleryTogglePin = useCallback(
      async (id, forcePin) => {
        const targetGroup = groups.find((g) => g.id === id);
        if (targetGroup) {
          const nextPinned = forcePin !== undefined ? Boolean(forcePin) : !targetGroup.pinned;
          if (Boolean(targetGroup.pinned) === nextPinned && Boolean(targetGroup.fav) === nextPinned) {
            return;
          }
          setGroups((prev) =>
            prev.map((g) => (g.id === id ? { ...g, pinned: nextPinned, fav: nextPinned } : g)),
          );
          if (!String(id).startsWith('group_')) {
            try {
              await updateGroupChat(id, { fav: nextPinned });
            } catch {
              setGroups((prev) =>
                prev.map((g) => (g.id === id ? { ...g, pinned: !nextPinned, fav: !nextPinned } : g)),
              );
            }
          }
          return;
        }

        const target = cards.find((c) => c.id === id);
        if (!target) return;
        const nextPinned = forcePin !== undefined ? Boolean(forcePin) : !target.pinned;
        if (Boolean(target.pinned) === nextPinned && Boolean(target.fav) === nextPinned) {
          return;
        }

        setCards((prev) =>
          prev.map((c) => (c.id === id ? { ...c, pinned: nextPinned, fav: nextPinned } : c)),
        );

        if (!isDemoCardId(id)) {
          try {
            await updateCharacterCard(id, { fav: nextPinned });
          } catch {
            setCards((prev) =>
              prev.map((c) => (c.id === id ? { ...c, pinned: !nextPinned, fav: !nextPinned } : c)),
            );
          }
        }
      },
      [cards, groups, setCards, setGroups],
    );

  const handleToggleActiveCardPin = useCallback(() => {
      if (!activeCardFull) return;
      const nextFav = !(activeCardFull.fav || activeCardFull.pinned);
      setActiveCardFull((prev) =>
        prev ? { ...prev, fav: nextFav, pinned: nextFav } : prev,
      );
      if (cleanCardObjRef.current?.avatar === activeCardFull.avatar) {
        cleanCardObjRef.current = {
          ...cleanCardObjRef.current,
          fav: nextFav,
          pinned: nextFav,
        };
        setCleanCardSnapshot(serializeCardEditableSnapshot(cleanCardObjRef.current));
      }
      handleGalleryTogglePin(activeCardFull.avatar || activeCardFull.id, nextFav);
    }, [activeCardFull, cleanCardObjRef, handleGalleryTogglePin, setActiveCardFull, setCleanCardSnapshot]);

  const handleToggleTagHidden = useCallback((tagId) => {
      const id = String(tagId);
      setHiddenTagIds((prev) => {
        const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
        try {
          localStorage.setItem('nexustavern_hidden_tags_v1', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    }, [setHiddenTagIds]);

  const tagNameById = useMemo(() => {
      const map = new Map();
      for (const t of tags) map.set(String(t.id), String(t.name || ''));
      return map;
    }, [tags]);

  const hiddenTagSet = useMemo(
      () => new Set((hiddenTagIds || []).map(String)),
      [hiddenTagIds],
    );

  const visibleGalleryCards = useMemo(() => {
      const combined = [...cards, ...groups];
      const nonHidden =
        hiddenTagSet.size === 0
          ? combined
          : combined.filter(
              (card) => !(card.tagIds || card.tags || []).some((tid) => hiddenTagSet.has(String(tid))),
            );
      const filtered = filterCards(nonHidden, {
        query: gallery.query,
        chipState: gallery.chipState,
        tagNameById,
      });
      return sortCards(filtered, gallery.sortMode);
    }, [cards, groups, hiddenTagSet, gallery.query, gallery.chipState, tagNameById, gallery.sortMode]);

  const visibleGalleryGroups = useMemo(() => {
      const nonHidden =
        hiddenTagSet.size === 0
          ? groups
          : groups.filter(
              (grp) => !(grp.tagIds || grp.tags || []).some((tid) => hiddenTagSet.has(String(tid))),
            );
      const filtered = filterCards(nonHidden, {
        query: gallery.query,
        chipState: gallery.chipState,
        tagNameById,
      });
      return sortCards(filtered, gallery.sortMode);
    }, [groups, hiddenTagSet, gallery.query, gallery.chipState, tagNameById, gallery.sortMode]);

  const handleAssignTagToCard = useCallback(async (cardId, tagId) => {
      if (!cardId || tagId == null) return;
      const tid = String(tagId);
      setCards((prev) =>
        prev.map((c) => {
          if (c.id !== cardId) return c;
          const existing = (c.tagIds || []).map(String);
          if (existing.includes(tid)) return c;
          return { ...c, tagIds: [...existing, tid] };
        }),
      );
      if (!isDemoCardId(cardId)) {
        try {
          await bulkSetCardTags([cardId], tid, 'add');
        } catch {
          // ignore
        }
      }
    }, [setCards]);

  const handleRemoveTagFromCard = useCallback(async (cardId, tagId) => {
      if (!cardId || tagId == null) return;
      const tid = String(tagId);
      setCards((prev) =>
        prev.map((c) => {
          if (c.id !== cardId) return c;
          return { ...c, tagIds: (c.tagIds || []).map(String).filter((x) => x !== tid) };
        }),
      );
      if (!isDemoCardId(cardId)) {
        try {
          await bulkSetCardTags([cardId], tid, 'remove');
        } catch {
          // ignore
        }
      }
    }, [setCards]);

  const handleCreateTag = useCallback(async (rawName) => {
      const trimmed = String(rawName || '').trim();
      if (!trimmed) return;
      try {
        const res = await createTag(trimmed);
        if (Array.isArray(res?.tags) && res.tags.length > 0) {
          setTags(res.tags);
          return;
        }
      } catch {
        // Fallback to local state when server is unreachable
      }
      setTags((prev) => {
        if (prev.some((t) => String(t.name || '').toLowerCase() === trimmed.toLowerCase())) {
          return prev;
        }
        return [...prev, { id: `tag_${Date.now()}`, name: trimmed }];
      });
    }, [setTags]);

  const handleRenameTagFolder = useCallback(async (tagId, newName) => {
      if (tagId == null || !newName) return;
      const tid = String(tagId);
      setTags((prev) => prev.map((t) => (String(t.id) === tid ? { ...t, name: newName } : t)));
      try {
        await renameTag(tid, newName);
      } catch {
        // ignore
      }
    }, [setTags]);

  const pinnableItems = useMemo(() => [...cards, ...groups], [cards, groups]);

  const pinnedLayout = usePinnedLayout({
      cards: pinnableItems,
      tags,
      hiddenTagIds,
      onSyncCardPinServer: handleGalleryTogglePin,
      onAssignTagToCard: handleAssignTagToCard,
      onRemoveTagFromCard: handleRemoveTagFromCard,
      onRenameTag: handleRenameTagFolder,
    });

  const visibleSelectableIds = useMemo(() => {
      const isSplit = Boolean(gallery.splitView && !isMobile);
      const collectPinnedIds = (entriesList) => {
        const ids = [];
        const seen = new Set();
        for (const entry of entriesList || []) {
          if (entry.type === 'item' && entry.card?.id && !seen.has(entry.card.id)) {
            seen.add(entry.card.id);
            ids.push(entry.card.id);
          } else if (entry.type === 'folder' && Array.isArray(entry.items)) {
            for (const member of entry.items) {
              if (member?.id && !seen.has(member.id)) {
                seen.add(member.id);
                ids.push(member.id);
              }
            }
          }
        }
        return ids;
      };

      const visiblePinned = filterPinnedEntries(pinnedLayout.resolvedEntries || [], {
        query: gallery.query,
        chipState: gallery.chipState,
        entityFilter: gallery.entityFilter,
        isSplitMode: isSplit,
        tagNameById,
      });

      if (!isSplit && gallery.entityFilter === 'pinned') {
        return collectPinnedIds(visiblePinned);
      }

      const mainIds =
        gallery.entityFilter === 'groups'
          ? visibleGalleryGroups.map((g) => g.id)
          : gallery.entityFilter === 'tags'
            ? []
            : visibleGalleryCards.map((c) => c.id);

      if (!isSplit) {
        return mainIds;
      }

      return Array.from(new Set([...collectPinnedIds(visiblePinned), ...mainIds]));
    }, [
      isMobile,
      gallery.splitView,
      gallery.entityFilter,
      gallery.query,
      gallery.chipState,
      tagNameById,
      visibleGalleryCards,
      visibleGalleryGroups,
      pinnedLayout.resolvedEntries,
    ]);

  const allResultsSelected = useMemo(() => {
      if (visibleSelectableIds.length === 0) return false;
      const selectedSet = new Set(multiSelectedIds);
      return visibleSelectableIds.every((id) => selectedSet.has(id));
    }, [visibleSelectableIds, multiSelectedIds]);

  return {
    handleGalleryTogglePin,
    handleToggleActiveCardPin,
    handleToggleTagHidden,
    visibleGalleryCards,
    visibleGalleryGroups,
    handleCreateTag,
    handleRenameTagFolder,
    pinnedLayout,
    visibleSelectableIds,
    allResultsSelected,
  };
}
