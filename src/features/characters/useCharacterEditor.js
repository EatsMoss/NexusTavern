import { useEffect, useCallback, useMemo } from 'react';
import { getAuthorizedAssetUrl } from '@core/api/apiClient.js';
import { updateCharacterCard, replaceCharacterCardFromFile, updateCharacterMeta, updateGroupChat, isDemoCardId } from '@core/cards/cardsApi.js';
import { readFileAsBase64 } from '@core/utils/imageCodec.js';
import { serializeCardEditableSnapshot } from '@core/cards/cardEditorModel.js';
import { resolveIntroEditorTargetData, padIntroMetaArray, toServerIntroMetaPayload } from '@core/cards/cardIntroModel.js';

const EMPTY_CHARACTER_FALLBACK = {
  id: '',
  avatar: '',
  name: 'No Character Selected',
  subtitle: '',
  initials: 'NT',
  thumbnailUrl: null,
  avatarUrl: null,
};
/**
 * Owns editor commands, dirty-state derivation, intro selection, and the unsaved guard.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useCharacterEditor({ sessionState, library, workspaceGuardBridgeRef, sheetExpanded, runWithWorkspaceUnsavedGuard, setTimelinesOpen, setEditingPromptSelection, setPersonaModalOpen, isMobile, setRightOpen, scrollToChatBottom }) {
  const { activeCardFull, cardSaving, setCardSaving, setCardSaveStatus, commitLoadedActiveCard, setActiveCardFull, cleanCardObjRef, setCleanCardSnapshot, setCards, selectedCardId, cards, groups, setGroups, cleanCardSnapshot, editingIntroTarget, setEditingIntroTarget, setCreateCharacterModalOpen } = sessionState;
  const { loadCardsAndPersonas } = library;

  const handleSaveCardToPng = useCallback(async () => {
      if (!activeCardFull || cardSaving) return false;
      setCardSaving(true);
      setCardSaveStatus('Saving card...');
      try {
        const updated = await updateCharacterCard(activeCardFull.avatar, {
          name: activeCardFull.name,
          description: activeCardFull.description,
          first_mes: activeCardFull.first_mes,
          creator_notes: activeCardFull.creator_notes,
          alternate_greetings: activeCardFull.alternate_greetings,
          group_only_greetings: activeCardFull.group_only_greetings,
          personality: activeCardFull.personality,
          scenario: activeCardFull.scenario,
          mes_example: activeCardFull.mes_example,
          system_prompt: activeCardFull.system_prompt,
          post_history_instructions: activeCardFull.post_history_instructions,
          creator: activeCardFull.creator,
          character_version: activeCardFull.character_version,
          nickname: activeCardFull.nickname,
          talkativeness: activeCardFull.talkativeness,
          embeddedTags: Array.isArray(activeCardFull.embeddedTags)
            ? activeCardFull.embeddedTags
            : undefined,
          extensions: activeCardFull.extensions,
          fav: activeCardFull.fav,
        });
        if (updated) {
          commitLoadedActiveCard(updated);
          setCardSaveStatus('Saved to card');
          await loadCardsAndPersonas();
          setTimeout(() => setCardSaveStatus(''), 2500);
          return true;
        }
        return false;
      } catch (err) {
        setCardSaveStatus(`Error: ${err.message}`);
        return false;
      } finally {
        setCardSaving(false);
      }
    }, [activeCardFull, cardSaving, commitLoadedActiveCard, loadCardsAndPersonas, setCardSaveStatus, setCardSaving]);

  const handlePersistCardPatch = useCallback(
      async (patch) => {
        if (!activeCardFull?.avatar || !patch) return;
        const targetAvatar = activeCardFull.avatar;
        setActiveCardFull((prev) =>
          prev && prev.avatar === targetAvatar ? { ...prev, ...patch } : prev,
        );
        if (isDemoCardId(targetAvatar)) return;
        try {
          const updated = await updateCharacterCard(targetAvatar, patch);
          if (updated) {
            if (cleanCardObjRef.current?.avatar === targetAvatar) {
              const nextClean = { ...cleanCardObjRef.current, ...patch };
              cleanCardObjRef.current = nextClean;
              setCleanCardSnapshot(serializeCardEditableSnapshot(nextClean));
            }
            setActiveCardFull((prev) => {
              if (!prev || prev.avatar !== targetAvatar) return prev;
              return {
                ...prev,
                ...patch,
                chatStats: updated.chatStats || prev.chatStats,
                characterMeta: updated.characterMeta || prev.characterMeta,
              };
            });
            await loadCardsAndPersonas();
            setCardSaveStatus('Saved greeting to card');
            setTimeout(() => setCardSaveStatus(''), 2200);
          }
        } catch (err) {
          setCardSaveStatus(`Error: ${err.message}`);
        }
      },
      [activeCardFull?.avatar, cleanCardObjRef, loadCardsAndPersonas, setActiveCardFull, setCardSaveStatus, setCleanCardSnapshot],
    );

  const handleDiscardCardChanges = useCallback(() => {
      if (!cleanCardObjRef.current) return;
      setActiveCardFull(cleanCardObjRef.current);
      setCardSaveStatus('Reverted unsaved changes');
      setTimeout(() => setCardSaveStatus(''), 2000);
    }, [cleanCardObjRef, setActiveCardFull, setCardSaveStatus]);

  const handleToggleSpoilerBlur = useCallback(
      async (nextBlur) => {
        if (!activeCardFull?.avatar) return;
        setActiveCardFull((prev) =>
          prev
            ? {
                ...prev,
                characterMeta: { ...(prev.characterMeta || {}), spoilerBlur: Boolean(nextBlur) },
              }
            : prev,
        );
        try {
          const meta = await updateCharacterMeta(activeCardFull.avatar, {
            spoilerBlur: Boolean(nextBlur),
          });
          if (meta) {
            setActiveCardFull((prev) => (prev ? { ...prev, characterMeta: meta } : prev));
            if (cleanCardObjRef.current?.avatar === activeCardFull.avatar) {
              cleanCardObjRef.current = { ...cleanCardObjRef.current, characterMeta: meta };
            }
          }
        } catch {
          // ignore
        }
      },
      [activeCardFull?.avatar, cleanCardObjRef, setActiveCardFull],
    );

  const handlePickReplaceCardFile = useCallback(
      async (file) => {
        if (!activeCardFull?.avatar || !file) return;
        setCardSaving(true);
        try {
          const fileBase64 = await readFileAsBase64(file);
          const updated = await replaceCharacterCardFromFile(activeCardFull.avatar, { fileBase64 });
          if (updated) {
            commitLoadedActiveCard(updated);
            await loadCardsAndPersonas();
            setCardSaveStatus(`Replaced card from "${file.name}"`);
            setTimeout(() => setCardSaveStatus(''), 2500);
          }
        } catch (err) {
          setCardSaveStatus(`Replace failed: ${err.message}`);
        } finally {
          setCardSaving(false);
        }
      },
      [activeCardFull?.avatar, commitLoadedActiveCard, loadCardsAndPersonas, setCardSaveStatus, setCardSaving],
    );

  const handleUpdateActiveCharacterMeta = useCallback(
      async (patch) => {
        if (!activeCardFull?.avatar || !patch) return;
        const targetAvatar = activeCardFull.avatar;
        if (patch.subtitle !== undefined) {
          const cleanSub = String(patch.subtitle || '').trim().slice(0, 120);
          setCards((prev) =>
            prev.map((c) =>
              c.id === targetAvatar || c.avatar === targetAvatar
                ? { ...c, subtitle: cleanSub }
                : c,
            ),
          );
        }
        setActiveCardFull((prev) => {
          if (!prev) return prev;
          const nextMeta = { ...(prev.characterMeta || {}), ...patch };
          const nextTopSubtitle =
            patch.subtitle !== undefined
              ? String(patch.subtitle || '').trim().slice(0, 120)
              : prev.subtitle;
          if (Array.isArray(patch.introsMeta)) {
            nextMeta.introsMeta = patch.introsMeta.map((im) => ({
              ...im,
              rawPortraitUrl: im?.portraitUrl || null,
              portraitUrl: im?.portraitUrl ? getAuthorizedAssetUrl(im.portraitUrl) : null,
            }));
          }
          if (Array.isArray(patch.groupIntrosMeta)) {
            nextMeta.groupIntrosMeta = patch.groupIntrosMeta.map((im) => ({
              ...im,
              rawPortraitUrl: im?.portraitUrl || null,
              portraitUrl: im?.portraitUrl ? getAuthorizedAssetUrl(im.portraitUrl) : null,
            }));
          }
          return { ...prev, subtitle: nextTopSubtitle, characterMeta: nextMeta };
        });
        try {
          const meta = await updateCharacterMeta(targetAvatar, patch);
          if (meta) {
            setActiveCardFull((prev) =>
              prev
                ? {
                    ...prev,
                    subtitle: String(meta.subtitle || ''),
                    characterMeta: meta,
                  }
                : prev,
            );
            if (cleanCardObjRef.current?.avatar === targetAvatar) {
              cleanCardObjRef.current = {
                ...cleanCardObjRef.current,
                subtitle: String(meta.subtitle || ''),
                characterMeta: meta,
              };
            }
            if (patch.subtitle !== undefined) {
              setCards((prev) =>
                prev.map((c) =>
                  c.id === targetAvatar || c.avatar === targetAvatar
                    ? { ...c, subtitle: String(meta.subtitle || '') }
                    : c,
                ),
              );
            }
          }
        } catch (err) {
          setCardSaveStatus(`Meta error: ${err.message}`);
        }
      },
      [activeCardFull?.avatar, cleanCardObjRef, setActiveCardFull, setCardSaveStatus, setCards],
    );

  const activeGroup = useMemo(
      () => (selectedCardId && Array.isArray(groups) ? groups.find((g) => g.id === selectedCardId) || null : null),
      [selectedCardId, groups],
    );

  const isGroupSelected = Boolean(activeGroup);

  const handleUpdateActiveGroup = useCallback(
      async (patch = {}, targetGroupId = null) => {
        const gid = targetGroupId || activeGroup?.id;
        if (!gid || !patch) return null;
        setGroups((prev) =>
          prev.map((g) => (g.id === gid ? { ...g, ...patch } : g)),
        );
        if (String(gid).startsWith('group_')) return null;
        try {
          const res = await updateGroupChat(gid, patch);
          if (Array.isArray(res?.groups)) {
            setGroups(res.groups);
          } else if (res?.group) {
            setGroups((prev) => prev.map((g) => (g.id === gid ? res.group : g)));
          }
          return res?.group || null;
        } catch (err) {
          setCardSaveStatus(`Group error: ${err.message}`);
          return null;
        }
      },
      [activeGroup?.id, setGroups, setCardSaveStatus],
    );

  const selectedCharacterObj = activeGroup
      ? {
          ...activeGroup,
          isGroup: true,
          avatar: activeGroup.id,
          initials: String(activeGroup.name || 'GR').trim().slice(0, 2).toUpperCase() || 'GR',
        }
      : (selectedCardId && cards.find((c) => c.id === selectedCardId)) || cards[0] || null;

  const hasActiveCharacter = Boolean(selectedCharacterObj && selectedCardId);

  const activeCharacter = selectedCharacterObj || EMPTY_CHARACTER_FALLBACK;

  const isActiveCardInGroup = Boolean(
      activeGroup &&
        activeCardFull?.avatar &&
        (activeCardFull.avatar === activeGroup.scenarioCard ||
          (Array.isArray(activeGroup.members) && activeGroup.members.includes(activeCardFull.avatar))),
    );

  const matchedActiveCardFull =
      activeCardFull && (activeCardFull.avatar === selectedCardId || isActiveCardInGroup)
        ? activeCardFull
        : null;

  const isActiveCardDirty = Boolean(
      activeCardFull &&
        cleanCardSnapshot &&
        serializeCardEditableSnapshot(activeCardFull) !== cleanCardSnapshot,
    );

  const resolvedEditingIntro = useMemo(
      () => resolveIntroEditorTargetData(matchedActiveCardFull, editingIntroTarget),
      [matchedActiveCardFull, editingIntroTarget],
    );

  useEffect(() => {
      if (editingIntroTarget && matchedActiveCardFull && !resolvedEditingIntro) {
        setEditingIntroTarget(null);
      }
    }, [editingIntroTarget, matchedActiveCardFull, resolvedEditingIntro, setEditingIntroTarget]);

  const handleOpenIntroEditor = useCallback(
      (nextTarget, opts) => {
        const skip = Boolean(opts && typeof opts === 'object' && opts.skipGuard);
        const isSameIntro =
          Boolean(nextTarget && editingIntroTarget) &&
          nextTarget.cardId === editingIntroTarget.cardId &&
          nextTarget.kind === editingIntroTarget.kind &&
          nextTarget.index === editingIntroTarget.index;
        if (isSameIntro) return;

        const curKind = workspaceGuardBridgeRef.current.activeKind;
        const targetKind =
          nextTarget && sheetExpanded
            ? curKind === 'expandedCharacter'
              ? null
              : curKind
            : curKind;

        runWithWorkspaceUnsavedGuard(
          () => {
            if (nextTarget) {
              setTimelinesOpen(false);
              setEditingPromptSelection(null);
              setCreateCharacterModalOpen(false);
              setPersonaModalOpen(false);
              if (isMobile) {
                setRightOpen(false);
              }
              setEditingIntroTarget(nextTarget);
            } else {
              setEditingIntroTarget(null);
              if (!sheetExpanded) {
                scrollToChatBottom();
              }
            }
          },
          { skipGuard: skip, targetKind },
        );
      },
      [editingIntroTarget, workspaceGuardBridgeRef, sheetExpanded, runWithWorkspaceUnsavedGuard, setTimelinesOpen, setEditingPromptSelection, setCreateCharacterModalOpen, setPersonaModalOpen, isMobile, setEditingIntroTarget, setRightOpen, scrollToChatBottom],
    );

  const handleSaveEditedIntro = useCallback(
      ({ kind, index, title, text, rawPortraitUrl, portraitUrl }) => {
        if (!activeCardFull) return;
        if (kind === 'group') {
          const curGroup = Array.isArray(activeCardFull.group_only_greetings)
            ? activeCardFull.group_only_greetings.map((g) => String(g ?? ''))
            : [];
          const curMeta = padIntroMetaArray(
            activeCardFull.characterMeta?.groupIntrosMeta,
            curGroup.length,
          );
          const nextTexts = curGroup.map((t, i) => (i === index ? text : t));
          const nextMeta = curMeta.map((m, i) =>
            i === index ? { title, rawPortraitUrl, portraitUrl } : m,
          );
          handlePersistCardPatch({ group_only_greetings: nextTexts });
          handleUpdateActiveCharacterMeta({
            groupIntrosMeta: toServerIntroMetaPayload(nextMeta.slice(0, nextTexts.length)),
          });
          return;
        }

        const curStd = [
          String(activeCardFull.first_mes ?? ''),
          ...(Array.isArray(activeCardFull.alternate_greetings)
            ? activeCardFull.alternate_greetings.map((g) => String(g ?? ''))
            : []),
        ];
        const curMeta = padIntroMetaArray(
          activeCardFull.characterMeta?.introsMeta,
          curStd.length,
        );
        const nextTexts = curStd.map((t, i) => (i === index ? text : t));
        const safeTexts = nextTexts.length > 0 ? nextTexts : [''];
        const [nextFirst, ...nextAlts] = safeTexts;
        const nextMeta = curMeta.map((m, i) =>
          i === index ? { title, rawPortraitUrl, portraitUrl } : m,
        );
        handlePersistCardPatch({
          first_mes: nextFirst,
          alternate_greetings: nextAlts,
        });
        handleUpdateActiveCharacterMeta({
          introsMeta: toServerIntroMetaPayload(nextMeta.slice(0, safeTexts.length)),
        });
      },
      [activeCardFull, handlePersistCardPatch, handleUpdateActiveCharacterMeta],
    );

  return {
    handleSaveCardToPng,
    handlePersistCardPatch,
    handleDiscardCardChanges,
    handleToggleSpoilerBlur,
    handlePickReplaceCardFile,
    handleUpdateActiveCharacterMeta,
    selectedCharacterObj,
    activeGroup,
    isGroupSelected,
    handleUpdateActiveGroup,
    hasActiveCharacter,
    activeCharacter,
    matchedActiveCardFull,
    isActiveCardDirty,
    resolvedEditingIntro,
    handleOpenIntroEditor,
    handleSaveEditedIntro,
  };
}
