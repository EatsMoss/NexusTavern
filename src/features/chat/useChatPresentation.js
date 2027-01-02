import { useEffect, useMemo } from 'react';
import { toChatPortraitUrl, deriveCardChatSummaryPatch } from '@core/cards/cardsApi.js';

/**
 * Derives committed character, portrait, and user-message presentation without navigation.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useChatPresentation({ sessionState, hasActiveCharacter, selectedCardId, cards, groups = [], activeCharacter, patchCardChatSummary, activeCardFull, matchedActiveCardFull }) {
  const { loadingCardAndChats, committedChatCardId, loadingChat, loadedSessionRef, activeChatFile, chatFiles, chatListMeta, messages, chatMetaStats, activeChatPortraitUrl } = sessionState;

  const isSwitchingCharacter = Boolean(
      hasActiveCharacter && (loadingCardAndChats || committedChatCardId !== selectedCardId),
    );

  const committedGroupObj =
      (committedChatCardId && Array.isArray(groups) && groups.find((g) => g.id === committedChatCardId)) || null;

  const committedCharacterObj = committedGroupObj
      ? {
          ...committedGroupObj,
          isGroup: true,
          avatar: committedGroupObj.id,
          initials: String(committedGroupObj.name || 'GR').trim().slice(0, 2).toUpperCase() || 'GR',
        }
      : (committedChatCardId && cards.find((c) => c.id === committedChatCardId)) || null;

  const chatDisplayCharacter = isSwitchingCharacter
      ? activeCharacter
      : committedCharacterObj || activeCharacter;

  useEffect(() => {
      if (
        !committedChatCardId ||
        committedChatCardId !== selectedCardId ||
        loadingCardAndChats ||
        loadingChat
      ) {
        return;
      }
      const sessionSnap = loadedSessionRef.current;
      if (
        !sessionSnap ||
        sessionSnap.cardId !== committedChatCardId ||
        (sessionSnap.chatFile || '') !== (activeChatFile || '')
      ) {
        return;
      }

      if (!activeChatFile) {
        if (chatFiles.length === 0 && !chatListMeta.hasMore) {
          patchCardChatSummary(
            committedChatCardId,
            deriveCardChatSummaryPatch({ chatsCount: 0, chats: [] }),
          );
        }
        return;
      }

      for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (messages[i]?.isStreaming) return;
      }

      const liveChatsCount = Math.max(
        Number(chatListMeta.totalChats || 0),
        chatFiles.length,
        1,
      );
      const effectiveChatsCount = chatListMeta.hasMore
        ? Math.max(Number(committedCharacterObj?.chatsCount ?? 0), liveChatsCount)
        : liveChatsCount;
      const effectiveTotalMessages = Math.max(
        Number(chatMetaStats.totalMessages || 0),
        messages.length,
      );
      const derived = deriveCardChatSummaryPatch({
        chatsCount: effectiveChatsCount,
        chats: chatFiles,
        activeChatFile,
        activeMessages: messages,
        activeTotalMessages: effectiveTotalMessages,
      });

      const patch = {
        chatsCount: derived.chatsCount,
        ...(derived.latestChatPreview
          ? {
              latestChatPreview: derived.latestChatPreview,
              latestChatSender: derived.latestChatSender,
              latestChatIsUser: derived.latestChatIsUser,
            }
          : {}),
        ...(derived.latestChatMessageCount !== undefined
          ? { latestChatMessageCount: derived.latestChatMessageCount }
          : {}),
        ...(derived.latestChatMtime ? { latestChatMtime: derived.latestChatMtime } : {}),
        ...(derived.latestChatLastMessageAt
          ? { latestChatLastMessageAt: derived.latestChatLastMessageAt }
          : {}),
      };

      patchCardChatSummary(committedChatCardId, patch);
    }, [committedChatCardId, committedCharacterObj?.chatsCount, selectedCardId, loadingCardAndChats, loadingChat, activeChatFile, messages, chatMetaStats.totalMessages, chatFiles, chatListMeta.totalChats, chatListMeta.hasMore, patchCardChatSummary, loadedSessionRef]);

  const visibleUserMessageCount = useMemo(
      () => messages.reduce((acc, m) => (m?.isUser ? acc + 1 : acc), 0),
      [messages],
    );

  const effectiveUserMessageCount = chatMetaStats.hasMoreOlder
      ? Math.max(Number(chatMetaStats.userMessageCount || 0), visibleUserMessageCount)
      : visibleUserMessageCount;

  const effectiveHasUserMessages = effectiveUserMessageCount > 0;

  const matchedCommittedCardFull =
      activeCardFull && activeCardFull.avatar === committedChatCardId ? activeCardFull : null;

  const rawActiveCharacterAvatarUrl =
      (committedChatCardId === selectedCardId ? activeChatPortraitUrl : null) ||
      (messages.length === 1 &&
        messages[0]?.index === 0 &&
        matchedActiveCardFull?.characterMeta?.introsMeta?.[messages[0]?.swipeId || 0]?.portraitUrl) ||
      activeCharacter.thumbnailUrl ||
      activeCharacter.avatarUrl ||
      null;

  const activeCharacterAvatarUrl = toChatPortraitUrl(rawActiveCharacterAvatarUrl);

  const rawChatCharacterAvatarUrl = isSwitchingCharacter
      ? activeCharacter.thumbnailUrl || activeCharacter.avatarUrl || null
      : activeChatPortraitUrl ||
        (messages.length === 1 &&
          messages[0]?.index === 0 &&
          matchedCommittedCardFull?.characterMeta?.introsMeta?.[messages[0]?.swipeId || 0]
            ?.portraitUrl) ||
        chatDisplayCharacter.thumbnailUrl ||
        chatDisplayCharacter.avatarUrl ||
        null;

  const chatCharacterAvatarUrl = toChatPortraitUrl(rawChatCharacterAvatarUrl);

  const heroCharacterAvatarUrl = isSwitchingCharacter
      ? activeCharacter.avatarUrl || activeCharacter.thumbnailUrl || null
      : activeChatPortraitUrl ||
        (messages.length === 1 &&
          messages[0]?.index === 0 &&
          matchedCommittedCardFull?.characterMeta?.introsMeta?.[messages[0]?.swipeId || 0]
            ?.portraitUrl) ||
        chatDisplayCharacter.avatarUrl ||
        chatDisplayCharacter.thumbnailUrl ||
        null;

  return {
    isSwitchingCharacter,
    committedCharacterObj,
    chatDisplayCharacter,
    effectiveUserMessageCount,
    effectiveHasUserMessages,
    activeCharacterAvatarUrl,
    chatCharacterAvatarUrl,
    heroCharacterAvatarUrl,
  };
}
