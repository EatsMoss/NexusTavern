import { useState, useRef, useEffect, useCallback } from 'react';
import { createReasoningClock } from '@core/messages/reasoningClock.js';
import {
  streamApiHubGeneration,
  stopApiHubGeneration,
  fetchConnectionTelemetry,
  submitImageReview,
} from '@core/api/apiHubApi.js';
import { fetchCharacterChats } from '@core/chats/chatsApi.js';
import {
  publishLiveStreamFrame,
  clearLiveStreamOverlay,
} from '@core/chats/liveStreamStore.js';
import { isStreamTabHidden, subscribeStreamVisibility } from '@core/chats/streamVisibility.js';
import { prepareNotificationAudio } from '@core/customization/notificationAudio.js';
import { insertComfyChatMessage, materializeComfyReply } from '@core/comfyui/chatMessages.js';
import {
  getCustomizationRuntimeSnapshot,
  maybePlayCompletionChime,
  maybePlayGenerationErrorChime,
} from '@core/customization/customizationRuntimeStore.js';

const STREAM_STALL_THRESHOLD_MS = 850;

function applyOptimisticStreamStart(setMessages, {
  mode,
  tempStreamId,
  activeCharacterName,
  targetMessageIndex,
  streamApiName,
  streamModelName,
  onCaptureContinueBase,
}) {
  if (mode === 'reply') {
    setMessages((prev) => {
      const nextIdx =
        prev.length > 0 && Number.isInteger(prev[prev.length - 1]?.index)
          ? prev[prev.length - 1].index + 1
          : prev.length;
      return [
        ...prev,
        {
          id: tempStreamId,
          index: nextIdx,
          sender: activeCharacterName || 'Character',
          isUser: false,
          isStreaming: true,
          streamPhase: 'waiting',
          streamStalled: false,
          streamStatus: null,
          time: new Date().toISOString(),
          tokens: 0,
          text: '',
          reasoning: '',
          reasoningDurationMs: null,
          swipeId: 0,
          swipeCount: 1,
          api: streamApiName,
          model: streamModelName,
          fallbackInfo: null,
        },
      ];
    });
    return;
  }

  setMessages((prev) => {
    const trimmed =
      mode === 'swipe' && targetMessageIndex !== null
        ? prev.filter((m) => m.index === undefined || m.index <= targetMessageIndex)
        : prev;
    return trimmed.map((m, idx) => {
      const isTarget =
        targetMessageIndex !== null ? m.index === targetMessageIndex : idx === trimmed.length - 1;
      if (!isTarget) return m;
      if (mode === 'continue') {
        onCaptureContinueBase(m.text || '', m.reasoning || '');
        return { ...m, webFetchActions: [], isStreaming: true, streamPhase: 'waiting', streamStalled: false, streamStatus: null };
      }
      return {
        ...m,
        image: undefined,
        imageReply: undefined,
        imageGenerating: false,
        imageProgress: null,
        imageAspectRatio: undefined,
        attachments: m.image ? [] : m.attachments,
        isStreaming: true,
        streamPhase: 'waiting',
        streamStalled: false,
        streamStatus: null,
        text: '',
        reasoning: '',
        webFetchActions: [],
        reasoningDurationMs: null,
        fallbackInfo: null,
        swipeId: m.swipeCount || 1,
        swipeCount: (m.swipeCount || 1) + 1,
      };
    });
  });
}

