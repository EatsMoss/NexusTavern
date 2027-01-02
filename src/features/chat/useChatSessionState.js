import { useState, useCallback, useRef, useEffect } from 'react';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import { computeActiveHeadPoint } from '@core/chats/chatCheckpoints.js';

/**
 * Owns messages, selection, loading, and the shared request admission epoch.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useChatSessionState({ hasActiveCharacter, selectedCardId, groups = [] }) {
  const isGroup = Boolean(
    selectedCardId && Array.isArray(groups) && groups.some((g) => g.id === selectedCardId),
  );
  const isGroupRef = useRef(isGroup);
  isGroupRef.current = isGroup;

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
  const [previousBranchReturn, setPreviousBranchReturn] = useState(null);
  const [previousChatReturn, setPreviousChatReturn] = useState(null);

  useEffect(() => {
      if (previousChatReturn && (
        previousChatReturn.cardId !== selectedCardId ||
        previousChatReturn.chatFile !== activeChatFile ||
        chatMetaStats.hasUserMessages ||
        Number(chatMetaStats.userMessageCount) > 0
      )) {
        setPreviousChatReturn(null);
      }
    }, [previousChatReturn, selectedCardId, activeChatFile, chatMetaStats.hasUserMessages, chatMetaStats.userMessageCount]);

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
        characterAvatar: m.characterAvatar || null,
        charAvatarUrl: m.charAvatarUrl || null,
        attachments: Array.isArray(m.attachments) ? m.attachments : [],
        checkpoint: m.checkpoint || null,
      }),
      [],
    );

  const syncLocalChatCheckpoints = useCallback(
      (targetFile, nextCheckpoints, windowPatch = null) => {
        if (!targetFile) return;
        const hasCheckpoints = Array.isArray(nextCheckpoints);
        const hasBranches = Array.isArray(windowPatch?.branches);
        const patchTitle =
          typeof windowPatch?.autoChatTitle === 'string' && windowPatch.autoChatTitle.trim()
            ? windowPatch.autoChatTitle.trim()
            : typeof windowPatch?.chatMetadata?.chat_title === 'string'
              ? windowPatch.chatMetadata.chat_title.trim()
              : null;
        const patchTimelineTitle =
          typeof windowPatch?.autoChatTitle === 'string' && windowPatch.autoChatTitle.trim()
            ? windowPatch.autoChatTitle.trim()
            : typeof windowPatch?.chatMetadata?.timeline_title === 'string'
              ? windowPatch.chatMetadata.timeline_title.trim()
              : null;
        const patchIntroTitle =
          typeof windowPatch?.chatMetadata?.intro_title === 'string'
            ? windowPatch.chatMetadata.intro_title.trim()
            : null;
        const patchStartSummary =
          typeof windowPatch?.autoStartSummary === 'string' && windowPatch.autoStartSummary.trim()
            ? windowPatch.autoStartSummary.trim()
            : typeof windowPatch?.chatMetadata?.start_summary === 'string'
              ? windowPatch.chatMetadata.start_summary.trim()
              : null;
        if (
          !hasCheckpoints &&
          !hasBranches &&
          patchTitle === null &&
          patchTimelineTitle === null &&
          patchIntroTitle === null &&
          patchStartSummary === null
        ) {
          return;
        }
        const patchList = (list) => {
          if (!Array.isArray(list)) return list;
          return list.map((item) => {
            if (item.fileName !== targetFile) return item;
            const resolvedCheckpoints = hasCheckpoints ? nextCheckpoints : item.checkpoints || [];
            const resolvedBranches = hasBranches ? windowPatch.branches : item.branches || [];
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
              resolvedCheckpoints,
            );
            return {
              ...item,
              messageCount: nextMessageCount,
              lastMessage: nextLastMsg,
              lastPreview: nextPreview,
              lastSendDate: nextSendDate,
              checkpoints: resolvedCheckpoints,
              branches: resolvedBranches,
              ...(patchTitle !== null ? { customTitle: patchTitle } : {}),
              ...(patchTimelineTitle !== null ? { customTimelineTitle: patchTimelineTitle } : {}),
              ...(patchIntroTitle !== null ? { introTitle: patchIntroTitle } : {}),
              ...(patchStartSummary !== null ? { startSummary: patchStartSummary } : {}),
              activeHead: nextHead,
            };
          });
        };
        setChatFiles(patchList);
        setTimelineChats(patchList);
      },
      [],
    );

  return {
    isGroup,
    isGroupRef,
    committedChatCardId,
    setCommittedChatCardId,
    loadingCardAndChats,
    setLoadingCardAndChats,
    characterEnterState,
    completeCharacterEnter,
    activeChatWorld,
    setActiveChatWorld,
    activeChatPortraitUrl,
    setActiveChatPortraitUrl,
    swipeIdx,
    setSwipeIdx,
    chatFiles,
    setChatFiles,
    chatListMeta,
    setChatListMeta,
    activeChatFile,
    setActiveChatFile,
    timelineChats,
    setTimelineChats,
    loadingTimelines,
    setLoadingTimelines,
    focusedTimelineRequest,
    setFocusedTimelineRequest,
    focusedTimelineNodeFile,
    setFocusedTimelineNodeFile,
    timelineJumpRequest,
    setTimelineJumpRequest,
    chatMetaStats,
    setChatMetaStats,
    loadingChat,
    setLoadingChat,
    loadingOlderMessages,
    setLoadingOlderMessages,
    chatBulkBusy,
    setChatBulkBusy,
    duplicatePlanDialog,
    setDuplicatePlanDialog,
    deduplicating,
    setDeduplicating,
    deadEndPlanDialog,
    setDeadEndPlanDialog,
    cleaningDeadEnds,
    setCleaningDeadEnds,
    chatRenameDialog,
    setChatRenameDialog,
    savingChatRename,
    setSavingChatRename,
    activeCheckpointId,
    setActiveCheckpointId,
    previousBranchReturn,
    setPreviousBranchReturn,
    previousChatReturn,
    setPreviousChatReturn,
    timelineRefreshKey,
    setTimelineRefreshKey,
    messages,
    setMessages,
    messagesRef,
    loadedSessionRef,
    chatWindowSeqRef,
    timelineJumpSeqRef,
    swipeMutationBusyRef,
    loadingNewerRef,
    cardLoadSeqRef,
    creatingNewChatRef,
    loadingOlderRef,
    olderPrefetchEpochRef,
    olderPrefetchRef,
    paginationStateRef,
    mapServerMsgToUi,
    syncLocalChatCheckpoints,
  };
}
