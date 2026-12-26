import { randomUUID } from 'node:crypto';
import {
  getApiHubState,
  resolveActiveGenerationTarget,
  verifyConnectionOnlineStatus,
} from './apiHubStore.js';
import { prepareChatPrompt, finalizeChatPrompt } from './promptCompiler.js';
import { regenerationLimit } from '../../src/core/decisionTree.js';
import { readDecisionTree, runDecisionTree, warnDecision } from './decisionTree.js';
import { decide } from './decisions.js';

import {
  resolveChatFilePath,
  readParsedJsonlChat,
} from './chatStore.js';
import { resolveModelCapabilities } from './modelCapabilities.js';
import { readRefusalCatcherConfig } from './refusalStore.js';
import { estimateTokens } from './macroResolver.js';
import {
  recordConsoleLog,
  updateConsoleLog,
  resolveStreamingLogState,
  maskUrlSecrets,
  extractWireMessagesForLog,
  extractWireSamplersForLog,
} from './consoleLogger.js';
import {
  detectRefusalInHead,
  detectRefusalInReasoningHeadings,
  startsWithRpMarker,
  formatRefusalErrorMessage,
  formatReasoningRefusalErrorMessage,
  formatFilterRefusalErrorMessage,
  buildFallbackRedirectInfo,
  formatAllModelsRefusedMessage,
} from '../../src/core/refusal/refusalEngine.js';
import {
  createInlineThinkSplitter,
  countNormalizedLines,
} from './llmReasoningParser.js';
import {
  buildProviderRequestPayload,
  isGeminiFlexPayload,
  openUpstreamStreamWithFailover,
  readUpstreamSseBody,
  resolveRequestUrlForTarget,
} from './llmProviderAdapters.js';
import {
  cleanStreamResponse,
  finalizeAndPersistStreamResponse,
} from './llmResponsePersistence.js';

export { createInlineThinkSplitter };