function applyStreamDonePayload({
  evt,
  mode,
  tempStreamId,
  targetMessageIndex,
  baseText,
  streamText,
  streamReasoning,
  streamApiName,
  streamModelName,
  streamFallbackInfo = null,
  streamWorldInfoInfo = null,
  isRealCard,
  selectedCardId,
  targetFile,
  mapServerMsgToUi,
  setMessages,
  setChatMetaStats,
  setChatFiles,
  openChatFileWindow,
}) {
  if (evt.imageOnly && !evt.message) {
    setMessages((previous) => previous.filter((message) => message.id !== tempStreamId));
    setChatMetaStats((previous) => ({ ...previous, totalMessages: evt.totalMessages,
      endIndex: evt.totalMessages, hasMoreNewer: false }));
    return;
  }
  if (mode === 'reply' && Array.isArray(evt.messages) && evt.messages.length > 0) {
    const committedList = evt.messages.map(mapServerMsgToUi);
    setMessages((prev) => {
      const idx = prev.findIndex((m) => m.id === tempStreamId);
      if (idx < 0) return [...prev, ...committedList];
      const next = [...prev];
      const first = { ...committedList[0], id: prev[idx].id, webFetchActions: prev[idx].webFetchActions };
      next.splice(idx, 1, first, ...committedList.slice(1));
      return next;
    });
    if (evt.totalMessages) {
      setChatMetaStats((prev) => ({
        ...prev,
        totalMessages: evt.totalMessages,
        endIndex: evt.totalMessages,
      }));
    }
    if (isRealCard && typeof setChatFiles === 'function') {
      fetchCharacterChats(selectedCardId, { offset: 0, limit: 30, isGroup: true })
        .then((res) => {
          if (Array.isArray(res?.chats)) setChatFiles(res.chats);
        })
        .catch(() => {});
    }
    return;
  }
  if (evt.message) {
    const committedUi = mapServerMsgToUi(evt.message);
    setMessages((prev) => {
      if (mode === 'reply' && !prev.some((message) => message.id === tempStreamId)) {
        return [...prev, committedUi];
      }
      return prev.map((m, idx) => {
        if (mode === 'reply') {
          return m.id === tempStreamId ? { ...committedUi, id: m.id, webFetchActions: m.webFetchActions } : m;
        }
        const isTarget =
          targetMessageIndex !== null ? m.index === targetMessageIndex : idx === prev.length - 1;
        return isTarget ? { ...committedUi, id: m.id, webFetchActions: m.webFetchActions } : m;
      });
    });
    if (evt.totalMessages) {
      setChatMetaStats((prev) => ({
        ...prev,
        totalMessages: evt.totalMessages,
        chatMetadata: evt.chatMetadata || prev.chatMetadata,
        macroHistory: evt.macroHistory || prev.macroHistory,
        globalMacroVariables: evt.globalMacroVariables || prev.globalMacroVariables,
        endIndex: evt.totalMessages,
        hasMoreNewer: false,
        elapsedMs: evt.durationMs || 0,
        syncStatus: `${evt.streamingTimeout ? 'Timed out & saved' : evt.stopped ? 'Stopped & saved' : 'Generated'} via ${evt.model || 'LLM'} (${evt.durationMs || 0} ms)`,
      }));
    }
    return;
  }

  const finalBody = evt.text ?? (mode === 'continue' ? `${baseText}${streamText}` : streamText);
  if (!finalBody && !evt.reasoning) {
    if (mode === 'reply') {
      setMessages((prev) => prev.filter((m) => m.id !== tempStreamId || m.image));
    } else if (isRealCard && targetFile) {
      openChatFileWindow(selectedCardId, targetFile, { force: true });
    }
    return;
  }

  setMessages((prev) =>
    prev.map((m, idx) => {
      const isMatch =
        mode === 'reply'
          ? m.id === tempStreamId
          : targetMessageIndex !== null
            ? m.index === targetMessageIndex
            : idx === prev.length - 1;
      if (!isMatch) return { ...m, isStreaming: false, streamPhase: null, streamStalled: false };

      const nextSwipes =
        mode === 'swipe' && Array.isArray(m.swipes)
          ? [...m.swipes, finalBody]
          : mode === 'continue' && Array.isArray(m.swipes)
            ? m.swipes.map((sw, sIdx) => (sIdx === (m.swipeId || 0) ? finalBody : sw))
            : m.swipes;

      return {
        ...m,
        isStreaming: false,
        streamPhase: null,
        streamStalled: false,
        streamStatus: null,
        text: finalBody,
        ...(nextSwipes ? { swipes: nextSwipes, swipeCount: nextSwipes.length,
          ...(mode === 'swipe' ? { swipeId: nextSwipes.length - 1 } : {}) } : {}),
        reasoning: evt.reasoning || streamReasoning,
        durationMs: evt.durationMs || null,
        reasoningDurationMs: evt.reasoningDurationMs ?? null,
        tokens: Math.max(1, Math.ceil(finalBody.length / 3.8)),
        api: evt.api || streamApiName,
        model: evt.model || streamModelName,
        tokenUsage:
          evt.tokenUsage ||
          (mode === 'continue' ? m.tokenUsage || null : null),
        fallbackInfo:
          evt.fallbackInfo ||
          streamFallbackInfo ||
          (mode === 'continue' ? m.fallbackInfo || null : null),
        worldInfoInfo:
          evt.worldInfoInfo ||
          streamWorldInfoInfo ||
          (mode === 'continue' ? m.worldInfoInfo || null : null),
      };
    }),
  );
}

/**
 * Word-aware, frame-rate independent stream pacer.
 * Advances along complete word boundaries whenever possible so each mounted
 * `.bb-stream-word` span receives its full word and plays a smooth 320ms M3
 * fade+blur reveal instead of mutating letter-by-letter mid-animation.
 */
function advanceWordPacedSlice(displayed = '', target = '', budgetChars = 0, forceFlushTail = false) {
  if (!target || displayed.length >= target.length) {
    return { next: target, consumed: 0 };
  }
  if (!target.startsWith(displayed)) {
    return { next: target, consumed: target.length };
  }
  if (budgetChars < 1) {
    return { next: displayed, consumed: 0 };
  }

  const start = displayed.length;
  const maxEnd = Math.min(target.length, start + Math.floor(budgetChars));
  let cursor = start;

  while (cursor < maxEnd) {
    let tokenEnd = cursor;
    while (tokenEnd < target.length && /\s/.test(target[tokenEnd])) {
      tokenEnd += 1;
    }
    const wordStart = tokenEnd;
    while (tokenEnd < target.length && !/\s/.test(target[tokenEnd])) {
      tokenEnd += 1;
    }

    const wordLen = tokenEnd - wordStart;
    const isUnterminatedTailWord = tokenEnd === target.length && wordLen > 0;

    // Wait briefly for the trailing word's closing whitespace from the next SSE
    // chunk unless we are draining after `done` or the word itself is very long.
    if (isUnterminatedTailWord && !forceFlushTail && wordLen < 18) {
      break;
    }

    if (tokenEnd <= maxEnd || (cursor === start && tokenEnd - start <= budgetChars + 8)) {
      cursor = tokenEnd;
      if (tokenEnd >= target.length) break;
    } else if (cursor === start && wordLen >= 18) {
      cursor = maxEnd;
      break;
    } else {
      break;
    }
  }

  if (cursor === start && forceFlushTail) {
    cursor = maxEnd;
  }

  return {
    next: target.slice(0, cursor),
    consumed: cursor - start,
  };
}

function advanceReasoningSlice(displayed = '', target = '') {
  if (!target || displayed.length >= target.length) return target;
  if (!target.startsWith(displayed)) return target;
  const remaining = target.length - displayed.length;
  const step = Math.max(4, Math.ceil(remaining * 0.35));
  return target.slice(0, Math.min(target.length, displayed.length + step));
}

