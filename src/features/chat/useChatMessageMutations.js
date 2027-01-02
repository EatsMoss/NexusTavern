import { useCallback } from 'react';
import { getAuthorizedAssetUrl } from '@core/api/apiClient.js';
import { selectComfyImageSwipe } from '@core/api/comfyui.js';
import { fetchChatWindow, switchChatMessageSwipe, patchMessageInChat, duplicateMessageInChat, moveMessageInChat, deleteSwipeFromMessage, deleteMessageFromChat, deleteMessagesFromChat, updateChatMetadata } from '@core/chats/chatsApi.js';
import { getCustomizationRuntimeSnapshot } from '@core/customization/customizationRuntimeStore.js';
import { reconcileChatMessages } from '@core/chats/messageReconciliation.js';
import { reconcileMovedMessages, reconcileDuplicatedMessages } from '@core/chats/messageStructure.js';
import { reconcileDeletedMessages } from '@core/chats/messageDeletion.js';

/**
 * Applies message edits, swipes, structural changes, and shared mutation admission.
 * Dependencies and returned commands are explicit; no global workspace store.
 * @param {import('./chatWorkspaceContracts.js').ChatMutationContext} context Shared session and current generation.
 */
export function useChatMessageMutations({ window, sessionState, generation, syncSessionPersona, selectedCardId, selectedCardIdRef, isGroup = false, pushToast, activeCardFull, groups }) {
  const { clearOlderPrefetch } = window;
  const { mapServerMsgToUi, setMessages, setChatMetaStats, chatMetaStats, loadingChat, swipeMutationBusyRef, activeChatFile, chatWindowSeqRef, setSwipeIdx, setActiveChatPortraitUrl, messagesRef, syncLocalChatCheckpoints, setTimelineRefreshKey, setActiveCheckpointId, setPreviousBranchReturn } = sessionState;
  const { isGenerating, runChatGenerationStream, setGenerationError } = generation;

  const applySwipeContinuationWindow = useCallback((res, { preservePrefix = false, anchorIndex = null, movedFromIndex = null, duplicatedIndex = null, deletedIndices = null } = {}) => {
      if (!res?.continuationChanged || !Array.isArray(res.messages)) return false;
      clearOlderPrefetch();
      const mapped = res.messages.map(mapServerMsgToUi);
      const structuralChange = movedFromIndex !== null || duplicatedIndex !== null || deletedIndices !== null;
      setMessages((prev) => {
        const reconciled = deletedIndices !== null ? reconcileDeletedMessages(prev, mapped, deletedIndices)
          : duplicatedIndex !== null ? reconcileDuplicatedMessages(prev, mapped, duplicatedIndex)
          : movedFromIndex !== null ? reconcileMovedMessages(prev, mapped, movedFromIndex, res.targetMessageIndex)
            : reconcileChatMessages(prev, mapped);
        return preservePrefix ? [...prev.filter((item) => item.index < anchorIndex), ...reconciled] : reconciled;
      });
      setChatMetaStats((prev) => ({
        ...prev,
        totalMessages: res.totalMessages,
        chatMetadata: res.chatMetadata || prev.chatMetadata,
        macroHistory: res.macroHistory || prev.macroHistory,
        globalMacroVariables: res.globalMacroVariables || prev.globalMacroVariables,
        startIndex: deletedIndices !== null ? Math.min(res.startIndex, Math.max(0, prev.startIndex - deletedIndices.filter((index) => index < prev.startIndex).length))
          : preservePrefix || structuralChange ? Math.min(prev.startIndex, res.startIndex) : res.startIndex,
        endIndex: deletedIndices !== null ? Math.min(res.totalMessages, Math.max(prev.endIndex - deletedIndices.filter((index) => index < prev.endIndex).length, res.endIndex))
          : structuralChange ? Math.max(prev.endIndex + (duplicatedIndex !== null ? 1 : 0), res.endIndex) : res.endIndex,
        hasMoreOlder: preservePrefix ? prev.hasMoreOlder : structuralChange ? prev.hasMoreOlder && Boolean(res.hasMoreOlder) : Boolean(res.hasMoreOlder),
        hasMoreNewer: structuralChange ? prev.hasMoreNewer && Boolean(res.hasMoreNewer) : Boolean(res.hasMoreNewer),
        olderCount: preservePrefix ? prev.olderCount : structuralChange ? Math.min(prev.olderCount, res.olderCount) : res.olderCount,
        olderHistoryTokens: preservePrefix || structuralChange ? prev.olderHistoryTokens : res.olderHistoryTokens,
        olderHistoryRawTokens: preservePrefix || structuralChange ? prev.olderHistoryRawTokens : res.olderHistoryRawTokens,
        fileSize: res.fileSize,
        hasUserMessages: Boolean(res.hasUserMessages),
        userMessageCount: res.userMessageCount,
      }));
      syncSessionPersona({
        chatPersonaAvatar: res.chatPersonaAvatar || null,
        hasUserMessages: Boolean(res.hasUserMessages),
        cardAvatar: selectedCardId,
      });
      if (activeChatFile && (Array.isArray(res.checkpoints) || Array.isArray(res.branches))) {
        syncLocalChatCheckpoints(activeChatFile, res.checkpoints || null, res);
      }
      return true;
    }, [clearOlderPrefetch, mapServerMsgToUi, setMessages, setChatMetaStats, syncSessionPersona, selectedCardId, activeChatFile, syncLocalChatCheckpoints]);

  const handleSwipeMessage = useCallback(async (mes, nextSwipeId, options = {}) => {
      if (isGenerating || loadingChat || swipeMutationBusyRef.current) return;
      if (mes.imageSwipe && mes.image && selectedCardId && activeChatFile) {
        const reqSeq = ++chatWindowSeqRef.current;
        swipeMutationBusyRef.current = true;
        try {
          const res = await selectComfyImageSwipe({ characterAvatar: selectedCardId, chatFileName: activeChatFile,
            messageId: mes.image.messageId, variantIndex: nextSwipeId });
          if (selectedCardIdRef.current === selectedCardId && chatWindowSeqRef.current === reqSeq) setMessages((previous) => previous.map((item) =>
            item.index === mes.index ? { ...mapServerMsgToUi(res.message), id: item.id } : item));
        } catch (error) { pushToast({ variant: 'error', message: error.message }); }
        finally { swipeMutationBusyRef.current = false; }
        return;
      }
      if (mes.swipes && !activeChatFile) {
        const count = mes.swipes.length;
        const clamped = Math.max(0, Math.min(nextSwipeId, count - 1));
        setSwipeIdx(clamped);
        setMessages((prev) => prev.map((message) => message.index === mes.index
          ? { ...message, text: mes.swipes[clamped], swipeId: clamped } : message));
        return;
      }
      if (!selectedCardId || !activeChatFile || mes.index === undefined) return;
      const clampedTarget = Math.max(0, Math.min(nextSwipeId, (mes.swipeCount || 1) - 1));
      swipeMutationBusyRef.current = true;
      const reqSeq = ++chatWindowSeqRef.current;
      clearOlderPrefetch();
      try {
        const [res] = await Promise.all([
          switchChatMessageSwipe(
            selectedCardId,
            activeChatFile,
            mes.index,
            clampedTarget,
            true,
            getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20,
            Boolean(isGroup),
          ),
          options.onStart?.(),
        ]);
        if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return;
        await options.onBeforeCommit?.(res);
        if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return;
        if (res?.message) {
          const updatedUi = mapServerMsgToUi(res.message);
          const prevSwipeId = Number(mes.swipeId ?? 0);
          const prevTotalMessages = Number(chatMetaStats?.totalMessages || messagesRef.current.length || 0);
          const hadTrailingBeforeSwipe = prevTotalMessages > mes.index + 1;
          const continuationApplied = applySwipeContinuationWindow(res, { preservePrefix: true, anchorIndex: mes.index });
          if (!continuationApplied) setMessages((prev) =>
            prev.map((item) =>
              item.index === mes.index ? { ...updatedUi, id: item.id } : item,
            ),
          );
          if (continuationApplied && hadTrailingBeforeSwipe && prevSwipeId !== updatedUi.swipeId) {
            setPreviousBranchReturn({
              chatFile: activeChatFile,
              messageIndex: mes.index,
              previousSwipeId: prevSwipeId,
              previousMessageCount: prevTotalMessages,
            });
          } else if (continuationApplied) {
            setPreviousBranchReturn(null);
          }
          if (mes.index === 0 && !mes.isUser) {
            const introMeta = activeCardFull?.characterMeta?.introsMeta?.[updatedUi.swipeId];
            const introPortrait = introMeta?.portraitUrl || null;
            const introTitle = typeof introMeta?.title === 'string' ? introMeta.title.trim() : '';
            setActiveChatPortraitUrl(
              introPortrait ? getAuthorizedAssetUrl(introPortrait) : null,
            );
            const metaPatch = {
              character_portrait_url: introPortrait || null,
              intro_title: introTitle || null,
            };
            if (!chatMetaStats?.hasUserMessages && introTitle) {
              metaPatch.chat_title = introTitle;
              metaPatch.timeline_title = introTitle;
            }
            updateChatMetadata(selectedCardId, activeChatFile, metaPatch)
              .then(() => {
                if (metaPatch.chat_title || metaPatch.intro_title !== undefined) {
                  syncLocalChatCheckpoints(activeChatFile, null, { chatMetadata: metaPatch });
                }
              })
              .catch(() => {});
          }
          setChatMetaStats((prev) => ({
            ...prev,
            elapsedMs: res.elapsedMs || 0,
            syncStatus: `Lazy Swipe #${updatedUi.swipeId + 1}/${updatedUi.swipeCount} (${res.elapsedMs || 0} ms)`,
          }));
          await options.onAfterCommit?.();
        }
      } catch (err) {
        pushToast({ variant: 'error', message: err?.message || 'Failed to switch swipe' });
      } finally {
        swipeMutationBusyRef.current = false;
      }
    }, [isGenerating, loadingChat, swipeMutationBusyRef, selectedCardId, isGroup, activeChatFile, chatWindowSeqRef, clearOlderPrefetch, selectedCardIdRef, setMessages, mapServerMsgToUi, pushToast, setSwipeIdx, applySwipeContinuationWindow, setChatMetaStats, chatMetaStats?.totalMessages, chatMetaStats?.hasUserMessages, messagesRef, setPreviousBranchReturn, activeCardFull?.characterMeta?.introsMeta, setActiveChatPortraitUrl, syncLocalChatCheckpoints]);

  const handleDuplicateMessage = useCallback(async (mesIndex, options = {}) => {
      if (isGenerating || loadingChat || swipeMutationBusyRef.current || !selectedCardId || !activeChatFile) return false;
      swipeMutationBusyRef.current = true;
      const reqSeq = ++chatWindowSeqRef.current;
      clearOlderPrefetch();
      try {
        const res = await duplicateMessageInChat(selectedCardId, activeChatFile, mesIndex, {
          isGroup: groups.some((group) => group.id === selectedCardId),
          limit: Math.max(messagesRef.current.length + 1, getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20),
        });
        if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return false;
        options.onBeforeCommit?.(res);
        applySwipeContinuationWindow({ ...res, continuationChanged: true }, { duplicatedIndex: res.targetMessageIndex });
        syncLocalChatCheckpoints(activeChatFile, res.checkpoints, res);
        setTimelineRefreshKey((key) => key + 1);
        return true;
      } catch (error) {
        pushToast({ variant: 'error', message: error.message || 'Failed to duplicate message' });
        return false;
      } finally {
        swipeMutationBusyRef.current = false;
      }
    }, [isGenerating, loadingChat, swipeMutationBusyRef, selectedCardId, activeChatFile, chatWindowSeqRef, clearOlderPrefetch, groups, messagesRef, selectedCardIdRef, applySwipeContinuationWindow, syncLocalChatCheckpoints, setTimelineRefreshKey, pushToast]);

  const handleMoveMessage = useCallback(async (mesIndex, direction, options = {}) => {
      if (isGenerating || loadingChat || swipeMutationBusyRef.current || !selectedCardId || !activeChatFile) return false;
      swipeMutationBusyRef.current = true;
      const reqSeq = ++chatWindowSeqRef.current;
      clearOlderPrefetch();
      try {
        const res = await moveMessageInChat(selectedCardId, activeChatFile, mesIndex, direction, {
          isGroup: groups.some((group) => group.id === selectedCardId),
          limit: Math.max(messagesRef.current.length, getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20),
        });
        if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return false;
        options.onBeforeCommit?.(res);
        applySwipeContinuationWindow({ ...res, continuationChanged: true }, { movedFromIndex: mesIndex });
        syncLocalChatCheckpoints(activeChatFile, res.checkpoints, res);
        setTimelineRefreshKey((key) => key + 1);
        return true;
      } catch (error) {
        pushToast({ variant: 'error', message: error.message || 'Failed to move message' });
        return false;
      } finally {
        swipeMutationBusyRef.current = false;
      }
    }, [isGenerating, loadingChat, swipeMutationBusyRef, selectedCardId, activeChatFile, chatWindowSeqRef, clearOlderPrefetch, groups, messagesRef, selectedCardIdRef, applySwipeContinuationWindow, syncLocalChatCheckpoints, setTimelineRefreshKey, pushToast]);

  const commitMessageDeletion = useCallback(async (res, indices, options, reqSeq) => {
      if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return false;
      const previous = messagesRef.current;
      const removed = new Set(indices);
      const first = previous.find((message) => !removed.has(message.index));
      const afterIndex = first ? first.index - indices.filter((index) => index < first.index).length : null;
      const win = await fetchChatWindow(selectedCardId, { file: activeChatFile, afterIndex,
        limit: Math.max(previous.length, getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20),
        isGroup: groups.some((group) => group.id === selectedCardId) });
      if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return false;
      if (!win?.found) throw new Error('Message deleted, but the updated chat could not be loaded. Reopen the chat to refresh it.');
      const ready = await options.onBeforeCommit?.(indices);
      if (ready === false || selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return false;
      applySwipeContinuationWindow({ ...win, continuationChanged: true }, { deletedIndices: indices });
      syncLocalChatCheckpoints(activeChatFile, res.checkpoints, res);
      setTimelineRefreshKey((key) => key + 1);
      return true;
    }, [selectedCardIdRef, selectedCardId, chatWindowSeqRef, messagesRef, activeChatFile, groups, applySwipeContinuationWindow, syncLocalChatCheckpoints, setTimelineRefreshKey]);

  const handleDeleteMessage = useCallback(async (mesIndex, truncateTail = false, options = {}) => {
      if (!selectedCardId || !activeChatFile || mesIndex === undefined || isGenerating || loadingChat || swipeMutationBusyRef.current) return false;
      swipeMutationBusyRef.current = true;
      const reqSeq = ++chatWindowSeqRef.current;
      clearOlderPrefetch();
      try {
        const res = await deleteMessageFromChat(
          selectedCardId,
          activeChatFile,
          mesIndex,
          truncateTail,
          groups.some((group) => group.id === selectedCardId),
        );
        if (res?.ok) {
          const indices = truncateTail
            ? Array.from({ length: Number(res.deletedCount || 1) }, (_, offset) => mesIndex + offset) : [mesIndex];
          if (!await commitMessageDeletion(res, indices, options, reqSeq)) return false;
          setChatMetaStats((prev) => ({
            ...prev,
            syncStatus: truncateTail
              ? `Truncated branch from msg #${mesIndex + 1} (${res.deletedCount || 1} removed, backup saved)`
              : `Deleted msg #${mesIndex + 1} (backup saved)`,
          }));
          return true;
        }
        return false;
      } catch (err) {
        pushToast({
          variant: 'error',
          message: err?.message || 'Failed to delete message',
        });
        return false;
      } finally {
        swipeMutationBusyRef.current = false;
      }
    }, [selectedCardId, activeChatFile, isGenerating, loadingChat, swipeMutationBusyRef, chatWindowSeqRef, clearOlderPrefetch, groups, commitMessageDeletion, setChatMetaStats, pushToast]);

  const handleDeleteMessagesBatch = async (messageIndices = [], options = {}) => {
      if (
        !selectedCardId ||
        !activeChatFile ||
        !Array.isArray(messageIndices) ||
        messageIndices.length === 0 || isGenerating || loadingChat || swipeMutationBusyRef.current
      ) {
        return false;
      }
      swipeMutationBusyRef.current = true;
      const reqSeq = ++chatWindowSeqRef.current;
      clearOlderPrefetch();
      try {
        const res = await deleteMessagesFromChat(
          selectedCardId,
          activeChatFile,
          messageIndices,
          groups.some((group) => group.id === selectedCardId),
        );
        if (res?.ok) {
          const indices = [...new Set(messageIndices)].filter((index) => Number.isInteger(index) && index >= 0);
          if (!await commitMessageDeletion(res, indices, options, reqSeq)) return false;
          const removed = Number(res.deletedCount || messageIndices.length);
          setChatMetaStats((prev) => ({
            ...prev,
            syncStatus:
              removed === 1
                ? 'Deleted 1 message (backup saved)'
                : `Deleted ${removed} messages (backup saved)`,
          }));
          return true;
        }
        return false;
      } catch (err) {
        pushToast({
          variant: 'error',
          message: err?.message || 'Failed to delete selected messages',
        });
        return false;
      } finally {
        swipeMutationBusyRef.current = false;
      }
    };

  const handleSaveEditedMessage = useCallback(async (
      mesIndex,
      newText,
      asNewSwipe = false,
      newReasoning,
      options = {},
    ) => {
      const current = messagesRef.current.find((item) => item.index === mesIndex);
      if (!current || current.isStreaming || current.imageGenerating || (isGenerating && asNewSwipe)
        || loadingChat || swipeMutationBusyRef.current || !selectedCardId || !activeChatFile || mesIndex === null) return false;
      swipeMutationBusyRef.current = true;
      const reqSeq = ++chatWindowSeqRef.current;
      clearOlderPrefetch();
      try {
        const patch = asNewSwipe ? { addSwipeText: newText } : { mes: newText };
        patch.windowLimit = getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20;
        if (newReasoning !== undefined) {
          patch.reasoning = newReasoning;
        }
        const [res] = await Promise.all([
          patchMessageInChat(
            selectedCardId,
            activeChatFile,
            mesIndex,
            { ...patch, isGroup: Boolean(isGroup) },
          ),
          options.onStart?.(),
        ]);
        if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return false;
        if (res?.continuationChanged) await options.onBeforeCommit?.(res);
        if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return false;
        if (res?.message) {
          const updatedUi = mapServerMsgToUi(res.message);
          const prevSwipeId = Number(current.swipeId ?? 0);
          const prevTotalMessages = Number(chatMetaStats?.totalMessages || messagesRef.current.length || 0);
          const hadTrailingBeforeFork = prevTotalMessages > mesIndex + 1;
          const continuationApplied = applySwipeContinuationWindow(res, { preservePrefix: true, anchorIndex: mesIndex });
          if (!continuationApplied) setMessages((prev) =>
            prev.map((item) =>
              item.index === mesIndex ? { ...updatedUi, id: item.id } : item,
            ),
          );
          if (asNewSwipe && continuationApplied && hadTrailingBeforeFork) {
            setPreviousBranchReturn({
              chatFile: activeChatFile,
              messageIndex: mesIndex,
              previousSwipeId: prevSwipeId,
              previousMessageCount: prevTotalMessages,
            });
          }
          setChatMetaStats((prev) => ({
            ...prev,
            elapsedMs: res.elapsedMs || 0,
            syncStatus: `Delta Sync saved msg #${mesIndex + 1}${res.backupFile ? ' + backup' : ''} (${res.elapsedMs || 0} ms)`,
          }));
          if (res.continuationChanged) {
            await options.onAfterCommit?.();
            if (updatedUi.isUser && selectedCardIdRef.current === selectedCardId && chatWindowSeqRef.current === reqSeq) {
              void runChatGenerationStream({ mode: 'reply', targetFile: activeChatFile, overrideMessages: res.messages.map(mapServerMsgToUi) });
            }
          }
          return true;
        }
        return false;
      } catch (err) {
        pushToast({
          variant: 'error',
          message: err?.message || 'Failed to save message edit',
        });
        return false;
      } finally {
        swipeMutationBusyRef.current = false;
      }
    }, [messagesRef, isGenerating, loadingChat, swipeMutationBusyRef, selectedCardId, isGroup, activeChatFile, chatWindowSeqRef, clearOlderPrefetch, selectedCardIdRef, mapServerMsgToUi, applySwipeContinuationWindow, setMessages, setChatMetaStats, chatMetaStats?.totalMessages, setPreviousBranchReturn, runChatGenerationStream, pushToast]);

  const handleDeleteSwipe = useCallback(
      async (mesIndex, swipeId) => {
        if (isGenerating || loadingChat || swipeMutationBusyRef.current || !selectedCardId || !activeChatFile) return;
        swipeMutationBusyRef.current = true;
        const reqSeq = ++chatWindowSeqRef.current;
        clearOlderPrefetch();
        try {
          const res = await deleteSwipeFromMessage(
            selectedCardId,
            activeChatFile,
            mesIndex,
            swipeId,
            Boolean(isGroup),
          );
          if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return;
          if (res?.message) {
            setActiveCheckpointId('');
            if (Array.isArray(res.checkpoints)) {
              syncLocalChatCheckpoints(activeChatFile, res.checkpoints, res);
            }
            const updatedUi = mapServerMsgToUi(res.message);
            if (!applySwipeContinuationWindow(res)) setMessages((prev) =>
              prev.map((item) =>
                item.index === mesIndex ? { ...updatedUi, id: item.id } : item,
              ),
            );
            setChatMetaStats((prev) => ({
              ...prev,
              elapsedMs: res.elapsedMs || 0,
              syncStatus: `Deleted swipe — now #${updatedUi.swipeId + 1}/${updatedUi.swipeCount} (${res.elapsedMs || 0} ms)`,
            }));
          }
        } catch (err) {
          setGenerationError(err?.message || 'Failed to delete swipe');
        } finally {
          swipeMutationBusyRef.current = false;
        }
      },
      [isGenerating, loadingChat, swipeMutationBusyRef, selectedCardId, isGroup, activeChatFile, chatWindowSeqRef, clearOlderPrefetch, selectedCardIdRef, setActiveCheckpointId, mapServerMsgToUi, applySwipeContinuationWindow, setMessages, setChatMetaStats, syncLocalChatCheckpoints, setGenerationError],
    );

  return {
    handleSwipeMessage,
    handleDuplicateMessage,
    handleMoveMessage,
    handleDeleteMessage,
    handleDeleteMessagesBatch,
    handleSaveEditedMessage,
    handleDeleteSwipe,
  };
}
