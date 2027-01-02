import { PluginButtons } from '@ui/molecules/PluginButtons/PluginButtons.jsx';
import React, {
  useState,
  useRef,
  useLayoutEffect,
  useEffect,
  useCallback,
  useMemo,
  useSyncExternalStore,
  lazy,
  Suspense,
} from 'react';
import { PluginUiSlot } from '@ui/molecules/PluginUiAttachments/PluginUiAttachments.jsx';
import { PluginDocumentSurfaces } from '@ui/molecules/PluginDocumentSurfaces/PluginDocumentSurfaces.jsx';
import {
  Icon,
  BrandLogo,
  ProgressIndicator,
  SkeletonMessage,
  Button,
  MultiSelectBar,
  Modal,
  PearlescentShader,
  ChatMessageCard,
  DateSeparator,
  ScrollIndicator,
  FloatingPortraitCard,
  CharacterEnterStage,
} from '@ui/index.js';

const LazyEmojiPicker = lazy(() =>
  import('@ui/molecules/EmojiPicker/EmojiPicker.jsx').then((m) => ({
    default: m.EmojiPicker,
  })),
);
import { toFullResPortraitUrl } from '@core/cards/cardsApi.js';
import { extractGroupCharacterMentions, matchGroupSpeakerMember } from '@core/groups/groupReplyParser.js';
import { buildMacroContext } from '@core/macros/macroContext.js';
import { useViewport } from '@core/hooks/useViewport.js';
import { useLocalDay } from '@core/hooks/useLocalDay.js';
import { buildMessageDaySeparators } from '@core/messages/messageTimestamp.js';
import { subscribeLiveStreamOverlay } from '@core/chats/liveStreamStore.js';
import {
  createStreamWheelDetachState,
  shouldDetachStreamOnWheel,
} from '@core/hooks/wheelGestureMath.js';
import { buildTimelineForest } from '@core/chats/timelineForest.js';
import {
  computeUpwardScrollVelocity,
  computePrependRunwayPx,
  resolveAdaptiveOlderBatchLimit,
  computeAnchoredPrependScrollTop,
} from '@core/chats/chatScrollPaginationMath.js';
import { postClientConsoleLog } from '@core/system/consoleApi.js';
import {
  computeAvalancheSelectionFrom,
  toggleAvalancheSelection,
} from '@core/chats/messageMultiSelectMath.js';
import {
  getCustomizationRuntimeSnapshot,
  subscribeCustomizationRuntime,
} from '@core/customization/customizationRuntimeStore.js';
import {
  CHAT_EDGE_BOTTOM_FADE_PX,
  CHAT_EDGE_TOP_FADE_PX,
  computeCardEdgeMaskCss,
} from '@core/customization/chatEdgeFadeMath.js';
import { useConsoleStream } from './useConsoleStream.js';
import { useChatMessageTimeline } from './useChatMessageTimeline.js';
import { useMessageStructureMotion } from './useMessageStructureMotion.js';
import { useMessageDeletionMotion } from './useMessageDeletionMotion.jsx';
import { useCharacterEnterTransition } from './useCharacterEnterTransition.js';
import { usePersonaSwitchTransition } from './usePersonaSwitchTransition.js';
import { ChatComposer } from './ChatComposer.jsx';
import { ChatScrollDate } from './ChatScrollDate.jsx';
import { useChatPortraitScale } from './useChatPortraitScale.js';
import './ChatViewport.css';

const LazyTimelineTree = lazy(() =>
  import('@ui/organisms/TimelineTree/TimelineTree.jsx').then((m) => ({
    default: m.TimelineTree,
  })),
);

const LazyConsoleDrawer = lazy(() =>
  import('@ui/organisms/ConsoleDrawer/ConsoleDrawer.jsx').then((m) => ({
    default: m.ConsoleDrawer,
  })),
);

function getCharacterEnterPrefsSnapshot() {
  const ai = getCustomizationRuntimeSnapshot()?.chatAndAi;
  const enabled = ai?.characterEnterAnimationsEnabled !== false ? '1' : '0';
  const portraitMode = ai?.characterEnterPortraitMode === 'fast' ? 'fast' : 'full';
  const enterToSend = ai?.enterToSend || 'enter';
  return `${enabled}|${portraitMode}|${enterToSend}`;
}

function getMessageReadingOffset(slot, track) {
  if (!slot) return null;
  const message = slot.querySelector('.bb-chat-msg-card');
  return message && track
    ? message.getBoundingClientRect().top - track.getBoundingClientRect().top
    : slot.offsetTop;
}