async function executeSingleTargetAttempt({
  target,
  compiled,
  normalizedMode,
  resolvedIdx,
  baseContinueText,
  refusalConfig,
  signal,
  onEvent,
}) {
  const caps = resolveModelCapabilities({
    modelId: target.upstreamModelId,
    protocol: target.protocol,
    routeId: target.routeId,
    connectionType: target.connectionType,
  });
  const isCont = normalizedMode === 'continue';

  const payload = buildProviderRequestPayload(target, compiled, caps, isCont);

  const wireMessages = extractWireMessagesForLog(target.protocol, payload);
  const wireSamplers = extractWireSamplersForLog(payload);
  const wireTotalTokens = wireMessages.reduce((sum, m) => sum + (m.tokens || 0), 0);
  const compiledBlocks = Array.isArray(compiled.messages)
    ? compiled.messages.map((m, idx) => ({
        index: idx,
        role: m.role || 'system',
        label: m.label || m.source || `Block #${idx + 1}`,
        source: m.source || '',
        tokens: m.tokens || estimateTokens(m.content || ''),
        chars: String(m.content || '').length,
        images: Array.isArray(m.images) ? m.images.length : 0,
      }))
    : [];

  const resolvedEndpointUrl = resolveRequestUrlForTarget(target, payload);
  const clientStreamEnabled = compiled.samplers.stream !== false;
  const upstreamStreamEnabled = payload?._upstreamStream !== false && payload?.stream !== false;
  const requestedModel = target.upstreamModelId || target.modelName || target.modelId || '';
  const initialStreamingState = resolveStreamingLogState({
    clientStream: clientStreamEnabled,
    upstreamStream: upstreamStreamEnabled,
    status: 'in_progress',
  });
  const streamBadgeLabel =
    initialStreamingState.modeKey === 'on'
      ? 'STREAM: ON'
      : initialStreamingState.modeKey === 'off_sse'
        ? 'STREAM: OFF (SSE)'
        : 'STREAM: OFF (NO-SSE)';
  const streamBadgeTone = initialStreamingState.modeKey === 'on' ? 'ok' : 'warn';

  const buildPromptBadges = (
    status = 'in_progress',
    detectedModel = null,
    actualServiceTier = null,
  ) => {
    const requestedFlex =
      isGeminiFlexPayload(payload) || payload?._requestedGeminiServiceTier === 'flex';
    const flexFellBack =
      Boolean(payload?._flexFallbackReason) ||
      (requestedFlex && Boolean(actualServiceTier) && actualServiceTier !== 'flex');

    return [
      { label: normalizedMode.toUpperCase(), tone: 'accent' },
      { label: target.protocol.toUpperCase(), tone: 'neutral' },
      { label: streamBadgeLabel, tone: streamBadgeTone },
      {
        label:
          status === 'finished'
            ? 'FINISHED'
            : status === 'stopped'
              ? 'STOPPED'
              : status === 'error'
                ? 'FAILED'
                : 'IN PROGRESS',
        tone:
          status === 'finished'
            ? 'ok'
            : status === 'error'
              ? 'danger'
              : status === 'stopped'
                ? 'warn'
                : 'accent',
      },
      ...(detectedModel && detectedModel !== requestedModel
        ? [{ label: `ACTUAL: ${detectedModel}`, tone: 'accent' }]
        : []),
      ...(requestedFlex
        ? [
            flexFellBack
              ? { label: 'FLEX → STANDARD', tone: 'warn' }
              : { label: 'FLEX -50%', tone: 'ok' },
          ]
        : []),
      { label: `~${wireTotalTokens} tok`, tone: 'neutral' },
      ...(savedHistoryTok > 0
        ? [{ label: `Saved ${savedHistoryTok} tok`, tone: 'ok' }]
        : []),
    ];
  };

  const savedHistoryTok = Number(compiled.stats?.historyTokensSaved) || 0;
  const promptLogEntry = recordConsoleLog({
    category: 'prompt',
    level: 'info',
    scope: 'LLM Request',
    title: `Generating ${normalizedMode.toUpperCase()} via ${target.connectionName} → ${target.modelName}`,
    summary: `${wireMessages.length} wire turns (~${wireTotalTokens} tok${savedHistoryTok > 0 ? `, saved ~${savedHistoryTok} tok via regex/recap` : ''}) • Streaming: ${initialStreamingState.modeLabel} • Preset "${compiled.presetName || 'Default'}"`,
    badges: buildPromptBadges('in_progress', null),
    details: {
      endpoint: maskUrlSecrets(resolvedEndpointUrl || ''),
      protocol: target.protocol,
      connectionName: target.connectionName,
      modelId: target.upstreamModelId,
      modelName: target.modelName,
      requestedModel,
      respondedModel: null,
      streaming: initialStreamingState,
      mode: normalizedMode,
      character: compiled.charName,
      user: compiled.userName,
      presetName: compiled.presetName || 'Default',
      totalTokens: wireTotalTokens,
      promptStats: compiled.stats || null,
      wireSamplers,
      compiledSamplers: compiled.samplers,
      compiledBlocks,
      messages: wireMessages,
      rawPayload: payload,
    },
  });

  // Separate live status block in App Console (Windows console already prints this at the end of Prompt)
  recordConsoleLog({
    category: 'system',
    level: 'info',
    scope: 'Stream Status',
    title: initialStreamingState.statusText,
    summary: `Requested: ${requestedModel} • Streaming: ${initialStreamingState.modeLabel}`,
    badges: [
      { label: 'IN PROGRESS', tone: 'accent' },
      { label: streamBadgeLabel, tone: streamBadgeTone },
    ],
    silentTerminal: true,
  });

  const prefillPrefix =
    target.protocol === 'anthropic' &&
    caps.allowTrailingAssistant &&
    compiled.assistantPrefill &&
    !isCont
      ? `${compiled.assistantPrefill}`
      : '';

  const showThoughts = compiled.samplers.show_thoughts !== false;
  const refusalStreamHoldActive =
    Boolean(refusalConfig.enabled) &&
    refusalConfig.bannedPhrases.length > 0 &&
    clientStreamEnabled;

  let detectedRespondedModel = null;
  let detectedServiceTier = null;
  let promptStatusFinalized = false;
  const finalizePromptStatus = (statusKey, { emitAppStreamEvent = true } = {}) => {
    if (promptStatusFinalized) return;
    promptStatusFinalized = true;
    const nextStreaming = resolveStreamingLogState({
      clientStream: clientStreamEnabled,
      upstreamStream: upstreamStreamEnabled,
      status: statusKey,
    });
    updateConsoleLog(promptLogEntry.id, {
      badges: buildPromptBadges(statusKey, detectedRespondedModel, detectedServiceTier),
      detailsPatch: {
        respondedModel: detectedRespondedModel || null,
        streaming: nextStreaming,
        wireSamplers: extractWireSamplersForLog(payload),
        ...(payload?._flexFallbackReason
          ? { flexFallbackReason: payload._flexFallbackReason }
          : {}),
      },
    });
    if (emitAppStreamEvent) {
      recordConsoleLog({
        category: 'system',
        level: statusKey === 'error' ? 'error' : statusKey === 'stopped' ? 'warn' : 'success',
        scope: 'Stream Status',
        title:
          statusKey === 'finished' || statusKey === 'stopped' || statusKey === 'error'
            ? statusKey === 'finished'
              ? 'streaming request finished'
              : `${nextStreaming.statusText} (streaming request finished)`
            : 'streaming request finished',
        summary: `Requested: ${requestedModel} • Responded: ${detectedRespondedModel || '(not reported by provider)'} • Streaming: ${nextStreaming.modeLabel}`,
        badges: [
          {
            label:
              statusKey === 'stopped'
                ? 'STOPPED'
                : statusKey === 'error'
                  ? 'FAILED'
                  : 'FINISHED',
            tone:
              statusKey === 'error'
                ? 'danger'
                : statusKey === 'stopped'
                  ? 'warn'
                  : 'ok',
          },
          { label: streamBadgeLabel, tone: streamBadgeTone },
        ],
        silentTerminal: true,
      });
    }
  };

  const streamAbortCtrl = new AbortController();
  const forwardExternalAbort = () => {
    if (!streamAbortCtrl.signal.aborted) {
      streamAbortCtrl.abort();
    }
  };
  if (signal) {
    if (signal.aborted) {
      streamAbortCtrl.abort();
    } else {
      signal.addEventListener('abort', forwardExternalAbort, { once: true });
    }
  }

  onEvent({
    type: 'phase',
    phase: 'waiting',
    streaming: clientStreamEnabled,
  });

  const connectStartMs = performance.now();
  let res;
  let onExternalAbort;
  try {
    const opened = await openUpstreamStreamWithFailover(
      target,
      payload,
      streamAbortCtrl.signal,
      compiled.samplers.custom_include_headers,
    );
    res = opened.res;
    onExternalAbort = opened.onExternalAbort;
    if (payload?._flexFallbackReason) {
      updateConsoleLog(promptLogEntry.id, {
        badges: buildPromptBadges('in_progress', detectedRespondedModel, 'standard'),
        detailsPatch: {
          wireSamplers: extractWireSamplersForLog(payload),
          flexFallbackReason: payload._flexFallbackReason,
        },
      });
      recordConsoleLog({
        category: 'system',
        level: 'warn',
        scope: 'Gemini Service Tier',
        title: `Flex tier rejected by ${target.connectionName} → automatically retried on Standard tier`,
        summary: payload._flexFallbackReason,
        badges: [
          { label: 'FLEX → STANDARD', tone: 'warn' },
          { label: target.modelName, tone: 'neutral' },
        ],
      });
    }
  } catch (err) {
    if (signal) signal.removeEventListener('abort', forwardExternalAbort);
    if (err?.name === 'AbortError' || signal?.aborted) {
      const waitMs = Math.max(1, Math.round(performance.now() - connectStartMs));
      finalizePromptStatus('stopped');
      recordConsoleLog({
        category: 'output',
        level: 'warn',
        scope: 'LLM Output',
        title: `Generation stopped before first token (${target.modelName})`,
        summary: `Aborted by user after ${waitMs}ms while waiting for ${target.connectionName}`,
        badges: [
          { label: 'STOPPED', tone: 'warn' },
          { label: `${waitMs}ms`, tone: 'neutral' },
        ],
        details: {
          status: 'stopped',
          connectionName: target.connectionName,
          modelName: target.modelName,
          requestedModel,
          respondedModel: detectedRespondedModel || null,
          streaming: resolveStreamingLogState({
            clientStream: clientStreamEnabled,
            upstreamStream: upstreamStreamEnabled,
            status: 'stopped',
          }),
          wireSamplers,
          compiledSamplers: compiled.samplers,
          mode: normalizedMode,
          durationMs: waitMs,
          ttftMs: null,
          outputTokens: 0,
          reasoning: '',
          response: '',
        },
      });
      return {
        abortedBeforeStart: true,
        abortedPayload: {
          type: 'done',
          mode: normalizedMode,
          stopped: true,
          text: normalizedMode === 'continue' ? baseContinueText : '',
          appendedText: '',
          reasoning: '',
          durationMs: Math.max(1, Math.round(performance.now() - connectStartMs)),
          reasoningDurationMs: null,
          api: target.connectionName,
          model: target.modelName,
          requestedModel,
          respondedModel: detectedRespondedModel || null,
          totalMessages: null,
          message: null,
          hub: getApiHubState(),
        },
      };
    }
    finalizePromptStatus('error');
    if (err?.filterBlock && refusalConfig.enabled) {
      const refusalErr = new Error(formatFilterRefusalErrorMessage(err.filterBlock));
      refusalErr.refusalDetected = true;
      refusalErr.matchedFilter = err.filterBlock;
      refusalErr.rawError = err.message || '';
      throw refusalErr;
    }
    throw err;
  }

  const genStartedIso = new Date().toISOString();
  const genStartMs = performance.now();
  let firstChunkMs = null;
  let reasoningStartMs = null;
  let reasoningEndMs = null;
  let generatedText = prefillPrefix;
  let modelGeneratedText = '';
  let continuePostfixPending =
    isCont && baseContinueText.length > 0
      ? String(compiled.samplers.continue_postfix ?? ' ')
      : '';
  let generatedReasoning = '';
  let checkedReasoningLineCount = 0;
  let finalizedReasoningCheck = false;
  let stoppedByUser = false;
  let incomplete = false;
  let notifiedGeneratingPhase = false;
  let caughtRefusal = null;
  let rpBypassConfirmed = false;
  let gateReleased = !refusalStreamHoldActive;
  let bufferedStreamDelta = refusalStreamHoldActive ? prefillPrefix : '';
  let gateTimer = null;

  const clearGateTimer = () => {
    if (gateTimer !== null) {
      clearTimeout(gateTimer);
      gateTimer = null;
    }
  };

  const flushGateBufferNow = () => {
    clearGateTimer();
    gateReleased = true;
    if (bufferedStreamDelta && clientStreamEnabled) {
      const out = bufferedStreamDelta;
      bufferedStreamDelta = '';
      onEvent({ type: 'delta', textDelta: out });
    }
  };

  const triggerRefusalAbort = (match) => {
    if (caughtRefusal) return;
    caughtRefusal = match;
    clearGateTimer();
    if (!streamAbortCtrl.signal.aborted) {
      streamAbortCtrl.abort();
    }
  };

  const releaseRefusalGateIfSafe = () => {
    clearGateTimer();
    if (gateReleased || caughtRefusal) return;
    const match = detectRefusalInHead(modelGeneratedText, refusalConfig);
    if (match) {
      triggerRefusalAbort(match);
      return;
    }
    flushGateBufferNow();
  };

  const notifyGeneratingPhaseOnce = () => {
    if (notifiedGeneratingPhase) return;
    notifiedGeneratingPhase = true;
    onEvent({
      type: 'phase',
      phase: 'generating',
      streaming: clientStreamEnabled,
    });
  };

  onEvent({
    type: 'start',
    mode: normalizedMode,
    targetMessageIndex: resolvedIdx,
    baseText: baseContinueText,
    streaming: clientStreamEnabled,
    api: target.connectionName,
    model: target.modelName,
    modelId: target.modelId,
    protocol: target.protocol,
    charName: compiled.charName,
    promptStats: compiled.stats,
    worldInfoInfo: compiled.worldInfoInfo || null,
  });

  const respContentType = String(res.headers.get('content-type') || '').toLowerCase();
  if (!clientStreamEnabled && !respContentType.includes('text/event-stream')) {
    notifyGeneratingPhaseOnce();
  }

  if (prefillPrefix && clientStreamEnabled && gateReleased) {
    onEvent({ type: 'delta', textDelta: prefillPrefix });
  }

  const emitReasoning = (rDelta) => {
    if (!rDelta || caughtRefusal) return;
    if (firstChunkMs === null) {
      firstChunkMs = Math.max(1, Math.round(performance.now() - connectStartMs));
    }
    if (reasoningStartMs === null) reasoningStartMs = performance.now();
    reasoningEndMs = performance.now();
    generatedReasoning += rDelta;

    if (refusalConfig.enabled) {
      const startLineIndex = Math.max(0, checkedReasoningLineCount - 1);
      const headingHit = detectRefusalInReasoningHeadings(generatedReasoning, {
        startLineIndex,
        allowFinalAtxWithoutNewline: false,
      });
      if (headingHit) {
        triggerRefusalAbort(headingHit);
        return;
      }
      checkedReasoningLineCount = countNormalizedLines(generatedReasoning);
    }

    if (clientStreamEnabled && showThoughts) {
      onEvent({ type: 'delta', reasoningDelta: rDelta });
    } else {
      notifyGeneratingPhaseOnce();
    }
  };

  const emitText = (tDelta) => {
    if (!tDelta || caughtRefusal) return;
    if (firstChunkMs === null) {
      firstChunkMs = Math.max(1, Math.round(performance.now() - connectStartMs));
    }
    if (reasoningStartMs !== null && reasoningEndMs === null) {
      reasoningEndMs = performance.now();
    }
    if (!finalizedReasoningCheck && generatedReasoning && refusalConfig.enabled) {
      finalizedReasoningCheck = true;
      const headingHit = detectRefusalInReasoningHeadings(generatedReasoning, {
        startLineIndex: Math.max(0, checkedReasoningLineCount - 1),
        allowFinalAtxWithoutNewline: true,
      });
      if (headingHit) {
        triggerRefusalAbort(headingHit);
        return;
      }
    }
    let effectiveDelta = tDelta;
    if (continuePostfixPending) {
      const sep = continuePostfixPending;
      continuePostfixPending = '';
      if (!baseContinueText.endsWith(sep) && !/^\s/.test(effectiveDelta)) {
        effectiveDelta = `${sep}${effectiveDelta}`;
      }
    }

    modelGeneratedText += tDelta;
    generatedText += effectiveDelta;

    if (!rpBypassConfirmed && startsWithRpMarker(modelGeneratedText)) {
      rpBypassConfirmed = true;
    }

    if (
      !rpBypassConfirmed &&
      refusalConfig.enabled &&
      modelGeneratedText.length <= refusalConfig.headWindowChars + 120
    ) {
      const match = detectRefusalInHead(modelGeneratedText, refusalConfig);
      if (match) {
        triggerRefusalAbort(match);
        return;
      }
    }

    if (clientStreamEnabled) {
      if (!gateReleased) {
        bufferedStreamDelta += effectiveDelta;
        if (rpBypassConfirmed) {
          flushGateBufferNow();
          return;
        }
        notifyGeneratingPhaseOnce();
        if (gateTimer === null) {
          if (refusalConfig.delayMs <= 0) {
            releaseRefusalGateIfSafe();
          } else {
            gateTimer = setTimeout(releaseRefusalGateIfSafe, refusalConfig.delayMs);
          }
        }
      } else {
        onEvent({ type: 'delta', textDelta: effectiveDelta });
      }
    } else {
      notifyGeneratingPhaseOnce();
    }
  };

  const inlineSplitter = createInlineThinkSplitter({
    onReasoning: emitReasoning,
    onText: emitText,
  });

  let tokenUsage = null;
  try {
    const outcome = await readUpstreamSseBody({
      res,
      protocol: target.protocol,
      signal: streamAbortCtrl.signal,
      emitReasoning,
      inlineSplitter,
      breakpointsInjected: Number(payload?._cacheBreakpointsCount) || 0,
      onModelDetected: (modelStr) => {
        if (!modelStr || modelStr === detectedRespondedModel) return;
        detectedRespondedModel = modelStr;
        updateConsoleLog(promptLogEntry.id, {
          badges: buildPromptBadges('in_progress', detectedRespondedModel),
          detailsPatch: {
            respondedModel: detectedRespondedModel,
          },
        });
      },
    });
    if (outcome.respondedModel) {
      detectedRespondedModel = outcome.respondedModel;
    }
    tokenUsage = outcome.tokenUsage || null;
    if (tokenUsage?.serviceTier) {
      detectedServiceTier = tokenUsage.serviceTier;
    }
    stoppedByUser = Boolean(outcome.stoppedByUser && !caughtRefusal && signal?.aborted);
  } catch (streamErr) {
    if (caughtRefusal) {
      // Handled right after finally so nothing is persisted
    } else if (streamErr?.filterBlock && refusalConfig.enabled) {
      caughtRefusal = {
        matchedFilter: streamErr.filterBlock,
        rawError: streamErr.message || '',
      };
    } else if (streamErr?.name === 'AbortError' || signal?.aborted) {
      stoppedByUser = true;
    } else if (!generatedText.trim()) {
      finalizePromptStatus('error');
      const check = await verifyConnectionOnlineStatus(target.connectionId).catch(() => null);
      if (check?.isOffline) {
        const offlineErr = new Error(
          `${target.connectionName}: Proxy is unavailable, please try again later.`,
        );
        offlineErr.proxyOffline = true;
        offlineErr.connectionId = target.connectionId;
        offlineErr.connectionName = target.connectionName;
        offlineErr.cause = streamErr;
        throw offlineErr;
      }
      throw streamErr;
    } else {
      incomplete = true;
    }
  } finally {
    clearGateTimer();
    inlineSplitter.finish();
    streamAbortCtrl.signal.removeEventListener('abort', onExternalAbort);
    if (signal) signal.removeEventListener('abort', forwardExternalAbort);
  }

  stoppedByUser ||= Boolean(signal?.aborted && !caughtRefusal);
  if (!caughtRefusal && !stoppedByUser && refusalConfig.enabled && generatedReasoning) {
    caughtRefusal = detectRefusalInReasoningHeadings(generatedReasoning, {
      startLineIndex: Math.max(0, checkedReasoningLineCount - 1),
      allowFinalAtxWithoutNewline: true,
    });
  }

  if (!caughtRefusal && !stoppedByUser && !rpBypassConfirmed && refusalConfig.enabled) {
    caughtRefusal = detectRefusalInHead(modelGeneratedText, refusalConfig);
  }

  if (caughtRefusal) {
    finalizePromptStatus('error');
    const refusalErr = new Error(
      caughtRefusal.matchedFilter
        ? formatFilterRefusalErrorMessage(caughtRefusal.matchedFilter)
        : caughtRefusal.matchedHeading
          ? formatReasoningRefusalErrorMessage(
              caughtRefusal.matchedHeading,
              caughtRefusal.matchedHeadingKeyword,
            )
          : formatRefusalErrorMessage(caughtRefusal.matchedPhrase),
    );
    refusalErr.refusalDetected = true;
    if (caughtRefusal.matchedFilter) {
      refusalErr.matchedFilter = caughtRefusal.matchedFilter;
    }
    if (caughtRefusal.matchedHeading) {
      refusalErr.matchedHeading = caughtRefusal.matchedHeading;
    }
    if (caughtRefusal.matchedHeadingKeyword) {
      refusalErr.matchedHeadingKeyword = caughtRefusal.matchedHeadingKeyword;
    }
    if (caughtRefusal.matchedPhrase) {
      refusalErr.matchedPhrase = caughtRefusal.matchedPhrase;
    }
    if (caughtRefusal.rawError) {
      refusalErr.rawError = caughtRefusal.rawError;
    }
    throw refusalErr;
  }

  if (clientStreamEnabled && !gateReleased && bufferedStreamDelta) {
    flushGateBufferNow();
  }

  const finalStatusKey = stoppedByUser ? 'stopped' : incomplete ? 'error' : 'finished';
  finalizePromptStatus(finalStatusKey);

  const genFinishedIso = new Date().toISOString();
  const durationMs = Math.max(1, Math.round(performance.now() - genStartMs));
  const reasoningDurationMs =
    reasoningStartMs !== null
      ? Math.max(1, Math.round((reasoningEndMs || performance.now()) - reasoningStartMs))
      : null;

  return {
    abortedBeforeStart: false,
    stoppedByUser,
    incomplete,
    hasModelText: Boolean(modelGeneratedText.trim()),
    generatedText,
    generatedReasoning,
    genStartedIso,
    genFinishedIso,
    durationMs,
    ttftMs: firstChunkMs,
    reasoningDurationMs,
    tokenUsage,
    requestedModel,
    respondedModel: detectedRespondedModel || null,
    streaming: resolveStreamingLogState({
      clientStream: clientStreamEnabled,
      upstreamStream: upstreamStreamEnabled,
      status: finalStatusKey,
    }),
    wireSamplers,
    compiledSamplers: compiled.samplers,
  };
}

