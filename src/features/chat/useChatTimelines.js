import { useCallback, useMemo } from 'react';
import { getAuthorizedAssetUrl } from '@core/api/apiClient.js';
import { isDemoCardId, deriveCardChatSummaryPatch } from '@core/cards/cardsApi.js';
import { fetchCharacterChats, createNewChat, branchCharacterChat, selectChatMessageTimelineNode, manageChatCheckpoint, selectChatCheckpoint, selectChatBranch, updateChatMetadata } from '@core/chats/chatsApi.js';
import { buildTimelineForest, parseChatTitleAndBranch, resolveChatDisplayTitle } from '@core/chats/timelineForest.js';
import { getCustomizationRuntimeSnapshot } from '@core/customization/customizationRuntimeStore.js';

/**
 * Selects timeline revisions, manages checkpoints, and renames timelines.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useChatTimelines({ sessionState, generation, window, selectedCardId, setCardSaveStatus, groups, selectedCardIdRef, sessionPersonaHintRef, syncSessionPersona, setTimelinesOpen, pushToast, recordSessionPointer, isMobile, setLeftOpen, activeIntroIdx, patchCardChatSummary }) {
  const { activeChatFile, setActiveChatWorld, loadingChat, swipeMutationBusyRef, chatWindowSeqRef, setActiveCheckpointId, previousBranchReturn, setPreviousBranchReturn, syncLocalChatCheckpoints, loadedSessionRef, setActiveChatFile, setActiveChatPortraitUrl, setCommittedChatCardId, setMessages, mapServerMsgToUi, setChatMetaStats, olderPrefetchEpochRef, setTimelineJumpRequest, timelineJumpSeqRef, setChatRenameDialog, activeCheckpointId, setTimelineRefreshKey, setChatFiles, setTimelineChats, setChatListMeta, timelineChats, chatFiles, chatRenameDialog, savingChatRename, setSavingChatRename } = sessionState;
  const { isGenerating } = generation;
  const { clearOlderPrefetch, primeOlderMessagesPrefetch } = window;

  const handleChangeActiveChatWorld = useCallback(
      async (worldName) => {
        if (!selectedCardId || !activeChatFile) return;
        const clean = String(worldName || '').trim();
        try {
          await updateChatMetadata(selectedCardId, activeChatFile, {
            world_info: clean || null,
          });
          setActiveChatWorld(clean);
          setCardSaveStatus(clean ? `Chat lore set to "${clean}"` : 'Cleared chat lore');
          setTimeout(() => setCardSaveStatus(''), 2000);
        } catch (err) {
          setCardSaveStatus(`Chat lore error: ${err.message}`);
        }
      },
      [selectedCardId, activeChatFile, setActiveChatWorld, setCardSaveStatus],
    );

  const handleSelectTimelineMessage = useCallback(async (nodeId, revision) => {
      if (!selectedCardId || !activeChatFile || isGenerating || loadingChat || swipeMutationBusyRef.current) return;
      swipeMutationBusyRef.current = true;
      const reqSeq = ++chatWindowSeqRef.current;
      clearOlderPrefetch();
      try {
        const tailLimit = getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20;
        const isGroup = groups.some((g) => g.id === selectedCardId);
        const win = await selectChatMessageTimelineNode(
          selectedCardId,
          activeChatFile,
          nodeId,
          tailLimit,
          revision,
          isGroup,
        );
        if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return;
        setActiveCheckpointId('');
        if (win?.found && Array.isArray(win.messages)) {
          const resolvedName = win.fileName || activeChatFile;
          if (Array.isArray(win.checkpoints)) {
            syncLocalChatCheckpoints(resolvedName, win.checkpoints, win);
          }
          loadedSessionRef.current = {
            cardId: selectedCardId,
            chatFile: resolvedName,
          };
          setActiveChatFile(resolvedName);
          setActiveChatWorld(String(win.chatMetadata?.world_info || ''));
          const storedPortraitUrl =
            win.chatMetadata?.character_portrait_url ||
            win.chatMetadata?.scenario_portrait_url ||
            null;
          setActiveChatPortraitUrl(
            storedPortraitUrl ? getAuthorizedAssetUrl(storedPortraitUrl) : null,
          );
          setCommittedChatCardId(selectedCardId);
          setMessages(win.messages.map(mapServerMsgToUi));
          setChatMetaStats({
            chatMetadata: win.chatMetadata || {},
            macroHistory: win.macroHistory || null,
            globalMacroVariables: win.globalMacroVariables || {},
            totalMessages: win.totalMessages || 0,
            startIndex: win.startIndex || 0,
            endIndex: win.endIndex || 0,
            hasMoreOlder: Boolean(win.hasMoreOlder),
            hasMoreNewer: Boolean(win.hasMoreNewer),
            olderCount: win.olderCount || 0,
            olderHistoryTokens: Number(win.olderHistoryTokens || 0),
            olderHistoryRawTokens: Number(
              win.olderHistoryRawTokens ?? win.olderHistoryTokens ?? 0,
            ),
            hasUserMessages: Boolean(win.hasUserMessages),
            userMessageCount: Number(win.userMessageCount || 0),
            fileSize: win.fileSize || 0,
            elapsedMs: win.elapsedMs || 0,
            syncStatus: `Timeline jumped (${win.elapsedMs || 0} ms)`,
          });
          if (win.hasMoreOlder && (win.startIndex || 0) > 0) {
            const warmEpoch = olderPrefetchEpochRef.current;
            setTimeout(() => {
              if (olderPrefetchEpochRef.current === warmEpoch) {
                primeOlderMessagesPrefetch(selectedCardId, resolvedName, win.startIndex, tailLimit);
              }
            }, 0);
          }
          const nextHint = {
            chatPersonaAvatar: win.chatPersonaAvatar || null,
            hasUserMessages: Boolean(win.hasUserMessages),
            cardAvatar: selectedCardId,
          };
          sessionPersonaHintRef.current = nextHint;
          syncSessionPersona(nextHint);
          const jumpIndex = Number.isInteger(win.targetMessageIndex)
            ? win.targetMessageIndex
            : win.messages.at(-1)?.index ?? 0;
          setTimelineJumpRequest({
            index: jumpIndex,
            seq: ++timelineJumpSeqRef.current,
          });
        }
        setTimelinesOpen(false);
      } catch (error) {
        pushToast({ variant: 'error', message: error.message || 'Failed to jump to message' });
      } finally {
        swipeMutationBusyRef.current = false;
      }
    }, [selectedCardId, activeChatFile, isGenerating, loadingChat, swipeMutationBusyRef, chatWindowSeqRef, clearOlderPrefetch, groups, selectedCardIdRef, setActiveCheckpointId, setTimelinesOpen, loadedSessionRef, setActiveChatFile, setActiveChatWorld, setActiveChatPortraitUrl, setCommittedChatCardId, setMessages, mapServerMsgToUi, setChatMetaStats, sessionPersonaHintRef, syncSessionPersona, setTimelineJumpRequest, timelineJumpSeqRef, syncLocalChatCheckpoints, olderPrefetchEpochRef, primeOlderMessagesPrefetch, pushToast]);

  const handleManageMessageCheckpoint = useCallback(
      async (payload = {}) => {
        const {
          file = null,
          action = 'set',
          messageIndex = null,
          swipeId = null,
          nodeId = null,
          checkpointId = null,
          checkpoint = null,
          label = '',
          defaultLabel = '',
        } = payload || {};

        const targetFile = file || activeChatFile;
        const msgNum = Number.isInteger(messageIndex) ? messageIndex + 1 : 1;
        const fallbackTitle = defaultLabel || `Checkpoint #${msgNum}`;

        if (!selectedCardId || isDemoCardId(selectedCardId) || !targetFile) {
          if (action === 'open-rename') return null;
          if (Number.isInteger(messageIndex)) {
            setMessages((prev) =>
              prev.map((m, idx) => {
                if ((m.index ?? idx) !== messageIndex) return m;
                if (action === 'remove') return { ...m, checkpoint: null };
                return {
                  ...m,
                  checkpoint: {
                    id: checkpoint?.id || `demo_cp_${messageIndex}`,
                    label: String(label || fallbackTitle).trim() || fallbackTitle,
                    kind: 'manual',
                    createdAt: Date.now(),
                  },
                };
              }),
            );
          }
          return null;
        }

        if (action === 'open-rename') {
          const currentCp = checkpoint || null;
          setChatRenameDialog({
            kind: 'checkpoint',
            targetFile,
            messageIndex,
            swipeId,
            nodeId,
            checkpointId: currentCp?.id || checkpointId || null,
            currentTitle: currentCp?.label || fallbackTitle,
            defaultTitle: fallbackTitle,
            subtitle: Number.isInteger(messageIndex) ? `Message #${messageIndex + 1}` : undefined,
          });
          return null;
        }

        if (isGenerating) return null;
        const isGroup = groups.some((g) => g.id === selectedCardId);
        const tailLimit = getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20;

        try {
          const res = await manageChatCheckpoint(selectedCardId, {
            file: targetFile,
            action,
            messageIndex,
            swipeId,
            nodeId,
            checkpointId: checkpointId || checkpoint?.id || null,
            label: String(label || fallbackTitle).trim(),
            limit: tailLimit,
            isGroup,
          });

          if (Array.isArray(res?.checkpoints)) {
            syncLocalChatCheckpoints(targetFile, res.checkpoints, res);
          }

          if (targetFile === activeChatFile && Number.isInteger(messageIndex) && !nodeId) {
            setMessages((prev) =>
              prev.map((item) => {
                if (item.index !== messageIndex) return item;
                const targetSwipe =
                  swipeId === null || swipeId === undefined ? item.swipeId ?? 0 : Number(swipeId);
                if ((item.swipeId ?? 0) !== targetSwipe) return item;
                return { ...item, checkpoint: res?.checkpoint || null };
              }),
            );
          } else if (targetFile === activeChatFile && Array.isArray(res?.messages)) {
            const byIndex = new Map(res.messages.map((m) => [m.index, m.checkpoint || null]));
            setMessages((prev) =>
              prev.map((item) =>
                byIndex.has(item.index) ? { ...item, checkpoint: byIndex.get(item.index) } : item,
              ),
            );
          }

          if (action === 'remove') {
            const removedId = checkpointId || checkpoint?.id || '';
            if (removedId && activeCheckpointId === removedId) {
              setActiveCheckpointId('');
            }
          }

          setTimelineRefreshKey((k) => k + 1);
          pushToast({
            variant: 'success',
            icon: 'flag',
            message:
              action === 'remove'
                ? 'Checkpoint removed'
                : action === 'rename'
                  ? `Checkpoint renamed to "${res?.checkpoint?.label || label}"`
                  : `Checkpoint "${res?.checkpoint?.label || fallbackTitle}" saved`,
          });
          return res;
        } catch (err) {
          pushToast({
            variant: 'error',
            message: err?.message || 'Failed to update checkpoint',
          });
          return null;
        }
      },
      [activeChatFile, selectedCardId, isGenerating, groups, setMessages, setChatRenameDialog, setTimelineRefreshKey, pushToast, syncLocalChatCheckpoints, activeCheckpointId, setActiveCheckpointId],
    );

  const handleOpenRenameCheckpointFromList = useCallback(
      (fileName, cp) => {
        if (!fileName || !cp) return;
        handleManageMessageCheckpoint({
          file: fileName,
          action: 'open-rename',
          messageIndex: cp.messageIndex,
          swipeId: cp.swipeId,
          checkpoint: cp,
          checkpointId: cp.id,
          defaultLabel: `Checkpoint #${Number(cp.messageIndex || 0) + 1}`,
        });
      },
      [handleManageMessageCheckpoint],
    );

  const handleRemoveCheckpointFromList = useCallback(
      async (fileName, cpId) => {
        if (!fileName || !cpId) return;
        await handleManageMessageCheckpoint({
          file: fileName,
          action: 'remove',
          checkpointId: cpId,
        });
      },
      [handleManageMessageCheckpoint],
    );

  const handleSelectCheckpointFromList = useCallback(
      async (fileName, checkpointId) => {
        const targetFile = fileName || activeChatFile;
        if (
          !selectedCardId ||
          isDemoCardId(selectedCardId) ||
          !targetFile ||
          !checkpointId ||
          isGenerating ||
          loadingChat ||
          swipeMutationBusyRef.current
        ) {
          return;
        }

        swipeMutationBusyRef.current = true;
        const reqSeq = ++chatWindowSeqRef.current;
        clearOlderPrefetch();
        try {
          const tailLimit = getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20;
          const isGroup = groups.some((g) => g.id === selectedCardId);
          const win = await selectChatCheckpoint(selectedCardId, {
            file: targetFile,
            checkpointId,
            limit: tailLimit,
            isGroup,
          });
          if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) {
            return;
          }
          if (win?.found && Array.isArray(win.messages)) {
            const resolvedName = win.fileName || targetFile;
            loadedSessionRef.current = {
              cardId: selectedCardId,
              chatFile: resolvedName,
            };
            setActiveChatFile(resolvedName);
            setActiveCheckpointId(checkpointId);
            recordSessionPointer(selectedCardId, resolvedName);
            setActiveChatWorld(String(win.chatMetadata?.world_info || ''));
            const storedPortraitUrl =
              win.chatMetadata?.character_portrait_url ||
              win.chatMetadata?.scenario_portrait_url ||
              null;
            setActiveChatPortraitUrl(
              storedPortraitUrl ? getAuthorizedAssetUrl(storedPortraitUrl) : null,
            );
            setCommittedChatCardId(selectedCardId);
            setMessages(win.messages.map(mapServerMsgToUi));
            if (Array.isArray(win.checkpoints)) {
              syncLocalChatCheckpoints(resolvedName, win.checkpoints, win);
            }
            setChatMetaStats({
              chatMetadata: win.chatMetadata || {},
              macroHistory: win.macroHistory || null,
              globalMacroVariables: win.globalMacroVariables || {},
              totalMessages: win.totalMessages || 0,
              startIndex: win.startIndex || 0,
              endIndex: win.endIndex || 0,
              hasMoreOlder: Boolean(win.hasMoreOlder),
              hasMoreNewer: Boolean(win.hasMoreNewer),
              olderCount: win.olderCount || 0,
              olderHistoryTokens: Number(win.olderHistoryTokens || 0),
              olderHistoryRawTokens: Number(
                win.olderHistoryRawTokens ?? win.olderHistoryTokens ?? 0,
              ),
              hasUserMessages: Boolean(win.hasUserMessages),
              userMessageCount: Number(win.userMessageCount || 0),
              fileSize: win.fileSize || 0,
              elapsedMs: win.elapsedMs || 0,
              syncStatus: `Jumped to checkpoint "${win.checkpoint?.label || 'Checkpoint'}"`,
            });
            if (win.hasMoreOlder && (win.startIndex || 0) > 0) {
              const warmEpoch = olderPrefetchEpochRef.current;
              setTimeout(() => {
                if (olderPrefetchEpochRef.current === warmEpoch) {
                  primeOlderMessagesPrefetch(selectedCardId, resolvedName, win.startIndex, tailLimit);
                }
              }, 0);
            }
            const nextHint = {
              chatPersonaAvatar: win.chatPersonaAvatar || null,
              hasUserMessages: Boolean(win.hasUserMessages),
              cardAvatar: selectedCardId,
            };
            sessionPersonaHintRef.current = nextHint;
            syncSessionPersona(nextHint);
            const jumpIndex = Number.isInteger(win.targetMessageIndex)
              ? win.targetMessageIndex
              : win.checkpoint?.messageIndex ?? win.messages.at(-1)?.index ?? 0;
            setTimelineJumpRequest({
              index: jumpIndex,
              seq: ++timelineJumpSeqRef.current,
            });
            setTimelineRefreshKey((k) => k + 1);
          }
          setTimelinesOpen(false);
          if (isMobile) setLeftOpen(false);
        } catch (err) {
          pushToast({
            variant: 'error',
            message: err?.message || 'Failed to jump to checkpoint',
          });
        } finally {
          swipeMutationBusyRef.current = false;
        }
      },
      [activeChatFile, selectedCardId, isGenerating, loadingChat, swipeMutationBusyRef, chatWindowSeqRef, clearOlderPrefetch, groups, selectedCardIdRef, setTimelinesOpen, isMobile, setLeftOpen, loadedSessionRef, setActiveChatFile, setActiveCheckpointId, recordSessionPointer, setActiveChatWorld, setActiveChatPortraitUrl, setCommittedChatCardId, setMessages, mapServerMsgToUi, setChatMetaStats, sessionPersonaHintRef, syncSessionPersona, setTimelineJumpRequest, timelineJumpSeqRef, setTimelineRefreshKey, syncLocalChatCheckpoints, olderPrefetchEpochRef, primeOlderMessagesPrefetch, pushToast],
    );

  const handleSelectBranchFromList = useCallback(
      async (fileName, branchPath) => {
        const targetFile = fileName || activeChatFile;
        if (
          !selectedCardId ||
          isDemoCardId(selectedCardId) ||
          !targetFile ||
          !Array.isArray(branchPath) ||
          branchPath.length === 0 ||
          isGenerating ||
          loadingChat ||
          swipeMutationBusyRef.current
        ) {
          return false;
        }

        swipeMutationBusyRef.current = true;
        const reqSeq = ++chatWindowSeqRef.current;
        clearOlderPrefetch();
        try {
          const tailLimit = getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20;
          const isGroup = groups.some((g) => g.id === selectedCardId);
          const win = await selectChatBranch(selectedCardId, {
            file: targetFile,
            path: branchPath,
            limit: tailLimit,
            isGroup,
          });
          if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) {
            return false;
          }
          if (win?.found && Array.isArray(win.messages)) {
            const resolvedName = win.fileName || targetFile;
            loadedSessionRef.current = {
              cardId: selectedCardId,
              chatFile: resolvedName,
            };
            setActiveChatFile(resolvedName);
            setActiveCheckpointId('');
            setPreviousBranchReturn(null);
            recordSessionPointer(selectedCardId, resolvedName);
            setActiveChatWorld(String(win.chatMetadata?.world_info || ''));
            const storedPortraitUrl =
              win.chatMetadata?.character_portrait_url ||
              win.chatMetadata?.scenario_portrait_url ||
              null;
            setActiveChatPortraitUrl(
              storedPortraitUrl ? getAuthorizedAssetUrl(storedPortraitUrl) : null,
            );
            setCommittedChatCardId(selectedCardId);
            setMessages(win.messages.map(mapServerMsgToUi));
            syncLocalChatCheckpoints(resolvedName, win.checkpoints || [], win);
            setChatMetaStats({
              chatMetadata: win.chatMetadata || {},
              macroHistory: win.macroHistory || null,
              globalMacroVariables: win.globalMacroVariables || {},
              totalMessages: win.totalMessages || 0,
              startIndex: win.startIndex || 0,
              endIndex: win.endIndex || 0,
              hasMoreOlder: Boolean(win.hasMoreOlder),
              hasMoreNewer: Boolean(win.hasMoreNewer),
              olderCount: win.olderCount || 0,
              olderHistoryTokens: Number(win.olderHistoryTokens || 0),
              olderHistoryRawTokens: Number(
                win.olderHistoryRawTokens ?? win.olderHistoryTokens ?? 0,
              ),
              hasUserMessages: Boolean(win.hasUserMessages),
              userMessageCount: Number(win.userMessageCount || 0),
              fileSize: win.fileSize || 0,
              elapsedMs: win.elapsedMs || 0,
              syncStatus: `Switched branch (${win.totalMessages || 0} msgs)`,
            });
            if (win.hasMoreOlder && (win.startIndex || 0) > 0) {
              const warmEpoch = olderPrefetchEpochRef.current;
              setTimeout(() => {
                if (olderPrefetchEpochRef.current === warmEpoch) {
                  primeOlderMessagesPrefetch(selectedCardId, resolvedName, win.startIndex, tailLimit);
                }
              }, 0);
            }
            const nextHint = {
              chatPersonaAvatar: win.chatPersonaAvatar || null,
              hasUserMessages: Boolean(win.hasUserMessages),
              cardAvatar: selectedCardId,
            };
            sessionPersonaHintRef.current = nextHint;
            syncSessionPersona(nextHint);
            setTimelineRefreshKey((k) => k + 1);
          }
          setTimelinesOpen(false);
          if (isMobile) setLeftOpen(false);
          return true;
        } catch (err) {
          pushToast({
            variant: 'error',
            message: err?.message || 'Failed to switch branch',
          });
          return false;
        } finally {
          swipeMutationBusyRef.current = false;
        }
      },
      [activeChatFile, selectedCardId, isGenerating, loadingChat, swipeMutationBusyRef, chatWindowSeqRef, clearOlderPrefetch, groups, selectedCardIdRef, setTimelinesOpen, isMobile, setLeftOpen, loadedSessionRef, setActiveChatFile, setActiveCheckpointId, setPreviousBranchReturn, recordSessionPointer, setActiveChatWorld, setActiveChatPortraitUrl, setCommittedChatCardId, setMessages, mapServerMsgToUi, setChatMetaStats, sessionPersonaHintRef, syncSessionPersona, setTimelineRefreshKey, syncLocalChatCheckpoints, olderPrefetchEpochRef, primeOlderMessagesPrefetch, pushToast],
    );

  const handleReturnToPreviousBranch = useCallback(async () => {
      if (!previousBranchReturn || previousBranchReturn.chatFile !== activeChatFile) return false;
      const targetPath = [
        {
          index: previousBranchReturn.messageIndex,
          swipeId: previousBranchReturn.previousSwipeId,
        },
      ];
      return handleSelectBranchFromList(activeChatFile, targetPath);
    }, [previousBranchReturn, activeChatFile, handleSelectBranchFromList]);

  const handleDismissPreviousBranchReturn = useCallback(() => {
      setPreviousBranchReturn(null);
    }, [setPreviousBranchReturn]);

  const handleCreateBranchAtMessage = useCallback(
      async (mesIndex, options = {}) => {
        const { deferApply = false } = options || {};
        if (mesIndex === undefined || mesIndex === null || !selectedCardId) {
          return null;
        }

        // Demo card fallback: slice local messages up to mesIndex inclusive
        if (isDemoCardId(selectedCardId)) {
          const applyDemo = () => {
            setMessages((prev) =>
              prev.filter((m, idx) => (m.index !== undefined ? m.index : idx) <= mesIndex),
            );
          };
          if (!deferApply) applyDemo();
          return {
            fileName: 'Demo - Branch #1.jsonl',
            branchLabel: 'Branch #1',
            apply: applyDemo,
          };
        }

        try {
          let sourceFile = activeChatFile;
          if (!sourceFile) {
            const created = await createNewChat(selectedCardId, activeIntroIdx);
            sourceFile = created?.fileName || '';
          }
          if (!sourceFile) return null;

          const branched = await branchCharacterChat(selectedCardId, sourceFile, {
            upToMessageIndex: mesIndex,
          });
          if (!branched?.fileName) return null;

          const chatListRes = await fetchCharacterChats(selectedCardId, {
            offset: 0,
            limit: null,
          });
          const files = chatListRes?.chats || [];

          const targetCardId = selectedCardId;
          const applyBranchState = () => {
            clearOlderPrefetch();
            loadedSessionRef.current = {
              cardId: targetCardId,
              chatFile: branched.fileName,
            };
            setActiveChatFile(branched.fileName);
            setActiveChatWorld(String(branched.chatMetadata?.world_info || ''));
            const branchedMsgPortraitUrl =
              branched.chatMetadata?.character_portrait_url ||
              branched.chatMetadata?.scenario_portrait_url ||
              null;
            setActiveChatPortraitUrl(
              branchedMsgPortraitUrl ? getAuthorizedAssetUrl(branchedMsgPortraitUrl) : null,
            );
            setCommittedChatCardId(targetCardId);
            const branchedUiMessages = (branched.messages || []).map(mapServerMsgToUi);
            setMessages(branchedUiMessages);
            setChatFiles(files);
            setTimelineChats(files);
            const nextHint = {
              chatPersonaAvatar: branched.chatPersonaAvatar || null,
              hasUserMessages: Boolean(branched.hasUserMessages),
              cardAvatar: targetCardId,
            };
            sessionPersonaHintRef.current = nextHint;
            syncSessionPersona(nextHint);
            recordSessionPointer(targetCardId, branched.fileName);
            setChatListMeta({
              totalChats: chatListRes?.totalChats ?? files.length,
              hasMore: Boolean(chatListRes?.hasMore),
              nextOffset: chatListRes?.nextOffset ?? files.length,
              loadingMore: false,
            });
            setChatMetaStats({
              totalMessages: branched.totalMessages || 0,
              chatMetadata: branched.chatMetadata || {},
              macroHistory: branched.macroHistory || null,
              globalMacroVariables: branched.globalMacroVariables || {},
              startIndex: branched.startIndex || 0,
              endIndex: branched.endIndex || 0,
              hasMoreOlder: Boolean(branched.hasMoreOlder),
              olderCount: branched.olderCount || 0,
              olderHistoryTokens: Number(branched.olderHistoryTokens || 0),
              olderHistoryRawTokens: Number(
                branched.olderHistoryRawTokens ?? branched.olderHistoryTokens ?? 0,
              ),
              hasUserMessages: Boolean(branched.hasUserMessages),
              userMessageCount: Number(branched.userMessageCount || 0),
              fileSize: branched.fileSize || 0,
              elapsedMs: branched.elapsedMs || 0,
              syncStatus: `Created ${branched.fileName} up to msg #${mesIndex + 1} (${branched.elapsedMs || 0} ms)`,
            });
            if (branched.hasMoreOlder && (branched.startIndex || 0) > 0) {
              const warmEpoch = olderPrefetchEpochRef.current;
              const tailLimit =
                getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20;
              setTimeout(() => {
                if (olderPrefetchEpochRef.current === warmEpoch) {
                  primeOlderMessagesPrefetch(
                    targetCardId,
                    branched.fileName,
                    branched.startIndex,
                    tailLimit,
                  );
                }
              }, 0);
            }
            patchCardChatSummary(
              targetCardId,
              deriveCardChatSummaryPatch({
                chatsCount: chatListRes?.totalChats ?? files.length,
                chats: files,
                activeChatFile: branched.fileName,
                activeMessages: branchedUiMessages,
                activeTotalMessages: branched.totalMessages ?? branchedUiMessages.length,
                fallbackMtimeIso: new Date().toISOString(),
              }),
            );
          };

          if (!deferApply) {
            applyBranchState();
          }

          return {
            fileName: branched.fileName,
            chats: files,
            apply: applyBranchState,
          };
        } catch (err) {
          pushToast({
            variant: 'error',
            message: err?.message || 'Failed to create chat branch',
          });
          return null;
        }
      },
      [selectedCardId, setMessages, activeChatFile, activeIntroIdx, clearOlderPrefetch, loadedSessionRef, setActiveChatFile, setActiveChatWorld, setActiveChatPortraitUrl, setCommittedChatCardId, mapServerMsgToUi, setChatFiles, setTimelineChats, sessionPersonaHintRef, syncSessionPersona, recordSessionPointer, setChatListMeta, setChatMetaStats, patchCardChatSummary, olderPrefetchEpochRef, primeOlderMessagesPrefetch, pushToast],
    );

  const activeTimelineChats = timelineChats.length > 0 ? timelineChats : chatFiles;

  const timelineForest = useMemo(
      () => buildTimelineForest(activeTimelineChats),
      [activeTimelineChats],
    );

  const activeChatNode = useMemo(
      () => (activeChatFile ? timelineForest.byFile.get(activeChatFile) || null : null),
      [timelineForest, activeChatFile],
    );

  const activeChatDisplayTitle = useMemo(
      () => (activeChatFile ? resolveChatDisplayTitle(activeChatNode, activeChatFile) : ''),
      [activeChatNode, activeChatFile],
    );

  const handleOpenRenameChatBranch = useCallback(
      (fileName = null) => {
        if (!selectedCardId || isDemoCardId(selectedCardId)) return;
        const targetFile = fileName || activeChatFile;
        if (!targetFile) return;

        const node = timelineForest.byFile.get(targetFile) || null;
        const parsed = parseChatTitleAndBranch(targetFile);
        const defaultTitle = parsed.branchLabel
          ? `${node?.timelineTitle || parsed.baseTitle} — ${parsed.branchLabel}`
          : parsed.baseTitle;
        const customTitle = String(node?.customTitle || '').trim();

        setChatRenameDialog({
          kind: 'branch',
          targetFile,
          contextFile: targetFile,
          currentTitle: customTitle || defaultTitle,
          defaultTitle,
          hasCustomTitle: Boolean(customTitle),
        });
      },
      [selectedCardId, activeChatFile, timelineForest.byFile, setChatRenameDialog],
    );

  const handleOpenRenameTimeline = useCallback(
      (rootFile = null) => {
        if (!selectedCardId || isDemoCardId(selectedCardId)) return;
        const resolvedRoot =
          rootFile ||
          activeChatNode?.rootFile ||
          activeChatFile;
        if (!resolvedRoot) return;

        const group = timelineForest.groups.find((g) => g.rootFile === resolvedRoot) || null;
        const rootNode = group?.rootNode || timelineForest.byFile.get(resolvedRoot) || null;
        const parsed = parseChatTitleAndBranch(resolvedRoot);
        const defaultTitle = group?.defaultTitle || parsed.baseTitle;
        const customTl = String(
          group?.customTimelineTitle || rootNode?.customTimelineTitle || '',
        ).trim();

        // Use the active chat in this timeline (or freshest leaf) as context when generating a timeline title
        const contextFile =
          (activeChatNode?.rootFile === resolvedRoot && activeChatFile) ||
          group?.leafNodes?.[0]?.fileName ||
          resolvedRoot;

        setChatRenameDialog({
          kind: 'timeline',
          targetFile: resolvedRoot,
          contextFile,
          currentTitle: customTl || defaultTitle,
          defaultTitle,
          hasCustomTitle: Boolean(customTl),
        });
      },
      [selectedCardId, activeChatNode?.rootFile, activeChatFile, timelineForest.groups, timelineForest.byFile, setChatRenameDialog],
    );

  const handleRemoveCheckpointFromRenameDialog = useCallback(
      async (dialogTarget = null) => {
        const target = dialogTarget || chatRenameDialog;
        if (!target || target.kind !== 'checkpoint' || savingChatRename) return;
        setSavingChatRename(true);
        try {
          await handleManageMessageCheckpoint({
            file: target.targetFile,
            action: 'remove',
            messageIndex: target.messageIndex,
            swipeId: target.swipeId,
            nodeId: target.nodeId,
            checkpointId: target.checkpointId,
          });
          setChatRenameDialog(null);
        } finally {
          setSavingChatRename(false);
        }
      },
      [chatRenameDialog, savingChatRename, setSavingChatRename, handleManageMessageCheckpoint, setChatRenameDialog],
    );

  const handleSaveChatRename = useCallback(
      async (rawNextTitle = '', target = chatRenameDialog) => {
        if (!target || !selectedCardId || isDemoCardId(selectedCardId) || savingChatRename) {
          return;
        }
        const trimmed = String(rawNextTitle ?? '').trim();

        if (target.kind === 'checkpoint') {
          const finalLabel = trimmed || target.defaultTitle || 'Checkpoint';
          setSavingChatRename(true);
          try {
            await handleManageMessageCheckpoint({
              file: target.targetFile,
              action: target.checkpointId ? 'rename' : 'set',
              messageIndex: target.messageIndex,
              swipeId: target.swipeId,
              nodeId: target.nodeId,
              checkpointId: target.checkpointId,
              label: finalLabel,
              defaultLabel: target.defaultTitle,
            });
            if (target === chatRenameDialog) setChatRenameDialog(null);
          } finally {
            setSavingChatRename(false);
          }
          return;
        }

        const isResetOrSameAsDefault =
          !trimmed || trimmed === target.defaultTitle;
        const valueToPersist = isResetOrSameAsDefault ? null : trimmed;
        const metaKey =
          target.kind === 'timeline' ? 'timeline_title' : 'chat_title';

        const isGroup = groups.some((g) => g.id === selectedCardId);

        setSavingChatRename(true);
        try {
          const metaPatch =
            metaKey === 'chat_title'
              ? {
                  [metaKey]: valueToPersist,
                  chat_title_source: valueToPersist ? 'manual' : null,
                }
              : { [metaKey]: valueToPersist };
          await updateChatMetadata(
            selectedCardId,
            target.targetFile,
            metaPatch,
            isGroup,
          );

          const nextValueStr = valueToPersist || '';
          const applyLocalPatch = (list) =>
            Array.isArray(list)
              ? list.map((item) =>
                  item.fileName === target.targetFile
                    ? {
                        ...item,
                        ...(metaKey === 'timeline_title'
                          ? { customTimelineTitle: nextValueStr }
                          : { customTitle: nextValueStr }),
                      }
                    : item,
                )
              : list;

          setChatFiles(applyLocalPatch);
          setTimelineChats(applyLocalPatch);
          if (target === chatRenameDialog) setChatRenameDialog(null);

          pushToast({
            variant: 'success',
            icon: 'edit',
            message: valueToPersist
              ? `Renamed ${target.kind === 'timeline' ? 'timeline' : 'branch'} to "${valueToPersist}"`
              : `Restored default ${target.kind === 'timeline' ? 'timeline' : 'branch'} title`,
          });
        } catch (err) {
          pushToast({
            variant: 'error',
            message: err?.message || 'Failed to save title',
          });
        } finally {
          setSavingChatRename(false);
        }
      },
      [chatRenameDialog, selectedCardId, savingChatRename, groups, setSavingChatRename, handleManageMessageCheckpoint, setChatRenameDialog, setChatFiles, setTimelineChats, pushToast],
    );

  const handleRenameChatBranch = useCallback(
      (rawNextTitle, fileName = activeChatFile) => {
        if (!fileName) return;
        const node = timelineForest.byFile.get(fileName) || null;
        const parsed = parseChatTitleAndBranch(fileName);
        const defaultTitle = parsed.branchLabel
          ? `${node?.timelineTitle || parsed.baseTitle} — ${parsed.branchLabel}`
          : parsed.baseTitle;
        return handleSaveChatRename(rawNextTitle, {
          kind: 'branch',
          targetFile: fileName,
          defaultTitle,
        });
      },
      [activeChatFile, timelineForest.byFile, handleSaveChatRename],
    );

  return {
    handleChangeActiveChatWorld,
    handleSelectTimelineMessage,
    handleManageMessageCheckpoint,
    handleOpenRenameCheckpointFromList,
    handleRemoveCheckpointFromList,
    handleSelectCheckpointFromList,
    handleSelectBranchFromList,
    handleReturnToPreviousBranch,
    handleDismissPreviousBranchReturn,
    handleCreateBranchAtMessage,
    timelineForest,
    activeChatDisplayTitle,
    handleOpenRenameChatBranch,
    handleRenameChatBranch,
    handleOpenRenameTimeline,
    handleRemoveCheckpointFromRenameDialog,
    handleSaveChatRename,
  };
}