export function ChatViewport({
  pluginMessageActions = null,
  renderImageGenerationSettings,
  imageSwipeOptions,
  imageSwipeOptionsDisabled = true,
  imageSwipeOptionsBusy = false,
  onToggleImageSwipeOption,
  streamRef,
  composerRef,
  isDemoCard = false,
  timelinesOpen = false,
  timelineAvatar = '',
  isGroupChat = false,
  groupRoster = null,
  timelineRefreshKey = 0,
  timelineJumpRequest = null,
  onSelectTimelineMessage,
  timelineChats = [],
  timelineForest = null,
  leftTomeInset = 0,
  rightTomeInset = 0,
  chatFiles = [],
  onSelectChatFile,
  activeChatFile = '',
  chatMetaStats = {},
  loadingChat = false,
  loadingOlderMessages = false,
  onLoadOlderMessages,
  onLoadNewerMessages,
  messages = [],
  displayTransform = null,
  demoSwipeIdx = 0,
  personas = [],
  activePersonaAvatar = '',
  personaName = 'User',
  personaAvatarUrl = null,
  personaTransitionEvent = null,
  personaBootSettledRef = null,
  handledPersonaTransitionSeqRef = null,
  cards = [],
  groups = [],
  activeCharacter = null,
  macroCharacter = null,
  hasUserMessages = false,
  userMessageCount = 0,
  onSelectPersona,
  onConfirmReplacePersonaInChat,
  onToggleBindPersonaToActiveCard,
  onOpenManagePersonaModal,
  onOpenCreatePersonaModal,
  onDuplicatePersona,
  onDeletePersona,
  onClickPersonaBadge,
  modelLabel = 'No Model Selected',
  onClickModelBadge,
  hubConnections = [],
  activeProviderId = '',
  activeModelId = '',
  activeModelGroupId = '',
  activeModelName = '',
  onSelectHubModel,
  onUpdateHubConnection,
  hubAutoSwitchKeys = true,
  hubModelFailover = null,
  onUpdateHubSettings,
  onFetchHubModels,
  onDeleteHubConnection,
  onRevealHubKey,
  onPingHubConnections,
  onFetchHubTelemetry,
  hubCustomFamilies = [],
  onAddHubCustomFamily,
  onDeleteHubCustomFamily,
  onCreateHubModelGroup,
  onSelectHubModelGroup,
  onUpdateHubModelGroup,
  onDeleteHubModelGroup,
  characterName = 'Character',
  characterAvatarUrl = null,
  heroCharacterAvatarUrl = null,
  characterInitials = 'CH',
  bootSplashActive = false,
  characterEnterToken = 0,
  completedCharacterEnterToken = 0,
  onCompleteCharacterEnter,
  shaderStyle = 'silk',
  shaderIntensity = 0.78,
  lowGpu = false,
  onSwipeMessage,
  onGenerateSwipe,
  onContinueMessage,
  onDeleteSwipe,
  onSaveEditedMessage,
  onSaveImagePrompt,
  onRemoveMessageAttachment,
  onDeleteMessage,
  onDuplicateMessage,
  onMoveMessage,
  onDeleteMessagesBatch,
  onManageCheckpoint,
  previousBranchReturn = null,
  previousChatReturn = null,
  onReturnToPreviousChat,
  onReturnToPreviousBranch,
  onDismissPreviousBranchReturn,
  onSendMessage,
  isGenerating = false,
  onStopGeneration,
  consoleStream = null,
  consoleOpen: controlledConsoleOpen,
  onChangeConsoleOpen,
  webSearchMode = 'off',
  toolsEnabled = false,
  toolsDisabled = true,
  toolsBusy = false,
  availableToolCount = 0,
  onToggleTools,
  requestReasoningEnabled = true,
  reasoningHidden = false,
  reasoningEffort = 'auto',
  sendInlineMediaEnabled = true,
  streamingEnabled = true,
  upstreamNonStreaming = false,
  systemPromptEnabled = true,
  presetTogglesDisabled = false,
  onPatchOpenaiData,
  generationSettings = {},
  onPatchGenerationSettings,
  activeModelMeta = null,
  recapCompressDepth = null,
  hasActiveCharacter = true,
  loadingCards = false,
  switchingCharacter = false,
  onOpenCreateCharacter,
  onOpenImportCharacter,
  onOpenIntros,
}) {
  const { isMobile } = useViewport();
  const localDay = useLocalDay();
  const messageDaySeparators = useMemo(
    () => buildMessageDaySeparators(messages, new Date(localDay)),
    [messages, localDay],
  );
  const messageTimelineState = useChatMessageTimeline({
    open: timelinesOpen,
    avatar: isDemoCard ? '' : timelineAvatar,
    file: activeChatFile,
    isGroup: isGroupChat,
    messages,
    refreshKey: timelineRefreshKey,
  });
  const handleSelectTimelineNode = useCallback(
    (nodeId) => {
      onSelectTimelineMessage?.(nodeId, messageTimelineState.graph.revision);
    },
    [onSelectTimelineMessage, messageTimelineState.graph.revision],
  );
  // Keep displayMacroContext stable across 60fps streaming chunks so React.memo
  // on non-streaming ChatMessageCard instances is not invalidated every frame.
  const isAnyMessageStreaming = Array.isArray(messages) && messages.some((m) => m?.isStreaming);
  const stableMacroMessagesRef = useRef(messages);
  if (
    !isAnyMessageStreaming ||
    !Array.isArray(stableMacroMessagesRef.current) ||
    stableMacroMessagesRef.current.length !== messages.length
  ) {
    stableMacroMessagesRef.current = messages;
  }
  const macroMessages = stableMacroMessagesRef.current;

  const displayMacroContext = useMemo(() => {
    const context = buildMacroContext({
      card: macroCharacter || activeCharacter || {}, messages: macroMessages, userName: personaName,
      metadata: chatMetaStats.chatMetadata || {},
      settings: { extension_settings: { variables: { global: chatMetaStats.globalMacroVariables || {} } } },
      modelId: activeModelId, chatId: activeChatFile,
    });
    delete context.maxPrompt;
    delete context.maxContextTokens;
    delete context.maxResponseTokens;
    return {
      ...context, isMobile,
      ...(chatMetaStats.hasMoreNewer ? chatMetaStats.macroHistory : {}),
      personaDescription: personas.find((persona) => persona.avatar === activePersonaAvatar)?.description || '',
      firstDisplayedMessageId: macroMessages[0]?.index ?? 0,
      lastMessageId: Math.max(context.lastMessageId, Number(chatMetaStats.totalMessages || 0) - 1),
    };
  }, [macroCharacter, activeCharacter, macroMessages, personaName, chatMetaStats.chatMetadata, chatMetaStats.globalMacroVariables,
    chatMetaStats.totalMessages, chatMetaStats.hasMoreNewer, chatMetaStats.macroHistory,
    activeModelId, activeChatFile, isMobile, personas, activePersonaAvatar]);

  const groupMentionsCacheRef = useRef({ members: null, map: new Map() });
  if (groupMentionsCacheRef.current.members !== (groupRoster?.members || null)) {
    groupMentionsCacheRef.current = { members: groupRoster?.members || null, map: new Map() };
  }
  const getCachedGroupMentions = (text) => {
    if (!groupRoster?.members) return null;
    const cache = groupMentionsCacheRef.current.map;
    const key = String(text || '');
    if (cache.has(key)) return cache.get(key);
    if (cache.size > 400) cache.clear();
    const res = extractGroupCharacterMentions(key, groupRoster.members);
    cache.set(key, res);
    return res;
  };

  const cardMacroContextCacheRef = useRef({ base: null, map: new Map() });
  if (cardMacroContextCacheRef.current.base !== displayMacroContext) {
    cardMacroContextCacheRef.current = { base: displayMacroContext, map: new Map() };
  }
  const getCardMacroContext = (resolvedIdx, currentSwipeIdx, totalSwipes) => {
    const key = `${resolvedIdx}:${currentSwipeIdx}:${totalSwipes}`;
    const cache = cardMacroContextCacheRef.current.map;
    let entry = cache.get(key);
    if (!entry) {
      entry = {
        ...displayMacroContext,
        sourceId: `message:${resolvedIdx}`,
        currentSwipeId: currentSwipeIdx + 1,
        lastSwipeId: totalSwipes,
      };
      cache.set(key, entry);
    }
    return entry;
  };
  const enterPrefsRaw = useSyncExternalStore(
    subscribeCustomizationRuntime,
    getCharacterEnterPrefsSnapshot,
    getCharacterEnterPrefsSnapshot,
  );
  const [
    enterAnimsEnabledFlag,
    enterPortraitModePref,
    globalEnterToSendMode,
  ] = enterPrefsRaw.split('|');
  const [composerEnterOverride, setComposerEnterOverride] = useState(null);
  useEffect(() => {
    setComposerEnterOverride(null);
  }, [globalEnterToSendMode]);
  const effectiveEnterMode = composerEnterOverride || globalEnterToSendMode || 'enter';
  const handleToggleComposerEnterMode = useCallback(() => {
    setComposerEnterOverride((prev) => {
      const cur = prev || globalEnterToSendMode || 'enter';
      return cur === 'enter' ? 'ctrl-enter' : 'enter';
    });
  }, [globalEnterToSendMode]);
  const enterAnimationsEnabled = enterAnimsEnabledFlag === '1';
  const internalStreamRef = useRef(null);
  const resolvedStreamRef = streamRef || internalStreamRef;
  const portraitScale = useChatPortraitScale(resolvedStreamRef);
  const internalComposerRef = useRef(null);
  const resolvedComposerRef = composerRef || internalComposerRef;
  const streamTrackRef = useRef(null);
  const composerEmojiBtnRef = useRef(null);

  const [composerEmojiOpen, setComposerEmojiOpen] = useState(false);
  const [floatingPortrait, setFloatingPortrait] = useState(null);

  const handleInspectPortrait = useCallback(
    ({ src, alt, fallbackText, anchorRect }) => {
      if (!src) return;
      const fullSrc = toFullResPortraitUrl(src) || src;
      setFloatingPortrait({
        src: fullSrc,
        alt: alt || 'Portrait',
        fallbackText: fallbackText || 'CH',
        anchorRect: anchorRect || null,
      });
    },
    [],
  );

  const handleCloseFloatingPortrait = useCallback(() => {
    setFloatingPortrait(null);
  }, []);
  const [uncontrolledConsoleOpen, setUncontrolledConsoleOpen] = useState(false);
  const consoleOpen =
    controlledConsoleOpen !== undefined ? controlledConsoleOpen : uncontrolledConsoleOpen;
  const setConsoleOpen = onChangeConsoleOpen || setUncontrolledConsoleOpen;
  const internalConsoleStream = useConsoleStream({
    enabled: Boolean(!consoleStream && consoleOpen),
  });
  const activeConsoleStream = consoleStream || internalConsoleStream;
  const {
    entries: consoleEntries,
    connected: consoleConnected,
    clearLogs: clearConsoleLogs,
  } = activeConsoleStream;
  const prevLoggedChatKeyRef = useRef('');
  const [msgMultiSelectActive, setMsgMultiSelectActive] = useState(false);
  const [selectedMsgIndices, setSelectedMsgIndices] = useState([]);
  const [msgDeleteConfirm, setMsgDeleteConfirm] = useState(null); // number[] | null
  const [deletingMsgs, setDeletingMsgs] = useState(false);
  const [branchingAtIndex, setBranchingAtIndex] = useState(null);
  const branchSettleTimerRef = useRef(null);
  const branchSlideAnchorRef = useRef(null);
  const branchSlidingRef = useRef(false);
  const swipeReadingAnchorRef = useRef(null);
  const swipeTransitionBusyRef = useRef(false);
  const swipeEnterClearTimerRef = useRef(null);
  const [swipeEnteringAtIndex, setSwipeEnteringAtIndex] = useState(null);

  useEffect(() => {
    return () => {
      if (branchSettleTimerRef.current) {
        clearTimeout(branchSettleTimerRef.current);
      }
      if (swipeEnterClearTimerRef.current) {
        clearTimeout(swipeEnterClearTimerRef.current);
      }
    };
  }, []);

  // Incremental zero-rerender IntersectionObserver that lifts `content-visibility: auto`
  // paint containment within a generous 2200px buffer around the viewport while keeping
  // initial mount layout at 100% real height so `contain-intrinsic-size: auto` caches
  // exact card heights (zero 180px -> real-height jumps when scrolling upward).
  const slotIoRef = useRef(null);
  const observedSlotsRef = useRef(new WeakSet());

  const registerSlotNode = useCallback((node) => {
    if (!node) return;
    if (!observedSlotsRef.current.has(node)) {
      observedSlotsRef.current.add(node);
      node.setAttribute('data-in-view', '');
      slotIoRef.current?.observe(node);
    }
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const streamEl = resolvedStreamRef.current;
    const trackEl = streamTrackRef.current;
    if (!streamEl || !trackEl) return undefined;

    const observedSet = new WeakSet();
    observedSlotsRef.current = observedSet;

    const io = new IntersectionObserver(
      (entries) => {
        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i];
          entry.target.toggleAttribute('data-in-view', entry.isIntersecting);
        }
      },
      {
        root: streamEl,
        rootMargin: '1100px 0px',
      },
    );
    slotIoRef.current = io;

    const slots = trackEl.querySelectorAll('.bb-chat-viewport__slot');
    for (let i = 0; i < slots.length; i += 1) {
      observedSet.add(slots[i]);
      io.observe(slots[i]);
    }

    return () => {
      if (slotIoRef.current === io) {
        slotIoRef.current = null;
      }
      io.disconnect();
    };
  }, [timelineAvatar, activeChatFile, switchingCharacter, resolvedStreamRef]);


  const captureBranchSlideAnchor = useCallback((index) => {
    const anchorEl = resolvedStreamRef.current?.querySelector(`[data-msg-index="${index}"]`);
    if (anchorEl) {
      branchSlideAnchorRef.current = { index, prevBottom: anchorEl.getBoundingClientRect().bottom };
    }
  }, [resolvedStreamRef]);

  const [showJumpBottom, setShowJumpBottom] = useState(false);
  // Direct DOM edge-fade class flags & O(1) boundary-card mask tracker (zero React re-renders).
  const edgeFadeRef = useRef({ top: false, bottom: false });
  const maskedEdgeElsRef = useRef(new Set());

  const clearPerCardEdgeMasks = useCallback(() => {
    const activeSet = maskedEdgeElsRef.current;
    if (activeSet.size === 0) return;
    for (const node of activeSet) {
      node.style.webkitMaskImage = '';
      node.style.maskImage = '';
    }
    activeSet.clear();
  }, []);

  const syncPerCardEdgeMasks = useCallback(
    (streamEl, fadeTop, fadeBottom) => {
      if (typeof document === 'undefined' || !streamEl) return;
      const root = document.documentElement;
      const usePerCardMasks =
        root.getAttribute('data-mes-blur') === 'true' &&
        root.getAttribute('data-hide-edge-fade') !== 'true' &&
        (fadeTop || fadeBottom);

      if (!usePerCardMasks) {
        clearPerCardEdgeMasks();
        return;
      }

      const trackEl = streamTrackRef.current;
      if (!trackEl) {
        clearPerCardEdgeMasks();
        return;
      }

      const streamRect = streamEl.getBoundingClientRect();
      const streamTop = streamRect.top;
      const streamBottom = streamRect.bottom;
      if (!(streamBottom - streamTop > 1)) {
        clearPerCardEdgeMasks();
        return;
      }

      const children = trackEl.children;
      const len = children.length;
      const candidateIndices = new Set();

      if (fadeTop) {
        const topZoneLimit = streamTop + CHAT_EDGE_TOP_FADE_PX;
        for (let i = 0; i < len; i += 1) {
          const r = children[i].getBoundingClientRect();
          if (r.bottom <= streamTop) continue;
          if (r.top < topZoneLimit) {
            candidateIndices.add(i);
          } else {
            break;
          }
        }
      }

      if (fadeBottom) {
        const bottomZoneStart = streamBottom - CHAT_EDGE_BOTTOM_FADE_PX;
        for (let i = len - 1; i >= 0; i -= 1) {
          const r = children[i].getBoundingClientRect();
          if (r.top >= streamBottom) continue;
          if (r.bottom > bottomZoneStart) {
            candidateIndices.add(i);
          } else {
            break;
          }
        }
      }

      // Pass 1: batch all DOM geometry reads before mutating styles (avoids layout thrashing).
      const pendingMasks = [];
      const nextMasked = new Set();
      for (const idx of candidateIndices) {
        const slotEl = children[idx];
        const targetEl = slotEl.classList.contains('bb-chat-viewport__tail-banner')
          ? slotEl
          : slotEl.firstElementChild || slotEl;
        if (!targetEl) continue;
        const cardRect = targetEl.getBoundingClientRect();
        const maskCss = computeCardEdgeMaskCss({
          cardTop: cardRect.top,
          cardBottom: cardRect.bottom,
          streamTop,
          streamBottom,
          fadeTop,
          fadeBottom,
        });
        if (maskCss) {
          pendingMasks.push({ targetEl, maskCss });
          nextMasked.add(targetEl);
        }
      }

      // Pass 2: apply all style writes.
      for (let i = 0; i < pendingMasks.length; i += 1) {
        const { targetEl, maskCss } = pendingMasks[i];
        if (targetEl.style.maskImage !== maskCss) {
          targetEl.style.webkitMaskImage = maskCss;
          targetEl.style.maskImage = maskCss;
        }
      }

      for (const prevEl of maskedEdgeElsRef.current) {
        if (!nextMasked.has(prevEl)) {
          prevEl.style.webkitMaskImage = '';
          prevEl.style.maskImage = '';
        }
      }
      maskedEdgeElsRef.current = nextMasked;
    },
    [clearPerCardEdgeMasks],
  );

  const applyStreamEdgeClasses = useCallback(
    (el, nextTop, nextBottom) => {
      if (!el) return;
      const prev = edgeFadeRef.current;
      const topBool = Boolean(nextTop);
      const bottomBool = Boolean(nextBottom);
      if (prev.top !== topBool) {
        prev.top = topBool;
        el.classList.toggle('is-scrolled-under-top', topBool);
      }
      if (prev.bottom !== bottomBool) {
        prev.bottom = bottomBool;
        el.classList.toggle('is-scrolled-under-bottom', bottomBool);
      }
      syncPerCardEdgeMasks(el, topBool, bottomBool);
    },
    [syncPerCardEdgeMasks],
  );
  const prependAnchorRef = useRef(null);
  // Sticky-to-bottom state: true only while the viewport is resting at the very
  // bottom. Any upward user scroll immediately detaches it so streaming never
  // pulls the reader away from older messages; scrolling back to the bottom
  // re-attaches it.
  const isPinnedToBottomRef = useRef(true);
  const programmaticScrollRef = useRef(false);
  const programmaticClearRafRef = useRef(0);
  const autoScrollRafRef = useRef({ outer: 0, inner: 0 });
  const smoothJumpActiveRef = useRef(false);
  const lastScrollTopRef = useRef(0);
  const lastScrollHeightRef = useRef(0);
  const wasGeneratingRef = useRef(Boolean(isGenerating));
  // Latches an in-flight auto-load so rapid `scroll` events cannot queue
  // duplicate batches. A ref, not state, so the guard is visible immediately.
  const autoLoadGateRef = useRef(false);
  // Armed when older messages are about to be prepended: tells the auto-scroll
  // effect to hold the reader's position instead of jumping to the bottom.
  // Cleared by that effect itself, because the anchor effect clears
  // `prependAnchorRef` before auto-scroll ever sees it.
  const skipAutoScrollRef = useRef(false);
  const holdStructureReadingPosition = useCallback(() => {
    skipAutoScrollRef.current = true;
    isPinnedToBottomRef.current = false;
    smoothJumpActiveRef.current = false;
    for (const id of Object.values(autoScrollRafRef.current)) {
      if (id) cancelAnimationFrame(id);
    }
    autoScrollRafRef.current = { outer: 0, inner: 0 };
  }, []);
  const { duplicateWithMotion, moveWithMotion, captureDeletionCommit } = useMessageStructureMotion({
    trackRef: streamTrackRef, streamRef: resolvedStreamRef, messages,
    scopeKey: `${timelineAvatar}:${activeChatFile}`,
    onDuplicate: onDuplicateMessage, onMove: onMoveMessage,
    onBeforeStructureCommit: holdStructureReadingPosition,
  });
  const { animateDeletion } = useMessageDeletionMotion({
    trackRef: streamTrackRef, streamRef: resolvedStreamRef, messages,
    scopeKey: `${timelineAvatar}:${activeChatFile}`, onBeforeCommit: captureDeletionCommit,
  });
  const preserveImageReadingRef = useRef(false);
  // Tracks the current loaded-message count so a load can tell whether it
  // actually prepended anything. Kept in sync by the effect below, which runs
  // after React commits the new `messages` array.
  const messagesLengthRef = useRef(messages.length);

  const AT_BOTTOM_THRESHOLD_PX = 20;
  const JUMP_BOTTOM_THRESHOLD_PX = 96;
  const edgeSyncRafRef = useRef(0);
  const prependClearRafRef = useRef(0);
  const cascadeCheckRafRef = useRef(0);
  const scrollVelocityStateRef = useRef({
    prevScrollTop: 0,
    prevTimestampMs: 0,
    velocityPxPerMs: 0,
  });
  const livePaginationFlagsRef = useRef({
    hasMoreOlder: false,
    loadingChat: false,
    loadingOlderMessages: false,
  });
  livePaginationFlagsRef.current = {
    hasMoreOlder: Boolean(chatMetaStats.hasMoreOlder),
    loadingChat: Boolean(loadingChat),
    loadingOlderMessages: Boolean(loadingOlderMessages),
  };

  const syncScrollEdges = useCallback(
    (el) => {
      if (!el) return;
      const currentTop = el.scrollTop;
      const distanceFromBottom = Math.max(
        0,
        el.scrollHeight - currentTop - el.clientHeight,
      );
      applyStreamEdgeClasses(el, currentTop > 1, distanceFromBottom > 1.5);
      const nextJump = distanceFromBottom > JUMP_BOTTOM_THRESHOLD_PX;
      setShowJumpBottom((prev) => (prev === nextJump ? prev : nextJump));
    },
    [applyStreamEdgeClasses],
  );

  const cancelPendingAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current.outer) {
      cancelAnimationFrame(autoScrollRafRef.current.outer);
      autoScrollRafRef.current.outer = 0;
    }
    if (autoScrollRafRef.current.inner) {
      cancelAnimationFrame(autoScrollRafRef.current.inner);
      autoScrollRafRef.current.inner = 0;
    }
  }, []);

  const detachFromBottom = useCallback(() => {
    isPinnedToBottomRef.current = false;
    smoothJumpActiveRef.current = false;
    cancelPendingAutoScroll();
    syncScrollEdges(resolvedStreamRef.current);
  }, [cancelPendingAutoScroll, resolvedStreamRef, syncScrollEdges]);

  const captureSwipeReadingAnchor = useCallback((index) => {
    const el = resolvedStreamRef.current;
    const slot = el?.querySelector(`[data-msg-index="${index}"]`);
    if (!el) return;
    detachFromBottom();
    const message = slot?.querySelector('.bb-chat-msg-card') || slot;
    swipeReadingAnchorRef.current = { index, top: message?.getBoundingClientRect().top, scrollTop: el.scrollTop };
    skipAutoScrollRef.current = true;
  }, [resolvedStreamRef, detachFromBottom]);

  const swipeMessagesRef = useRef(messages);
  swipeMessagesRef.current = messages;

  const createUserSwipeMotionOptions = useCallback((index, editorOptions = {}) => {
    let settleDuration = 0;
    const preserveReadingPosition = Boolean(editorOptions.preserveReadingPosition);
    let preserveBottomPosition = false;
    let hadContinuation = false;
    return {
      onStart: async () => {
        cancelPendingAutoScroll();
        if (preserveReadingPosition) {
          hadContinuation = Boolean(chatMetaStats.hasMoreNewer ||
            swipeMessagesRef.current.some((message) => message.index > index));
          const el = resolvedStreamRef.current;
          preserveBottomPosition = Boolean(el && !chatMetaStats.hasMoreNewer &&
            swipeMessagesRef.current.at(-1)?.index === index &&
            el.scrollHeight - el.scrollTop - el.clientHeight <= 2);
          if (!preserveBottomPosition) detachFromBottom();
          return;
        }
        if (!swipeMessagesRef.current.some((message) => message.index > index)) return;
        setBranchingAtIndex(index);
        await new Promise((resolve) => setTimeout(resolve, 210));
      },
      onBeforeCommit: (res) => {
        editorOptions.onSaved?.();
        if (swipeEnterClearTimerRef.current) {
          clearTimeout(swipeEnterClearTimerRef.current);
          swipeEnterClearTimerRef.current = null;
        }
        const hasContinuation = res.totalMessages > index + 1 || Boolean(res.hasMoreNewer);
        if (preserveReadingPosition) {
          if (hadContinuation && !hasContinuation) {
            swipeReadingAnchorRef.current = null;
            captureBranchSlideAnchor(index);
          } else if (preserveBottomPosition && !hasContinuation) {
            swipeReadingAnchorRef.current = null;
            isPinnedToBottomRef.current = true;
          } else {
            captureSwipeReadingAnchor(index);
          }
          setSwipeEnteringAtIndex(null);
          setBranchingAtIndex(null);
          return;
        }
        if (hasContinuation) {
          settleDuration = 210;
          captureSwipeReadingAnchor(index);
          setSwipeEnteringAtIndex(index);
          swipeEnterClearTimerRef.current = setTimeout(() => {
            swipeEnterClearTimerRef.current = null;
            setSwipeEnteringAtIndex(null);
          }, 220);
        } else {
          settleDuration = 340;
          swipeReadingAnchorRef.current = null;
          setSwipeEnteringAtIndex(null);
          captureBranchSlideAnchor(index);
        }
        setBranchingAtIndex(null);
      },
      onAfterCommit: () => settleDuration > 0
        ? new Promise((resolve) => setTimeout(resolve, settleDuration))
        : undefined,
    };
  }, [cancelPendingAutoScroll, detachFromBottom, captureSwipeReadingAnchor, captureBranchSlideAnchor, resolvedStreamRef, chatMetaStats.hasMoreNewer]);

  const handleSwipeWithMotion = useCallback(async (message, nextId) => {
    if (message.imageSwipe || message.plugin?.id === 'comfyui') {
      preserveImageReadingRef.current = true;
      captureSwipeReadingAnchor(message.index);
      return onSwipeMessage?.(message, nextId);
    }
    if (!message.isUser && !(message.index > 0)) return onSwipeMessage?.(message, nextId);
    if (swipeTransitionBusyRef.current) return;
    swipeTransitionBusyRef.current = true;
    try {
      await onSwipeMessage?.(message, nextId, {
        ...createUserSwipeMotionOptions(message.index, { preserveReadingPosition: true }),
      });
    } finally {
      swipeTransitionBusyRef.current = false;
      setBranchingAtIndex(null);
    }
  }, [onSwipeMessage, createUserSwipeMotionOptions, captureSwipeReadingAnchor]);

  const handleGenerateSwipeWithMotion = useCallback(async (message) => {
    if (!onGenerateSwipe) return;
    if (message.imageSwipe || message.plugin?.id === 'comfyui') {
      preserveImageReadingRef.current = true;
      captureSwipeReadingAnchor(message.index);
      return onGenerateSwipe(message);
    }
    if (message.isUser || !(message.index > 0)) {
      return onGenerateSwipe(message);
    }
    const hasTrailingMessages =
      swipeMessagesRef.current.some((item) => item.index > message.index) ||
      Boolean(chatMetaStats.hasMoreNewer);
    if (!hasTrailingMessages) {
      return onGenerateSwipe(message);
    }
    if (swipeTransitionBusyRef.current) return;
    swipeTransitionBusyRef.current = true;
    try {
      cancelPendingAutoScroll();
      setBranchingAtIndex(message.index);
      await new Promise((resolve) => setTimeout(resolve, 210));
      swipeReadingAnchorRef.current = null;
      setSwipeEnteringAtIndex(null);
      captureBranchSlideAnchor(message.index);
      setBranchingAtIndex(null);
      await onGenerateSwipe(message);
    } finally {
      swipeTransitionBusyRef.current = false;
      setBranchingAtIndex(null);
    }
  }, [onGenerateSwipe, chatMetaStats.hasMoreNewer, cancelPendingAutoScroll, captureBranchSlideAnchor, captureSwipeReadingAnchor]);

  const handleSaveEditWithMotion = useCallback(async (index, text, asNewSwipe, reasoning, editorOptions = {}) => {
    const targetMessage = swipeMessagesRef.current.find((item) => item.index === index);
    if (!asNewSwipe || (!targetMessage?.isUser && !(index > 0))) {
      return onSaveEditedMessage?.(index, text, asNewSwipe, reasoning);
    }
    if (swipeTransitionBusyRef.current) return false;
    swipeTransitionBusyRef.current = true;
    try {
      return await onSaveEditedMessage?.(index, text, asNewSwipe, reasoning,
        createUserSwipeMotionOptions(index, editorOptions));
    } finally {
      swipeTransitionBusyRef.current = false;
      setBranchingAtIndex(null);
      setSwipeEnteringAtIndex(null);
    }
  }, [onSaveEditedMessage, createUserSwipeMotionOptions]);

  const wheelDetachStateRef = useRef(null);
  if (!wheelDetachStateRef.current) {
    wheelDetachStateRef.current = createStreamWheelDetachState();
  }

  const applyProgrammaticScrollToBottom = useCallback(
    (el) => {
      if (!el) return;
      programmaticScrollRef.current = true;
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollTop;
      lastScrollHeightRef.current = el.scrollHeight;
      scrollVelocityStateRef.current.prevScrollTop = el.scrollTop;
      scrollVelocityStateRef.current.velocityPxPerMs = 0;
      applyStreamEdgeClasses(el, el.scrollTop > 1, false);
      setShowJumpBottom((prev) => (prev ? false : prev));
      if (programmaticClearRafRef.current) {
        cancelAnimationFrame(programmaticClearRafRef.current);
      }
      programmaticClearRafRef.current = requestAnimationFrame(() => {
        programmaticClearRafRef.current = requestAnimationFrame(() => {
          programmaticClearRafRef.current = 0;
          programmaticScrollRef.current = false;
        });
      });
    },
    [applyStreamEdgeClasses],
  );

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const mo = new MutationObserver(() => {
      const el = resolvedStreamRef.current;
      if (el) syncScrollEdges(el);
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-mes-blur', 'data-hide-edge-fade', 'data-gpu-mode'],
    });
    return () => {
      mo.disconnect();
      clearPerCardEdgeMasks();
    };
  }, [resolvedStreamRef, syncScrollEdges, clearPerCardEdgeMasks]);

  const scheduleSyncScrollEdges = useCallback(
    (el) => {
      if (!el || edgeSyncRafRef.current) return;
      edgeSyncRafRef.current = requestAnimationFrame(() => {
        edgeSyncRafRef.current = 0;
        const currentEl = resolvedStreamRef.current;
        if (currentEl) {
          syncScrollEdges(currentEl);
        }
      });
    },
    [resolvedStreamRef, syncScrollEdges],
  );

  useEffect(() => {
    return () => {
      cancelPendingAutoScroll();
      if (programmaticClearRafRef.current) {
        cancelAnimationFrame(programmaticClearRafRef.current);
      }
      if (edgeSyncRafRef.current) {
        cancelAnimationFrame(edgeSyncRafRef.current);
      }
      if (prependClearRafRef.current) {
        cancelAnimationFrame(prependClearRafRef.current);
      }
      if (cascadeCheckRafRef.current) {
        cancelAnimationFrame(cascadeCheckRafRef.current);
      }
    };
  }, [cancelPendingAutoScroll]);

  const captureLivePrependAnchor = useCallback(() => {
    const el = resolvedStreamRef.current;
    const trackEl = streamTrackRef.current;
    if (!el) return;
    const firstSlotEl = trackEl
      ? trackEl.querySelector('[data-msg-index]')
      : el.querySelector('[data-msg-index]');
    const anchorMsgIndex = firstSlotEl?.getAttribute('data-msg-index') ?? null;
    prependAnchorRef.current = {
      anchorMsgIndex,
      anchorPrevOffsetTop: getMessageReadingOffset(firstSlotEl, trackEl),
      prevScrollHeight: el.scrollHeight,
    };
    skipAutoScrollRef.current = true;
  }, [resolvedStreamRef]);

  const maybeTriggerOlderAutoLoadRef = useRef(null);

  const handleLoadOlderWithAnchor = useCallback(
    async (upwardVelocityPxPerMs = 0) => {
      const el = resolvedStreamRef.current;
      if (!el || !onLoadOlderMessages) return;

      const baseLimit =
        getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20;
      const adaptiveLimit = resolveAdaptiveOlderBatchLimit({
        baseLimit,
        upwardVelocityPxPerMs,
      });

      captureLivePrependAnchor();
      const lengthBefore = messagesLengthRef.current;

      try {
        await onLoadOlderMessages({
          limit: adaptiveLimit,
          onBeforeCommit: captureLivePrependAnchor,
        });
      } finally {
        requestAnimationFrame(() => {
          if (messagesLengthRef.current === lengthBefore) {
            skipAutoScrollRef.current = false;
            prependAnchorRef.current = null;
          } else {
            maybeTriggerOlderAutoLoadRef.current?.();
          }
        });
      }
    },
    [onLoadOlderMessages, resolvedStreamRef, captureLivePrependAnchor],
  );

  const maybeTriggerOlderAutoLoad = useCallback(() => {
    const el = resolvedStreamRef.current;
    if (!el) return;
    const flags = livePaginationFlagsRef.current;
    if (
      !flags.hasMoreOlder ||
      flags.loadingChat ||
      flags.loadingOlderMessages ||
      autoLoadGateRef.current ||
      branchSlidingRef.current
    ) {
      return;
    }

    const underfilledStream = el.scrollHeight <= el.clientHeight + 64;
    if (
      !underfilledStream &&
      (isPinnedToBottomRef.current || smoothJumpActiveRef.current)
    ) {
      return;
    }

    const v = scrollVelocityStateRef.current.velocityPxPerMs;
    const runwayPx = computePrependRunwayPx({
      clientHeight: el.clientHeight,
      upwardVelocityPxPerMs: v,
    });

    if (underfilledStream || el.scrollTop <= runwayPx) {
      autoLoadGateRef.current = true;
      handleLoadOlderWithAnchor(v).finally(() => {
        autoLoadGateRef.current = false;
        if (cascadeCheckRafRef.current) {
          cancelAnimationFrame(cascadeCheckRafRef.current);
        }
        cascadeCheckRafRef.current = requestAnimationFrame(() => {
          cascadeCheckRafRef.current = 0;
          maybeTriggerOlderAutoLoadRef.current?.();
        });
      });
    }
  }, [resolvedStreamRef, handleLoadOlderWithAnchor]);

  maybeTriggerOlderAutoLoadRef.current = maybeTriggerOlderAutoLoad;

  useEffect(() => {
    if (!chatMetaStats.hasMoreOlder || loadingChat || switchingCharacter || timelinesOpen) {
      return undefined;
    }
    const raf = requestAnimationFrame(() => {
      const el = resolvedStreamRef.current;
      if (el && el.scrollHeight <= el.clientHeight + 64) {
        maybeTriggerOlderAutoLoadRef.current?.();
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [
    activeChatFile,
    chatMetaStats.hasMoreOlder,
    chatMetaStats.startIndex,
    loadingChat,
    switchingCharacter,
    timelinesOpen,
    resolvedStreamRef,
  ]);

  const handleScroll = useCallback(() => {
    const el = resolvedStreamRef.current;
    if (!el) return;
    const currentTop = el.scrollTop;
    const prevTop = lastScrollTopRef.current;
    const prevHeight = lastScrollHeightRef.current;
    lastScrollTopRef.current = currentTop;
    lastScrollHeightRef.current = el.scrollHeight;

    const nowMs =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    const velState = scrollVelocityStateRef.current;
    if (!programmaticScrollRef.current) {
      velState.velocityPxPerMs = computeUpwardScrollVelocity({
        prevScrollTop: velState.prevScrollTop,
        currentScrollTop: currentTop,
        prevTimestampMs: velState.prevTimestampMs,
        currentTimestampMs: nowMs,
        prevVelocityPxPerMs: velState.velocityPxPerMs,
      });
    }
    velState.prevScrollTop = currentTop;
    velState.prevTimestampMs = nowMs;

    const distanceFromBottom = Math.max(
      0,
      el.scrollHeight - currentTop - el.clientHeight,
    );

    if (!programmaticScrollRef.current && !branchSlidingRef.current) {
      if (distanceFromBottom <= AT_BOTTOM_THRESHOLD_PX && !preserveImageReadingRef.current &&
          (isPinnedToBottomRef.current || currentTop > prevTop + 1)) {
        isPinnedToBottomRef.current = true;
        smoothJumpActiveRef.current = false;
      } else if (
        currentTop < prevTop - 1 &&
        el.scrollHeight >= prevHeight - 1 &&
        !smoothJumpActiveRef.current
      ) {
        detachFromBottom();
      }
    }

    scheduleSyncScrollEdges(el);
    maybeTriggerOlderAutoLoad();
    if (!swipeTransitionBusyRef.current && !branchSlidingRef.current && chatMetaStats.hasMoreNewer && distanceFromBottom < el.clientHeight * 2) {
      onLoadNewerMessages?.({ onBeforeCommit: () => captureSwipeReadingAnchor(messages[0]?.index) });
    }
  }, [
    resolvedStreamRef,
    detachFromBottom,
    scheduleSyncScrollEdges,
    maybeTriggerOlderAutoLoad,
    chatMetaStats.hasMoreNewer,
    onLoadNewerMessages,
    captureSwipeReadingAnchor,
    messages,
  ]);

  useEffect(() => {
    const el = resolvedStreamRef.current;
    if (!loadingChat && !swipeTransitionBusyRef.current && !branchSlidingRef.current && chatMetaStats.hasMoreNewer && el && el.scrollHeight - el.scrollTop - el.clientHeight < el.clientHeight * 2) {
      onLoadNewerMessages?.({ onBeforeCommit: () => captureSwipeReadingAnchor(messages[0]?.index) });
    }
  }, [loadingChat, chatMetaStats.hasMoreNewer, chatMetaStats.endIndex, messages, resolvedStreamRef, onLoadNewerMessages, captureSwipeReadingAnchor]);

  // Restore exact live reading scroll position after older messages are prepended
  useLayoutEffect(() => {
    const anchor = prependAnchorRef.current;
    const el = resolvedStreamRef.current;
    const trackEl = streamTrackRef.current;
    if (anchor && el) {
      const escapedIdx =
        anchor.anchorMsgIndex !== null && anchor.anchorMsgIndex !== undefined
          ? String(anchor.anchorMsgIndex)
          : null;
      const anchorSlotEl =
        escapedIdx !== null
          ? (trackEl || el).querySelector(`[data-msg-index="${escapedIdx}"]`)
          : null;
      const anchorNextOffsetTop = getMessageReadingOffset(anchorSlotEl, trackEl);

      const nextScrollTop = computeAnchoredPrependScrollTop({
        liveScrollTop: el.scrollTop,
        anchorPrevOffsetTop: anchor.anchorPrevOffsetTop,
        anchorNextOffsetTop,
        prevScrollHeight: anchor.prevScrollHeight,
        nextScrollHeight: el.scrollHeight,
      });

      if (Math.abs(nextScrollTop - el.scrollTop) > 0.5) {
        programmaticScrollRef.current = true;
        el.scrollTop = nextScrollTop;
        lastScrollTopRef.current = el.scrollTop;
        lastScrollHeightRef.current = el.scrollHeight;
        scrollVelocityStateRef.current.prevScrollTop = el.scrollTop;
        if (prependClearRafRef.current) {
          cancelAnimationFrame(prependClearRafRef.current);
        }
        prependClearRafRef.current = requestAnimationFrame(() => {
          prependClearRafRef.current = 0;
          programmaticScrollRef.current = false;
        });
      }
      prependAnchorRef.current = null;
    }
    messagesLengthRef.current = messages.length;
  }, [messages.length, resolvedStreamRef]);

  const lastChatFileRef = useRef(activeChatFile);
  const lastRenderedCountRef = useRef(messages.length);
  const lastTailMsgIdRef = useRef(
    messages.length > 0 ? messages[messages.length - 1]?.id ?? null : null,
  );
  const wasOverlayOpenRef = useRef(Boolean(timelinesOpen));
  const lastAppliedTimelineJumpSeqRef = useRef(0);

  // Auto-scroll to the very bottom when a chat is opened, returned to from
  // the timelines view, or when the user sends a new message.
  // During assistant reply creation and streaming deltas, scroll ONLY while
  // `isPinnedToBottomRef.current` is true.
  useLayoutEffect(() => {
    if (switchingCharacter) {
      return undefined;
    }
    if (timelinesOpen) {
      wasOverlayOpenRef.current = true;
      return undefined;
    }
    const el = resolvedStreamRef.current;
    if (!el) return undefined;

    const returnedFromOverlay = wasOverlayOpenRef.current;
    wasOverlayOpenRef.current = false;

    const isFreshChat = lastChatFileRef.current !== activeChatFile;
    if (isFreshChat) {
      lastChatFileRef.current = activeChatFile;
      scrollVelocityStateRef.current.velocityPxPerMs = 0;
    }

    const prevCount = lastRenderedCountRef.current;
    const prevTailId = lastTailMsgIdRef.current;
    const nextTail = messages.length > 0 ? messages[messages.length - 1] : null;
    const nextTailId = nextTail?.id ?? null;
    lastRenderedCountRef.current = messages.length;
    lastTailMsgIdRef.current = nextTailId;

    if (
      timelineJumpRequest?.seq &&
      timelineJumpRequest.seq !== lastAppliedTimelineJumpSeqRef.current
    ) {
      const targetSlot = el.querySelector(`[data-msg-index="${timelineJumpRequest.index}"]`);
      if (targetSlot) {
        lastAppliedTimelineJumpSeqRef.current = timelineJumpRequest.seq;
        cancelPendingAutoScroll();
        skipAutoScrollRef.current = false;
        smoothJumpActiveRef.current = false;
        const streamRect = el.getBoundingClientRect();
        const slotRect = targetSlot.getBoundingClientRect();
        const rawTop = el.scrollTop + (slotRect.top - streamRect.top) - 18;
        const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
        const clampedTop = Math.max(0, Math.min(maxScrollTop, rawTop));
        programmaticScrollRef.current = true;
        el.scrollTop = clampedTop;
        lastScrollTopRef.current = el.scrollTop;
        lastScrollHeightRef.current = el.scrollHeight;
        isPinnedToBottomRef.current =
          !chatMetaStats.hasMoreNewer && maxScrollTop - el.scrollTop <= AT_BOTTOM_THRESHOLD_PX;
        requestAnimationFrame(() => {
          programmaticScrollRef.current = false;
        });
        syncScrollEdges(el);
        return undefined;
      }
    }

    if (swipeReadingAnchorRef.current) {
      const anchor = swipeReadingAnchorRef.current;
      swipeReadingAnchorRef.current = null;
      const slot = el.querySelector(`[data-msg-index="${anchor.index}"]`);
      const message = slot?.querySelector('.bb-chat-msg-card') || slot;
      const delta = message && anchor.top !== undefined ? message.getBoundingClientRect().top - anchor.top : 0;
      programmaticScrollRef.current = true;
      el.scrollTop = slot ? el.scrollTop + delta : anchor.scrollTop;
      lastScrollTopRef.current = el.scrollTop;
      isPinnedToBottomRef.current = false;
      skipAutoScrollRef.current = false;
      requestAnimationFrame(() => { programmaticScrollRef.current = false; });
      syncScrollEdges(el);
      return undefined;
    }

    const userMessageAppended =
      messages.length > prevCount &&
      nextTailId !== prevTailId &&
      messages.slice(prevCount).some((m) => Boolean(m?.isUser));

    // Older messages were prepended: keep the reader's position untouched.
    //
    // The anchor effect above runs first (it is declared first) and clears
    // `prependAnchorRef`, so this effect can no longer see it. `skipAutoScrollRef`
    // is a separate, self-clearing latch owned by this effect, which survives
    // that ordering and reliably suppresses the jump to the bottom.
    if (branchSlideAnchorRef.current) {
      const { index: anchorIdx, prevBottom } = branchSlideAnchorRef.current;
      branchSlideAnchorRef.current = null;
      skipAutoScrollRef.current = false;

      const trackEl = streamTrackRef.current;
      if (trackEl) {
        trackEl.style.transition = 'none';
        trackEl.style.transform = 'none';
      }

      // Park scroll at the exact bottom so the new last message rests right above the composer
      isPinnedToBottomRef.current = true;
      programmaticScrollRef.current = true;
      el.scrollTop = el.scrollHeight;

      const nextSlotEl =
        el.querySelector(`[data-msg-index="${anchorIdx}"]`) ||
        el.querySelector('.bb-chat-viewport__slot--last');

      if (nextSlotEl && el.scrollHeight > el.clientHeight) {
        // Ensure the new last card's bottom edge sits flush at the composer edge (20px stream padding)
        const targetComposerEdge = el.getBoundingClientRect().bottom - 20;
        const measuredBottom = nextSlotEl.getBoundingClientRect().bottom;
        if (Math.abs(measuredBottom - targetComposerEdge) > 1) {
          el.scrollTop += measuredBottom - targetComposerEdge;
        }
      }

      lastScrollTopRef.current = el.scrollTop;
      requestAnimationFrame(() => {
        programmaticScrollRef.current = false;
      });

      applyStreamEdgeClasses(el, el.scrollTop > 1, false);
      setShowJumpBottom((prev) => (prev ? false : prev));

      if (trackEl && nextSlotEl) {
        const nextBottom = nextSlotEl.getBoundingClientRect().bottom;
        const deltaY = prevBottom - nextBottom;

        if (Math.abs(deltaY) > 2) {
          branchSlidingRef.current = true;
          trackEl.style.transform = `translate3d(0, ${deltaY}px, 0)`;
          void trackEl.offsetHeight;

          const rafSlide = requestAnimationFrame(() => {
            trackEl.style.transition =
              'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)';
            trackEl.style.transform = 'translate3d(0, 0, 0)';
          });

          if (branchSettleTimerRef.current) {
            clearTimeout(branchSettleTimerRef.current);
          }
          branchSettleTimerRef.current = setTimeout(() => {
            if (streamTrackRef.current) {
              streamTrackRef.current.style.transition = '';
              streamTrackRef.current.style.transform = '';
            }
            branchSlidingRef.current = false;
            if (resolvedStreamRef.current === el && isPinnedToBottomRef.current) {
              applyProgrammaticScrollToBottom(el);
            }
          }, 320);

          return () => cancelAnimationFrame(rafSlide);
        }
      }
      branchSlidingRef.current = false;
      return undefined;
    }

    if (skipAutoScrollRef.current) {
      skipAutoScrollRef.current = false;
      return undefined;
    }

    if (swipeTransitionBusyRef.current && isPinnedToBottomRef.current) {
      applyProgrammaticScrollToBottom(el);
      return undefined;
    }
    if (branchSlidingRef.current || swipeTransitionBusyRef.current) return undefined;

    const generationJustStarted = !wasGeneratingRef.current && Boolean(isGenerating);
    wasGeneratingRef.current = Boolean(isGenerating);

    const autoScrollEnabled =
      getCustomizationRuntimeSnapshot()?.chatAndAi?.autoScrollOnStream !== false;

    const forceSnapToBottom =
      isFreshChat || returnedFromOverlay || userMessageAppended;

    if (forceSnapToBottom) {
      preserveImageReadingRef.current = false;
      isPinnedToBottomRef.current = true;
      smoothJumpActiveRef.current = false;
    } else if (generationJustStarted && autoScrollEnabled && !preserveImageReadingRef.current) {
      const distBeforeStart = Math.max(
        0,
        el.scrollHeight - el.scrollTop - el.clientHeight,
      );
      if (distBeforeStart <= JUMP_BOTTOM_THRESHOLD_PX) {
        isPinnedToBottomRef.current = true;
        smoothJumpActiveRef.current = false;
      }
    }

    if (!forceSnapToBottom && (!isPinnedToBottomRef.current || !autoScrollEnabled)) {
      syncScrollEdges(el);
      return undefined;
    }

    cancelPendingAutoScroll();
    applyProgrammaticScrollToBottom(el);

    autoScrollRafRef.current.outer = requestAnimationFrame(() => {
      autoScrollRafRef.current.outer = 0;
      if (!forceSnapToBottom && !isPinnedToBottomRef.current) {
        syncScrollEdges(el);
        return;
      }
      applyProgrammaticScrollToBottom(el);
      autoScrollRafRef.current.inner = requestAnimationFrame(() => {
        autoScrollRafRef.current.inner = 0;
        if (!forceSnapToBottom && !isPinnedToBottomRef.current) {
          syncScrollEdges(el);
          return;
        }
        applyProgrammaticScrollToBottom(el);
      });
    });

    return () => cancelPendingAutoScroll();
  }, [
    messages,
    switchingCharacter,
    isGenerating,
    activeChatFile,
    timelinesOpen,
    timelineJumpRequest,
    chatMetaStats.hasMoreNewer,
    resolvedStreamRef,
    cancelPendingAutoScroll,
    applyProgrammaticScrollToBottom,
    applyStreamEdgeClasses,
    syncScrollEdges,
  ]);

  // Follow live 60fps streaming growth directly without re-rendering ChatViewport/AppShell.
  useEffect(() => {
    if (!isGenerating) return undefined;
    let liveScrollRaf = 0;
    const unsubscribe = subscribeLiveStreamOverlay(() => {
      if (liveScrollRaf) return;
      liveScrollRaf = requestAnimationFrame(() => {
        liveScrollRaf = 0;
        const el = resolvedStreamRef.current;
        if (!el || branchSlidingRef.current || swipeTransitionBusyRef.current) return;
        const autoScrollEnabled =
          getCustomizationRuntimeSnapshot()?.chatAndAi?.autoScrollOnStream !== false;
        if (!autoScrollEnabled || !isPinnedToBottomRef.current) return;
        applyProgrammaticScrollToBottom(el);
      });
    });
    return () => {
      unsubscribe();
      if (liveScrollRaf) cancelAnimationFrame(liveScrollRaf);
    };
  }, [isGenerating, resolvedStreamRef, applyProgrammaticScrollToBottom]);

  const lastMessageItem = messages.length > 0 ? messages[messages.length - 1] : null;
  const lastSwipeTrackKey = lastMessageItem
    ? `${activeChatFile || 'demo'}:${lastMessageItem.index ?? ''}:${
        lastMessageItem.swipes && !activeChatFile
          ? demoSwipeIdx
          : lastMessageItem.swipeId ?? 0
      }:${lastMessageItem.swipeCount ?? 1}`
    : '';

  // Detect any upward user scroll gesture immediately (wheel, trackpad, touch,
  // or navigation keys) so streaming detaches before the next animation frame.
  useEffect(() => {
    const streamEl = resolvedStreamRef.current;
    if (!streamEl) return undefined;

    const handleUserWheel = (e) => {
      if (shouldDetachStreamOnWheel(e, wheelDetachStateRef.current)) {
        detachFromBottom();
      }
    };
    let lastTouchY = null;
    const handleTouchStart = (e) => {
      lastTouchY = e.touches?.[0]?.clientY ?? null;
    };
    const handleTouchMove = (e) => {
      const y = e.touches?.[0]?.clientY ?? null;
      if (y !== null && lastTouchY !== null && y - lastTouchY > 2) {
        detachFromBottom();
      }
      lastTouchY = y;
    };
    const handleKeyScroll = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'SELECT' ||
          activeEl.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'PageUp' || e.key === 'Home' || e.key === 'ArrowUp') {
        detachFromBottom();
      }
    };

    const stageEl = streamEl.parentElement;
    const handleScrollbarPointerDown = (event) => {
      if (event.target?.closest?.('.bb-scroll-indicator')) detachFromBottom();
    };
    stageEl?.addEventListener('pointerdown', handleScrollbarPointerDown, true);
    streamEl.addEventListener('wheel', handleUserWheel, { passive: true });
    streamEl.addEventListener('touchstart', handleTouchStart, { passive: true });
    streamEl.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('keydown', handleKeyScroll);

    return () => {
      stageEl?.removeEventListener('pointerdown', handleScrollbarPointerDown, true);
      streamEl.removeEventListener('wheel', handleUserWheel);
      streamEl.removeEventListener('touchstart', handleTouchStart);
      streamEl.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('keydown', handleKeyScroll);
    };
  }, [resolvedStreamRef, detachFromBottom, timelinesOpen]);

  // Follow smooth card height expansion frame-by-frame during generation
  // (including Reasoning box appearance/expansion & CSS transitions) and during
  // swipe height transitions while pinned to the bottom; when unpinned, keep
  // scroll edge fades and the Jump-to-Latest button synced in real time.
  useEffect(() => {
    const streamEl = resolvedStreamRef.current;
    const trackEl = streamTrackRef.current;
    if (!streamEl || !trackEl) return undefined;

    let activeFollow = Boolean(isGenerating);
    let settleTimer = null;
    let followRaf = 0;

    if (!isGenerating && isPinnedToBottomRef.current) {
      activeFollow = true;
      settleTimer = setTimeout(() => {
        activeFollow = false;
      }, 350);
    }

    // Read the current animated layout before paint, rather than following
    // a ResizeObserver notification one layout cycle behind the card growth.
    const followAnimatedBottom = () => {
      followRaf = 0;
      if (!activeFollow) return;
      const autoScrollEnabled =
        getCustomizationRuntimeSnapshot()?.chatAndAi?.autoScrollOnStream !== false;
      if (resolvedStreamRef.current === streamEl && isPinnedToBottomRef.current &&
          autoScrollEnabled && !prependAnchorRef.current && !branchSlidingRef.current) {
        const dist = streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight;
        if (dist > 0.5) applyProgrammaticScrollToBottom(streamEl);
      }
      followRaf = requestAnimationFrame(followAnimatedBottom);
    };
    if (activeFollow) followRaf = requestAnimationFrame(followAnimatedBottom);

    const ro = new ResizeObserver(() => {
      if (prependAnchorRef.current || branchSlidingRef.current ||
          (swipeTransitionBusyRef.current && !isPinnedToBottomRef.current)) {
        return;
      }
      const autoScrollEnabled =
        getCustomizationRuntimeSnapshot()?.chatAndAi?.autoScrollOnStream !== false;

      if (activeFollow && isPinnedToBottomRef.current &&
          (autoScrollEnabled || swipeTransitionBusyRef.current)) {
        const dist =
          streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight;
        if (dist > 0.5) {
          applyProgrammaticScrollToBottom(streamEl);
          return;
        }
      }

      syncScrollEdges(streamEl);
    });
    ro.observe(trackEl);
    ro.observe(streamEl);

    return () => {
      if (settleTimer) clearTimeout(settleTimer);
      if (followRaf) cancelAnimationFrame(followRaf);
      ro.disconnect();
    };
  }, [
    isGenerating,
    lastSwipeTrackKey,
    resolvedStreamRef,
    applyProgrammaticScrollToBottom,
    syncScrollEdges,
  ]);

  const scrollToLatest = useCallback(() => {
    preserveImageReadingRef.current = false;
    isPinnedToBottomRef.current = true;
    smoothJumpActiveRef.current = true;
    if (wheelDetachStateRef.current) {
      wheelDetachStateRef.current.upwardAccumPx = 0;
      wheelDetachStateRef.current.manualPinTimeMs =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
    }
    setShowJumpBottom(false);
    const el = resolvedStreamRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    applyStreamEdgeClasses(el, true, false);
  }, [resolvedStreamRef, applyStreamEdgeClasses]);

  const handleCloseComposerEmoji = useCallback(() => {
    setComposerEmojiOpen(false);
  }, []);

  const handleToggleComposerEmoji = useCallback(() => {
    setComposerEmojiOpen((prev) => {
      if (!prev) {
        resolvedComposerRef.current?.captureSelection?.();
        if (isMobile) {
          resolvedComposerRef.current?.blurInput?.();
          setConsoleOpen(false);
        }
        return true;
      }
      if (isMobile) {
        window.requestAnimationFrame(() => {
          resolvedComposerRef.current?.focusKeyboard?.();
        });
      }
      return false;
    });
  }, [isMobile, resolvedComposerRef, setConsoleOpen]);

  const handleInsertComposerEmoji = useCallback(
    (emoji) => {
      resolvedComposerRef.current?.insertEmoji?.(emoji);
    },
    [resolvedComposerRef],
  );

  const handleFocusComposerKeyboard = useCallback(() => {
    resolvedComposerRef.current?.focusKeyboard?.();
  }, [resolvedComposerRef]);

  const handleToggleConsole = useCallback(() => {
    const streamEl = resolvedStreamRef.current;
    const wasNearBottom = streamEl
      ? streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight < 72
      : false;

    setConsoleOpen((prev) => {
      const next = !prev;
      if (next && isMobile) {
        setComposerEmojiOpen(false);
      }
      if (next && wasNearBottom && streamEl) {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            streamEl.scrollTop = streamEl.scrollHeight;
          });
        });
      }
      return next;
    });
  }, [isMobile, resolvedStreamRef, setConsoleOpen]);

  useEffect(() => {
    if (!hasActiveCharacter || !activeChatFile || switchingCharacter) return;
    const key = `${characterName || 'Character'}::${activeChatFile}`;
    if (!prevLoggedChatKeyRef.current) {
      prevLoggedChatKeyRef.current = key;
      return;
    }
    if (prevLoggedChatKeyRef.current === key) return;
    prevLoggedChatKeyRef.current = key;
    postClientConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Workspace',
      title: `Opened chat "${activeChatFile}"`,
      summary: `Character: ${characterName || 'Character'}`,
    }).catch(() => {});
  }, [hasActiveCharacter, activeChatFile, characterName, switchingCharacter]);

  useEffect(() => {
    if (!isGenerating || !onStopGeneration) return undefined;
    const onWinKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onStopGeneration();
      }
    };
    window.addEventListener('keydown', onWinKeyDown);
    return () => window.removeEventListener('keydown', onWinKeyDown);
  }, [isGenerating, onStopGeneration]);

  // Keyboard swipe navigation (`ArrowLeft` / `ArrowRight`) on the last message when focus is outside inputs
  useEffect(() => {
    if (isGenerating || timelinesOpen || messages.length === 0) {
      return undefined;
    }
    const onArrowKey = (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'SELECT' ||
          activeEl.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('.bb-modal-backdrop')) return;
      if (window.getSelection?.()?.toString()) return;

      const lastMsg = messages[messages.length - 1];
      if (!lastMsg || lastMsg.isUser) return;

      const total =
        lastMsg.swipes && !activeChatFile
          ? lastMsg.swipes.length
          : Math.max(1, Number(lastMsg.swipeCount ?? 1));
      const cur =
        lastMsg.swipes && !activeChatFile
          ? demoSwipeIdx % lastMsg.swipes.length
          : Math.max(0, Math.min(Number(lastMsg.swipeId ?? 0), total - 1));

      if (e.key === 'ArrowLeft') {
        if (cur > 0 && onSwipeMessage) {
          e.preventDefault();
          onSwipeMessage({ ...lastMsg, swipeId: cur, swipeCount: total }, cur - 1);
        }
      } else if (e.key === 'ArrowRight') {
        if (cur < total - 1 && onSwipeMessage) {
          e.preventDefault();
          onSwipeMessage({ ...lastMsg, swipeId: cur, swipeCount: total }, cur + 1);
        } else if (lastMsg.index > 0 && onGenerateSwipe) {
          e.preventDefault();
          onGenerateSwipe({ ...lastMsg, swipeId: cur, swipeCount: total });
        }
      }
    };

    window.addEventListener('keydown', onArrowKey);
    return () => window.removeEventListener('keydown', onArrowKey);
  }, [
    isGenerating,
    timelinesOpen,
    messages,
    activeChatFile,
    demoSwipeIdx,
    onSwipeMessage,
    onGenerateSwipe,
  ]);

  const selectableMsgIndices = useMemo(() => {
    if (!activeChatFile || !Array.isArray(messages)) return [];
    const out = [];
    for (let i = 0; i < messages.length; i += 1) {
      const m = messages[i];
      if (!m || m.isStreaming) continue;
      const mIdx = m.index !== undefined ? m.index : i;
      if (Number.isInteger(mIdx) && mIdx >= 0) {
        out.push(mIdx);
      }
    }
    return out;
  }, [activeChatFile, messages]);

  const selectedMsgSet = useMemo(
    () => new Set(selectedMsgIndices),
    [selectedMsgIndices],
  );

  const handleExitMsgMultiSelect = useCallback(() => {
    setMsgMultiSelectActive(false);
    setSelectedMsgIndices([]);
    setMsgDeleteConfirm(null);
  }, []);

  useEffect(() => {
    handleExitMsgMultiSelect();
  }, [activeChatFile, characterName, handleExitMsgMultiSelect]);

  useEffect(() => {
    if ((timelinesOpen || isGenerating) && msgMultiSelectActive) {
      handleExitMsgMultiSelect();
    }
  }, [timelinesOpen, isGenerating, msgMultiSelectActive, handleExitMsgMultiSelect]);

  useEffect(() => {
    if (!msgMultiSelectActive) return;
    const valid = new Set(selectableMsgIndices);
    setSelectedMsgIndices((prev) => {
      const filtered = prev.filter((idx) => valid.has(idx));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [msgMultiSelectActive, selectableMsgIndices]);

  useEffect(() => {
    if (!msgMultiSelectActive || msgDeleteConfirm) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleExitMsgMultiSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [msgMultiSelectActive, msgDeleteConfirm, handleExitMsgMultiSelect]);

  const isGeneratingRef = useRef(isGenerating);
  isGeneratingRef.current = isGenerating;

  const multiSelectStateRef = useRef({
    msgMultiSelectActive: false,
    selectableMsgIndices: [],
  });
  multiSelectStateRef.current = {
    msgMultiSelectActive,
    selectableMsgIndices,
  };

  const handleEnterMsgMultiSelect = useCallback((mIdx) => {
    if (isGeneratingRef.current || !Number.isInteger(mIdx)) return;
    const { selectableMsgIndices: selectable } = multiSelectStateRef.current;
    const initial = computeAvalancheSelectionFrom(selectable, mIdx);
    setMsgMultiSelectActive(true);
    setSelectedMsgIndices(initial.length > 0 ? initial : [mIdx]);
  }, []);

  const handleDeleteSingleMessage = useCallback(
    (mIdx) => {
      if (getCustomizationRuntimeSnapshot()?.chatAndAi?.confirmMessageDelete !== false) {
        setMsgDeleteConfirm([mIdx]);
        return;
      }
      if (onDeleteMessage) {
        onDeleteMessage(mIdx, false, { onBeforeCommit: animateDeletion });
      }
    },
    [onDeleteMessage, animateDeletion],
  );

  const handleToggleMsgMultiSelect = useCallback((mIdx) => {
    if (!Number.isInteger(mIdx)) return;
    const {
      msgMultiSelectActive: isActive,
      selectableMsgIndices: selectable,
    } = multiSelectStateRef.current;
    if (!isActive) {
      setMsgMultiSelectActive(true);
    }
    setSelectedMsgIndices((prev) =>
      toggleAvalancheSelection(selectable, prev, mIdx),
    );
  }, []);

  const allLoadedMsgsSelected = useMemo(() => {
    if (selectableMsgIndices.length === 0) return false;
    return selectableMsgIndices.every((idx) => selectedMsgSet.has(idx));
  }, [selectableMsgIndices, selectedMsgSet]);

  const handleToggleSelectAllMsgs = useCallback(() => {
    if (allLoadedMsgsSelected) {
      setSelectedMsgIndices([]);
    } else {
      setSelectedMsgIndices([...selectableMsgIndices]);
    }
  }, [allLoadedMsgsSelected, selectableMsgIndices]);

  const handleConfirmDeleteMsgs = useCallback(async () => {
    if (
      !Array.isArray(msgDeleteConfirm) ||
      msgDeleteConfirm.length === 0 ||
      deletingMsgs
    ) {
      return;
    }
    const indicesToDelete = [...msgDeleteConfirm];
    setDeletingMsgs(true);
    setMsgDeleteConfirm(null);
    try {
      let ok = false;
      if (onDeleteMessagesBatch) {
        ok = await onDeleteMessagesBatch(indicesToDelete, { onBeforeCommit: animateDeletion });
      } else if (onDeleteMessage) {
        const desc = indicesToDelete.sort((a, b) => b - a);
        for (const mIdx of desc) {
          const deleted = await onDeleteMessage(mIdx, false, { onBeforeCommit: animateDeletion });
          if (deleted === false) return;
        }
        ok = true;
      }
      if (ok !== false) {
        handleExitMsgMultiSelect();
      }
    } finally {
      setDeletingMsgs(false);
    }
  }, [
    msgDeleteConfirm,
    deletingMsgs,
    onDeleteMessagesBatch,
    onDeleteMessage,
    handleExitMsgMultiSelect,
    animateDeletion,
  ]);

  const [timelinesMounted, setTimelinesMounted] = useState(Boolean(timelinesOpen));
  const [timelinesAnimState, setTimelinesAnimState] = useState(() =>
    timelinesOpen ? 'open' : 'closed',
  );

  useEffect(() => {
    if (timelinesOpen) {
      setTimelinesMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setTimelinesAnimState('open');
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
      };
    }

    setTimelinesAnimState((prev) => (prev === 'closed' ? 'closed' : 'closing'));
    const timer = setTimeout(() => {
      setTimelinesMounted(false);
      setTimelinesAnimState('closed');
    }, 200);
    return () => clearTimeout(timer);
  }, [timelinesOpen]);

  const allTimelineChats = timelineChats.length > 0 ? timelineChats : chatFiles;

  const resolvedTimelineForest = useMemo(
    () => timelineForest || buildTimelineForest(allTimelineChats),
    [timelineForest, allTimelineChats],
  );

  const parentChatInfo = useMemo(() => {
    if (
      !activeChatFile ||
      !resolvedTimelineForest ||
      resolvedTimelineForest.byFile.size === 0
    ) {
      return null;
    }
    let currentNode = resolvedTimelineForest.byFile.get(activeChatFile) || null;
    if (!currentNode) {
      const targetLower = activeChatFile.toLowerCase();
      for (const n of resolvedTimelineForest.byFile.values()) {
        if (String(n.fileName || '').toLowerCase() === targetLower) {
          currentNode = n;
          break;
        }
      }
    }
    if (!currentNode || !currentNode.parentFile) return null;
    const parentNode = resolvedTimelineForest.byFile.get(currentNode.parentFile);
    if (!parentNode) return null;
    const label = parentNode.branchLabel || parentNode.baseTitle || parentNode.fileName;
    return {
      fileName: parentNode.fileName,
      label,
    };
  }, [activeChatFile, resolvedTimelineForest]);

  const handleReturnToParentChat = useCallback(() => {
    if (!parentChatInfo?.fileName || !onSelectChatFile) return;
    onSelectChatFile(parentChatInfo.fileName);
  }, [parentChatInfo, onSelectChatFile]);

  useEffect(() => {
    if (timelinesOpen) {
      setComposerEmojiOpen(false);
    }
  }, [timelinesOpen]);

  const {
    heroPortraitRef,
    enterStageOpen,
    enterStagePhase,
    enterStageReplayKey,
    enterStageFlight,
    hideTargetPortrait,
    handleFlightTransitionEnd,
  } = useCharacterEnterTransition({
    characterEnterToken,
    completedCharacterEnterToken,
    onCompleteCharacterEnter,
    hasActiveCharacter,
    isDemoCard,
    bootSplashActive,
    switchingCharacter,
    loadingChat,
    timelinesOpen,
    messagesCount: messages.length,
    streamRef: resolvedStreamRef,
    animationsEnabled: enterAnimationsEnabled,
    portraitMode: enterPortraitModePref,
  });

  const {
    displayPersonaName,
    displayPersonaAvatarUrl,
    personaChipTransition,
  } = usePersonaSwitchTransition({
    activePersonaAvatar,
    personaName,
    personaAvatarUrl,
    personaTransitionEvent,
    personaBootSettledRef,
    handledPersonaTransitionSeqRef,
    loadingCards,
    bootSplashActive,
    enterStageOpen,
    enterStagePhase,
    switchingCharacter,
    loadingChat,
    timelinesOpen,
  });

  const lastLoadedMessage = messages.length > 0 ? messages[messages.length - 1] : null;
  const isLastMsgPersona = Boolean(lastLoadedMessage?.isUser);
  const lastMsgPersonaName =
    (isLastMsgPersona && lastLoadedMessage?.sender) || personaName || 'User';
  const lastMsgPersonaAvatarUrl = isLastMsgPersona
    ? lastLoadedMessage?.userAvatarMissing
      ? null
      : lastLoadedMessage?.userAvatarUrl || personaAvatarUrl
    : personaAvatarUrl;
  const lastMsgPersonaInitials =
    String(lastMsgPersonaName || 'ME').trim().slice(0, 2).toUpperCase() || 'ME';
  const isEnterStageConcealingStream =
    enterStageOpen &&
    (enterStagePhase === 'entering' || enterStagePhase === 'arming');

  const renderMessageSurface = useCallback((content, { isLast }) => {
    const isLatest = isLast && !chatMetaStats.hasMoreNewer;
    return <PearlescentShader
      variant={isLatest ? 'last-message' : 'message'}
      shaderStyle={shaderStyle}
      intensity={isLatest ? shaderIntensity : 0}
      speed={0.283}
      paused={Boolean(timelinesOpen)}
      lowGpu={lowGpu}
    >
      {content}
    </PearlescentShader>;
  }, [shaderStyle, shaderIntensity, timelinesOpen, lowGpu, chatMetaStats.hasMoreNewer]);

  return (
    <section
      id="sheld"
      data-chat-drop-remove="true"
      className={`bb-chat-viewport ${timelinesOpen ? 'is-timelines-active' : ''} ${
        enterStageOpen ? 'is-enter-stage-open' : ''
      } ${
        isMobile && composerEmojiOpen ? 'is-emoji-tray-open' : ''
      } ${consoleOpen && !timelinesOpen ? 'is-console-open' : ''}`.trim()}
    >
      {timelinesMounted && (
        <div
          className={`bb-chat-viewport__timelines-layer ${
            timelinesAnimState === 'open'
              ? 'is-open'
              : timelinesAnimState === 'closing'
                ? 'is-closing'
                : 'is-entering'
          }`.trim()}
          style={{
            paddingLeft: leftTomeInset > 0 ? `${leftTomeInset}px` : undefined,
            paddingRight: rightTomeInset > 0 ? `${rightTomeInset}px` : undefined,
          }}
          aria-hidden={!timelinesOpen}
        >
          <Suspense
            fallback={
              <ProgressIndicator
                variant="linear"
                size="sm"
                overlay="top"
                ariaLabel="Loading timeline graph"
              />
            }
          >
            <LazyTimelineTree
              key={`${timelineAvatar}:${activeChatFile}`}
              messageTimeline={messageTimelineState.graph}
              activeChatFile={messageTimelineState.graph.activeNodeIds.at(-1) || ''}
              loading={messageTimelineState.loading}
              error={messageTimelineState.error}
              characterName={characterName}
              characterAvatarUrl={characterAvatarUrl}
              characterInitials={characterInitials}
              defaultPersonaName={personaName}
              defaultPersonaAvatarUrl={personaAvatarUrl}
              shaderStyle={shaderStyle}
              shaderIntensity={shaderIntensity}
              lowGpu={lowGpu}
              onSelectChatFile={handleSelectTimelineNode}
              onManageCheckpoint={onManageCheckpoint}
            />
          </Suspense>
        </div>
      )}

      <PluginDocumentSurfaces surfaces={['chat.header.hud', 'chat.modal']} />
      <PluginDocumentSurfaces surfaces={['chat.overlay']} />
      <div className="bb-chat-document-layout">
      <div
        className={`bb-chat-viewport__stage ${
          enterStageOpen ? 'is-enter-stage-open' : ''
        } ${isEnterStageConcealingStream ? 'is-enter-stage-concealed' : ''}`.trim()}
        style={{
          '--bb-chat-inset-left': leftTomeInset > 0 ? `${leftTomeInset}px` : '0px',
          '--bb-chat-inset-right': rightTomeInset > 0 ? `${rightTomeInset}px` : '0px',
        }}
        aria-hidden={timelinesOpen || undefined}
      >
        {loadingChat && !switchingCharacter && messages.length > 0 && (
          <ProgressIndicator
            variant="linear"
            size="sm"
            overlay="top"
            ariaLabel="Switching timeline"
            className="bb-chat-viewport__top-progress"
          />
        )}
        <div
          ref={resolvedStreamRef}
          className={`bb-chat-viewport__stream bb-scrollbar--hidden ${
            msgMultiSelectActive ? 'has-multiselect-bar' : ''
          }`.trim()}
          onScroll={handleScroll}
        >
        <div
          key={`${timelineAvatar || 'demo'}:${activeChatFile || 'intro'}`}
          ref={streamTrackRef}
          className="bb-chat-viewport__track"
        >
        {chatMetaStats.hasMoreOlder && !switchingCharacter && (
          <div className="bb-chat-viewport__tail-banner">
            <span className="bb-caption-text">
              Tail-First Window: showing messages{' '}
              <strong>#{(chatMetaStats.startIndex || 0) + 1}</strong>–
              <strong>#{chatMetaStats.endIndex || messages.length}</strong> of{' '}
              <strong>{chatMetaStats.totalMessages}</strong> ({chatMetaStats.olderCount}{' '}
              older on disk)
            </span>
            {loadingOlderMessages && (
              <span className="bb-chat-viewport__tail-loading">
                <ProgressIndicator variant="circular" size="xs" ariaLabel="Loading older messages" />
                Loading...
              </span>
            )}
          </div>
        )}

        {(switchingCharacter || (loadingChat && messages.length === 0)) ? (
          enterStageOpen ? null : (
            <div className="bb-chat-viewport__loading-stage" role="status" aria-live="polite">
              <ProgressIndicator
                variant="linear"
                size="sm"
                label={`Opening ${characterName}...`}
              />
              <SkeletonMessage isUser={false} dimmed lines={4} />
              <SkeletonMessage isUser={true} lines={2} />
            </div>
          )
        ) : messages.length === 0 && !loadingChat && !hasActiveCharacter ? (
          <div className="bb-chat-viewport__empty-stage">
            <BrandLogo size={42} badge />
            <div className="bb-chat-viewport__empty-title">No Character Open</div>
            <p className="bb-chat-viewport__empty-sub">
              Create a new character card or import a SillyTavern PNG / JSON card to start roleplaying.
            </p>
            {(onOpenCreateCharacter || onOpenImportCharacter) && (
              <div className="bb-chat-viewport__empty-actions">
                {onOpenCreateCharacter && (
                  <Button
                    variant="b1"
                    size="sm"
                    emphasis="filled"
                    icon="plus"
                    onClick={onOpenCreateCharacter}
                  >
                    Create Character
                  </Button>
                )}
                {onOpenImportCharacter && (
                  <Button
                    variant="b1"
                    size="sm"
                    emphasis="outlined"
                    icon="fileImport"
                    onClick={onOpenImportCharacter}
                  >
                    Import Card
                  </Button>
                )}
              </div>
            )}
          </div>
        ) : messages.length === 0 && !loadingChat && hasActiveCharacter ? (
          <div className="bb-chat-viewport__empty-stage">
            <Icon name={isGroupChat ? 'scroll' : 'sparkles'} size={36} />
            <div className="bb-chat-viewport__empty-title">No Intro Set</div>
            <p className="bb-chat-viewport__empty-sub">
              {isGroupChat
                ? 'No opening intro is set for this group chat. Attach a Scenario card with an intro or write the first message yourself.'
                : 'No opening intro is set for this character. Set an intro or write the first message yourself.'}
            </p>
            {onOpenIntros && (
              <div className="bb-chat-viewport__empty-actions">
                <Button
                  variant="b1"
                  size="sm"
                  emphasis="filled"
                  icon={isGroupChat ? 'scroll' : 'sparkles'}
                  onClick={onOpenIntros}
                >
                  {isGroupChat ? 'Open Group Scenario' : 'Open Intros'}
                </Button>
              </div>
            )}
          </div>
        ) : (
        messages.map((mes, idx) => {
          const isLast = idx === messages.length - 1;
          const isDemoSwipes = Boolean(mes.swipes && !activeChatFile);
          const resolvedIdx = mes.index !== undefined ? mes.index : idx;
          const totalSwipes = isDemoSwipes ? mes.swipes.length : mes.swipeCount || 1;
          const currentSwipeIdx = isDemoSwipes
            ? (mes.swipeId ?? demoSwipeIdx) % mes.swipes.length
            : mes.swipeId || 0;
          const hasActions = Boolean(activeChatFile && mes.index !== undefined);

          const normalizedMessage =
            !isDemoSwipes &&
            mes.index === resolvedIdx &&
            (mes.swipeId ?? 0) === currentSwipeIdx &&
            (mes.swipeCount ?? 1) === totalSwipes
              ? mes
              : {
                  ...mes,
                  index: resolvedIdx,
                  text: isDemoSwipes ? mes.swipes[currentSwipeIdx] : mes.text,
                  swipeId: currentSwipeIdx,
                  swipeCount: totalSwipes,
                };

          const messageDepth = Math.max(0, messages.length - 1 - idx);
          const groupMentions =
            groupRoster && !normalizedMessage.isUser && !normalizedMessage.isSystem && !normalizedMessage.plugin
              ? getCachedGroupMentions(normalizedMessage.text)
              : null;
          const matchedSenderMember =
            !groupMentions?.firstMention &&
            groupRoster &&
            !normalizedMessage.isUser &&
            !normalizedMessage.isSystem &&
            !normalizedMessage.plugin &&
            !normalizedMessage.charAvatarUrl
              ? matchGroupSpeakerMember(normalizedMessage.sender, groupRoster.members)
              : null;
          const resolvedMessageForCard =
            groupMentions?.firstMention
              ? {
                  ...normalizedMessage,
                  sender: groupMentions.firstMention.name,
                  charAvatarUrl: groupMentions.firstMention.avatarUrl || normalizedMessage.charAvatarUrl,
                }
              : groupRoster && !normalizedMessage.isUser && !normalizedMessage.isSystem && !normalizedMessage.plugin
                ? {
                    ...normalizedMessage,
                    charAvatarUrl:
                      normalizedMessage.charAvatarUrl ||
                      matchedSenderMember?.avatarUrl ||
                      groupRoster.scenarioPortraitUrl ||
                      characterAvatarUrl,
                  }
                : normalizedMessage;
          const cardElement = (
            <ChatMessageCard
              renderImageGenerationSettings={renderImageGenerationSettings}
              imageSwipeOptions={imageSwipeOptions}
              imageSwipeOptionsDisabled={imageSwipeOptionsDisabled}
              imageSwipeOptionsBusy={imageSwipeOptionsBusy}
              onToggleImageSwipeOption={onToggleImageSwipeOption}
              message={resolvedMessageForCard}
              groupSpeakerStack={
                groupMentions && groupMentions.additionalMentions.length > 0
                  ? groupMentions.additionalMentions
                  : null
              }
              displayTransform={displayTransform}
              pluginMessageActions={pluginMessageActions}
              macroContext={/\{\{|<(?:USER|BOT|CHAR|GROUP)>/i.test(`${normalizedMessage.text || ''}${normalizedMessage.reasoning || ''}`)
                ? getCardMacroContext(resolvedIdx, currentSwipeIdx, totalSwipes)
                : null}
              chatScopeKey={activeChatFile || characterName || 'demo'}
              depth={messageDepth}
              isLast={isLast}
              portraitScale={portraitScale}
              renderMessageSurface={renderMessageSurface}
              actionsDisabled={isGenerating || loadingChat}
              editingDisabled={loadingChat || Boolean(normalizedMessage.isStreaming || normalizedMessage.imageGenerating)}
              imagePromptDisabled={loadingChat}
              dimmed={!isLast}
              userName={personaName}
              userAvatarUrl={personaAvatarUrl}
              charName={characterName}
              charAvatarUrl={characterAvatarUrl}
              charInitials={characterInitials}
              onSwipe={normalizedMessage.plugin ? onSwipeMessage : (isLast || normalizedMessage.isUser || normalizedMessage.index > 0) ? handleSwipeWithMotion : undefined}
              onGenerateSwipe={normalizedMessage.plugin ? onGenerateSwipe : ((isLast && !chatMetaStats.hasMoreNewer) || (!normalizedMessage.isUser && normalizedMessage.index > 0)) ? handleGenerateSwipeWithMotion : undefined}
              onContinue={!normalizedMessage.plugin && isLast && !chatMetaStats.hasMoreNewer && !normalizedMessage.isUser ? onContinueMessage : undefined}
              onDeleteSwipe={!normalizedMessage.plugin && hasActions ? onDeleteSwipe : undefined}
              onSaveEdit={!normalizedMessage.plugin && hasActions ? handleSaveEditWithMotion : undefined}
              onSaveImagePrompt={hasActions ? onSaveImagePrompt : undefined}
              onRemoveAttachment={onRemoveMessageAttachment}
              onDelete={hasActions && onDeleteMessage ? handleDeleteSingleMessage : undefined}
              onDuplicate={hasActions && onDuplicateMessage ? duplicateWithMotion : undefined}
              onMove={hasActions && onMoveMessage ? moveWithMotion : undefined}
              canMoveUp={resolvedIdx > 1 || (resolvedIdx === 1 && Boolean(messages[0]?.index === 0 && messages[0]?.isUser))}
              canMoveDown={(resolvedIdx > 0 || normalizedMessage.isUser) && resolvedIdx < Number(chatMetaStats.totalMessages || messages.length) - 1}
              onManageCheckpoint={!normalizedMessage.plugin ? onManageCheckpoint : undefined}
              onReturnToParentChat={
                isLast && parentChatInfo && onSelectChatFile
                  ? handleReturnToParentChat
                  : undefined
              }
              parentChatLabel={parentChatInfo?.label || ''}
              multiSelectActive={msgMultiSelectActive && hasActions}
              multiSelected={selectedMsgSet.has(normalizedMessage.index)}
              onEnterMultiSelect={
                hasActions && (onDeleteMessagesBatch || onDeleteMessage)
                  ? handleEnterMsgMultiSelect
                  : undefined
              }
              onToggleMultiSelect={
                hasActions ? handleToggleMsgMultiSelect : undefined
              }
              onInspectPortrait={handleInspectPortrait}
              recapCompressDepth={recapCompressDepth}
              submitShortcutMode={effectiveEnterMode}
            />
          );

          const isBranchAnchor =
            branchingAtIndex !== null && normalizedMessage.index === branchingAtIndex;
          const isBranchExit =
            branchingAtIndex !== null && normalizedMessage.index > branchingAtIndex;
          const branchAnimClass = isBranchAnchor
            ? 'bb-chat-viewport__slot--branch-anchor'
            : isBranchExit
              ? 'bb-chat-viewport__slot--branch-exit'
              : swipeEnteringAtIndex !== null && normalizedMessage.index > swipeEnteringAtIndex
                ? 'bb-chat-viewport__slot--branch-enter'
                : '';

          return (
            <div
              key={mes.id}
              ref={isLast ? undefined : registerSlotNode}
              data-msg-index={normalizedMessage.index}
              data-message-id={mes.id}
              className={`${isLast ? 'bb-chat-viewport__slot--last' : 'bb-chat-viewport__slot'} ${branchAnimClass} ${
                hideTargetPortrait ? 'is-portrait-flight-target-hidden' : ''
              }`.trim()}
            >
              {messageDaySeparators[idx] && (
                <DateSeparator {...messageDaySeparators[idx]} className="bb-chat-viewport__day-separator" />
              )}
              {cardElement}
              {normalizedMessage.index === 0 && !normalizedMessage.isUser &&
                previousChatReturn?.cardId === timelineAvatar &&
                previousChatReturn?.chatFile === activeChatFile &&
                !hasUserMessages && !messages.some((message) => message.isUser) &&
                onReturnToPreviousChat && (
                  <div className="bb-chat-viewport__previous-chat">
                    <Button
                      variant="b1"
                      size="sm"
                      emphasis="outlined"
                      icon="arrowLeft"
                      disabled={loadingChat || isGenerating || switchingCharacter}
                      onClick={onReturnToPreviousChat}
                    >
                      Return to previous chat
                    </Button>
                  </div>
                )}
            </div>
          );
        })
        )}
        </div>
        </div>

        <ChatScrollDate
          scrollRef={resolvedStreamRef}
          trackRef={streamTrackRef}
          messages={messages}
          localDay={localDay}
          scopeKey={`${timelineAvatar}:${activeChatFile}`}
          enabled={!loadingChat && !switchingCharacter && !timelinesOpen && !isEnterStageConcealingStream}
          hasMoreNewer={Boolean(chatMetaStats.hasMoreNewer)}
          programmaticScrollRef={programmaticScrollRef}
          branchSlidingRef={branchSlidingRef}
          smoothJumpActiveRef={smoothJumpActiveRef}
        />
        <ScrollIndicator scrollRef={resolvedStreamRef} />
        <PluginButtons location="floating.fab" presentation="floating" />

        {showJumpBottom && !msgMultiSelectActive && (
          <Button
            variant="b1"
            size="lg"
            emphasis="filled"
            icon={<Icon name="doubleChevronDown" size={18} />}
            className="bb-chat-viewport__jump-bottom"
            onClick={scrollToLatest}
            title="Scroll to latest message"
            aria-label="Scroll to latest message"
          />
        )}

        <MultiSelectBar
          open={msgMultiSelectActive}
          count={selectedMsgIndices.length}
          totalSelectable={selectableMsgIndices.length}
          allSelected={allLoadedMsgsSelected}
          onSelectAll={handleToggleSelectAllMsgs}
          onClear={() => setSelectedMsgIndices([])}
          onClose={handleExitMsgMultiSelect}
          inlineActions
          className="bb-chat-viewport__msg-multiselect"
          actions={[
            {
              id: 'delete-messages',
              label: 'Delete',
              icon: 'trash',
              danger: true,
              title: 'Delete selected messages',
              onClick: () => setMsgDeleteConfirm([...selectedMsgIndices]),
            },
          ]}
        />

        <CharacterEnterStage
          ref={heroPortraitRef}
          open={enterStageOpen}
          phase={enterStagePhase}
          replayKey={`${enterStageReplayKey}-${bootSplashActive ? 'boot' : 'live'}`}
          characterName={characterName}
          characterAvatarUrl={heroCharacterAvatarUrl || characterAvatarUrl}
          characterInitials={characterInitials}
          crossfadeToPersona={isLastMsgPersona}
          personaName={lastMsgPersonaName}
          personaAvatarUrl={lastMsgPersonaAvatarUrl}
          personaInitials={lastMsgPersonaInitials}
          flight={enterStageFlight}
          onFlightTransitionEnd={handleFlightTransitionEnd}
        />
      </div>

      <PluginDocumentSurfaces surfaces={['chat.sidebar', 'chat.drawer']} />
      </div>
      <PluginUiSlot slot="composer" />
      <PluginDocumentSurfaces surfaces={['chat.composer.bar']} />
      {previousBranchReturn &&
        previousBranchReturn.chatFile === activeChatFile &&
        !isGenerating &&
        !timelinesOpen && (
          <div className="bb-chat-branch-return-bar" role="status" aria-live="polite">
            <div className="bb-chat-branch-return-bar__info">
              <Icon name="codeBranch" size={14} />
              <span>
                Branched at #{previousBranchReturn.messageIndex + 1} · previous path saved (
                {previousBranchReturn.previousMessageCount} msgs)
              </span>
            </div>
            <div className="bb-chat-branch-return-bar__actions">
              <Button
                variant="b1"
                size="sm"
                emphasis="tonal"
                icon="undo"
                disabled={loadingChat}
                onClick={onReturnToPreviousBranch}
              >
                Return
              </Button>
              <Button
                variant="b2"
                size="sm"
                icon="close"
                title="Dismiss"
                aria-label="Dismiss branch return banner"
                onClick={onDismissPreviousBranchReturn}
              />
            </div>
          </div>
        )}
      <ChatComposer
        ref={resolvedComposerRef}
        hasActiveCharacter={hasActiveCharacter}
        isGenerating={isGenerating}
        switchingCharacter={switchingCharacter}
        loadingChat={loadingChat}
        characterName={characterName}
        isMobile={isMobile}
        enterModeOverride={composerEnterOverride}
        onToggleEnterMode={handleToggleComposerEnterMode}
        emojiOpen={composerEmojiOpen}
        emojiBtnRef={composerEmojiBtnRef}
        onToggleEmoji={handleToggleComposerEmoji}
        onCloseEmoji={handleCloseComposerEmoji}
        consoleOpen={consoleOpen}
        onToggleConsole={handleToggleConsole}
        webSearchMode={webSearchMode}
        toolsEnabled={toolsEnabled}
        toolsDisabled={toolsDisabled}
        toolsBusy={toolsBusy}
        availableToolCount={availableToolCount}
        onToggleTools={onToggleTools}
        requestReasoningEnabled={requestReasoningEnabled}
        reasoningHidden={reasoningHidden}
        reasoningEffort={reasoningEffort}
        sendInlineMediaEnabled={sendInlineMediaEnabled}
        streamingEnabled={streamingEnabled}
        upstreamNonStreaming={upstreamNonStreaming}
        systemPromptEnabled={systemPromptEnabled}
        presetTogglesDisabled={presetTogglesDisabled}
        onPatchOpenaiData={onPatchOpenaiData}
        generationSettings={generationSettings}
        onPatchGenerationSettings={onPatchGenerationSettings}
        activeModelMeta={activeModelMeta}
        onSendMessage={onSendMessage}
        onStopGeneration={onStopGeneration}
        modelLabel={modelLabel}
        hubConnections={hubConnections}
        hubCustomFamilies={hubCustomFamilies}
        activeProviderId={activeProviderId}
        activeModelId={activeModelId}
        activeModelGroupId={activeModelGroupId}
        activeModelName={activeModelName}
        onSelectHubModel={onSelectHubModel}
        onUpdateHubConnection={onUpdateHubConnection}
        hubAutoSwitchKeys={hubAutoSwitchKeys}
        hubModelFailover={hubModelFailover}
        onUpdateHubSettings={onUpdateHubSettings}
        onFetchHubModels={onFetchHubModels}
        onDeleteHubConnection={onDeleteHubConnection}
        onRevealHubKey={onRevealHubKey}
        onPingHubConnections={onPingHubConnections}
        onFetchHubTelemetry={onFetchHubTelemetry}
        onAddHubCustomFamily={onAddHubCustomFamily}
        onDeleteHubCustomFamily={onDeleteHubCustomFamily}
        onCreateHubModelGroup={onCreateHubModelGroup}
        onSelectHubModelGroup={onSelectHubModelGroup}
        onUpdateHubModelGroup={onUpdateHubModelGroup}
        onDeleteHubModelGroup={onDeleteHubModelGroup}
        onClickModelBadge={onClickModelBadge}
        personas={personas}
        activePersonaAvatar={activePersonaAvatar}
        personaName={displayPersonaName}
        personaAvatarUrl={displayPersonaAvatarUrl}
        personaChipTransition={personaChipTransition}
        cards={cards}
        groups={groups}
        activeCharacter={activeCharacter}
        hasUserMessages={hasUserMessages}
        userMessageCount={userMessageCount}
        onSelectPersona={onSelectPersona}
        onConfirmReplacePersonaInChat={onConfirmReplacePersonaInChat}
        onToggleBindPersonaToActiveCard={onToggleBindPersonaToActiveCard}
        onOpenManagePersonaModal={onOpenManagePersonaModal}
        onOpenCreatePersonaModal={onOpenCreatePersonaModal}
        onDuplicatePersona={onDuplicatePersona}
        onDeletePersona={onDeletePersona}
        onClickPersonaBadge={onClickPersonaBadge}
      />
      {consoleOpen && !timelinesOpen && (
        <Suspense fallback={null}>
          <LazyConsoleDrawer
            open
            entries={consoleEntries}
            connected={consoleConnected}
            onClear={clearConsoleLogs}
            onClose={() => setConsoleOpen(false)}
          />
        </Suspense>
      )}

      {composerEmojiOpen && (
        <Suspense fallback={null}>
          <LazyEmojiPicker
            open={composerEmojiOpen}
            onOpenChange={setComposerEmojiOpen}
            anchorRef={composerEmojiBtnRef}
            placement="top-end"
            mobileInlineDock
            onRequestKeyboard={handleFocusComposerKeyboard}
            onSelect={handleInsertComposerEmoji}
          />
        </Suspense>
      )}

      <FloatingPortraitCard
        open={Boolean(floatingPortrait)}
        src={floatingPortrait?.src || ''}
        alt={floatingPortrait?.alt || 'Portrait'}
        fallbackText={floatingPortrait?.fallbackText || 'CH'}
        anchorRect={floatingPortrait?.anchorRect || null}
        onClose={handleCloseFloatingPortrait}
      />

      <Modal
        open={Boolean(msgDeleteConfirm?.length)}
        onClose={() => !deletingMsgs && setMsgDeleteConfirm(null)}
        title={
          msgDeleteConfirm?.length === 1
            ? 'Delete Selected Message'
            : `Delete ${msgDeleteConfirm?.length || 0} Selected Messages`
        }
        subtitle="A backup of the .jsonl chat file will be saved automatically"
        icon="trash"
        width={440}
        footer={
          <>
            <Button
              variant="b1"
              emphasis="outlined"
              disabled={deletingMsgs}
              onClick={() => setMsgDeleteConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              variant="b4"
              icon="trash"
              disabled={deletingMsgs}
              onClick={handleConfirmDeleteMsgs}
            >
              {deletingMsgs
                ? 'Deleting...'
                : msgDeleteConfirm?.length === 1
                  ? 'Delete Message'
                  : `Delete (${msgDeleteConfirm?.length || 0})`}
            </Button>
          </>
        }
      >
        {msgDeleteConfirm?.length > 0 && (
          <div className="bb-unsaved-modal__message">
            {msgDeleteConfirm.length === 1 ? (
              <>
                Permanently remove message <strong>#{msgDeleteConfirm[0] + 1}</strong> from the
                current chat?
              </>
            ) : (
              <>
                Permanently remove <strong>{msgDeleteConfirm.length}</strong> selected messages from
                the current chat?
              </>
            )}
          </div>
        )}
      </Modal>
    </section>
  );
}