export async function streamChatGeneration({
  characterAvatar = '',
  cardOverride = null,
  chatFileName = '',
  messagesOverride = null,
  presetOverride = null,
  personaAvatar = '',
  mode = 'reply',
  targetMessageIndex = null,
  connectionId = '',
  modelId = '',
  persist = true,
  signal = null,
  onEvent = () => {},
} = {}) {
  const primaryTarget = resolveActiveGenerationTarget({ connectionId, modelId });
  const normalizedMode = ['reply', 'swipe', 'continue'].includes(mode) ? mode : 'reply';

  let resolvedIdx =
    targetMessageIndex !== null && targetMessageIndex !== undefined
      ? Number(targetMessageIndex)
      : null;

  let baseContinueText = '';
  if (
    characterAvatar &&
    chatFileName &&
    (normalizedMode === 'swipe' || normalizedMode === 'continue')
  ) {
    const resolved = resolveChatFilePath(characterAvatar, chatFileName, false);
    const parsed = readParsedJsonlChat(resolved.filePath);
    if (parsed && Array.isArray(parsed.messages) && parsed.messages.length > 0) {
      if (resolvedIdx === null || resolvedIdx < 0 || resolvedIdx >= parsed.messages.length) {
        resolvedIdx = parsed.messages.length - 1;
      }
      if (normalizedMode === 'continue') {
        const targetMsg = parsed.messages[resolvedIdx];
        const sw = Array.isArray(targetMsg?.swipes) ? targetMsg.swipes : null;
        const sId = Number(targetMsg?.swipe_id ?? 0);
        baseContinueText =
          sw && sw[sId] !== undefined ? String(sw[sId]) : String(targetMsg?.mes ?? '');
      }
    }
  }

  const prepare = (targetModel) => prepareChatPrompt({
    characterAvatar,
    cardOverride,
    chatFileName,
    messagesOverride,
    presetOverride,
    personaAvatar,
    continueMode: normalizedMode === 'continue',
    generationType: normalizedMode === 'reply' ? 'normal' : normalizedMode,
    historyEndExclusiveIndex: normalizedMode === 'swipe' ? resolvedIdx : null,
    targetModel,
  });

  let injections = new Map();
  async function evaluate(config, context) {
    const next = new Map(injections);
    const decision = await runDecisionTree({
      config, context, signal,
      decide: (body, signal) => decide(body, signal, primaryTarget, headers),
      onPrompt: ({ role, depth, content, ttl }) => {
        const key = JSON.stringify([role, depth, content, ttl]);
        if (next.has(key)) return;
        const prompt = { id: randomUUID(), role, depth, content, ttl };
        next.set(key, prompt);
        onEvent({ type: 'decision_prompt', prompt });
      },
    });
    injections = next;
    return decision;
  }

  const canDecide = persist && characterAvatar && chatFileName;
  let activeTarget = primaryTarget;
  const prepared = prepare(activeTarget);
  const headers = String(prepared.oaiData.custom_include_headers || '');
  if (canDecide && normalizedMode === 'reply') {
    const { before } = readDecisionTree();
    if (before?.enabled) {
      try {
        await evaluate(before, prepared.macroCtx);
      } catch (error) {
        if (signal?.aborted || error?.name === 'AbortError') throw error;
        warnDecision('Before reply decision failed. Continue generation.');
      }
      signal?.throwIfAborted();
    }
  }
  const compile = (input) => finalizeChatPrompt(input, [...injections.values()]);
  let activeCompiled = compile(prepared);
  const refusalConfig = readRefusalCatcherConfig();
  const attempt = (target, compiled) => executeSingleTargetAttempt({
    target, compiled, normalizedMode, resolvedIdx, baseContinueText,
    refusalConfig, signal, onEvent,
  });
  let fallbackInfo = null;
  let attemptResult;

  try {
    attemptResult = await attempt(activeTarget, activeCompiled);
  } catch (primaryErr) {
    const canFallback =
      Boolean(primaryErr?.refusalDetected) &&
      !signal?.aborted &&
      Boolean(refusalConfig.enabled) &&
      Boolean(refusalConfig.fallbackEnabled) &&
      Boolean(refusalConfig.fallbackConnectionId || refusalConfig.fallbackModelId);

    if (!canFallback) {
      recordConsoleLog({
        category: 'error',
        level: 'error',
        scope: 'LLM Error',
        title: primaryErr?.refusalDetected
          ? `Refusal intercepted on ${primaryTarget.modelName}`
          : `Generation failed on ${primaryTarget.connectionName} → ${primaryTarget.modelName}`,
        summary: primaryErr?.message || 'Upstream generation failed',
        badges: [
          ...(primaryErr?.httpStatus ? [{ label: `HTTP ${primaryErr.httpStatus}`, tone: 'danger' }] : []),
          ...(primaryErr?.refusalDetected ? [{ label: 'REFUSAL', tone: 'warn' }] : []),
        ],
        details: {
          connectionName: primaryTarget.connectionName,
          modelName: primaryTarget.modelName,
          httpStatus: primaryErr?.httpStatus || null,
          errorBody: primaryErr?.bodyJson || null,
          meta: primaryErr?.matchedPhrase
            ? { matchedPhrase: primaryErr.matchedPhrase }
            : primaryErr?.matchedFilter
              ? { matchedFilter: primaryErr.matchedFilter }
              : null,
        },
      });
      throw primaryErr;
    }

    const fallbackTarget = resolveActiveGenerationTarget({
      connectionId: refusalConfig.fallbackConnectionId,
      modelId: refusalConfig.fallbackModelId,
    });

    const pendingFallbackInfo = buildFallbackRedirectInfo({
      primaryTarget,
      fallbackTarget,
      primaryErr,
    });

    recordConsoleLog({
      category: 'system',
      level: 'warn',
      scope: 'Refusal Catcher',
      title: `Refusal intercepted on ${primaryTarget.modelName} → Redirecting to ${fallbackTarget.modelName}`,
      summary: primaryErr?.message || 'Redirecting to uncensored fallback target',
      badges: [
        { label: 'FALLBACK', tone: 'warn' },
        { label: fallbackTarget.modelName, tone: 'accent' },
      ],
      details: {
        fromConnection: primaryTarget.connectionName,
        fromModel: primaryTarget.modelName,
        toConnection: fallbackTarget.connectionName,
        toModel: fallbackTarget.modelName,
        reason: primaryErr?.message || '',
      },
    });

    onEvent({
      type: 'fallback_reset',
      fromApi: primaryTarget.connectionName,
      fromModel: primaryTarget.modelName,
      toApi: fallbackTarget.connectionName,
      toModel: fallbackTarget.modelName,
      fallbackInfo: pendingFallbackInfo,
    });

    try {
      const fallbackCompiled = compile(prepare(fallbackTarget));
      attemptResult = await attempt(fallbackTarget, fallbackCompiled);
      activeTarget = fallbackTarget;
      activeCompiled = fallbackCompiled;
      fallbackInfo = pendingFallbackInfo;
    } catch (fallbackErr) {
      if (fallbackErr?.refusalDetected) {
        const allErr = new Error(
          formatAllModelsRefusedMessage(primaryTarget.modelName, fallbackTarget.modelName),
        );
        allErr.refusalDetected = true;
        allErr.allModelsRefused = true;
        recordConsoleLog({
          category: 'error',
          level: 'error',
          scope: 'Refusal Catcher',
          title: `Both primary (${primaryTarget.modelName}) and fallback (${fallbackTarget.modelName}) refused`,
          summary: allErr.message,
          badges: [{ label: 'ALL REFUSED', tone: 'danger' }],
        });
        throw allErr;
      }
      recordConsoleLog({
        category: 'error',
        level: 'error',
        scope: 'LLM Error',
        title: `Fallback generation failed on ${fallbackTarget.connectionName} → ${fallbackTarget.modelName}`,
        summary: fallbackErr?.message || 'Fallback target failed',
        details: {
          connectionName: fallbackTarget.connectionName,
          modelName: fallbackTarget.modelName,
          httpStatus: fallbackErr?.httpStatus || null,
          errorBody: fallbackErr?.bodyJson || null,
        },
      });
      throw fallbackErr;
    }
  }

  if (attemptResult.abortedBeforeStart) {
    onEvent(attemptResult.abortedPayload);
    return attemptResult.abortedPayload;
  }

  const isComplete = (result) => !signal?.aborted && !result.abortedBeforeStart &&
    !result.stoppedByUser && !result.incomplete && result.hasModelText;
  const clean = (result, compiled) => cleanStreamResponse({
    attemptResult: result, characterAvatar, cardOverride, presetOverride,
    compiled, normalizedMode,
  });
  let cleanedResponse = clean(attemptResult, activeCompiled);
  let usedInReply = new Set(injections.keys());
  let retries = 0;
  while (canDecide && isComplete(attemptResult) &&
      cleanedResponse.finalCleanText.trim()) {
    const lastMessage = baseContinueText + cleanedResponse.finalCleanText;
    let decision;
    try {
      decision = await evaluate(readDecisionTree(), {
        ...activeCompiled.macroCtx, lastMessage, lastCharMessage: lastMessage,
      });
    } catch (error) {
      if (!signal?.aborted && error?.name !== 'AbortError') {
        warnDecision('Decision tree failed. Keep the last complete response.');
      }
      break;
    }

    if (!decision.regenerate || signal?.aborted) break;
    if (!decision.yolo && retries >= regenerationLimit) break;

    retries += 1;
    onEvent({ type: 'decision_reset' });
    try {
      signal?.throwIfAborted();
      const compiled = compile(prepare(activeTarget));
      const retry = await attempt(activeTarget, compiled);
      const cleaned = isComplete(retry) && clean(retry, compiled);
      if (cleaned && cleaned.finalCleanText.trim()) {
        attemptResult = retry;
        activeCompiled = compiled;
        cleanedResponse = cleaned;
        if (normalizedMode === 'reply') usedInReply = new Set(injections.keys());
        continue;
      }
    } catch {
      // Discard partial output and restore the last complete reply below.
    }
    if (!signal?.aborted) {
      warnDecision('Regeneration failed. Keep the last complete response.');
    }
    onEvent({ type: 'decision_reset' });
    const { stream, show_thoughts } = activeCompiled.samplers;
    if (stream !== false) {
      onEvent({
        type: 'delta', textDelta: cleanedResponse.finalCleanText,
        ...(show_thoughts !== false && {
          reasoningDelta: cleanedResponse.finalCleanReasoning,
        }),
      });
    }
    break;
  }

  if (signal?.aborted && !attemptResult.stoppedByUser) {
    attemptResult = {
      ...attemptResult, stoppedByUser: true,
      streaming: resolveStreamingLogState({ ...attemptResult.streaming, status: 'stopped' }),
    };
  }

  // Count the saved reply once. Its final evaluation can add unused prompts.
  if (signal?.aborted) injections.clear();
  const ephemeralPrompts = [];
  const expiredPrompts = [];
  for (const [key, prompt] of injections) {
    if (!usedInReply.has(key)) {
      ephemeralPrompts.push(prompt);
    } else if (prompt.ttl === 1) {
      expiredPrompts.push(prompt);
    } else {
      ephemeralPrompts.push({ ...prompt, ttl: prompt.ttl - 1 });
    }
  }

  const saved = await finalizeAndPersistStreamResponse({
    attemptResult,
    characterAvatar,
    cardOverride,
    chatFileName,
    presetOverride,
    compiled: activeCompiled,
    normalizedMode,
    resolvedIdx,
    baseContinueText,
    persist,
    activeTarget,
    fallbackInfo,
    ephemeralPrompts,
    cleanedResponse,
  });

  const donePayload = saved.message && expiredPrompts.length
    ? { ...saved, expiredPrompts } : saved;
  onEvent(donePayload);
  return donePayload;
}





