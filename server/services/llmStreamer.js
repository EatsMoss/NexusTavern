import {
  getApiHubState,
  resolveActiveGenerationTarget,
  verifyConnectionOnlineStatus,
} from './apiHubStore.js';
import { prepareChatPrompt, capturePromptTarget } from './promptPreparation.js';
import { pluginPromptInjections } from './pluginPromptInjections.js';
import { pluginContributions } from './pluginContributions.js';
import { createToolRegistry } from '../../src/core/tools/registry.js';
import { toolsStore } from './toolsStore.js';
import { createReasoningClock } from '../../src/core/messages/reasoningClock.js';
import {
  resolveChatFilePath,
  readParsedJsonlChat,
} from './chatStore.js';
import { getFullCharacterCard } from './cardStore.js';
import { readAutoTitleConfig } from './autoTitleStore.js';
import { resolveModelCapabilities } from './modelCapabilities.js';
import { readRefusalCatcherConfig } from './refusalStore.js';
import { resolveActiveRegexScriptsServer } from './regexStore.js';
import { inspectRefusalTextAfterRegex } from '../../src/core/refusal/refusalTextPipeline.js';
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
  detectRefusalInReasoningHeadings,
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
  readToolArguments,
  NON_STREAM_CONNECT_TIMEOUT_MS,
  isGeminiFlexPayload,
  openUpstreamStreamWithFailover,
  readUpstreamSseBody,
  resolveRequestUrlForTarget,
} from './llmProviderAdapters.js';
import { finalizeAndPersistStreamResponse } from './llmResponsePersistence.js';
import { applyApplicationToolPolicy } from '../../src/core/tools/settings.js';
import { createComfyToolRuntime } from './comfyToolRuntime.js';
import { attachWebFetchRuntime } from './webFetchRuntime.js';
import { attachAssistantAgentRuntime } from './assistantAgentRuntime.js';
import {
  ASSISTANT_DISPLAY_NAME,
  isAssistantAvatar,
  normalizeAgentActivity,
} from '../../src/core/assistant/assistantContracts.js';
import { createToolExecution, sumToolTurnUsage } from './toolExecution.js';
import { createToolCallCollector } from '../../src/core/tools/stream.js';
import { createToolTurnTransport } from './toolTurnTransport.js';
import { streamComfyImageSwipe } from './comfySwipeGeneration.js';
import { resolveComfyTextSwipeImages, applyComfyTextSwipeResults } from '../../src/core/comfyui/textSwipes.js';
import { readCustomizationConfig } from './customizationStore.js';
import { runWithStreamingRetries } from './streamingWaitController.js';
import { rpmRetryController } from './rpmRetryController.js';
import { observePluginChatGeneration } from './pluginGenerationEvents.js';
import {
  evaluateAutoChatTitlePlan,
  createChatTitleStreamFilter,
} from '../../src/core/chats/chatAutoTitle.js';

export { createInlineThinkSplitter };

function stoppedBeforeStartResult({ target, normalizedMode, baseContinueText }, {
  requestedModel = target.upstreamModelId || target.modelId,
  respondedModel = null,
  durationMs = 1,
} = {}) {
  return {
    abortedBeforeStart: true,
    abortedPayload: {
      type: 'done', mode: normalizedMode, stopped: true,
      text: normalizedMode === 'continue' ? baseContinueText : '',
      appendedText: '', reasoning: '', durationMs, reasoningDurationMs: null,
      api: target.connectionName, model: target.modelName, requestedModel,
      respondedModel, totalMessages: null, message: null, hub: getApiHubState(),
    },
  };
}

