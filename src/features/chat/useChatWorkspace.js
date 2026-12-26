import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getAuthorizedAssetUrl } from '@core/api/apiClient.js';
import { selectComfyImageSwipe, updateComfyImagePrompt } from '@core/api/comfyui.js';
import {
  fetchCharacterCard,
  isDemoCardId,
  toChatPortraitUrl,
  deriveCardChatSummaryPatch,
} from '@core/cards/cardsApi.js';
import {
  fetchCharacterChats,
  fetchChatWindow,
  createNewChat,
  branchCharacterChat,
  deleteCharacterChats,
  deleteAllCharacterChats,
  deduplicateCharacterChats,
  cleanDeadEndCharacterChats,
  downloadCharacterChatsZip,
  importCharacterChats,
  uploadChatAttachments,
  appendMessageToChat,
  switchChatMessageSwipe,
  selectChatMessageTimelineNode,
  manageChatCheckpoint,
  selectChatCheckpoint,
  patchMessageInChat,
  duplicateMessageInChat,
  moveMessageInChat,
  deleteSwipeFromMessage,
  deleteMessageFromChat,
  deleteMessagesFromChat,
  updateChatMetadata,
} from '@core/chats/chatsApi.js';
import { computeActiveHeadPoint } from '@core/chats/chatCheckpoints.js';
import {
  buildTimelineForest,
  parseChatTitleAndBranch,
  resolveChatDisplayTitle,
  resolvePreferredCharacterChatFile,
} from '@core/chats/timelineForest.js';
import { getCustomizationRuntimeSnapshot } from '@core/customization/customizationRuntimeStore.js';
import { reconcileChatMessages } from '@core/chats/messageReconciliation.js';
import { reconcileMovedMessages, reconcileDuplicatedMessages } from '@core/chats/messageStructure.js';
import { reconcileDeletedMessages } from '@core/chats/messageDeletion.js';
import { applyTextFormattingRules } from '@core/messages/messageDecorator.js';
import { readFileAsBase64 } from '@core/utils/imageCodec.js';
import { revokeAttachmentDraft } from '@ui/index.js';
import { useChatStreaming } from './useChatStreaming.js';
import { useLegacyBranchMigration } from './useLegacyBranchMigration.js';

/**
 * Domain workspace controller for `.jsonl` chat windows, tail-first pagination,
 * timeline branching, bulk chat import/export/delete, message swipes, edits,
 * batch deletions, file attachments, and LLM generation streaming.
 */
