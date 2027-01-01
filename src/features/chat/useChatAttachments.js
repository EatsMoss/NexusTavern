import { useCallback } from 'react';
import { updateComfyImagePrompt } from '@core/api/comfyui.js';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import { patchMessageInChat } from '@core/chats/chatsApi.js';

/**
 * Persists image prompts and removes message attachments.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useChatAttachments({ sessionState, generation, messageMutations, selectedCardId, selectedCardIdRef, pushToast }) {
  const { messagesRef, activeChatFile, loadingChat, swipeMutationBusyRef, chatWindowSeqRef, setMessages, mapServerMsgToUi, setChatMetaStats } = sessionState;
  const { isGenerating } = generation;
  const { handleDeleteMessage } = messageMutations;

  const handleSaveImagePrompt = useCallback(async (mes, positivePrompt) => {
      const image = mes.image || mes.plugin;
      const current = messagesRef.current.find((item) => (item.image || item.plugin)?.messageId === image?.messageId);
      if (!image || !current
        || !selectedCardId || !activeChatFile || loadingChat || swipeMutationBusyRef.current) return false;
      const reqSeq = ++chatWindowSeqRef.current;
      const chatFile = activeChatFile;
      swipeMutationBusyRef.current = true;
      try {
        const res = await updateComfyImagePrompt({ characterAvatar: selectedCardId, chatFileName: chatFile,
          messageId: image.messageId, variantId: image.variantId, positivePrompt });
        if (selectedCardIdRef.current === selectedCardId && chatWindowSeqRef.current === reqSeq) {
          setMessages((previous) => previous.map((item) =>
            (item.image || item.plugin)?.messageId === image.messageId
              && (item.image || item.plugin)?.variantId === (res.message.image || res.message.plugin)?.variantId
              ? { ...item, ...(item.image ? { image: mapServerMsgToUi(res.message).image }
                : { plugin: mapServerMsgToUi(res.message).plugin }) } : item));
        }
        return true;
      } catch (error) {
        pushToast({ variant: 'error', message: error.message || 'Failed to save image prompt.' });
        return false;
      } finally { swipeMutationBusyRef.current = false; }
    }, [messagesRef, selectedCardId, activeChatFile, loadingChat, swipeMutationBusyRef, chatWindowSeqRef, selectedCardIdRef, setMessages, mapServerMsgToUi, pushToast]);

  const handleRemoveMessageAttachment = useCallback(async (mesIndex, attIndex, msgObj) => {
      if (isGenerating || mesIndex === undefined || mesIndex === null) return;
      const currentAtts = Array.isArray(msgObj?.attachments) ? msgObj.attachments : [];
      const hasRemainingContent =
        Boolean(String(msgObj?.text || '').trim()) ||
        Boolean(String(msgObj?.reasoning || '').trim()) ||
        currentAtts.length > 1;

      const isRealCard = Boolean(selectedCardId && !isDemoCardId(selectedCardId) && activeChatFile);
      if (!isRealCard) {
        setMessages((prev) => {
          if (!hasRemainingContent) {
            return prev.filter((m, idx) => (m.index ?? idx) !== mesIndex);
          }
          return prev.map((m, idx) =>
            (m.index ?? idx) === mesIndex
              ? {
                  ...m,
                  attachments: (m.attachments || []).filter((_, i) => i !== attIndex),
                }
              : m,
          );
        });
        return;
      }

      if (!hasRemainingContent) {
        await handleDeleteMessage(mesIndex, false);
        return;
      }

      try {
        const res = await patchMessageInChat(selectedCardId, activeChatFile, mesIndex, {
          removeAttachmentIndex: attIndex,
        });
        if (res?.message) {
          const updatedUi = mapServerMsgToUi(res.message);
          setMessages((prev) =>
            prev.map((item) =>
              item.index === mesIndex ? { ...updatedUi, id: item.id } : item,
            ),
          );
          setChatMetaStats((prev) => ({
            ...prev,
            elapsedMs: res.elapsedMs || 0,
            syncStatus: `Removed attachment from msg #${mesIndex + 1} (${res.elapsedMs || 0} ms)`,
          }));
        }
      } catch (err) {
        pushToast({
          variant: 'error',
          message: err?.message || 'Failed to remove attachment',
        });
      }
    }, [isGenerating, selectedCardId, activeChatFile, setMessages, handleDeleteMessage, mapServerMsgToUi, setChatMetaStats, pushToast]);

  return {
    handleSaveImagePrompt,
    handleRemoveMessageAttachment,
  };
}