export async function executeSingleTargetAttempt(options) {
  const scope = JSON.stringify([options.target.connectionId, options.target.upstreamModelId || options.target.modelId]);
  const result = await rpmRetryController.run({ scope, signal: options.signal, onEvent: options.onEvent,
    allowWindow: !(options.compiled.samplers.stream === false && options.compiled.samplers.upstream_non_streaming === true),
    execute: (onProviderProgress) => options.compiled.tool
      ? executeDecisionTool(options)
      : executeWithModelWait({ ...options, onProviderProgress }) });
  if (options.compiled.tool) {
    options.signal?.throwIfAborted();
    return result.args;
  }
  return result?.stoppedBeforeRetry ? stoppedBeforeStartResult(options) : result;
}

async function executeWithModelWait(options) {
  // A deliberately non-streaming provider request retains its existing long wait.
  if (options.compiled.samplers.stream === false && options.compiled.samplers.upstream_non_streaming === true) {
    return executeTargetStream(options);
  }
  const result = await runWithStreamingRetries({
    settings: options.streamingSettings,
    signal: options.signal,
    onEvent: options.onEvent,
    run: ({ signal, wait }) => executeTargetStream({ ...options, signal, wait }),
  });
  return result?.stoppedBeforeRetry ? stoppedBeforeStartResult(options) : result;
}

function resolveTargetCapabilities(target) {
  return resolveModelCapabilities({
    modelId: target.upstreamModelId,
    protocol: target.protocol,
    routeId: target.routeId,
    connectionType: target.connectionType,
    capabilityMode: target.capabilityMode,
  });
}

async function executeDecisionTool({ target, compiled, signal }) {
  const caps = resolveTargetCapabilities(target);
  const payload = buildProviderRequestPayload(target, compiled, caps);
  const deadline = AbortSignal.timeout(NON_STREAM_CONNECT_TIMEOUT_MS);
  const abort = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let opened;
  try {
    opened = await openUpstreamStreamWithFailover(
      target, payload, abort, compiled.samplers.custom_include_headers,
      { serverManagedTimeout: true },
    );
    const result = await opened.res.json();
    return { args: readToolArguments(target.protocol, result, compiled.tool.name) };
  } catch (error) {
    // The transport reports both deadlines and user stops as AbortError.
    abort.throwIfAborted();
    throw error;
  } finally {
    if (opened) abort.removeEventListener('abort', opened.onExternalAbort);
  }
}

