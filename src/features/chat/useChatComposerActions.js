import { useCallback, useRef } from 'react';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import {
  createNewChat, uploadChatAttachments, appendMessageToChat as saveChatMessage,
} from '@core/chats/chatsApi.js';
import { getCustomizationRuntimeSnapshot } from '@core/customization/customizationRuntimeStore.js';
import { applyTextFormattingRules } from '@core/messages/messageDecorator.js';
import { readFileAsBase64 } from '@core/utils/imageCodec.js';
import { revokeAttachmentDraft } from '@ui/index.js';
import { chatPrompts } from './ephemeral-prompts/ephemeralPromptsStore.js';

async function appendMessageToChat(cardId, file, message) {
  const result = await saveChatMessage(cardId, file, message);
  if (result?.message) chatPrompts(cardId, file).advance();
  return result;
}

/**
 * Sends messages and requests reply/swipe/continue generation for explicit chat targets.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useChatComposerActions({ generation, presentation, sessionState, libraryActions, selectedCardId, selectedCardIdRef, beforeSend, activeIntroIdx, recordSessionPointer, personaName, activePersonaAvatar, sessionPersonaHintRef, patchCardChatSummary, scrollToChatBottom }) {
  const sendingRef = useRef(false);
  const { isGenerating, runChatGenerationStream, setGenerationError } = generation;
  const { isSwitchingCharacter } = presentation;
  const { loadingChat, activeChatFile, loadedSessionRef, setActiveChatFile, setCommittedChatCardId, setMessages, mapServerMsgToUi, setActiveCheckpointId, setChatMetaStats, messages } = sessionState;
  const { handleCreateNewChat } = libraryActions;

  const handleGenerateSwipe = useCallback(
      async (mes) => {
        if (isGenerating || isSwitchingCharacter || loadingChat || !mes) return;
        const isRealCard = Boolean(selectedCardId && !isDemoCardId(selectedCardId));

        if (mes.isUser) {
          await runChatGenerationStream({
            mode: 'reply',
            targetFile: activeChatFile,
          });
          return;
        }

        let targetFile = activeChatFile;
        if (isRealCard && !targetFile) {
          if (mes.index !== 0) return;
          try {
            const created = await handleCreateNewChat({
              index: mes.swipeId ?? activeIntroIdx,
              text: mes.text,
            });
            targetFile = created?.fileName;
            if (!targetFile) return;
          } catch (err) {
            setGenerationError(err?.message || 'Failed to create chat for intro generation');
            return;
          }
        }

        await runChatGenerationStream({
          mode: mes.imageSwipe || mes.plugin?.id === 'comfyui' ? 'image_swipe' : 'swipe',
          imageMessageId: mes.image?.messageId || mes.plugin?.messageId,
          targetFile,
          targetMessageIndex: mes.index,
        });
      },
      [
        isGenerating,
        isSwitchingCharacter,
        loadingChat,
        selectedCardId,
        activeChatFile,
        activeIntroIdx,
        handleCreateNewChat,
        setGenerationError,
        runChatGenerationStream,
      ],
    );

  const handleContinueMessage = useCallback(
      async (mes) => {
        if (isGenerating || isSwitchingCharacter || loadingChat || !mes || mes.isUser) return;
        const isRealCard = Boolean(selectedCardId && !isDemoCardId(selectedCardId));

        let targetFile = activeChatFile;
        if (isRealCard && !targetFile) {
          try {
            const created = await createNewChat(selectedCardId, activeIntroIdx);
            targetFile = created?.fileName || '';
            if (targetFile) {
              loadedSessionRef.current = { cardId: selectedCardId, chatFile: targetFile };
              setActiveChatFile(targetFile);
              setCommittedChatCardId(selectedCardId);
              recordSessionPointer(selectedCardId, targetFile);
            }
            if (created?.messages) {
              setMessages(created.messages.map(mapServerMsgToUi));
            }
          } catch (err) {
            setGenerationError(err?.message || 'Failed to create chat for continuation');
            return;
          }
        }

        await runChatGenerationStream({
          mode: 'continue',
          targetFile,
          targetMessageIndex: mes.index ?? 0,
        });
      },
      [isGenerating, isSwitchingCharacter, loadingChat, selectedCardId, activeChatFile, runChatGenerationStream, activeIntroIdx, loadedSessionRef, setActiveChatFile, setCommittedChatCardId, recordSessionPointer, setMessages, mapServerMsgToUi, setGenerationError],
    );

  const send = async (payloadOrEvent) => {
      if (payloadOrEvent?.preventDefault) payloadOrEvent.preventDefault();
      if (isGenerating || isSwitchingCharacter || loadingChat) {
        return { ok: false, restoreDraft: true };
      }

      const rawText =
        payloadOrEvent && typeof payloadOrEvent === 'object' && 'text' in payloadOrEvent
          ? payloadOrEvent.text
          : '';
      let clean = String(rawText || '').trim();
      const attachmentsSnapshot =
        payloadOrEvent && Array.isArray(payloadOrEvent.attachments)
          ? [...payloadOrEvent.attachments]
          : [];
      let hasPayload = Boolean(clean || attachmentsSnapshot.length > 0);
      const isRealCard = Boolean(selectedCardId && !isDemoCardId(selectedCardId));

      if (isRealCard) {
        let messageSaved = false;
        let injectionTurn;
        try {
          const windowRevision = sessionState.chatWindowSeqRef.current;
          const cardRevision = sessionState.cardLoadSeqRef.current;
          const assertOwner = () => {
            if (selectedCardIdRef.current !== selectedCardId || sessionState.chatWindowSeqRef.current !== windowRevision
              || sessionState.cardLoadSeqRef.current !== cardRevision) throw new Error('Selected chat changed before send');
          };
          assertOwner();
          let targetFile = activeChatFile;
          let createdFreshChat = false;
          let generationHistory = messages;
          if (!targetFile) {
            const created = await createNewChat(selectedCardId, activeIntroIdx);
            assertOwner();
            targetFile = created?.fileName || '';
            createdFreshChat = Boolean(targetFile);
            if (targetFile) {
              loadedSessionRef.current = {
                cardId: selectedCardId,
                chatFile: targetFile,
              };
              setActiveChatFile(targetFile);
              setCommittedChatCardId(selectedCardId);
              recordSessionPointer(selectedCardId, targetFile);
            }
            if (created?.messages) {
              generationHistory = created.messages.map(mapServerMsgToUi);
              setMessages(generationHistory);
            }
          }

          if (targetFile) {
            const targetSession = loadedSessionRef.current;
            const assertTarget = () => {
              assertOwner();
              injectionTurn?.assertCurrent();
              if (loadedSessionRef.current !== targetSession || targetSession.cardId !== selectedCardId
                || targetSession.chatFile !== targetFile) throw new Error('Selected chat changed before send');
            };
            assertTarget();
            const sendEmptyContinues = getCustomizationRuntimeSnapshot()?.chatAndAi?.sendEmptyToContinue !== false;
            const tailMsg = messages.length > 0 ? messages[messages.length - 1] : null;
            const continues = (payload) => !payload && !createdFreshChat && sendEmptyContinues
              && Boolean(tailMsg && !tailMsg.isUser && messages.length > 1);
            if (beforeSend) {
              const result = await beforeSend({ text: clean, mode: continues(hasPayload) ? 'continue' : 'reply',
                attachments: attachmentsSnapshot.map((att) => ({ name: String(att.name || ''),
                  type: String(att.mimeType || att.file?.type || ''), size: att.size ?? att.file?.size ?? 0 })) });
              injectionTurn = result.injectionTurn;
              assertTarget();
              if (result.cancel) {
                if (result.clearComposer) attachmentsSnapshot.forEach((item) => revokeAttachmentDraft(item));
                return { ok: false, cancelled: true, restoreDraft: result.clearComposer !== true };
              }
              clean = result.text;
              hasPayload = Boolean(clean || attachmentsSnapshot.length > 0);
            }
            setActiveCheckpointId('');
            let appendedTotalMessages = null;
            if (hasPayload) {
              let savedAttachments = [];
              if (attachmentsSnapshot.length > 0) {
                const serialized = await Promise.all(
                  attachmentsSnapshot.map(async (att) => ({
                    name: att.name,
                    mimeType: att.mimeType,
                    size: att.size,
                    dataUrl: att.file ? await readFileAsBase64(att.file) : att.url || '',
                  })),
                );
                const uploadRes = await uploadChatAttachments(selectedCardId, serialized);
                assertTarget();
                savedAttachments = Array.isArray(uploadRes?.attachments)
                  ? uploadRes.attachments
                  : [];
              }

              assertTarget();
              const appended = await appendMessageToChat(selectedCardId, targetFile, {
                name: personaName,
                is_user: true,
                mes: clean,
                force_avatar: activePersonaAvatar ? `User Avatars/${activePersonaAvatar}` : null,
                attachments: savedAttachments,
              });
              messageSaved = true;
              attachmentsSnapshot.forEach((item) => revokeAttachmentDraft(item));
              assertTarget();

              if (appended?.message) {
                const newUi = mapServerMsgToUi(appended.message);
                generationHistory = [...generationHistory, newUi];
                appendedTotalMessages =
                  appended.totalMessages || Number(newUi.index || 0) + 1;
                setMessages((prev) => [...prev, newUi]);
                sessionPersonaHintRef.current = {
                  chatPersonaAvatar: activePersonaAvatar,
                  hasUserMessages: true,
                  cardAvatar: selectedCardId,
                };
                setChatMetaStats((prev) => ({
                  ...prev,
                  totalMessages: appended.totalMessages || prev.totalMessages + 1,
                  endIndex: appended.totalMessages || prev.endIndex + 1,
                  hasUserMessages: true,
                  userMessageCount: (prev.userMessageCount || 0) + 1,
                  elapsedMs: appended.elapsedMs || 0,
                  syncStatus: `Delta Sync appended msg #${newUi.index + 1} (${appended.elapsedMs || 0} ms)`,
                }));
              }
            }

            if (hasPayload || createdFreshChat) {
              const nowIso = new Date().toISOString();
              patchCardChatSummary(selectedCardId, {
                latestChatMtime: nowIso,
                latestChatLastMessageAt: nowIso,
                ...(appendedTotalMessages !== null
                  ? { latestChatMessageCount: appendedTotalMessages }
                  : {}),
              });
              scrollToChatBottom();
            }
            assertTarget();
            const shouldContinueLastAi = continues(hasPayload);

            await runChatGenerationStream({
              mode: shouldContinueLastAi ? 'continue' : 'reply',
              targetFile,
              overrideMessages: generationHistory,
              ...(injectionTurn ? { injectionTurn } : {}),
              ...(shouldContinueLastAi ? { targetMessageIndex: tailMsg.index } : {}),
            });
            return { ok: true };
          }
        } catch (err) {
          setGenerationError(err?.message || 'Failed to append message before generation');
          return { ok: false, restoreDraft: !messageSaved };
        } finally {
          await injectionTurn?.release();
        }
      }

      // Demo card fallback (in-memory session + live API Hub streaming if configured)
      setActiveCheckpointId('');
      let nextDemoMessages = messages;
      if (hasPayload) {
        const aiRuntime = getCustomizationRuntimeSnapshot()?.chatAndAi;
        const formattedDemoText = applyTextFormattingRules(clean, {
          trimSpaces: aiRuntime?.trimSpaces !== false,
          collapseNewlines: aiRuntime?.collapseNewlines !== false,
          autoFixMarkdown: aiRuntime?.autoFixMarkdown !== false,
          trimIncompleteSentences: false,
        });
        const demoAttachments = await Promise.all(
          attachmentsSnapshot.map(async (att) => {
            const dataUrl =
              att.kind === 'image' && att.file ? await readFileAsBase64(att.file) : att.url || '';
            return {
              ...att,
              url: dataUrl || att.url || '',
              stUrl: dataUrl || '',
            };
          }),
        );
        const userMsg = {
          id: `m-${Date.now()}`,
          index: messages.length,
          sender: personaName,
          name: personaName,
          isUser: true,
          is_user: true,
          time: new Date().toISOString(),
          tokens: Math.max(8, Math.ceil(formattedDemoText.length / 4)),
          text: formattedDemoText,
          mes: formattedDemoText,
          swipeId: 0,
          swipeCount: 1,
          attachments: demoAttachments,
        };
        nextDemoMessages = [...messages, userMsg];
        setMessages(nextDemoMessages);
        scrollToChatBottom();
      }
      await runChatGenerationStream({
        mode: 'reply',
        targetFile: '',
        overrideMessages: nextDemoMessages,
      });
      return { ok: true };
    };

  const handleSend = async (payloadOrEvent) => {
    if (sendingRef.current) return { ok: false, restoreDraft: true };
    sendingRef.current = true;
    try { return await send(payloadOrEvent); } finally { sendingRef.current = false; }
  };

  return {
    handleGenerateSwipe,
    handleContinueMessage,
    handleSend,
  };
}
