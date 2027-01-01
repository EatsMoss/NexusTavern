import { useCallback } from 'react';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import { fetchCharacterChats } from '@core/chats/chatsApi.js';

/**
 * Loads and paginates character chat summaries and timeline catalogs.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useChatCatalog({ sessionState, selectedCardIdRef, selectedCardId }) {
  const { setChatFiles, setTimelineChats, setChatListMeta, setLoadingTimelines, chatListMeta } = sessionState;

  const reloadActiveCharacterChatList = useCallback(async () => {
      const cid = selectedCardIdRef.current;
      if (!cid || isDemoCardId(cid)) return;
      try {
        const chatListRes = await fetchCharacterChats(cid, {
          offset: 0,
          limit: null,
        });
        if (selectedCardIdRef.current !== cid) return;
        const files = chatListRes?.chats || [];
        setChatFiles(files);
        setTimelineChats(files);
        setChatListMeta({
          totalChats: chatListRes?.totalChats ?? files.length,
          hasMore: Boolean(chatListRes?.hasMore),
          nextOffset: chatListRes?.nextOffset ?? files.length,
          loadingMore: false,
        });
        return chatListRes;
      } catch {
        // ignore if active card chats refresh fails
      }
    }, [selectedCardIdRef, setChatFiles, setChatListMeta, setTimelineChats]);

  const refreshTimelineChats = useCallback(async (cardId) => {
      if (!cardId || isDemoCardId(cardId)) return;
      setLoadingTimelines(true);
      try {
        const res = await fetchCharacterChats(cardId, { offset: 0, limit: null });
        if (Array.isArray(res?.chats)) {
          setTimelineChats(res.chats);
        }
      } catch {
        // ignore
      } finally {
        setLoadingTimelines(false);
      }
    }, [setLoadingTimelines, setTimelineChats]);

  const handleLoadMoreChats = useCallback(async () => {
      if (
        !selectedCardId ||
        isDemoCardId(selectedCardId) ||
        !chatListMeta.hasMore ||
        chatListMeta.loadingMore
      ) {
        return;
      }
      setChatListMeta((prev) => ({ ...prev, loadingMore: true }));
      try {
        const res = await fetchCharacterChats(selectedCardId, {
          offset: chatListMeta.nextOffset,
          limit: 30,
        });
        if (Array.isArray(res?.chats)) {
          setChatFiles((prev) => {
            const existing = new Set(prev.map((c) => c.fileName));
            const extra = res.chats.filter((c) => !existing.has(c.fileName));
            return [...prev, ...extra];
          });
          setChatListMeta({
            totalChats: res.totalChats ?? 0,
            hasMore: Boolean(res.hasMore),
            nextOffset: res.nextOffset ?? chatListMeta.nextOffset + res.chats.length,
            loadingMore: false,
          });
        } else {
          setChatListMeta((prev) => ({ ...prev, loadingMore: false }));
        }
      } catch {
        setChatListMeta((prev) => ({ ...prev, loadingMore: false }));
      }
    }, [selectedCardId, chatListMeta.hasMore, chatListMeta.loadingMore, chatListMeta.nextOffset, setChatListMeta, setChatFiles]);

  return {
    reloadActiveCharacterChatList,
    refreshTimelineChats,
    handleLoadMoreChats,
  };
}