export function useChatWorkspace({
  isMobile,
  cards,
  groups,
  selectedCardId,
  selectedCardIdRef,
  hasActiveCharacter,
  activeCharacter,
  activeCardFull,
  matchedActiveCardFull,
  activeIntroIdx,
  setActiveIntroIdx,
  commitLoadedActiveCard,
  patchCardChatSummary,
  handleDeleteCard,
  setCardSaveStatus,
  personaName,
  activePersonaAvatar,
  sessionPersonaHintRef,
  syncSessionPersona,
  activeOpenaiDoc,
  apiHubState,
  setApiHubState,
  timelinesOpen: _timelinesOpen,
  setTimelinesOpen,
  setEditingPromptSelection,
  setEditingIntroTarget,
  setEditingLoreTarget,
  setCreateCharacterModalOpen,
  setPersonaModalOpen,
  setSheetExpanded,
  setLeftOpen,
  setRightOpen,
  setLeftTab,
  setRightTab,
  consumeRestoredChatFile,
  recordSessionPointer,
  forgetDeletedCharacterChats,
  finishBootSplash,
  runWithWorkspaceUnsavedGuard,
  chatStreamRef: _chatStreamRef,
  chatComposerRef: _chatComposerRef,
  scrollToChatBottom,
  pushToast,
}) {
  const [committedChatCardId, setCommittedChatCardId] = useState('');
  const [loadingCardAndChats, setLoadingCardAndChats] = useState(false);
  const [characterEnterState, setCharacterEnterState] = useState({
    cardId: '',
    token: 0,
    completedToken: 0,
  });

  const effectiveCharacterCardId =
    hasActiveCharacter && selectedCardId && !isDemoCardId(selectedCardId)
      ? selectedCardId
      : '';

  if (effectiveCharacterCardId !== characterEnterState.cardId) {
    setCharacterEnterState((prev) => ({
      cardId: effectiveCharacterCardId,
      token: effectiveCharacterCardId ? prev.token + 1 : prev.token,
      completedToken: prev.completedToken,
    }));
  }

  const completeCharacterEnter = useCallback((finishedToken) => {
    if (!finishedToken) return;
    setCharacterEnterState((prev) =>
      prev.completedToken >= finishedToken
        ? prev
        : { ...prev, completedToken: finishedToken },
    );
  }, []);
  const [activeChatWorld, setActiveChatWorld] = useState('');
  const [activeChatPortraitUrl, setActiveChatPortraitUrl] = useState(null);
  const [swipeIdx, setSwipeIdx] = useState(0);

  const [chatFiles, setChatFiles] = useState([]);
  const [chatListMeta, setChatListMeta] = useState({
    totalChats: 0,
    hasMore: false,
    nextOffset: 0,
    loadingMore: false,
  });
  const [activeChatFile, setActiveChatFile] = useState('');
  const [timelineChats, setTimelineChats] = useState([]);
  const [loadingTimelines, setLoadingTimelines] = useState(false);
  const [focusedTimelineRequest, setFocusedTimelineRequest] = useState(null);
  const [focusedTimelineNodeFile, setFocusedTimelineNodeFile] = useState('');
  const [timelineJumpRequest, setTimelineJumpRequest] = useState(null);
  const [chatMetaStats, setChatMetaStats] = useState({
    totalMessages: 0,
    startIndex: 0,
    endIndex: 0,
    hasMoreOlder: false,
    olderCount: 0,
    olderHistoryTokens: 0,
    olderHistoryRawTokens: 0,
    fileSize: 0,
    elapsedMs: 0,
    syncStatus: '',
  });
  const [loadingChat, setLoadingChat] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [chatBulkBusy, setChatBulkBusy] = useState(false);
  const [duplicatePlanDialog, setDuplicatePlanDialog] = useState(null);
  const [deduplicating, setDeduplicating] = useState(false);
  const [deadEndPlanDialog, setDeadEndPlanDialog] = useState(null);
  const [cleaningDeadEnds, setCleaningDeadEnds] = useState(false);
  const [chatRenameDialog, setChatRenameDialog] = useState(null);
  const [savingChatRename, setSavingChatRename] = useState(false);
  const [activeCheckpointId, setActiveCheckpointId] = useState('');
  const [timelineRefreshKey, setTimelineRefreshKey] = useState(0);
  const [messages, setMessages] = useState([]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const loadedSessionRef = useRef({ cardId: null, chatFile: null });
  const chatWindowSeqRef = useRef(0);
  const timelineJumpSeqRef = useRef(0);
  const swipeMutationBusyRef = useRef(false);
  const loadingNewerRef = useRef(false);
  const cardLoadSeqRef = useRef(0);
  const creatingNewChatRef = useRef(false);
  const loadingOlderRef = useRef(false);
  const olderPrefetchEpochRef = useRef(0);
  const olderPrefetchRef = useRef({
    key: '',
    limit: 0,
    promise: null,
    data: null,
  });
  const paginationStateRef = useRef({
    selectedCardId: '',
    activeChatFile: '',
    startIndex: 0,
    hasMoreOlder: false,
    loadingChat: false,
  });
  paginationStateRef.current = {
    selectedCardId,
    activeChatFile,
    startIndex: chatMetaStats.startIndex,
    hasMoreOlder: Boolean(chatMetaStats.hasMoreOlder),
    loadingChat,
  };

  const mapServerMsgToUi = useCallback(
    (m) => ({
      id: `msg-${m.index}`,
      index: m.index,
      sender: m.name,
      isUser: Boolean(m.is_user),
      isSystem: Boolean(m.is_system),
      image: m.image || null,
      plugin: m.plugin || null,
      imageReply: m.imageReply || null,
      time: m.send_date || 'Saved',
      tokens: m.tokens || Math.max(8, Math.ceil(String(m.mes || '').length / 3.8)),
      text: String(m.mes || ''),
      swipeId: Number(m.swipe_id ?? 0),
      swipeCount: Number(m.swipe_count ?? 1),
      reasoning: m.reasoning || '',
      reasoningDurationMs: m.reasoningDurationMs ?? null,
      durationMs: m.durationMs ?? m.extra?.time_spent ?? null,
      api: m.extra?.api || null,
      model: m.extra?.model || null,
      fallbackInfo: m.fallbackInfo || m.extra?.fallback_info || null,
      worldInfoInfo: m.worldInfoInfo || m.extra?.world_info_activated || null,
      tokenUsage: m.tokenUsage || m.extra?.token_usage || null,
      userAvatarUrl: m.userAvatarUrl || null,
      userAvatarMissing: Boolean(m.userAvatarMissing),
      attachments: Array.isArray(m.attachments) ? m.attachments : [],
      checkpoint: m.checkpoint || null,
    }),
    [],
  );

  const syncLocalChatCheckpoints = useCallback(
    (targetFile, nextCheckpoints, windowPatch = null) => {
      if (!targetFile || !Array.isArray(nextCheckpoints)) return;
      const patchList = (list) => {
        if (!Array.isArray(list)) return list;
        return list.map((item) => {
          if (item.fileName !== targetFile) return item;
          const nextMessageCount =
            windowPatch && Number.isFinite(windowPatch.totalMessages)
              ? windowPatch.totalMessages
              : item.messageCount;
          const nextLastMsg =
            windowPatch && Array.isArray(windowPatch.messages) && !windowPatch.hasMoreNewer
              ? windowPatch.messages.at(-1) || item.lastMessage
              : item.lastMessage;
          const nextPreview =
            nextLastMsg && typeof nextLastMsg.mes === 'string'
              ? nextLastMsg.mes.slice(0, 160)
              : item.lastPreview;
          const nextSendDate =
            nextLastMsg && typeof nextLastMsg.send_date === 'string'
              ? nextLastMsg.send_date
              : item.lastSendDate;
          const nextHead = computeActiveHeadPoint(
            {
              messageCount: nextMessageCount,
              lastMessage: nextLastMsg,
              lastPreview: nextPreview,
              lastSendDate: nextSendDate,
              personaName: item.personaName,
            },
            nextCheckpoints,
          );
          return {
            ...item,
            messageCount: nextMessageCount,
            lastMessage: nextLastMsg,
            lastPreview: nextPreview,
            lastSendDate: nextSendDate,
            checkpoints: nextCheckpoints,
            activeHead: nextHead,
          };
        });
      };
      setChatFiles(patchList);
      setTimelineChats(patchList);
    },
    [],
  );

  const clearOlderPrefetch = useCallback(() => {
    olderPrefetchEpochRef.current += 1;
    olderPrefetchRef.current = { key: '', limit: 0, promise: null, data: null };
    if (loadingOlderRef.current) {
      loadingOlderRef.current = false;
      setLoadingOlderMessages(false);
    }
  }, []);

  const primeOlderMessagesPrefetch = useCallback(
    (cardId, chatFile, beforeIndex, customLimit = null) => {
      if (!cardId || isDemoCardId(cardId) || !chatFile || !(beforeIndex > 0)) {
        return null;
      }
      const baseLimit =
        getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20;
      const resolvedLimit = Math.min(
        100,
        Math.max(baseLimit, Number(customLimit) || baseLimit),
      );
      const key = `${cardId}::${chatFile}::${beforeIndex}`;
      const existing = olderPrefetchRef.current;
      if (
        existing.key === key &&
        existing.limit >= resolvedLimit &&
        (existing.data || existing.promise)
      ) {
        return existing;
      }

      const epoch = olderPrefetchEpochRef.current;
      const entry = {
        key,
        limit: resolvedLimit,
        data: null,
        promise: null,
      };
      entry.promise = fetchChatWindow(cardId, {
        file: chatFile,
        beforeIndex,
        limit: resolvedLimit,
      })
        .then((win) => {
          if (
            olderPrefetchEpochRef.current === epoch &&
            win?.found &&
            Array.isArray(win.messages)
          ) {
            const prepared = {
              raw: win,
              mappedMessages: win.messages.map(mapServerMsgToUi),
            };
            if (olderPrefetchRef.current === entry) {
              entry.data = prepared;
              entry.promise = null;
            }
            return prepared;
          }
          if (olderPrefetchRef.current === entry) {
            olderPrefetchRef.current = {
              key: '',
              limit: 0,
              promise: null,
              data: null,
            };
          }
          return null;
        })
        .catch(() => {
          if (olderPrefetchRef.current === entry) {
            olderPrefetchRef.current = {
              key: '',
              limit: 0,
              promise: null,
              data: null,
            };
          }
          return null;
        });

      olderPrefetchRef.current = entry;
      return entry;
    },
    [mapServerMsgToUi],
  );

  const resetActiveCardChatSession = useCallback(() => {
    clearOlderPrefetch();
    loadedSessionRef.current = { cardId: null, chatFile: '' };
    setCommittedChatCardId('');
    setActiveChatFile('');
    setChatFiles([]);
    setTimelineChats([]);
    setMessages([]);
    setTimelinesOpen(false);
  }, [clearOlderPrefetch, setTimelinesOpen]);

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
  }, [selectedCardIdRef]);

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
  }, []);

  const openChatFileWindow = useCallback(
    async (avatarId, targetFile = null, options = {}) => {
      const { force = false, onBeforeCommit = null } = options;
      if (!avatarId || isDemoCardId(avatarId)) return null;

      // Skip re-fetching if the exact same character and chat file are already open
      if (
        !force &&
        targetFile &&
        loadedSessionRef.current.cardId === avatarId &&
        loadedSessionRef.current.chatFile === targetFile
      ) {
        return null;
      }

      const reqSeq = ++chatWindowSeqRef.current;
      clearOlderPrefetch();
      setLoadingChat(true);
      try {
        const tailLimit =
          getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20;
        const win = await fetchChatWindow(avatarId, {
          file: targetFile,
          limit: tailLimit,
        });
        // Ignore late resolution if the user has already switched to another character or chat
        if (selectedCardIdRef.current !== avatarId || chatWindowSeqRef.current !== reqSeq) {
          return null;
        }
        if (win?.found && Array.isArray(win.messages)) {
          onBeforeCommit?.();
          const resolvedName = win.fileName || '';
          loadedSessionRef.current = {
            cardId: avatarId,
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
          setCommittedChatCardId(avatarId);
          setMessages(win.messages.map(mapServerMsgToUi));
          setChatMetaStats({
            chatMetadata: win.chatMetadata || {},
            macroHistory: win.macroHistory || null,
            globalMacroVariables: win.globalMacroVariables || {},
            totalMessages: win.totalMessages || 0,
            startIndex: win.startIndex || 0,
            endIndex: win.endIndex || 0,
            hasMoreOlder: Boolean(win.hasMoreOlder),
            olderCount: win.olderCount || 0,
            olderHistoryTokens: Number(win.olderHistoryTokens || 0),
            olderHistoryRawTokens: Number(
              win.olderHistoryRawTokens ?? win.olderHistoryTokens ?? 0,
            ),
            hasUserMessages: Boolean(win.hasUserMessages),
            userMessageCount: Number(win.userMessageCount || 0),
            fileSize: win.fileSize || 0,
            elapsedMs: win.elapsedMs || 0,
            syncStatus: `Tail-First loaded (${win.elapsedMs || 0} ms)`,
          });
          if (win.hasMoreOlder && (win.startIndex || 0) > 0) {
            const warmEpoch = olderPrefetchEpochRef.current;
            setTimeout(() => {
              if (olderPrefetchEpochRef.current === warmEpoch) {
                primeOlderMessagesPrefetch(avatarId, resolvedName, win.startIndex, tailLimit);
              }
            }, 0);
          }
          const nextHint = {
            chatPersonaAvatar: win.chatPersonaAvatar || null,
            hasUserMessages: Boolean(win.hasUserMessages),
            cardAvatar: avatarId,
          };
          sessionPersonaHintRef.current = nextHint;
          syncSessionPersona(nextHint);
          recordSessionPointer(avatarId, resolvedName);
          scrollToChatBottom();
          return win;
        }
        return null;
      } catch {
        return null;
      } finally {
        if (chatWindowSeqRef.current === reqSeq) {
          setLoadingChat(false);
        }
      }
    },
    [
      selectedCardIdRef,
      clearOlderPrefetch,
      primeOlderMessagesPrefetch,
      mapServerMsgToUi,
      sessionPersonaHintRef,
      syncSessionPersona,
      recordSessionPointer,
      scrollToChatBottom,
    ],
  );

  useEffect(() => {
    if (!selectedCardId || isDemoCardId(selectedCardId)) {
      setLoadingCardAndChats(false);
      return undefined;
    }
    // Skip re-loading if this character is already the active loaded session
    if (loadedSessionRef.current.cardId === selectedCardId) {
      setCommittedChatCardId(selectedCardId);
      setLoadingCardAndChats(false);
      return undefined;
    }

    let cancelled = false;
    const loadSeq = ++cardLoadSeqRef.current;
    setLoadingCardAndChats(true);

    Promise.all([
      fetchCharacterCard(selectedCardId),
      fetchCharacterChats(selectedCardId, { offset: 0, limit: null }),
    ])
      .then(async ([full, chatListRes]) => {
        if (cancelled || cardLoadSeqRef.current !== loadSeq || !full) return;

        const files = chatListRes?.chats || [];
        let didCommitCardAndChatList = false;
        const commitCardAndChatList = () => {
          if (didCommitCardAndChatList) return;
          didCommitCardAndChatList = true;
          commitLoadedActiveCard(full, { resetIntroState: true });
          setChatFiles(files);
          setTimelineChats(files);
          if ((chatListRes?.totalChats ?? files.length) > files.length) {
            refreshTimelineChats(selectedCardId);
          }
          setChatListMeta({
            totalChats: chatListRes?.totalChats ?? files.length,
            hasMore: Boolean(chatListRes?.hasMore),
            nextOffset: chatListRes?.nextOffset ?? files.length,
            loadingMore: false,
          });
        };

        if (files.length > 0) {
          // Honour the boot pointer or the per-character last-opened chat (`lastChats`),
          // falling back to SillyTavern's `card.chat` / freshest substantive conversation.
          const perCharRemembered = consumeRestoredChatFile(selectedCardId);

          const targetFileName =
            resolvePreferredCharacterChatFile(files, {
              rememberedFile: perCharRemembered,
              cardChat: full.chat || '',
            }) ||
            chatListRes?.defaultChatFile ||
            files[0].fileName;

          const opened = await openChatFileWindow(selectedCardId, targetFileName, {
            force: true,
            onBeforeCommit: commitCardAndChatList,
          });
          if (cancelled || cardLoadSeqRef.current !== loadSeq) return;
          // A stale pointer whose file vanished between listing and opening still
          // needs a working chat, so retry once with the fallback chat.
          if (!opened) {
            const fallbackFileName =
              resolvePreferredCharacterChatFile(
                files.filter((f) => f.fileName !== targetFileName),
                { rememberedFile: '', cardChat: full.chat || '' },
              ) || files[0]?.fileName;
            if (fallbackFileName && fallbackFileName !== targetFileName) {
              await openChatFileWindow(selectedCardId, fallbackFileName, {
                force: true,
                onBeforeCommit: commitCardAndChatList,
              });
            } else if (fallbackFileName) {
              await openChatFileWindow(selectedCardId, fallbackFileName, {
                force: true,
                onBeforeCommit: commitCardAndChatList,
              });
            }
            if (cancelled || cardLoadSeqRef.current !== loadSeq) return;
          }
          if (!didCommitCardAndChatList) {
            commitCardAndChatList();
            setCommittedChatCardId(selectedCardId);
          }
        } else {
          commitCardAndChatList();
          clearOlderPrefetch();
          loadedSessionRef.current = { cardId: selectedCardId, chatFile: '' };
          setActiveChatFile('');
          setActiveChatWorld('');
          setActiveChatPortraitUrl(null);
          recordSessionPointer(selectedCardId, '', { clearCharacterChat: true });
          const allGreetings = [
            full.first_mes,
            ...(full.alternate_greetings || []),
          ].filter((g) => g !== undefined && g !== null && g !== '');
          setSwipeIdx(0);
          setChatMetaStats({
            totalMessages: allGreetings.length > 0 ? 1 : 0,
            startIndex: 0,
            endIndex: allGreetings.length > 0 ? 1 : 0,
            hasMoreOlder: false,
            olderCount: 0,
            olderHistoryTokens: 0,
            hasUserMessages: false,
            userMessageCount: 0,
            fileSize: 0,
            elapsedMs: 0,
            syncStatus: 'Previewing card greetings (no .jsonl yet)',
          });
          const emptyHint = {
            chatPersonaAvatar: null,
            hasUserMessages: false,
            cardAvatar: selectedCardId,
          };
          sessionPersonaHintRef.current = emptyHint;
          syncSessionPersona(emptyHint);
          setCommittedChatCardId(selectedCardId);
          if (allGreetings.length > 0) {
            setMessages([
              {
                id: `intro-${full.avatar}`,
                index: 0,
                sender: full.name,
                isUser: false,
                time: 'Intro',
                tokens: Math.max(12, Math.ceil((allGreetings[0] || '').length / 3.8)),
                text: allGreetings[0],
                swipes: allGreetings,
                swipeId: 0,
                swipeCount: allGreetings.length,
              },
            ]);
          } else {
            setMessages([]);
          }
        }
        if (!cancelled && cardLoadSeqRef.current === loadSeq) {
          setLoadingCardAndChats(false);
          finishBootSplash();
        }
      })
      .catch((err) => {
        if (!cancelled && cardLoadSeqRef.current === loadSeq) {
          setLoadingCardAndChats(false);
          finishBootSplash();
          pushToast({
            variant: 'error',
            message: err?.message || 'Failed to load character chats',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    selectedCardId,
    clearOlderPrefetch,
    commitLoadedActiveCard,
    consumeRestoredChatFile,
    openChatFileWindow,
    refreshTimelineChats,
    sessionPersonaHintRef,
    syncSessionPersona,
    recordSessionPointer,
    finishBootSplash,
    pushToast,
  ]);

  // Keep the center preview greeting synced live when a 0-chat character has its
  // `first_mes` / `alternate_greetings` edited or saved.
  useEffect(() => {
    if (
      !selectedCardId ||
      committedChatCardId !== selectedCardId ||
      activeChatFile ||
      chatFiles.length > 0 ||
      loadingCardAndChats ||
      loadingChat ||
      !activeCardFull ||
      activeCardFull.avatar !== selectedCardId
    ) {
      return;
    }
    const allGreetings = [
      activeCardFull.first_mes,
      ...(activeCardFull.alternate_greetings || []),
    ].filter((g) => g !== undefined && g !== null && g !== '');

    setMessages((prev) => {
      if (allGreetings.length === 0) {
        return prev.length === 0 ? prev : [];
      }
      const clampedSwipe = Math.max(0, Math.min(swipeIdx, allGreetings.length - 1));
      const curText = allGreetings[clampedSwipe] || allGreetings[0] || '';
      if (
        prev.length === 1 &&
        prev[0]?.id === `intro-${activeCardFull.avatar}` &&
        prev[0]?.text === curText &&
        prev[0]?.swipeCount === allGreetings.length &&
        Array.isArray(prev[0]?.swipes) &&
        prev[0].swipes.length === allGreetings.length &&
        prev[0].swipes.every((s, idx) => s === allGreetings[idx])
      ) {
        return prev;
      }
      return [
        {
          id: `intro-${activeCardFull.avatar}`,
          index: 0,
          sender: activeCardFull.name,
          isUser: false,
          time: 'Intro',
          tokens: Math.max(12, Math.ceil(curText.length / 3.8)),
          text: curText,
          swipes: allGreetings,
          swipeId: clampedSwipe,
          swipeCount: allGreetings.length,
        },
      ];
    });
  }, [
    selectedCardId,
    committedChatCardId,
    activeChatFile,
    chatFiles.length,
    loadingCardAndChats,
    loadingChat,
    activeCardFull,
    swipeIdx,
  ]);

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
    [selectedCardId, activeChatFile, setCardSaveStatus],
  );

  const handleLoadOlderMessages = useCallback(
    async (options = {}) => {
      const { limit: requestedLimit = null, onBeforeCommit = null } = options || {};
      const snap = paginationStateRef.current;
      if (
        !snap.selectedCardId ||
        !snap.activeChatFile ||
        !snap.hasMoreOlder ||
        snap.loadingChat ||
        loadingOlderRef.current
      ) {
        return false;
      }

      const cardId = snap.selectedCardId;
      const chatFile = snap.activeChatFile;
      const beforeIndex = snap.startIndex;
      const baseLimit =
        getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20;
      const desiredLimit = Math.min(
        100,
        Math.max(baseLimit, Number(requestedLimit) || baseLimit),
      );
      const cacheKey = `${cardId}::${chatFile}::${beforeIndex}`;
      const epoch = olderPrefetchEpochRef.current;

      const commitPreparedBatch = (prepared) => {
        if (!prepared?.raw || !Array.isArray(prepared.mappedMessages)) {
          return false;
        }
        if (
          olderPrefetchEpochRef.current !== epoch ||
          paginationStateRef.current.selectedCardId !== cardId ||
          paginationStateRef.current.activeChatFile !== chatFile ||
          paginationStateRef.current.startIndex !== beforeIndex
        ) {
          return false;
        }

        const olderWin = prepared.raw;
        const olderMapped = prepared.mappedMessages;
        if (olderMapped.length === 0) {
          return false;
        }

        onBeforeCommit?.();

        paginationStateRef.current = {
          ...paginationStateRef.current,
          startIndex: olderWin.startIndex,
          hasMoreOlder: Boolean(olderWin.hasMoreOlder),
        };

        if (olderPrefetchRef.current.key === cacheKey) {
          olderPrefetchRef.current = {
            key: '',
            limit: 0,
            promise: null,
            data: null,
          };
        }

        setMessages((prev) => [...olderMapped, ...prev]);
        setChatMetaStats((prev) => ({
          ...prev,
          startIndex: olderWin.startIndex,
          chatMetadata: olderWin.chatMetadata || prev.chatMetadata,
          macroHistory: olderWin.macroHistory || prev.macroHistory,
          globalMacroVariables: olderWin.globalMacroVariables || prev.globalMacroVariables,
          hasMoreOlder: Boolean(olderWin.hasMoreOlder),
          olderCount: olderWin.olderCount || 0,
          olderHistoryTokens: Number(olderWin.olderHistoryTokens || 0),
          olderHistoryRawTokens: Number(
            olderWin.olderHistoryRawTokens ?? olderWin.olderHistoryTokens ?? 0,
          ),
          elapsedMs: olderWin.elapsedMs || 0,
          syncStatus: `Prepended #${olderWin.startIndex + 1}..${olderWin.endIndex} (${olderWin.elapsedMs || 0} ms)`,
        }));

        if (olderWin.hasMoreOlder && olderWin.startIndex > 0) {
          primeOlderMessagesPrefetch(
            cardId,
            chatFile,
            olderWin.startIndex,
            desiredLimit,
          );
        }
        return true;
      };

      // Zero-latency path: the next older window is already warm in memory!
      const cached = olderPrefetchRef.current;
      if (cached.key === cacheKey && cached.data) {
        return commitPreparedBatch(cached.data);
      }

      loadingOlderRef.current = true;
      setLoadingOlderMessages(true);
      try {
        const entry =
          cached.key === cacheKey && cached.promise
            ? cached
            : primeOlderMessagesPrefetch(cardId, chatFile, beforeIndex, desiredLimit);
        const prepared = entry?.promise ? await entry.promise : entry?.data || null;
        return commitPreparedBatch(prepared);
      } finally {
        loadingOlderRef.current = false;
        setLoadingOlderMessages(false);
      }
    },
    [primeOlderMessagesPrefetch],
  );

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
  }, [isMobile, selectedCardId, setRightOpen, setLeftOpen, setLeftTab]);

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
    [
      selectedCardId,
      activeChatFile,
      openChatFileWindow,
      refreshTimelineChats,
      setEditingPromptSelection,
      setEditingIntroTarget,
      setCreateCharacterModalOpen,
      setPersonaModalOpen,
      setSheetExpanded,
      setRightTab,
      setTimelinesOpen,
      runWithWorkspaceUnsavedGuard,
    ],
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
  }, [
    selectedCardId,
    refreshTimelineChats,
    setEditingPromptSelection,
    setEditingIntroTarget,
    setCreateCharacterModalOpen,
    setPersonaModalOpen,
    setSheetExpanded,
    setRightTab,
    setTimelinesOpen,
    scrollToChatBottom,
    runWithWorkspaceUnsavedGuard,
  ]);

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
  }, [selectedCardId, chatListMeta.hasMore, chatListMeta.loadingMore, chatListMeta.nextOffset]);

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
    [
      isMobile,
      selectedCardId,
      openChatFileWindow,
      setTimelinesOpen,
      setLeftOpen,
      scrollToChatBottom,
    ],
  );

  const handleBranchChatFromList = useCallback(
    async (fileName) => {
      if (!fileName || !selectedCardId || isDemoCardId(selectedCardId) || loadingChat) {
        return;
      }
      setLoadingChat(true);
      try {
        const branched = await branchCharacterChat(selectedCardId, fileName);
        const chatListRes = await fetchCharacterChats(selectedCardId, {
          offset: 0,
          limit: null,
        });
        const files = chatListRes?.chats || [];
        setChatFiles(files);
        setTimelineChats(files);
        setChatListMeta({
          totalChats: chatListRes?.totalChats ?? files.length,
          hasMore: Boolean(chatListRes?.hasMore),
          nextOffset: chatListRes?.nextOffset ?? files.length,
          loadingMore: false,
        });
        if (branched?.fileName) {
          const targetCardId = selectedCardId;
          loadedSessionRef.current = {
            cardId: targetCardId,
            chatFile: branched.fileName,
          };
          setActiveChatFile(branched.fileName);
          setActiveChatWorld(String(branched.chatMetadata?.world_info || ''));
          const branchedPortraitUrl =
            branched.chatMetadata?.character_portrait_url ||
            branched.chatMetadata?.scenario_portrait_url ||
            null;
          setActiveChatPortraitUrl(
            branchedPortraitUrl ? getAuthorizedAssetUrl(branchedPortraitUrl) : null,
          );
          setCommittedChatCardId(targetCardId);
          const branchedUiMessages = (branched.messages || []).map(mapServerMsgToUi);
          setMessages(branchedUiMessages);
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
            syncStatus: `Branched chat ${branched.fileName} (${branched.elapsedMs || 0} ms)`,
          });
          const nextHint = {
            chatPersonaAvatar: branched.chatPersonaAvatar || null,
            hasUserMessages: Boolean(branched.hasUserMessages),
            cardAvatar: targetCardId,
          };
          sessionPersonaHintRef.current = nextHint;
          syncSessionPersona(nextHint);
          recordSessionPointer(targetCardId, branched.fileName);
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
        }
      } catch (err) {
        pushToast({
          variant: 'error',
          message: err?.message || 'Failed to create chat branch',
        });
      } finally {
        setLoadingChat(false);
      }
    },
    [
      selectedCardId,
      loadingChat,
      mapServerMsgToUi,
      sessionPersonaHintRef,
      syncSessionPersona,
      recordSessionPointer,
      patchCardChatSummary,
      pushToast,
    ],
  );

  const handleDeleteChatsFromList = useCallback(
    async (fileNames) => {
      const list = Array.isArray(fileNames) ? fileNames.filter(Boolean) : [];
      if (list.length === 0 || !selectedCardId || isDemoCardId(selectedCardId)) {
        return;
      }
      try {
        await deleteCharacterChats(selectedCardId, list);
        const chatListRes = await fetchCharacterChats(selectedCardId, {
          offset: 0,
          limit: null,
        });
        const files = chatListRes?.chats || [];
        setChatFiles(files);
        setTimelineChats(files);
        setChatListMeta({
          totalChats: chatListRes?.totalChats ?? files.length,
          hasMore: Boolean(chatListRes?.hasMore),
          nextOffset: chatListRes?.nextOffset ?? files.length,
          loadingMore: false,
        });

        forgetDeletedCharacterChats(selectedCardId, list);

        let nextActiveChatFile = activeChatFile;
        if (list.includes(activeChatFile)) {
          if (files.length > 0) {
            const nextTarget =
              resolvePreferredCharacterChatFile(files, {
                rememberedFile: '',
                cardChat: activeCardFull?.chat || '',
              }) || files[0].fileName;
            nextActiveChatFile = nextTarget;
            // Opening the replacement chat records the new pointer itself.
            await openChatFileWindow(selectedCardId, nextTarget, { force: true });
          } else {
            nextActiveChatFile = '';
            loadedSessionRef.current = { cardId: selectedCardId, chatFile: '' };
            setActiveChatFile('');
            setMessages([]);
            setChatMetaStats((prev) => ({
              ...prev,
              totalMessages: 0,
              startIndex: 0,
              endIndex: 0,
              hasMoreOlder: false,
              olderCount: 0,
              olderHistoryTokens: 0,
            }));
            recordSessionPointer(selectedCardId, '', { clearCharacterChat: true });
          }
        }
        patchCardChatSummary(
          selectedCardId,
          deriveCardChatSummaryPatch({
            chatsCount: chatListRes?.totalChats ?? files.length,
            chats: files,
            activeChatFile: nextActiveChatFile,
          }),
        );
        pushToast({
          variant: 'info',
          icon: 'trash',
          message: `Deleted ${list.length} chat${list.length === 1 ? '' : 's'}`,
        });
      } catch (err) {
        pushToast({
          variant: 'error',
          message: err?.message || 'Failed to delete chats',
        });
      }
    },
    [
      selectedCardId,
      activeCardFull?.chat,
      activeChatFile,
      openChatFileWindow,
      forgetDeletedCharacterChats,
      recordSessionPointer,
      patchCardChatSummary,
      pushToast,
    ],
  );

  const handleExportAllCharacterChats = useCallback(async () => {
    if (!selectedCardId || isDemoCardId(selectedCardId) || chatBulkBusy) return;
    setChatBulkBusy(true);
    try {
      const exported = await downloadCharacterChatsZip(selectedCardId);
      pushToast({
        variant: 'success',
        icon: 'fileExport',
        message: `Exported ${exported.count || 0} chat${exported.count === 1 ? '' : 's'} (${exported.fileName})`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        message: `Export failed: ${err?.message || 'Unable to export chats'}`,
      });
    } finally {
      setChatBulkBusy(false);
    }
  }, [selectedCardId, chatBulkBusy, pushToast]);

  const handleImportCharacterChats = useCallback(
    async (pickedFiles) => {
      const filesArr = Array.from(pickedFiles || []);
      if (filesArr.length === 0 || !selectedCardId || isDemoCardId(selectedCardId) || chatBulkBusy) {
        return;
      }
      setChatBulkBusy(true);
      try {
        const items = [];
        for (const file of filesArr) {
          const contentBase64 = await readFileAsBase64(file);
          items.push({ fileName: file.name, contentBase64 });
        }

        const res = await importCharacterChats(selectedCardId, items);
        const files = Array.isArray(res?.chats) ? res.chats : [];
        setChatFiles(files);
        setTimelineChats(files);
        setChatListMeta({
          totalChats: res?.totalChats ?? files.length,
          hasMore: false,
          nextOffset: files.length,
          loadingMore: false,
        });

        const firstImported = res?.imported?.[0] || '';
        if (firstImported) {
          await openChatFileWindow(selectedCardId, firstImported, { force: true });
        }

        patchCardChatSummary(
          selectedCardId,
          deriveCardChatSummaryPatch({
            chatsCount: res?.totalChats ?? files.length,
            chats: files,
            activeChatFile: firstImported || activeChatFile,
            fallbackMtimeIso: new Date().toISOString(),
          }),
        );
        const count = res?.count || res?.imported?.length || 0;
        const skippedNote =
          res?.skippedCount > 0 ? ` (${res.skippedCount} skipped)` : '';
        pushToast({
          variant: 'success',
          icon: 'fileImport',
          message: `Imported ${count} chat${count === 1 ? '' : 's'}${skippedNote}`,
        });
      } catch (err) {
        pushToast({
          variant: 'error',
          message: `Import failed: ${err?.message || 'Unable to import chat files'}`,
        });
      } finally {
        setChatBulkBusy(false);
      }
    },
    [
      selectedCardId,
      activeChatFile,
      chatBulkBusy,
      openChatFileWindow,
      patchCardChatSummary,
      pushToast,
    ],
  );

  const handleDeleteAllCharacterChats = useCallback(
    async ({ deleteCharacter = false } = {}) => {
      if (!selectedCardId || isDemoCardId(selectedCardId) || chatBulkBusy) return;
      if (deleteCharacter) {
        const isGroup = groups.some((g) => g.id === selectedCardId);
        await handleDeleteCard(selectedCardId, { deleteChats: true, isGroup });
        return;
      }

      setChatBulkBusy(true);
      try {
        const res = await deleteAllCharacterChats(selectedCardId);
        setChatFiles([]);
        setTimelineChats([]);
        setChatListMeta({
          totalChats: 0,
          hasMore: false,
          nextOffset: 0,
          loadingMore: false,
        });
        setTimelinesOpen(false);
        forgetDeletedCharacterChats(selectedCardId);
        loadedSessionRef.current = { cardId: selectedCardId, chatFile: '' };
        setActiveChatFile('');
        setMessages([]);
        recordSessionPointer(selectedCardId, '', { clearCharacterChat: true });

        patchCardChatSummary(
          selectedCardId,
          deriveCardChatSummaryPatch({ chatsCount: 0, chats: [] }),
        );
        const deletedCount = res?.deletedCount ?? 0;
        pushToast({
          variant: 'info',
          icon: 'trash',
          message: `Deleted all ${deletedCount} chat${deletedCount === 1 ? '' : 's'}`,
        });
      } catch (err) {
        pushToast({
          variant: 'error',
          message: `Delete failed: ${err?.message || 'Unable to delete chats'}`,
        });
      } finally {
        setChatBulkBusy(false);
      }
    },
    [
      selectedCardId,
      chatBulkBusy,
      groups,
      handleDeleteCard,
      setTimelinesOpen,
      forgetDeletedCharacterChats,
      recordSessionPointer,
      patchCardChatSummary,
      pushToast,
    ],
  );

  const handleInspectDuplicateChats = useCallback(
    async ({ rootFile = null, scopeTitle = '' } = {}) => {
      if (!selectedCardId || isDemoCardId(selectedCardId) || chatBulkBusy || deduplicating) {
        return;
      }
      setChatBulkBusy(true);
      try {
        const res = await deduplicateCharacterChats(selectedCardId, {
          dryRun: true,
          rootFile: rootFile || null,
          activeChatFile,
        });
        const count = Number(res?.duplicateCount) || 0;
        if (count === 0) {
          pushToast({
            variant: 'info',
            icon: 'check',
            message: scopeTitle
              ? `No duplicate branches in "${scopeTitle}"`
              : 'No duplicate branches found — every chat is unique',
          });
          return;
        }
        setDuplicatePlanDialog({
          ...res,
          rootFile: rootFile || null,
          scopeTitle: scopeTitle || '',
        });
      } catch (err) {
        pushToast({
          variant: 'error',
          message: err?.message || 'Failed to inspect duplicate branches',
        });
      } finally {
        setChatBulkBusy(false);
      }
    },
    [selectedCardId, activeChatFile, chatBulkBusy, deduplicating, pushToast],
  );

  const handleConfirmRemoveDuplicates = useCallback(async () => {
    if (
      !duplicatePlanDialog ||
      !selectedCardId ||
      isDemoCardId(selectedCardId) ||
      deduplicating
    ) {
      return;
    }
    setDeduplicating(true);
    try {
      const res = await deduplicateCharacterChats(selectedCardId, {
        dryRun: false,
        rootFile: duplicatePlanDialog.rootFile || null,
        activeChatFile,
      });
      const deletedList = Array.isArray(res?.deleted) ? res.deleted : [];
      if (deletedList.length > 0) {
        forgetDeletedCharacterChats(selectedCardId, deletedList);
      }
      const files = Array.isArray(res?.chats) ? res.chats : [];
      setChatFiles(files);
      setTimelineChats(files);
      setChatListMeta({
        totalChats: res?.totalChats ?? files.length,
        hasMore: false,
        nextOffset: files.length,
        loadingMore: false,
      });

      let nextActiveChatFile = activeChatFile;
      if (deletedList.includes(activeChatFile)) {
        const fallbackTarget =
          res?.replacementActiveFile ||
          resolvePreferredCharacterChatFile(files, {
            cardChat: activeCardFull?.chat || '',
          });
        if (fallbackTarget) {
          nextActiveChatFile = fallbackTarget;
          await openChatFileWindow(selectedCardId, fallbackTarget, { force: true });
        } else {
          nextActiveChatFile = '';
          loadedSessionRef.current = { cardId: selectedCardId, chatFile: '' };
          setActiveChatFile('');
          setMessages([]);
          recordSessionPointer(selectedCardId, '', { clearCharacterChat: true });
        }
      }

      patchCardChatSummary(
        selectedCardId,
        deriveCardChatSummaryPatch({
          chatsCount: res?.totalChats ?? files.length,
          chats: files,
          activeChatFile: nextActiveChatFile,
        }),
      );

      setDuplicatePlanDialog(null);
      const removedCount = Number(res?.duplicateCount) || deletedList.length;
      pushToast({
        variant: 'success',
        icon: 'deduplicate',
        message: `Removed ${removedCount} duplicate ${removedCount === 1 ? 'branch' : 'branches'}`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        message: err?.message || 'Failed to remove duplicate branches',
      });
    } finally {
      setDeduplicating(false);
    }
  }, [
    duplicatePlanDialog,
    selectedCardId,
    activeChatFile,
    activeCardFull?.chat,
    deduplicating,
    forgetDeletedCharacterChats,
    openChatFileWindow,
    recordSessionPointer,
    patchCardChatSummary,
    pushToast,
  ]);

  const handleInspectDeadEndChats = useCallback(
    async ({ rootFile = null, scopeTitle = '' } = {}) => {
      if (
        !selectedCardId ||
        isDemoCardId(selectedCardId) ||
        chatBulkBusy ||
        cleaningDeadEnds
      ) {
        return;
      }
      setChatBulkBusy(true);
      try {
        const res = await cleanDeadEndCharacterChats(selectedCardId, {
          dryRun: true,
          rootFile: rootFile || null,
          activeChatFile,
        });
        const allLeafCandidates = Array.isArray(res?.candidates) ? res.candidates : [];
        // Even if default (>=7d, <=2 new) has 0 matches, open modal if any <=4-new leaf exists so user can adjust age/count filters!
        const hasAnyLowMessageLeaf = allLeafCandidates.some(
          (c) => Number(c?.newMessagesCount ?? 99) <= 4,
        );
        if (!hasAnyLowMessageLeaf) {
          pushToast({
            variant: 'info',
            icon: 'check',
            message: scopeTitle
              ? `No dead-end leaf branches found in "${scopeTitle}"`
              : 'No dead-end leaf branches found',
          });
          return;
        }
        setDeadEndPlanDialog({
          ...res,
          rootFile: rootFile || null,
          scopeTitle: scopeTitle || '',
        });
      } catch (err) {
        pushToast({
          variant: 'error',
          message: err?.message || 'Failed to inspect dead-end branches',
        });
      } finally {
        setChatBulkBusy(false);
      }
    },
    [selectedCardId, activeChatFile, chatBulkBusy, cleaningDeadEnds, pushToast],
  );

  const handleConfirmCleanDeadEnds = useCallback(
    async (filesToDelete = []) => {
      if (
        !deadEndPlanDialog ||
        !selectedCardId ||
        isDemoCardId(selectedCardId) ||
        cleaningDeadEnds ||
        !Array.isArray(filesToDelete) ||
        filesToDelete.length === 0
      ) {
        return;
      }
      setCleaningDeadEnds(true);
      try {
        const res = await cleanDeadEndCharacterChats(selectedCardId, {
          dryRun: false,
          rootFile: deadEndPlanDialog.rootFile || null,
          activeChatFile,
          filesToDelete,
        });
        const deletedList = Array.isArray(res?.deleted) ? res.deleted : [];
        if (deletedList.length > 0) {
          forgetDeletedCharacterChats(selectedCardId, deletedList);
        }
        const files = Array.isArray(res?.chats) ? res.chats : [];
        setChatFiles(files);
        setTimelineChats(files);
        setChatListMeta({
          totalChats: res?.totalChats ?? files.length,
          hasMore: false,
          nextOffset: files.length,
          loadingMore: false,
        });

        patchCardChatSummary(
          selectedCardId,
          deriveCardChatSummaryPatch({
            chatsCount: res?.totalChats ?? files.length,
            chats: files,
            activeChatFile,
          }),
        );

        setDeadEndPlanDialog(null);
        const count = Number(res?.deletedCount) || deletedList.length;
        pushToast({
          variant: 'success',
          icon: 'cleanBranches',
          message: `Cleaned ${count} dead-end ${count === 1 ? 'branch' : 'branches'}`,
        });
      } catch (err) {
        pushToast({
          variant: 'error',
          message: err?.message || 'Failed to clean dead-end branches',
        });
      } finally {
        setCleaningDeadEnds(false);
      }
    },
    [
      deadEndPlanDialog,
      selectedCardId,
      activeChatFile,
      cleaningDeadEnds,
      forgetDeletedCharacterChats,
      patchCardChatSummary,
      pushToast,
    ],
  );

  const handleCreateNewChat = useCallback(
    async (introOverride = null) => {
      if (!selectedCardId || isDemoCardId(selectedCardId) || creatingNewChatRef.current) return;
      creatingNewChatRef.current = true;
      const reqSeq = ++chatWindowSeqRef.current;
      const hasExplicitIntro =
        introOverride && typeof introOverride === 'object' && Number.isInteger(introOverride.index);
      const chosenIdx = hasExplicitIntro ? introOverride.index : activeIntroIdx;
      if (hasExplicitIntro) {
        setActiveIntroIdx(chosenIdx);
      }

      const allCardGreetings = activeCardFull
        ? [
            String(activeCardFull.first_mes ?? ''),
            ...(Array.isArray(activeCardFull.alternate_greetings)
              ? activeCardFull.alternate_greetings.map((g) => String(g ?? ''))
              : []),
          ]
        : [];
      const chosenText = hasExplicitIntro
        ? introOverride.text
        : allCardGreetings[chosenIdx] ?? null;
      const chosenMeta = activeCardFull?.characterMeta?.introsMeta?.[chosenIdx] || null;
      const chosenRawPortrait = hasExplicitIntro
        ? introOverride.rawPortraitUrl || chosenMeta?.rawPortraitUrl || null
        : chosenMeta?.rawPortraitUrl || null;

      setLoadingChat(true);
      try {
        const created = await createNewChat(selectedCardId, chosenIdx, {
          greetingText: chosenText,
          introPortraitUrl: chosenRawPortrait,
        });
        const chatListRes = await fetchCharacterChats(selectedCardId, {
          offset: 0,
          limit: null,
        });
        const files = chatListRes?.chats || [];
        setChatFiles(files);
        setTimelineChats(files);
        setChatListMeta({
          totalChats: chatListRes?.totalChats ?? files.length,
          hasMore: Boolean(chatListRes?.hasMore),
          nextOffset: chatListRes?.nextOffset ?? files.length,
          loadingMore: false,
        });
        if (created?.fileName) {
          loadedSessionRef.current = {
            cardId: selectedCardId,
            chatFile: created.fileName,
          };
          setActiveChatFile(created.fileName);
          const createdPortraitUrl =
            created.chatMetadata?.character_portrait_url ||
            created.chatMetadata?.scenario_portrait_url ||
            null;
          setActiveChatPortraitUrl(
            createdPortraitUrl
              ? getAuthorizedAssetUrl(createdPortraitUrl)
              : chosenRawPortrait
                ? getAuthorizedAssetUrl(chosenRawPortrait)
                : null,
          );
          setCommittedChatCardId(selectedCardId);
          const createdUiMessages = (created.messages || []).map(mapServerMsgToUi);
          setMessages(createdUiMessages);
          sessionPersonaHintRef.current = {
            chatPersonaAvatar: null,
            hasUserMessages: false,
            cardAvatar: selectedCardId,
            keepCurrentOnNewChat: true,
          };
          setChatMetaStats({
            totalMessages: created.totalMessages || 0,
            chatMetadata: created.chatMetadata || {},
            macroHistory: created.macroHistory || null,
            globalMacroVariables: created.globalMacroVariables || {},
            startIndex: created.startIndex || 0,
            endIndex: created.endIndex || 0,
            hasMoreOlder: false,
            olderCount: 0,
            olderHistoryTokens: 0,
            hasUserMessages: false,
            userMessageCount: 0,
            fileSize: created.fileSize || 0,
            elapsedMs: created.elapsedMs || 0,
            syncStatus: `Created new chat with Intro #${chosenIdx + 1} (${created.elapsedMs || 0} ms)`,
          });
          setTimelinesOpen(false);
          recordSessionPointer(selectedCardId, created.fileName);
          patchCardChatSummary(
            selectedCardId,
            deriveCardChatSummaryPatch({
              chatsCount: chatListRes?.totalChats ?? files.length,
              chats: files,
              activeChatFile: created.fileName,
              activeMessages: createdUiMessages,
              activeTotalMessages: created.totalMessages ?? createdUiMessages.length,
              fallbackMtimeIso: new Date().toISOString(),
            }),
          );
          scrollToChatBottom();
        }
        return created;
      } finally {
        creatingNewChatRef.current = false;
        if (chatWindowSeqRef.current === reqSeq) {
          setLoadingChat(false);
        }
      }
    },
    [
      selectedCardId,
      activeIntroIdx,
      setActiveIntroIdx,
      activeCardFull,
      mapServerMsgToUi,
      sessionPersonaHintRef,
      setTimelinesOpen,
      recordSessionPointer,
      patchCardChatSummary,
      scrollToChatBottom,
    ],
  );

  // Committed character strictly matches the currently loaded `messages` array,
  // preventing the portrait or sender name from updating ahead of message history.
  const isSwitchingCharacter = Boolean(
    hasActiveCharacter && (loadingCardAndChats || committedChatCardId !== selectedCardId),
  );
  const committedCharacterObj =
    (committedChatCardId && cards.find((c) => c.id === committedChatCardId)) || null;
  const chatDisplayCharacter = isSwitchingCharacter
    ? activeCharacter
    : committedCharacterObj || activeCharacter;

  // Keep the committed character's `latestChatPreview` & `chatsCount` in `cards` synced live
  // ONLY when `committedChatCardId`, `selectedCardId`, `activeChatFile`, and `messages`
  // are 100% aligned — never allowing a previous character's message snippet to flash onto
  // a newly clicked character's horizontal row (`CharacterCardRow`) during transitions.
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
  }, [
    committedChatCardId,
    committedCharacterObj?.chatsCount,
    selectedCardId,
    loadingCardAndChats,
    loadingChat,
    activeChatFile,
    messages,
    chatMetaStats.totalMessages,
    chatFiles,
    chatListMeta.totalChats,
    chatListMeta.hasMore,
    patchCardChatSummary,
  ]);

  const setSyncedChatFiles = useCallback((files) => {
    setChatFiles(files);
    setTimelineChats(files);
  }, []);

  const {
    isGenerating,
    generationError,
    setGenerationError,
    dismissGenerationError,
    generationNotice,
    dismissGenerationNotice,
    stopGeneration: handleStopGeneration,
    startGenerationStream: runChatGenerationStream,
    retryLastGeneration: handleRetryGeneration,
    imageReview,
    imageReviewBusy,
    respondImageReview,
  } = useChatStreaming({
    selectedCardId,
    activeChatFile,
    activeCharacterName: activeCharacter?.name || 'Character',
    activeCardFull,
    activePersonaAvatar,
    messages,
    activeOpenaiDoc,
    apiHubState,
    setApiHubState,
    setMessages,
    setChatMetaStats,
    setChatFiles: setSyncedChatFiles,
    mapServerMsgToUi,
    openChatFileWindow,
  });

  const retryGenRef = useRef(handleRetryGeneration);
  retryGenRef.current = handleRetryGeneration;

  // Route streaming / generation / reply errors into the unified top M3 notification stack
  useEffect(() => {
    if (!generationError) return;
    pushToast({
      variant: 'error',
      message: generationError,
      actionLabel: 'Retry',
      actionIcon: 'refresh',
      onAction: () => retryGenRef.current?.(),
    });
    dismissGenerationError();
  }, [generationError, pushToast, dismissGenerationError]);

  useEffect(() => {
    if (!generationNotice) return;
    pushToast({
      variant: 'warning',
      icon: 'shieldAlert',
      message: generationNotice,
    });
    dismissGenerationNotice();
  }, [generationNotice, pushToast, dismissGenerationNotice]);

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
    return true;
  }, [clearOlderPrefetch, mapServerMsgToUi, syncSessionPersona, selectedCardId]);

  const handleLoadNewerMessages = useCallback(async ({ onBeforeCommit } = {}) => {
    if (loadingNewerRef.current || loadingChat || !chatMetaStats.hasMoreNewer) return;
    loadingNewerRef.current = true;
    const epoch = olderPrefetchEpochRef.current;
    const endIndex = chatMetaStats.endIndex;
    try {
      const win = await fetchChatWindow(selectedCardId, {
        file: activeChatFile, afterIndex: endIndex,
        limit: getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20,
      });
      if (epoch !== olderPrefetchEpochRef.current || selectedCardIdRef.current !== selectedCardId) return;
      onBeforeCommit?.();
      setMessages((prev) => [...prev, ...win.messages.map(mapServerMsgToUi)]);
      setChatMetaStats((prev) => ({ ...prev, endIndex: win.endIndex, hasMoreNewer: Boolean(win.hasMoreNewer) }));
    } catch (err) {
      pushToast({ variant: 'error', message: err?.message || 'Failed to load continuation' });
    } finally {
      loadingNewerRef.current = false;
    }
  }, [loadingChat, chatMetaStats.hasMoreNewer, chatMetaStats.endIndex, selectedCardId, selectedCardIdRef, activeChatFile, mapServerMsgToUi, pushToast]);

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
  }, [
    selectedCardId,
    activeChatFile,
    isGenerating,
    loadingChat,
    groups,
    selectedCardIdRef,
    clearOlderPrefetch,
    mapServerMsgToUi,
    syncLocalChatCheckpoints,
    primeOlderMessagesPrefetch,
    sessionPersonaHintRef,
    syncSessionPersona,
    setTimelinesOpen,
    pushToast,
  ]);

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
  }, [selectedCardId, activeChatFile, loadingChat, selectedCardIdRef, mapServerMsgToUi, pushToast]);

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
        ),
        options.onStart?.(),
      ]);
      if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return;
      await options.onBeforeCommit?.(res);
      if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return;
      if (res?.message) {
        const updatedUi = mapServerMsgToUi(res.message);
        if (!applySwipeContinuationWindow(res, { preservePrefix: true, anchorIndex: mes.index })) setMessages((prev) =>
          prev.map((item) =>
            item.index === mes.index ? { ...updatedUi, id: item.id } : item,
          ),
        );
        if (mes.index === 0 && !mes.isUser) {
          const introPortrait =
            activeCardFull?.characterMeta?.introsMeta?.[updatedUi.swipeId]?.portraitUrl || null;
          setActiveChatPortraitUrl(
            introPortrait ? getAuthorizedAssetUrl(introPortrait) : null,
          );
          updateChatMetadata(selectedCardId, activeChatFile, {
            character_portrait_url: introPortrait || null,
          }).catch(() => {});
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
  }, [isGenerating, loadingChat, activeChatFile, selectedCardId, selectedCardIdRef, clearOlderPrefetch,
    mapServerMsgToUi, applySwipeContinuationWindow, activeCardFull, pushToast]);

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
  }, [isGenerating, loadingChat, selectedCardId, activeChatFile, clearOlderPrefetch, groups,
    selectedCardIdRef, applySwipeContinuationWindow, syncLocalChatCheckpoints, pushToast]);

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
  }, [isGenerating, loadingChat, selectedCardId, activeChatFile, clearOlderPrefetch, groups,
    selectedCardIdRef, applySwipeContinuationWindow, syncLocalChatCheckpoints, pushToast]);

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
  }, [selectedCardIdRef, selectedCardId, activeChatFile, groups, applySwipeContinuationWindow, syncLocalChatCheckpoints]);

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
  }, [selectedCardId, activeChatFile, isGenerating, loadingChat, groups, clearOlderPrefetch, commitMessageDeletion, pushToast]);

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
  }, [isGenerating, selectedCardId, activeChatFile, handleDeleteMessage, mapServerMsgToUi, pushToast]);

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
          patch,
        ),
        options.onStart?.(),
      ]);
      if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return false;
      if (res?.continuationChanged) await options.onBeforeCommit?.(res);
      if (selectedCardIdRef.current !== selectedCardId || chatWindowSeqRef.current !== reqSeq) return false;
      if (res?.message) {
        const updatedUi = mapServerMsgToUi(res.message);
        if (!applySwipeContinuationWindow(res, { preservePrefix: true, anchorIndex: mesIndex })) setMessages((prev) =>
          prev.map((item) =>
            item.index === mesIndex ? { ...updatedUi, id: item.id } : item,
          ),
        );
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
  }, [isGenerating, loadingChat, selectedCardId, activeChatFile, selectedCardIdRef, clearOlderPrefetch,
    mapServerMsgToUi, applySwipeContinuationWindow, runChatGenerationStream, pushToast]);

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
    [
      activeChatFile,
      selectedCardId,
      isGenerating,
      groups,
      syncLocalChatCheckpoints,
      activeCheckpointId,
      pushToast,
    ],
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
    [
      activeChatFile,
      selectedCardId,
      isGenerating,
      loadingChat,
      clearOlderPrefetch,
      groups,
      selectedCardIdRef,
      recordSessionPointer,
      mapServerMsgToUi,
      syncLocalChatCheckpoints,
      primeOlderMessagesPrefetch,
      sessionPersonaHintRef,
      syncSessionPersona,
      setTimelinesOpen,
      isMobile,
      setLeftOpen,
      pushToast,
    ],
  );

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
    [
      selectedCardId,
      activeChatFile,
      activeIntroIdx,
      clearOlderPrefetch,
      primeOlderMessagesPrefetch,
      mapServerMsgToUi,
      sessionPersonaHintRef,
      syncSessionPersona,
      recordSessionPointer,
      patchCardChatSummary,
      pushToast,
    ],
  );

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
    [
      isGenerating,
      isSwitchingCharacter,
      loadingChat,
      selectedCardId,
      activeChatFile,
      activeIntroIdx,
      mapServerMsgToUi,
      recordSessionPointer,
      setGenerationError,
      runChatGenerationStream,
    ],
  );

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
    [isGenerating, loadingChat, selectedCardId, selectedCardIdRef, activeChatFile, mapServerMsgToUi, syncLocalChatCheckpoints, setGenerationError, clearOlderPrefetch, applySwipeContinuationWindow],
  );

  const handleSend = async (payloadOrEvent) => {
    if (payloadOrEvent?.preventDefault) payloadOrEvent.preventDefault();
    if (isGenerating || isSwitchingCharacter || loadingChat) {
      return { ok: false, restoreDraft: true };
    }
    setActiveCheckpointId('');

    const rawText =
      payloadOrEvent && typeof payloadOrEvent === 'object' && 'text' in payloadOrEvent
        ? payloadOrEvent.text
        : '';
    const clean = String(rawText || '').trim();
    const attachmentsSnapshot =
      payloadOrEvent && Array.isArray(payloadOrEvent.attachments)
        ? [...payloadOrEvent.attachments]
        : [];
    const hasPayload = Boolean(clean || attachmentsSnapshot.length > 0);
    const isRealCard = Boolean(selectedCardId && !isDemoCardId(selectedCardId));

    if (isRealCard) {
      try {
        let targetFile = activeChatFile;
        let createdFreshChat = false;
        if (!targetFile) {
          const created = await createNewChat(selectedCardId, activeIntroIdx);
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
            setMessages(created.messages.map(mapServerMsgToUi));
          }
        }

        if (targetFile) {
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
              savedAttachments = Array.isArray(uploadRes?.attachments)
                ? uploadRes.attachments
                : [];
            }

            const appended = await appendMessageToChat(selectedCardId, targetFile, {
              name: personaName,
              is_user: true,
              mes: clean,
              force_avatar: activePersonaAvatar ? `User Avatars/${activePersonaAvatar}` : null,
              attachments: savedAttachments,
            });
            attachmentsSnapshot.forEach((item) => revokeAttachmentDraft(item));

            if (appended?.message) {
              const newUi = mapServerMsgToUi(appended.message);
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
          const sendEmptyContinues =
            getCustomizationRuntimeSnapshot()?.chatAndAi?.sendEmptyToContinue !== false;
          const tailMsg = messages.length > 0 ? messages[messages.length - 1] : null;
          const shouldContinueLastAi =
            !hasPayload &&
            !createdFreshChat &&
            sendEmptyContinues &&
            Boolean(tailMsg && !tailMsg.isUser && messages.length > 1);

          await runChatGenerationStream({
            mode: shouldContinueLastAi ? 'continue' : 'reply',
            targetFile,
            ...(shouldContinueLastAi ? { targetMessageIndex: tailMsg.index } : {}),
          });
          return { ok: true };
        }
      } catch (err) {
        setGenerationError(err?.message || 'Failed to append message before generation');
        return { ok: false, restoreDraft: true };
      }
    }

    // Demo card fallback (in-memory session + live API Hub streaming if configured)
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

  const chatMsgHandlersRef = useRef({});
  chatMsgHandlersRef.current = {
    swipe: handleSwipeMessage,
    generateSwipe: handleGenerateSwipe,
    continueMsg: handleContinueMessage,
    deleteSwipe: handleDeleteSwipe,
    saveEdit: handleSaveEditedMessage,
    saveImagePrompt: handleSaveImagePrompt,
    removeAttachment: handleRemoveMessageAttachment,
    deleteMsg: handleDeleteMessage,
    duplicateMsg: handleDuplicateMessage,
    moveMsg: handleMoveMessage,
    deleteBatch: handleDeleteMessagesBatch,
    createBranch: handleCreateBranchAtMessage,
    manageCheckpoint: handleManageMessageCheckpoint,
  };

  const stableHandleSwipeMessage = useCallback(
    (mes, nextId, options) => chatMsgHandlersRef.current.swipe(mes, nextId, options),
    [],
  );
  const stableHandleGenerateSwipe = useCallback(
    (mes) => chatMsgHandlersRef.current.generateSwipe(mes),
    [],
  );
  const stableHandleContinueMessage = useCallback(
    (mes) => chatMsgHandlersRef.current.continueMsg(mes),
    [],
  );
  const stableHandleDeleteSwipe = useCallback(
    (mIdx, swipeId) => chatMsgHandlersRef.current.deleteSwipe(mIdx, swipeId),
    [],
  );
  const stableHandleSaveEditedMessage = useCallback(
    (mIdx, txt, asSwipe, rsn, options) => chatMsgHandlersRef.current.saveEdit(mIdx, txt, asSwipe, rsn, options),
    [],
  );
  const stableHandleSaveImagePrompt = useCallback(
    (mes, prompt) => chatMsgHandlersRef.current.saveImagePrompt(mes, prompt),
    [],
  );
  const stableHandleRemoveMessageAttachment = useCallback(
    (mIdx, attIdx, msgObj) => chatMsgHandlersRef.current.removeAttachment(mIdx, attIdx, msgObj),
    [],
  );
  const stableHandleDeleteMessage = useCallback(
    (mIdx, truncate, options) => chatMsgHandlersRef.current.deleteMsg(mIdx, truncate, options),
    [],
  );
  const stableHandleDuplicateMessage = useCallback(
    (index, options) => chatMsgHandlersRef.current.duplicateMsg(index, options),
    [],
  );
  const stableHandleMoveMessage = useCallback(
    (index, direction, options) => chatMsgHandlersRef.current.moveMsg(index, direction, options),
    [],
  );
  const stableHandleDeleteMessagesBatch = useCallback(
    (indices, options) => chatMsgHandlersRef.current.deleteBatch(indices, options),
    [],
  );
  const stableHandleCreateBranchAtMessage = useCallback(
    (mIdx, opts) => chatMsgHandlersRef.current.createBranch(mIdx, opts),
    [],
  );
  const stableHandleManageCheckpoint = useCallback(
    (payload) => chatMsgHandlersRef.current.manageCheckpoint(payload),
    [],
  );

  const handleSendRef = useRef(handleSend);
  handleSendRef.current = handleSend;
  const stableHandleSend = useCallback((payload) => handleSendRef.current(payload), []);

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
    [selectedCardId, activeChatFile, timelineForest],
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
    [selectedCardId, activeChatNode, activeChatFile, timelineForest],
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
    [chatRenameDialog, savingChatRename, handleManageMessageCheckpoint],
  );

  const handleSaveChatRename = useCallback(
    async (rawNextTitle = '') => {
      if (!chatRenameDialog || !selectedCardId || isDemoCardId(selectedCardId) || savingChatRename) {
        return;
      }
      const trimmed = String(rawNextTitle ?? '').trim();

      if (chatRenameDialog.kind === 'checkpoint') {
        const finalLabel = trimmed || chatRenameDialog.defaultTitle || 'Checkpoint';
        setSavingChatRename(true);
        try {
          await handleManageMessageCheckpoint({
            file: chatRenameDialog.targetFile,
            action: chatRenameDialog.checkpointId ? 'rename' : 'set',
            messageIndex: chatRenameDialog.messageIndex,
            swipeId: chatRenameDialog.swipeId,
            nodeId: chatRenameDialog.nodeId,
            checkpointId: chatRenameDialog.checkpointId,
            label: finalLabel,
            defaultLabel: chatRenameDialog.defaultTitle,
          });
          setChatRenameDialog(null);
        } finally {
          setSavingChatRename(false);
        }
        return;
      }

      const isResetOrSameAsDefault =
        !trimmed || trimmed === chatRenameDialog.defaultTitle;
      const valueToPersist = isResetOrSameAsDefault ? null : trimmed;
      const metaKey =
        chatRenameDialog.kind === 'timeline' ? 'timeline_title' : 'chat_title';

      const isGroup = groups.some((g) => g.id === selectedCardId);

      setSavingChatRename(true);
      try {
        await updateChatMetadata(
          selectedCardId,
          chatRenameDialog.targetFile,
          { [metaKey]: valueToPersist },
          isGroup,
        );

        const nextValueStr = valueToPersist || '';
        const applyLocalPatch = (list) =>
          Array.isArray(list)
            ? list.map((item) =>
                item.fileName === chatRenameDialog.targetFile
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
        setChatRenameDialog(null);

        pushToast({
          variant: 'success',
          icon: 'edit',
          message: valueToPersist
            ? `Renamed ${chatRenameDialog.kind === 'timeline' ? 'timeline' : 'branch'} to "${valueToPersist}"`
            : `Restored default ${chatRenameDialog.kind === 'timeline' ? 'timeline' : 'branch'} title`,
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
    [
      chatRenameDialog,
      selectedCardId,
      savingChatRename,
      groups,
      handleManageMessageCheckpoint,
      pushToast,
    ],
  );

  const refreshAfterLegacyMigration = useCallback(async (avatar, file) => {
    if (selectedCardIdRef.current !== avatar) return;
    const list = await reloadActiveCharacterChatList();
    if (selectedCardIdRef.current !== avatar) return;
    if (file) await openChatFileWindow(avatar, file, { force: true });
    if (selectedCardIdRef.current !== avatar) return;
    setActiveCheckpointId('');
    setTimelineRefreshKey((key) => key + 1);
    if (list) patchCardChatSummary(avatar, deriveCardChatSummaryPatch({
      chatsCount: list.totalChats,
      chats: list.chats,
      activeChatFile: file,
    }));
  }, [selectedCardIdRef, reloadActiveCharacterChatList, openChatFileWindow, patchCardChatSummary]);
  const legacyMigration = useLegacyBranchMigration({
    avatar: selectedCardId,
    activeChatFile,
    blocked: chatBulkBusy || loadingChat || isGenerating || groups.some((group) => group.id === selectedCardId),
    onRefresh: refreshAfterLegacyMigration,
    onForgetFiles: forgetDeletedCharacterChats,
    pushToast,
  });

  return {
    ...legacyMigration,
    committedChatCardId,
    loadingCardAndChats,
    activeChatWorld,
    activeChatPortraitUrl,
    swipeIdx,
    chatFiles,
    setChatFiles,
    chatListMeta,
    activeChatFile,
    activeCheckpointId,
    timelineRefreshKey,
    activeChatDisplayTitle,
    timelineChats,
    timelineForest,
    setTimelineChats,
    loadingTimelines,
    focusedTimelineRequest,
    focusedTimelineNodeFile,
    setFocusedTimelineNodeFile,
    timelineJumpRequest,
    chatMetaStats,
    setChatMetaStats,
    loadingChat,
    loadingOlderMessages,
    chatBulkBusy: chatBulkBusy || legacyMigration.migrationBusy,
    messages,
    setMessages,
    isGenerating,
    imageReview,
    imageReviewBusy,
    respondImageReview,
    isSwitchingCharacter,
    committedCharacterObj,
    chatDisplayCharacter,
    activeCharacterAvatarUrl,
    chatCharacterAvatarUrl,
    heroCharacterAvatarUrl,
    characterEnterToken: characterEnterState.token,
    completedCharacterEnterToken: characterEnterState.completedToken,
    completeCharacterEnter,
    effectiveUserMessageCount,
    effectiveHasUserMessages,
    mapServerMsgToUi,
    resetActiveCardChatSession,
    reloadActiveCharacterChatList,
    handleChangeActiveChatWorld,
    handleLoadOlderMessages,
    handleLoadNewerMessages,
    handleBackToChat,
    handleToggleChatList,
    handleFocusNodeOnTree,
    handleToggleTimelines,
    handleLoadMoreChats,
    handleSelectChatFromList,
    handleSelectTimelineMessage,
    handleSelectCheckpointFromList,
    handleOpenRenameCheckpointFromList,
    handleRemoveCheckpointFromList,
    handleManageMessageCheckpoint,
    handleBranchChatFromList,
    handleDeleteChatsFromList,
    handleExportAllCharacterChats,
    handleImportCharacterChats,
    handleDeleteAllCharacterChats,
    handleInspectDuplicateChats,
    handleConfirmRemoveDuplicates,
    duplicatePlanDialog,
    setDuplicatePlanDialog,
    deduplicating,
    handleInspectDeadEndChats,
    handleConfirmCleanDeadEnds,
    deadEndPlanDialog,
    setDeadEndPlanDialog,
    cleaningDeadEnds,
    chatRenameDialog,
    setChatRenameDialog,
    savingChatRename,
    handleOpenRenameChatBranch,
    handleOpenRenameTimeline,
    handleSaveChatRename,
    handleRemoveCheckpointFromRenameDialog,
    handleCreateNewChat,
    handleStopGeneration,
    stableHandleSwipeMessage,
    stableHandleGenerateSwipe,
    stableHandleContinueMessage,
    stableHandleDeleteSwipe,
    stableHandleSaveEditedMessage,
    stableHandleSaveImagePrompt,
    stableHandleRemoveMessageAttachment,
    stableHandleDeleteMessage,
    stableHandleDuplicateMessage,
    stableHandleMoveMessage,
    stableHandleDeleteMessagesBatch,
    stableHandleCreateBranchAtMessage,
    stableHandleManageCheckpoint,
    stableHandleSend,
  };
}