async function executeTargetStream({
  target,
  compiled,
  normalizedMode,
  resolvedIdx,
  baseContinueText,
  refusalConfig,
  refusalRegexScripts,
  signal,
  onEvent,
  toolRuntime,
  wait = null,
  onProviderProgress,
  autoTitleEnabled = false,
}) {
  const caps = resolveTargetCapabilities(target);
  const isCont = normalizedMode === 'continue';

  const toolDefinitions = toolRuntime.getDefinitions?.() || toolRuntime.registry.list();
  for (const { name } of toolDefinitions) await toolRuntime.authorize?.(name);
  const payload = buildProviderRequestPayload(target, compiled, caps, isCont);
  applyApplicationToolPolicy(payload, target.protocol, toolDefinitions, toolDefinitions.length > 0);
  applyComfyTextSwipeResults(payload, target.protocol, toolRuntime.textSwipeImages);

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
      pluginTrace: compiled.pluginTrace || [],
      pluginContributions: compiled.pluginContributions || [],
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

  const showThoughts =
    compiled.samplers.show_thoughts !== false && !compiled.samplers.reasoning_hidden;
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
      { serverManagedTimeout: Boolean(wait) },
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
    if (wait?.error && !wait.stoppedByUser) {
      finalizePromptStatus('error');
      throw wait.error;
    }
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
      return stoppedBeforeStartResult({ target, normalizedMode, baseContinueText }, {
        requestedModel, respondedModel: detectedRespondedModel || null,
        durationMs: Math.max(1, Math.round(performance.now() - connectStartMs)),
      });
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
  const reasoningClock = createReasoningClock();
  let generatedText = prefillPrefix;
  let modelGeneratedText = '';
  let continuePostfixPending =
    isCont && baseContinueText.length > 0
      ? String(compiled.samplers.continue_postfix ?? ' ')
      : '';
  let generatedReasoning = '';
  toolRuntime.beginImage = ({ aspectRatio } = {}) => {
    inlineSplitter.finish();
    reasoningClock.stop();
    generatedText = '';
    modelGeneratedText = '';
    bufferedStreamDelta = '';
    onEvent({ type: 'image_start', aspectRatio });
    return { name: compiled.charName, reasoning: generatedReasoning,
      index: normalizedMode === 'continue' || normalizedMode === 'swipe' ? resolvedIdx : undefined,
      newReplySwipe: normalizedMode === 'swipe' };
  };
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

  const inspectResponseText = () => inspectRefusalTextAfterRegex(
    modelGeneratedText,
    refusalConfig,
    refusalRegexScripts,
    { charName: compiled.charName, userName: compiled.userName },
  );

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
      emitClientTextDelta(out);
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
    const { match } = inspectResponseText();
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

  const titleStreamFilter = autoTitleEnabled ? createChatTitleStreamFilter() : null;
  const emitClientTextDelta = (delta) => {
    if (!delta) return;
    if (!titleStreamFilter) {
      onEvent({ type: 'delta', textDelta: delta });
      return;
    }
    const filtered = titleStreamFilter.push(delta);
    if (filtered) {
      onEvent({ type: 'delta', textDelta: filtered });
    }
  };

  let prefillEmitted = false;

  const emitReasoning = (rDelta) => {
    if (!rDelta || caughtRefusal) return;
    if (firstChunkMs === null) {
      firstChunkMs = Math.max(1, Math.round(performance.now() - connectStartMs));
    }
    reasoningClock.start();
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
    if (!prefillEmitted && prefillPrefix && clientStreamEnabled && gateReleased) {
      prefillEmitted = true;
      onEvent({ type: 'delta', textDelta: prefillPrefix });
    }
    if (firstChunkMs === null) {
      firstChunkMs = Math.max(1, Math.round(performance.now() - connectStartMs));
    }
    reasoningClock.stop();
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

    if (refusalConfig.enabled) {
      const { match, rpBypass } = inspectResponseText();
      rpBypassConfirmed = rpBypass;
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
        emitClientTextDelta(effectiveDelta);
      }
    } else {
      notifyGeneratingPhaseOnce();
    }
  };

  const customThinkingTagList = target.customThinkingTags ? [target.customThinkingTags] : [];
  let inlineSplitter = createInlineThinkSplitter({
    onReasoning: emitReasoning,
    onText: emitText,
    customTags: customThinkingTagList,
  });

  let tokenUsage = null;
  try {
    const collector = toolDefinitions.length ? createToolCallCollector(target.protocol) : null;
    let outcome = await readUpstreamSseBody({
      res,
      protocol: target.protocol,
      signal: streamAbortCtrl.signal,
      emitReasoning,
      inlineSplitter,
      onProgress: (kind) => {
        onProviderProgress?.(kind, upstreamStreamEnabled
          && String(res.headers?.get?.('content-type') || '').includes('text/event-stream'));
        wait?.progress(kind);
      },
      onPayload: collector ? (event) => collector.push(event) : undefined,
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
    if (collector && !streamAbortCtrl.signal.aborted) {
      const firstTurn = { ...collector.finish(), ...outcome };
      if (firstTurn.calls.length) wait?.pause();
      const transport = createToolTurnTransport({ target, customHeaders: compiled.samplers.custom_include_headers,
        emitReasoning, pushText: (text) => inlineSplitter.push(text),
        wait,
        onModelDetected: (model) => { detectedRespondedModel = model || detectedRespondedModel; } });
      let first = true;
      const execution = createToolExecution({
        registry: toolRuntime.registry,
        handlers: toolRuntime.handlers,
        authorize: toolRuntime.authorize,
        getDefinitions: toolRuntime.getDefinitions,
        maxCalls: toolRuntime.isAssistantAgent ? 24 : 8,
        maxRounds: toolRuntime.isAssistantAgent ? 12 : 4,
        timeoutMs: 900000,
      });
      const result = await execution.run({
        protocol: target.protocol,
        payload,
        enabled: true,
        signal: streamAbortCtrl.signal,
        stopAfterTools: toolRuntime.stopAfterTools || (() => false),
        requestTurn: async (options) => {
          if (first) { first = false; return firstTurn; }
          inlineSplitter.finish();
          inlineSplitter = createInlineThinkSplitter({
            onReasoning: emitReasoning,
            onText: emitText,
            customTags: customThinkingTagList,
          });
          // Preserve non-enumerable provider transport settings across tool conversation clones.
          for (const key of ['_upstreamStream', '_cacheBreakpointsCount']) {
            if (Object.hasOwn(payload, key)) Object.defineProperty(options.payload, key, { value: payload[key], configurable: true });
          }
          return transport(options);
        } });
      outcome = { ...result.turn, tokenUsage: sumToolTurnUsage([...result.transcript.map((entry) => entry.turn), result.turn]) };
    }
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
    } else if (wait?.error) {
      // The retry controller distinguishes a timeout from Stop and keeps partial output.
      stoppedByUser = true;
    } else if (streamErr?.name === 'AbortError' || signal?.aborted) {
      stoppedByUser = true;
    } else if (streamErr?.upstreamRateLimit || (streamErr?.upstreamRequestBusy && !modelGeneratedText && !generatedReasoning)) {
      finalizePromptStatus('error');
      throw streamErr;
    } else if (toolDefinitions.length || !generatedText.trim()) {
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
    if (titleStreamFilter && clientStreamEnabled && gateReleased && !caughtRefusal) {
      const remaining = titleStreamFilter.flush();
      if (remaining) {
        onEvent({ type: 'delta', textDelta: remaining });
      }
    }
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

  if (!caughtRefusal && !stoppedByUser && refusalConfig.enabled) {
    caughtRefusal = inspectResponseText().match;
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

  if (clientStreamEnabled && !gateReleased && bufferedStreamDelta && (!wait?.error || modelGeneratedText)) {
    flushGateBufferNow();
  }

  const finalStatusKey = wait?.error && !wait.stoppedByUser ? 'error'
    : stoppedByUser ? 'stopped' : incomplete ? 'error' : 'finished';
  finalizePromptStatus(finalStatusKey);

  const genFinishedIso = new Date().toISOString();
  const durationMs = Math.max(1, Math.round(performance.now() - genStartMs));
  reasoningClock.stop();
  const reasoningDurationMs = reasoningClock.durationMs;

  return {
    abortedBeforeStart: false,
    stoppedByUser,
    incomplete,
    generatedText,
    generatedReasoning,
    agentActivity: toolRuntime.isAssistantAgent ? normalizeAgentActivity(toolRuntime.agentState) : null,
    imageMessages: toolRuntime.imageMessages || [],
    imageReply: toolRuntime.textSwipeImages?.length ? {
      version: 1, messageIds: toolRuntime.textSwipeImages.map((image) => image.messageId),
    } : null,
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

export function streamChatGeneration(options = {}) {
  return observePluginChatGeneration(options, streamChatGenerationInternal);
}

async function streamChatGenerationInternal({
  requestId = '',
  ephemeralPluginContributions = [],
  characterAvatar = '',
  isGroup = false,
  groupId = '',
  cardOverride = null,
  chatFileName = '',
  messagesOverride = null,
  presetOverride = null,
  personaAvatar = '',
  mode = 'reply',
  targetMessageIndex = null,
  imageMessageId = null,
  connectionId = '',
  modelId = '',
  persist = true,
  signal = null,
  onEvent = () => {},
} = {}) {
  const injectionAdmission = pluginPromptInjections.consume(ephemeralPluginContributions, {
    requestId, target: { cardId: characterAvatar, chatFile: chatFileName }, mode, signal, retainAuthorization: true,
  });
  const { contributions: oneShotContributions, assertCurrent: assertOneShotCurrent } = injectionAdmission;
  if (mode === 'image_swipe') return streamComfyImageSwipe({ requestId, characterAvatar, chatFileName,
    imageMessageId, presetOverride, personaAvatar, connectionId, modelId, signal, onEvent, persist });
  const primaryTarget = resolveActiveGenerationTarget({ connectionId, modelId });
  const normalizedMode = ['reply', 'swipe', 'continue'].includes(mode) ? mode : 'reply';

  let resolvedIdx =
    targetMessageIndex !== null && targetMessageIndex !== undefined
      ? Number(targetMessageIndex)
      : null;

  let baseContinueText = '';
  let textSwipeImages = [];
  const isGroupChat = Boolean(isGroup || groupId);
  const resolvedTargetId = isGroupChat ? String(groupId || characterAvatar || '').trim() : characterAvatar;
  if (
    resolvedTargetId &&
    chatFileName &&
    (normalizedMode === 'swipe' || normalizedMode === 'continue')
  ) {
    const resolved = resolveChatFilePath(resolvedTargetId, chatFileName, isGroupChat);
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
      if (normalizedMode === 'swipe') textSwipeImages = resolveComfyTextSwipeImages(parsed.messages, resolvedIdx);
    }
  }

  const toolRuntime = await createComfyToolRuntime({ requestId, characterAvatar, chatFileName, mode: normalizedMode, persist, onEvent, textSwipeImages });
  const additionalTools = pluginContributions.createToolRuntime({ enabled: (await toolsStore.read()).enabled,
    executionId: requestId, target: { cardId: characterAvatar, chatFile: chatFileName },
    signal, assertCurrent: capturePromptTarget({ characterAvatar, chatFileName, messagesOverride }),
    markSideEffect: () => { toolRuntime.sideEffectsStarted = true; } });
  const existingRegistry = toolRuntime.registry;
  const definitions = [...existingRegistry.list(), ...additionalTools.registry.list()];
  toolRuntime.registry = createToolRegistry(definitions.map((definition) => ({ ...definition,
    validateArguments: (args) => (additionalTools.handlers.has(definition.name) ? additionalTools.registry : existingRegistry)
      .validateCall({ id: 'validation', name: definition.name, arguments: args }).arguments })));
  toolRuntime.handlers = new Map([...toolRuntime.handlers, ...additionalTools.handlers]);
  toolRuntime.authorize = async (name) => {
    if (additionalTools.handlers.has(name)) {
      if (!(await toolsStore.read()).enabled) throw new Error('Application tools are disabled');
      additionalTools.authorize(name);
    }
  };
  let autoTitlePlan = null;
  if (persist && normalizedMode === 'reply' && resolvedTargetId && chatFileName) {
    try {
      const resolvedForTitle = resolveChatFilePath(resolvedTargetId, chatFileName, isGroupChat);
      const parsedForTitle = readParsedJsonlChat(resolvedForTitle.filePath);
      if (parsedForTitle) {
        const cardForTitle = !isGroupChat ? (cardOverride || getFullCharacterCard(characterAvatar) || null) : null;
        const resolvedCharName = String(
          cardForTitle?.name ||
            cardForTitle?.data?.name ||
            (isAssistantAvatar(characterAvatar) ? ASSISTANT_DISPLAY_NAME : ''),
        ).trim();
        autoTitlePlan = evaluateAutoChatTitlePlan({
          persist,
          mode: normalizedMode,
          header: parsedForTitle.header,
          messages: parsedForTitle.messages,
          charName: resolvedCharName,
          config: readAutoTitleConfig(),
        });
      }
    } catch {
      autoTitlePlan = null;
    }
  }
  const autoTitleEnabled = Boolean(autoTitlePlan?.shouldFilterStream);

  const assistantAgent = attachAssistantAgentRuntime(toolRuntime, {
    requestId,
    characterAvatar,
    onEvent,
  });

  let compiled = await prepareChatPrompt({
    characterAvatar: resolvedTargetId,
    isGroup: isGroupChat,
    groupId: isGroupChat ? resolvedTargetId : '',
    cardOverride,
    chatFileName,
    messagesOverride,
    presetOverride,
    personaAvatar,
    continueMode: normalizedMode === 'continue',
    generationType: normalizedMode === 'reply' ? 'normal' : normalizedMode,
    historyEndExclusiveIndex: normalizedMode === 'swipe' ? resolvedIdx : null,
    targetModel: primaryTarget,
    applicationToolDefinitions: toolRuntime.registry.list(),
    imagePromptInstruction: toolRuntime.promptInstruction,
    autoTitlePlan,
  }, { signal, oneShotContributions, assertOneShotCurrent });

  if (!assistantAgent) {
    await attachWebFetchRuntime(toolRuntime, { requestId, compiled, onEvent });
  }

  const refusalConfig = readRefusalCatcherConfig();
  const streamingSettings = readCustomizationConfig().chatAndAi;
  const refusalRegexScripts = refusalConfig.enabled
    ? resolveActiveRegexScriptsServer({
        cardAvatar: characterAvatar,
        card: cardOverride,
        presetName: compiled.presetName,
      })
    : [];
  let activeTarget = primaryTarget;
  let fallbackInfo = null;
  let attemptResult;

  try {
    assertOneShotCurrent();
    attemptResult = await executeSingleTargetAttempt({
      target: primaryTarget,
      compiled,
      normalizedMode,
      resolvedIdx,
      baseContinueText,
      refusalConfig,
      refusalRegexScripts,
      signal,
      onEvent,
      toolRuntime,
      streamingSettings,
      autoTitleEnabled,
    });
  } catch (primaryErr) {
    const canFallback =
      Boolean(primaryErr?.refusalDetected) &&
      !toolRuntime.sideEffectsStarted &&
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
      const fallbackCompiled = await prepareChatPrompt({
        characterAvatar: resolvedTargetId,
        isGroup: isGroupChat,
        groupId: isGroupChat ? resolvedTargetId : '',
        cardOverride,
        chatFileName,
        messagesOverride,
        presetOverride,
        personaAvatar,
        continueMode: normalizedMode === 'continue',
        generationType: normalizedMode === 'reply' ? 'normal' : normalizedMode,
        historyEndExclusiveIndex: normalizedMode === 'swipe' ? resolvedIdx : null,
        targetModel: fallbackTarget,
        applicationToolDefinitions: toolRuntime.registry.list(),
        imagePromptInstruction: toolRuntime.promptInstruction,
        autoTitlePlan,
      }, { signal, oneShotContributions, assertOneShotCurrent });
      assertOneShotCurrent();
      attemptResult = await executeSingleTargetAttempt({
        target: fallbackTarget,
        toolRuntime,
        streamingSettings,
        autoTitleEnabled,
        compiled: fallbackCompiled,
        normalizedMode,
        resolvedIdx,
        baseContinueText,
        refusalConfig,
        refusalRegexScripts: refusalConfig.enabled
          ? resolveActiveRegexScriptsServer({
              cardAvatar: characterAvatar,
              card: cardOverride,
              presetName: fallbackCompiled.presetName,
            })
          : [],
        signal,
        onEvent,
      });
      activeTarget = fallbackTarget;
      compiled = fallbackCompiled;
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

  const donePayload = await finalizeAndPersistStreamResponse({
    attemptResult,
    characterAvatar: resolvedTargetId,
    isGroup: isGroupChat,
    cardOverride,
    chatFileName,
    presetOverride,
    compiled,
    normalizedMode,
    resolvedIdx,
    baseContinueText,
    persist,
    activeTarget,
    fallbackInfo,
    autoTitlePlan,
  });

  onEvent(donePayload);
  return donePayload;
}