function flushStreamFrame({
  mode,
  tempStreamId,
  targetMessageIndex,
  baseText,
  baseReasoning,
  streamText,
  streamReasoning,
  reasoningDurationMs,
  streamPhase,
  streamStalled = false,
  streamStatus = null,
  streamApiName,
  streamModelName,
  streamFallbackInfo = null,
  streamWorldInfoInfo = null,
  activeCharacterName,
  setMessages,
}) {
  const displayBody = mode === 'continue' ? `${baseText}${streamText}` : streamText;
  const displayReasoning =
    mode === 'continue'
      ? [baseReasoning, streamReasoning].filter(Boolean).join('\n\n')
      : streamReasoning;
  const approxTok = displayBody ? Math.max(1, Math.ceil(displayBody.length / 3.8)) : 0;

  setMessages((prev) => {
    const current = mode === 'reply' ? materializeComfyReply(prev, {
      id: tempStreamId, text: displayBody, sender: activeCharacterName || 'Character',
      isUser: false, isStreaming: true, time: new Date().toISOString(), swipeId: 0, swipeCount: 1,
    }) : prev;
    return current.map((m, idx) => {
      if (mode === 'reply') {
        return m.id === tempStreamId
          ? {
              ...m,
              streamPhase,
              streamStalled,
              streamStatus,
              text: displayBody,
              reasoning: displayReasoning,
              reasoningDurationMs,
              tokens: approxTok,
              api: streamApiName,
              model: streamModelName,
              fallbackInfo: streamFallbackInfo,
              worldInfoInfo: streamWorldInfoInfo,
            }
          : m;
      }
      const isTarget =
        targetMessageIndex !== null ? m.index === targetMessageIndex : idx === prev.length - 1;
      return isTarget
        ? {
            ...m,
            streamPhase,
            streamStalled,
            streamStatus,
            text: displayBody,
            reasoning: displayReasoning,
            reasoningDurationMs,
            tokens: approxTok,
            api: streamApiName || m.api,
            model: streamModelName || m.model,
            fallbackInfo:
              streamFallbackInfo || (mode === 'continue' ? m.fallbackInfo || null : null),
            worldInfoInfo:
              streamWorldInfoInfo || (mode === 'continue' ? m.worldInfoInfo || null : null),
          }
        : m;
    });
  });
}

const commitStreamFrame = flushStreamFrame;

async function recoverPostStreamState({
  streamErrorMsg,
  discardAttemptOutput = false,
  preStreamSnapshot = null,
  receivedDone,
  mode,
  streamText,
  tempStreamId,
  isRealCard,
  selectedCardId,
  targetFile,
  setGenerationError,
  setMessages,
  setChatFiles,
  openChatFileWindow,
}) {
  if (streamErrorMsg) {
    setGenerationError(streamErrorMsg);
    if (!receivedDone && isRealCard && targetFile) {
      await openChatFileWindow(selectedCardId, targetFile, { force: true });
    } else if (!receivedDone && mode === 'reply' && (discardAttemptOutput || !streamText.trim())) {
      setMessages((prev) => prev.filter((m) => m.id !== tempStreamId || m.image));
    } else if (!receivedDone && discardAttemptOutput && Array.isArray(preStreamSnapshot)) {
      setMessages(preStreamSnapshot);
    } else if (!receivedDone) {
      setMessages((prev) =>
        prev.map((m) => ({ ...m, isStreaming: false, streamPhase: null, streamStalled: false })),
      );
    }
  } else if (!receivedDone) {
    if (isRealCard && targetFile) {
      await openChatFileWindow(selectedCardId, targetFile, { force: true });
    } else if (!streamText.trim() && mode === 'reply') {
      setMessages((prev) => prev.filter((m) => m.id !== tempStreamId));
    } else {
      setMessages((prev) =>
        prev.map((m) => ({ ...m, isStreaming: false, streamPhase: null, streamStalled: false })),
      );
    }
  }

  if (isRealCard && targetFile) {
    fetchCharacterChats(selectedCardId, { offset: 0, limit: null })
      .then((listRes) => {
        if (Array.isArray(listRes?.chats)) setChatFiles(listRes.chats);
      })
      .catch(() => {});
  }
}

