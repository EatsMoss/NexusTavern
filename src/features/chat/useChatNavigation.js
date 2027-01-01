import { useCallback } from 'react';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import { fetchCharacterChats } from '@core/chats/chatsApi.js';

/**
 * Coordinates guarded chat and timeline navigation with application-owned panels.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useChatNavigation({ sessionState, window, catalog, runWithWorkspaceUnsavedGuard, setTimelinesOpen, setEditingPromptSelection, setEditingIntroTarget, setEditingLoreTarget, setCreateCharacterModalOpen, setPersonaModalOpen, setSheetExpanded, setRightTab, scrollToChatBottom, isMobile, setRightOpen, setLeftOpen, setLeftTab, selectedCardId }) {
  const { setChatFiles, setTimelineChats, setChatListMeta, activeChatFile, setFocusedTimelineRequest, setActiveCheckpointId } = sessionState;
  const { openChatFileWindow } = window;
  const { refreshTimelineChats } = catalog;

  const handleBackToChat = useCallback(() => {
      runWithWorkspaceUnsavedGuard(() => {
        setTimelinesOpen(false);
        setEditingPromptSelection(null);
        setEditingIntroTarget(null);
        setEditingLoreTarget?.(null);
        setCreateCharacterModalOpen(false);
        setPersonaModalOpen(false);
        setSheetExpanded((wasExpanded) => {
          if (wasExpanded) {
            setRightTab('selected');
          }
          return false;
        });
        scrollToChatBottom();
      });
    }, [
      setTimelinesOpen,
      setEditingPromptSelection,
      setEditingIntroTarget,
      setEditingLoreTarget,
      setCreateCharacterModalOpen,
      setPersonaModalOpen,
      setSheetExpanded,
      setRightTab,
      runWithWorkspaceUnsavedGuard,
      scrollToChatBottom,
    ]);

  const handleToggleChatList = useCallback(async () => {
      if (isMobile) setRightOpen(false);
      setLeftOpen(true);
      setLeftTab('chats');
      if (selectedCardId && !isDemoCardId(selectedCardId)) {
        fetchCharacterChats(selectedCardId, { offset: 0, limit: null })
          .then((res) => {
            if (Array.isArray(res?.chats)) {
              setChatFiles(res.chats);
              setTimelineChats(res.chats);
              setChatListMeta({
                totalChats: res.totalChats ?? res.chats.length,
                hasMore: Boolean(res.hasMore),
                nextOffset: res.nextOffset ?? res.chats.length,
                loadingMore: false,
              });
            }
          })
          .catch(() => {});
      }
    }, [isMobile, setRightOpen, setLeftOpen, setLeftTab, selectedCardId, setChatFiles, setTimelineChats, setChatListMeta]);

  const handleFocusNodeOnTree = useCallback(
      (fileName, { openTree = false } = {}) => {
        if (!fileName) return;
        const proceed = async () => {
          if (openTree) {
            if (selectedCardId && !isDemoCardId(selectedCardId) && fileName !== activeChatFile) {
              await openChatFileWindow(selectedCardId, fileName);
            }
            setEditingPromptSelection(null);
            setEditingIntroTarget(null);
            setCreateCharacterModalOpen(false);
            setPersonaModalOpen(false);
            setSheetExpanded((wasExpanded) => {
              if (wasExpanded) setRightTab('selected');
              return false;
            });
            setTimelinesOpen(true);
            if (selectedCardId && !isDemoCardId(selectedCardId)) {
              refreshTimelineChats(selectedCardId);
            }
          }
          setFocusedTimelineRequest((prev) => ({
            fileName,
            seq: (prev?.seq || 0) + 1,
          }));
        };
        if (openTree) {
          runWithWorkspaceUnsavedGuard(proceed);
        } else {
          proceed();
        }
      },
      [setFocusedTimelineRequest, selectedCardId, activeChatFile, setEditingPromptSelection, setEditingIntroTarget, setCreateCharacterModalOpen, setPersonaModalOpen, setSheetExpanded, setTimelinesOpen, openChatFileWindow, setRightTab, refreshTimelineChats, runWithWorkspaceUnsavedGuard],
    );

  const handleToggleTimelines = useCallback(() => {
      runWithWorkspaceUnsavedGuard(() => {
        setFocusedTimelineRequest(null);
        setEditingPromptSelection(null);
        setEditingIntroTarget(null);
        setCreateCharacterModalOpen(false);
        setPersonaModalOpen(false);
        setSheetExpanded((wasExpanded) => {
          if (wasExpanded) {
            setRightTab('selected');
          }
          return false;
        });
        setTimelinesOpen((prev) => {
          const next = !prev;
          if (next && selectedCardId && !isDemoCardId(selectedCardId)) {
            refreshTimelineChats(selectedCardId);
          } else if (!next) {
            scrollToChatBottom();
          }
          return next;
        });
      });
    }, [runWithWorkspaceUnsavedGuard, setFocusedTimelineRequest, setEditingPromptSelection, setEditingIntroTarget, setCreateCharacterModalOpen, setPersonaModalOpen, setSheetExpanded, setTimelinesOpen, setRightTab, selectedCardId, refreshTimelineChats, scrollToChatBottom]);

  const handleSelectChatFromList = useCallback(
      async (fileName) => {
        setActiveCheckpointId('');
        if (!fileName || !selectedCardId || isDemoCardId(selectedCardId)) {
          setTimelinesOpen(false);
          if (isMobile) setLeftOpen(false);
          scrollToChatBottom();
          return;
        }
        await openChatFileWindow(selectedCardId, fileName);
        setTimelinesOpen(false);
        if (isMobile) setLeftOpen(false);
        scrollToChatBottom();
      },
      [setActiveCheckpointId, selectedCardId, openChatFileWindow, setTimelinesOpen, isMobile, setLeftOpen, scrollToChatBottom],
    );

  return {
    handleBackToChat,
    handleToggleChatList,
    handleFocusNodeOnTree,
    handleToggleTimelines,
    handleSelectChatFromList,
  };
}