export function useChatStreaming({
  selectedCardId,
  isGroup = false,
  activeChatFile,
  activeCharacterName,
  activeCardFull,
  activePersonaAvatar = '',
  messages,
  activeOpenaiDoc,
  apiHubState,
  setApiHubState,
  setMessages,
  setChatMetaStats,
  setChatFiles,
  mapServerMsgToUi,
  openChatFileWindow,
}) {
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState('');
  const [generationNotice, setGenerationNotice] = useState('');
  const [imageReview, setImageReview] = useState(null);
  const [imageReviewBusy, setImageReviewBusy] = useState(false);
  const reviewRef = useRef(null);
  const reviewSendingRef = useRef(false);
  const genAbortRef = useRef(null);
  const genRequestIdRef = useRef('');
  const activeStreamCardRef = useRef('');
  const activeStreamChatRef = useRef('');
  const latestContextRef = useRef({ selectedCardId, activeChatFile });
  latestContextRef.current = { selectedCardId, activeChatFile };
  const lastStoppedAtMsRef = useRef(0);
  const genRafRef = useRef(null);
  const genStallTimerRef = useRef(null);
  const lastGenRequestRef = useRef(null);

  useEffect(() => {
    const prepare = () => prepareNotificationAudio();
    document.addEventListener('pointerdown', prepare, true);
    document.addEventListener('keydown', prepare, true);
    return () => {
      document.removeEventListener('pointerdown', prepare, true);
      document.removeEventListener('keydown', prepare, true);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (genRequestIdRef.current) {
        stopApiHubGeneration(genRequestIdRef.current).catch(() => {});
        genRequestIdRef.current = '';
      }
      if (genAbortRef.current) genAbortRef.current.abort();
      if (genRafRef.current) cancelAnimationFrame(genRafRef.current);
      if (genStallTimerRef.current) clearTimeout(genStallTimerRef.current);
    };
  }, []);

  const stopGeneration = useCallback(() => {
    reviewRef.current = null;
    setImageReview(null);
    lastStoppedAtMsRef.current = performance.now();
    if (genStallTimerRef.current) {
      clearTimeout(genStallTimerRef.current);
      genStallTimerRef.current = null;
    }
    const activeReqId = genRequestIdRef.current;
    if (activeReqId) {
      // Stop the upstream request, but keep SSE open until the server saves
      // the partial response and delivers its terminal done payload. If the
      // server no longer tracks this request (already aborted, expired, or
      // restarted), abort the local SSE stream immediately so Stop never stalls.
      stopApiHubGeneration(activeReqId).then(
        (res) => {
          if (
            genRequestIdRef.current === activeReqId &&
            res &&
            Number(res.stoppedCount) === 0 &&
            genAbortRef.current
          ) {
            genAbortRef.current.abort();
          }
        },
        (error) => {
          if (genRequestIdRef.current === activeReqId) {
            setGenerationNotice(`Could not stop generation: ${error.message}. Please try again.`);
          }
        },
      );
    } else if (genAbortRef.current) {
      genAbortRef.current.abort();
    }
  }, []);

  // Host-only selected-target admission. Reuse Stop; never abort SSE or acknowledge persistence here.
  const stopSelectedGeneration = useCallback(({ cardId, chatFile }) => {
    if (latestContextRef.current.selectedCardId !== cardId || latestContextRef.current.activeChatFile !== chatFile
      || activeStreamCardRef.current !== cardId || activeStreamChatRef.current !== chatFile
      || !genRequestIdRef.current) return false;
    stopGeneration();
    return true;
  }, [stopGeneration]);

  const respondImageReview = useCallback(async (action, prompts) => {
    const pending = reviewRef.current;
    if (!pending || reviewSendingRef.current) return;
    reviewSendingRef.current = true;
    setImageReviewBusy(true);
    try {
      await submitImageReview({ requestId: pending.requestId, reviewId: pending.reviewId, action, prompts });
      if (reviewRef.current?.reviewId === pending.reviewId) { reviewRef.current = null; setImageReview(null); }
    } catch (error) { setGenerationNotice(`Image review failed: ${error.message}`); }
    finally { reviewSendingRef.current = false; setImageReviewBusy(false); }
  }, []);

  useEffect(() => {
    const pending = reviewRef.current;
    if (pending && (pending.cardId !== selectedCardId || pending.chatFile !== activeChatFile)) {
      submitImageReview({ requestId: pending.requestId, reviewId: pending.reviewId, action: 'cancel' }).catch(() => {});
      reviewRef.current = null;
      setImageReview(null);
    }
  }, [selectedCardId, activeChatFile]);

  // Stop upstream work on any chat/character change, including clearing the selection.
  useEffect(() => {
    if (
      activeStreamCardRef.current &&
      (activeStreamCardRef.current !== selectedCardId || activeStreamChatRef.current !== activeChatFile)
    ) {
      stopGeneration();
    }
  }, [selectedCardId, activeChatFile, stopGeneration]);

  const dismissGenerationError = useCallback(() => setGenerationError(''), []);
  const dismissGenerationNotice = useCallback(() => setGenerationNotice(''), []);
  const startGenerationStream = useCallback(
    async ({
      mode = 'reply',
      targetFile = activeChatFile,
      targetMessageIndex = null,
      overrideMessages = null,
      imageMessageId = null,
      injectionTurn = null,
    } = {}) => {
      prepareNotificationAudio();
      if (performance.now() - lastStoppedAtMsRef.current < 80) {
        return;
      }
      if (genRequestIdRef.current) return;
      if (genAbortRef.current) genAbortRef.current.abort();
      if (genStallTimerRef.current) {
        clearTimeout(genStallTimerRef.current);
        genStallTimerRef.current = null;
      }
      const isRealCard = Boolean(
        selectedCardId && !/^(?:c\d+|c_\d+)$/.test(String(selectedCardId)),
      );
      lastGenRequestRef.current = { mode, targetFile, targetMessageIndex, overrideMessages, cardId: selectedCardId };
      setGenerationError('');
      setGenerationNotice('');
      setIsGenerating(true);

      const streamCardId = selectedCardId;
      activeStreamCardRef.current = streamCardId || '';
      activeStreamChatRef.current = targetFile || '';
      const requestId = injectionTurn?.requestId || `gen_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      genRequestIdRef.current = requestId;
      const abortCtrl = new AbortController();
      let errorSoundPlayed = false;
      const notifyGenerationError = () => {
        if (errorSoundPlayed || abortCtrl.signal.aborted) return;
        errorSoundPlayed = true;
        maybePlayGenerationErrorChime(getCustomizationRuntimeSnapshot()?.chatAndAi);
      };
      genAbortRef.current = abortCtrl;
      const tempStreamId = `stream-${Date.now()}`;
      let streamText = '';
      let streamReasoning = '';
      let displayedText = '';
      let displayedReasoning = '';
      let baseText = '';
      let baseReasoning = '';
      let streamPhase = 'waiting';
      let streamStalled = false;
      let streamStatus = null;
      let streamApiName = apiHubState?.activeProviderName || null;
      let streamModelName = apiHubState?.activeModelName || null;
      let streamFallbackInfo = null;
      let streamWorldInfoInfo = null;
      let receivedDone = false;
      const reasoningClock = createReasoningClock();
      let reasoningTimer = null;
      const clearReasoningTimer = () => {
        if (reasoningTimer !== null) {
          clearInterval(reasoningTimer);
          reasoningTimer = null;
        }
      };
      const finishReasoning = () => {
        reasoningClock.stop();
        clearReasoningTimer();
      };
      let donePayloadRef = null;
      let resolveDrainRef = null;
      const drainCompletePromise = new Promise((resolve) => {
        resolveDrainRef = resolve;
      });
      const clearStallTimer = () => {
        if (genStallTimerRef.current) {
          clearTimeout(genStallTimerRef.current);
          genStallTimerRef.current = null;
        }
      };
      abortCtrl.signal.addEventListener(
        'abort',
        () => {
          finishReasoning();
          clearStallTimer();
          resolveDrainRef?.();
        },
        { once: true },
      );
      let lastDeltaAtMs = performance.now();
      let lastFrameAtMs = 0;
      let textBudgetCarry = 0;
      let streamErrorMsg = '';
      let discardAttemptOutput = false;
      let pendingComfyMaterialize = false;
      const preStreamSnapshot = Array.isArray(messages) ? messages : null;

      if (mode !== 'image_swipe') applyOptimisticStreamStart(setMessages, {
        mode,
        tempStreamId,
        activeCharacterName,
        targetMessageIndex,
        streamApiName,
        streamModelName,
        onCaptureContinueBase: (txt, rsn) => {
          baseText = txt;
          baseReasoning = rsn;
        },
      });
      if (mode === 'swipe' && targetMessageIndex !== null) {
        setChatMetaStats((prev) =>
          prev.totalMessages > targetMessageIndex + 1 || prev.hasMoreNewer
            ? {
                ...prev,
                totalMessages: targetMessageIndex + 1,
                endIndex: targetMessageIndex + 1,
                hasMoreNewer: false,
              }
            : prev,
        );
      }

      // Route 60fps pacer ticks to liveStreamStore so AppShell/ChatViewport do not re-render.
      const flushStreamFrame = (frameParams) => {
        publishLiveStreamFrame(frameParams);
        if (pendingComfyMaterialize && frameParams.streamText?.trim()) {
          pendingComfyMaterialize = false;
          commitStreamFrame(frameParams);
        }
      };

      const scheduleUiFlush = () => {
        if (mode === 'image_swipe') return;
        if (genRafRef.current) {
          if (!isStreamTabHidden()) return;
          cancelAnimationFrame(genRafRef.current);
          genRafRef.current = null;
        }
        const stepPacer = (nowMs) => {
          genRafRef.current = null;
          if (abortCtrl.signal.aborted || latestContextRef.current.selectedCardId !== streamCardId
            || latestContextRef.current.activeChatFile !== targetFile) {
            resolveDrainRef?.();
            return;
          }

          const now = typeof nowMs === 'number' ? nowMs : performance.now();
          const dtMs =
            lastFrameAtMs > 0 ? Math.min(50, Math.max(4, now - lastFrameAtMs)) : 16.6;
          lastFrameAtMs = now;

          const rtAi = getCustomizationRuntimeSnapshot()?.chatAndAi;
          const smoothOn = rtAi?.smoothStreaming !== false && !isStreamTabHidden();
          const bypassThinkSmooth = rtAi?.bypassSmoothingInThinking !== false;

          const remainingText = Math.max(0, streamText.length - displayedText.length);
          if (!smoothOn) {
            displayedText = streamText;
            textBudgetCarry = 0;
          } else if (remainingText > 0) {
            let charsPerSec;
            if (receivedDone) {
              charsPerSec = Math.max(210, remainingText * 5.2);
            } else if (remainingText <= 48) {
              charsPerSec = 115;
            } else if (remainingText <= 180) {
              charsPerSec = 115 + (remainingText - 48) * 2.2;
            } else {
              charsPerSec = 405 + (remainingText - 180) * 4.0;
            }

            textBudgetCarry = Math.min(
              remainingText + 16,
              textBudgetCarry + (charsPerSec * dtMs) / 1000,
            );
            const forceFlushTail = receivedDone || now - lastDeltaAtMs > 95;
            const stepped = advanceWordPacedSlice(
              displayedText,
              streamText,
              textBudgetCarry,
              forceFlushTail,
            );
            if (stepped.consumed > 0) {
              displayedText = stepped.next;
              textBudgetCarry = Math.max(0, textBudgetCarry - stepped.consumed);
            }
          } else {
            textBudgetCarry = 0;
          }

          displayedReasoning =
            receivedDone || !smoothOn || bypassThinkSmooth
              ? streamReasoning
              : advanceReasoningSlice(displayedReasoning, streamReasoning);

          flushStreamFrame({
            mode,
            tempStreamId,
            targetMessageIndex,
            baseText,
            baseReasoning,
            streamText: displayedText,
            streamReasoning: displayedReasoning,
            reasoningDurationMs: reasoningClock.durationMs,
            streamPhase,
            streamStalled,
            streamStatus,
            streamApiName,
            streamModelName,
            streamFallbackInfo,
            streamWorldInfoInfo,
            activeCharacterName,
            setMessages,
          });

          const hasPendingSlice =
            displayedText.length < streamText.length ||
            displayedReasoning.length < streamReasoning.length;

          if (hasPendingSlice) {
            clearStallTimer();
            genRafRef.current = requestAnimationFrame(stepPacer);
          } else {
            lastFrameAtMs = 0;
            if (receivedDone) {
              clearStallTimer();
              resolveDrainRef?.();
            } else if (
              streamPhase === 'streaming' &&
              Boolean(streamText.trim()) &&
              !streamStalled &&
              !genStallTimerRef.current
            ) {
              genStallTimerRef.current = setTimeout(() => {
                genStallTimerRef.current = null;
                if (
                  abortCtrl.signal.aborted ||
                  receivedDone ||
                  streamPhase !== 'streaming' ||
                  !streamText.trim() ||
                  displayedText.length < streamText.length ||
                  displayedReasoning.length < streamReasoning.length
                ) {
                  return;
                }
                streamStalled = true;
                flushStreamFrame({
                  mode,
                  tempStreamId,
                  targetMessageIndex,
                  baseText,
                  baseReasoning,
                  streamText: displayedText,
                  streamReasoning: displayedReasoning,
                  reasoningDurationMs: reasoningClock.durationMs,
                  streamPhase,
                  streamStalled: true,
                  streamStatus,
                  streamApiName,
                  streamModelName,
                  streamFallbackInfo,
                  streamWorldInfoInfo,
                  setMessages,
                });
              }, STREAM_STALL_THRESHOLD_MS);
            }
          }
        };
        if (isStreamTabHidden()) stepPacer(performance.now());
        else genRafRef.current = requestAnimationFrame(stepPacer);
      };

      const unsubscribeVisibility = subscribeStreamVisibility(scheduleUiFlush);
      try {
        injectionTurn?.assertCurrent();
        await streamApiHubGeneration(
          {
            requestId,
            ...(injectionTurn ? { ephemeralPluginContributions: injectionTurn.ids } : {}),
            characterAvatar: isRealCard ? selectedCardId : '',
            isGroup: Boolean(isGroup),
            groupId: isGroup && isRealCard ? selectedCardId : '',
            cardOverride: isGroup
              ? null
              : activeCardFull || (activeCharacterName ? { name: activeCharacterName } : null),
            chatFileName: isRealCard ? targetFile : '',
            messagesOverride: !isRealCard || !targetFile ? overrideMessages || messages : null,
            presetOverride: activeOpenaiDoc
              ? { data: activeOpenaiDoc.data || {}, orderedPrompts: activeOpenaiDoc.orderedPrompts || [] }
              : null,
            personaAvatar: activePersonaAvatar || '',
            mode,
            imageMessageId,
            targetMessageIndex,
            persist: Boolean(isRealCard && targetFile),
          },
          {
            signal: abortCtrl.signal,
            onEvent: (evt) => {
              if (!evt || typeof evt !== 'object') return;
              if (abortCtrl.signal.aborted || genRequestIdRef.current !== requestId ||
                latestContextRef.current.selectedCardId !== streamCardId || latestContextRef.current.activeChatFile !== targetFile) return;
              if (evt.hub) setApiHubState(evt.hub);
              if (evt.type === 'web_fetch') {
                if (evt.requestId !== requestId || typeof evt.callId !== 'string') return;
                let url = '';
                try {
                  const parsed = new URL(evt.url);
                  if (['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password) url = parsed.href;
                } catch { /* Malformed source links are never rendered. */ }
                const action = { callId: evt.callId, status: evt.status, url, title: String(evt.title || '').slice(0, 300),
                  message: String(evt.message || '').slice(0, 300), truncated: evt.truncated === true };
                clearStallTimer();
                setMessages((previous) => previous.map((message, index) => {
                  const match = mode === 'reply' ? message.id === tempStreamId
                    : targetMessageIndex !== null ? message.index === targetMessageIndex : index === previous.length - 1;
                  if (!match) return message;
                  const actions = message.webFetchActions || [];
                  return { ...message, webFetchActions: [...actions.filter((item) => item.callId !== action.callId), action].slice(-4) };
                }));
                streamPhase = 'generating';
                streamStalled = false;
                scheduleUiFlush();
              } else if (evt.type === 'image_review') {
                if (latestContextRef.current.selectedCardId !== streamCardId || latestContextRef.current.activeChatFile !== targetFile) {
                  submitImageReview({ requestId, reviewId: evt.reviewId, action: 'cancel' }).catch(() => {});
                  return;
                }
                if (reviewRef.current?.reviewId !== evt.reviewId) {
                  const pending = { ...evt, requestId, cardId: streamCardId, chatFile: targetFile };
                  reviewRef.current = pending;
                  setImageReview(pending);
                }
                clearStallTimer();
                streamPhase = 'generating';
                streamStalled = false;
                scheduleUiFlush();
              } else if (evt.type === 'image_review_closed') {
                if (reviewRef.current?.reviewId === evt.reviewId) { reviewRef.current = null; setImageReview(null); }
              } else if (evt.type === 'image_start') {
                finishReasoning();
                if (latestContextRef.current.selectedCardId !== streamCardId
                  || latestContextRef.current.activeChatFile !== targetFile) return;
                streamText = '';
                displayedText = '';
                baseText = '';
                textBudgetCarry = 0;
                setMessages((previous) => previous.map((message) =>
                  message.id === tempStreamId || (mode !== 'reply' && message.index === targetMessageIndex)
                    ? { ...message, text: '', reasoning: streamReasoning, imageGenerating: true,
                      imageAspectRatio: evt.aspectRatio, imageProgress: null } : message));
                scheduleUiFlush();
              } else if (evt.type === 'image_message') {
                if (latestContextRef.current.selectedCardId !== streamCardId
                  || latestContextRef.current.activeChatFile !== targetFile) return;
                const image = mapServerMsgToUi(evt.message);
                if (evt.imageSwipe) {
                  setMessages((previous) => previous.map((message) =>
                    (message.image?.messageId || message.plugin?.messageId) === (image.image?.messageId || image.plugin?.messageId)
                    ? { ...image, id: message.id } : message));
                  return;
                }
                if (image.isSystem) pendingComfyMaterialize = true;
                setMessages((previous) => insertComfyChatMessage(previous, image, { tempStreamId, totalMessages: evt.totalMessages }));
                setChatMetaStats((previous) => ({ ...previous, totalMessages: evt.totalMessages, endIndex: evt.totalMessages }));
              } else if (evt.type === 'image_status') {
                if (latestContextRef.current.selectedCardId !== streamCardId
                  || latestContextRef.current.activeChatFile !== targetFile) return;
                setMessages((previous) => previous.map((message) =>
                  message.id === tempStreamId || (mode !== 'reply' && message.index === targetMessageIndex)
                    ? { ...message, imageGenerating: !['failed', 'cancelled', 'timed_out', 'unavailable'].includes(evt.status),
                      imageProgress: Object.hasOwn(evt, 'progress') ? evt.progress
                        : ['downloading', 'saving', 'completed', 'failed', 'cancelled', 'timed_out'].includes(evt.status) ? null : message.imageProgress } : message));
                clearStallTimer();
                streamPhase = 'generating';
                streamStalled = false;
                scheduleUiFlush();
                if (['failed', 'timed_out', 'unavailable'].includes(evt.status)) {
                  setGenerationNotice(`ComfyUI: ${evt.status.replaceAll('_', ' ')}.`);
                  notifyGenerationError();
                }
              } else if (evt.type === 'stream_status') {
                streamStatus = evt;
                clearStallTimer();
                streamStalled = false;
                if (['retry_countdown', 'retry_cancelling', 'retry_wait', 'retrying', 'waiting'].includes(evt.phase)) streamPhase = 'waiting';
                else if (evt.phase === 'tool_execution') streamPhase = 'generating';
                else if (streamPhase !== 'streaming') streamPhase = 'generating';
                scheduleUiFlush();
              } else if (evt.type === 'phase') {
                if (evt.phase && streamPhase !== 'streaming') {
                  streamPhase = evt.phase;
                  scheduleUiFlush();
                }
              } else if (evt.type === 'start') {
                streamApiName = evt.api || streamApiName;
                streamModelName = evt.model || streamModelName;
                if (evt.worldInfoInfo) streamWorldInfoInfo = evt.worldInfoInfo;
                if (mode === 'continue' && typeof evt.baseText === 'string') baseText = evt.baseText;
                scheduleUiFlush();
              } else if (evt.type === 'fallback_reset') {
                setMessages((previous) => previous.map((message) => message.id === tempStreamId
                  || (mode !== 'reply' && message.index === targetMessageIndex) ? { ...message, webFetchActions: [] } : message));
                clearReasoningTimer();
                reasoningClock.reset();
                clearStallTimer();
                streamText = '';
                displayedText = '';
                streamReasoning = '';
                displayedReasoning = '';
                textBudgetCarry = 0;
                streamPhase = 'waiting';
                streamStalled = false;
                streamStatus = null;
                streamApiName = evt.toApi || streamApiName;
                streamModelName = evt.toModel || streamModelName;
                streamFallbackInfo = evt.fallbackInfo || {
                  fromApi: evt.fromApi || '',
                  fromModel: evt.fromModel || '',
                  toApi: evt.toApi || '',
                  toModel: evt.toModel || '',
                  reason: 'Model refusal detected',
                  error: 'Primary model refused generation',
                };
                scheduleUiFlush();
              } else if (evt.type === 'delta') {
                if (evt.reasoningDelta || evt.textDelta) {
                  if (evt.textDelta) {
                    clearStallTimer();
                    streamStalled = false;
                  }
                  lastDeltaAtMs = performance.now();
                  if (evt.reasoningDelta) {
                    reasoningClock.start();
                    streamReasoning += evt.reasoningDelta;
                    if (reasoningTimer === null && !streamText) {
                      reasoningTimer = setInterval(scheduleUiFlush, 100);
                    }
                  }
                  if (evt.textDelta) {
                    finishReasoning();
                    streamText += evt.textDelta;
                  }
                  streamPhase = 'streaming';
                  scheduleUiFlush();
                }
              } else if (evt.type === 'error') {
                finishReasoning();
                clearStallTimer();
                streamStalled = false;
                streamErrorMsg = evt.error || 'Generation failed';
                notifyGenerationError();
                discardAttemptOutput = Boolean(evt.refusalDetected || evt.emptyResponse);
                resolveDrainRef?.();
              } else if (evt.type === 'done') {
                finishReasoning();
                clearStallTimer();
                streamStalled = false;
                receivedDone = true;
                donePayloadRef = evt;
                streamStatus = null;
                if (evt.streamingTimeout) {
                  streamErrorMsg = evt.error || 'Model output timed out. Partial output has been retained.';
                  notifyGenerationError();
                }
                if (mode === 'image_swipe') { resolveDrainRef?.(); return; }
                if (evt.fallbackInfo) {
                  streamFallbackInfo = evt.fallbackInfo;
                }
                if (evt.worldInfoInfo) {
                  streamWorldInfoInfo = evt.worldInfoInfo;
                }
                if (!streamText && typeof evt.appendedText === 'string' && evt.appendedText) {
                  streamText = evt.appendedText;
                  streamPhase = 'streaming';
                }
                if (
                  !evt.stopped &&
                  !abortCtrl.signal.aborted &&
                  (displayedText.length < streamText.length ||
                    displayedReasoning.length < streamReasoning.length)
                ) {
                  scheduleUiFlush();
                } else {
                  resolveDrainRef?.();
                }
              }
            },
          },
        );

        if (donePayloadRef && latestContextRef.current.selectedCardId === streamCardId
          && latestContextRef.current.activeChatFile === targetFile) {
          if (!donePayloadRef.stopped && !abortCtrl.signal.aborted) {
            await drainCompletePromise;
            if (!errorSoundPlayed && !streamErrorMsg) {
              maybePlayCompletionChime(getCustomizationRuntimeSnapshot()?.chatAndAi);
            }
          }
          if (genRafRef.current) {
            cancelAnimationFrame(genRafRef.current);
            genRafRef.current = null;
          }
          if (latestContextRef.current.selectedCardId === streamCardId
            && latestContextRef.current.activeChatFile === targetFile) {
            applyStreamDonePayload({
              evt: donePayloadRef,
              mode,
              tempStreamId,
              targetMessageIndex,
              baseText,
              streamText,
              streamReasoning,
              streamApiName,
              streamModelName,
              streamFallbackInfo,
              streamWorldInfoInfo,
              isRealCard,
              selectedCardId: streamCardId,
              targetFile,
              mapServerMsgToUi,
              setMessages,
              setChatMetaStats,
              setChatFiles,
              openChatFileWindow,
            });
          }
        }
      } catch (err) {
        if (err?.name !== 'AbortError' && !abortCtrl.signal.aborted) {
          streamErrorMsg = err?.message || 'Connection error during generation';
          notifyGenerationError();
          const activeConnId = apiHubState?.activeConnectionId || '';
          if (activeConnId) {
            try {
              const telState = await fetchConnectionTelemetry(activeConnId);
              if (telState?.connections) {
                setApiHubState(telState);
                const checkedConn = telState.connections.find((c) => c.id === activeConnId);
                if (checkedConn?.health?.state === 'offline') {
                  streamErrorMsg = `${checkedConn.name}: Proxy is unavailable, please try again later.`;
                }
              }
            } catch {
              // Local server or tunnel unreachable — keep original network error message
            }
          }
        }
      } finally {
        finishReasoning();
        unsubscribeVisibility();
        if (
          !receivedDone &&
          !isRealCard &&
          (displayedText || displayedReasoning) &&
          latestContextRef.current.selectedCardId === streamCardId &&
          latestContextRef.current.activeChatFile === targetFile
        ) {
          commitStreamFrame({
            mode,
            tempStreamId,
            targetMessageIndex,
            baseText,
            baseReasoning,
            streamText: displayedText,
            streamReasoning: displayedReasoning,
            reasoningDurationMs: reasoningClock.durationMs,
            streamPhase: null,
            streamStalled: false,
            streamStatus: null,
            streamApiName,
            streamModelName,
            streamFallbackInfo,
            streamWorldInfoInfo,
            activeCharacterName,
            setMessages,
          });
        }
        clearLiveStreamOverlay();
        if (latestContextRef.current.selectedCardId === streamCardId
          && latestContextRef.current.activeChatFile === targetFile) {
          setMessages((previous) => previous.map((message) => message.imageGenerating
            ? { ...message, imageGenerating: false } : message));
          setMessages((previous) => previous.map((message) => message.webFetchActions?.some((action) => action.status === 'reading')
            ? { ...message, webFetchActions: message.webFetchActions.map((action) => action.status === 'reading'
              ? { ...action, status: 'failed', message: 'Reading stopped.' } : action) } : message));
        }
        if (reviewRef.current?.requestId === requestId) { reviewRef.current = null; setImageReview(null); }
        clearStallTimer();
        if (genRafRef.current) {
          cancelAnimationFrame(genRafRef.current);
          genRafRef.current = null;
        }
        if (genRequestIdRef.current === requestId) genRequestIdRef.current = '';
        if (genAbortRef.current === abortCtrl) genAbortRef.current = null;
        if (activeStreamCardRef.current === streamCardId) { activeStreamCardRef.current = ''; activeStreamChatRef.current = ''; }
        setIsGenerating(false);
        if (latestContextRef.current.selectedCardId === streamCardId
          && latestContextRef.current.activeChatFile === targetFile) {
          await recoverPostStreamState({
            streamErrorMsg,
            discardAttemptOutput,
            preStreamSnapshot,
            receivedDone,
            mode,
            streamText,
            tempStreamId,
            isRealCard,
            selectedCardId: streamCardId,
            targetFile,
            setGenerationError,
            setMessages,
            setChatFiles: (files) => {
              if (latestContextRef.current.selectedCardId === streamCardId) {
                setChatFiles(files);
              }
            },
            openChatFileWindow,
          });
        }
      }
    },
    [
      activeChatFile,
      selectedCardId,
      isGroup,
      activeCharacterName,
      activeCardFull,
      activePersonaAvatar,
      messages,
      activeOpenaiDoc,
      apiHubState,
      setApiHubState,
      setMessages,
      setChatMetaStats,
      setChatFiles,
      mapServerMsgToUi,
      openChatFileWindow,
    ],
  );

  const retryLastGeneration = useCallback(() => {
    if (!lastGenRequestRef.current || isGenerating
      || lastGenRequestRef.current.cardId !== selectedCardId
      || lastGenRequestRef.current.targetFile !== activeChatFile) return;
    startGenerationStream(lastGenRequestRef.current);
  }, [isGenerating, selectedCardId, activeChatFile, startGenerationStream]);

  return {
    imageReview,
    imageReviewBusy,
    respondImageReview,
    isGenerating,
    generationError,
    setGenerationError,
    dismissGenerationError,
    generationNotice,
    dismissGenerationNotice,
    stopGeneration,
    stopSelectedGeneration,
    startGenerationStream,
    retryLastGeneration,
  };
}




