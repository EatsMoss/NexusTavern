import { getApiHubState } from './apiHubStore.js';
import {
  appendChatMessage,
  patchChatMessage,
  formatSillyTavernSendDate,
} from './chatStore.js';
import { resolveActiveRegexScriptsServer } from './regexStore.js';
import { readCustomizationConfig } from './customizationStore.js';
import { estimateTokens } from './macroResolver.js';
import { recordConsoleLog } from './consoleLogger.js';
import {
  applyRegexPipeline,
  REGEX_PLACEMENT,
} from '../../src/core/regex/regexEngine.js';
import { applyTextFormattingRules } from '../../src/core/messages/messageDecorator.js';
import { formatEmptyResponseErrorMessage } from '../../src/core/refusal/refusalEngine.js';

export async function persistGeneratedOutput({
  persist,
  characterAvatar,
  chatFileName,
  normalizedMode,
  resolvedIdx,
  charName,
  finalCleanText,
  finalCleanReasoning,
  reasoningDurationMs,
  genStartedIso,
  genFinishedIso,
  durationMs,
  target,
  fallbackInfo = null,
  tokenUsage = null,
  worldInfoInfo = null,
  ephemeralPrompts,
}) {
  const hasAnyOutput = finalCleanText.length > 0 || finalCleanReasoning.length > 0;
  if (!persist || !characterAvatar || !chatFileName || !hasAnyOutput) {
    return null;
  }

  const metaFields = {
    api: target.connectionName,
    model: target.modelName,
    reasoning: finalCleanReasoning,
    ...(reasoningDurationMs ? { reasoning_duration: reasoningDurationMs } : {}),
    gen_started: genStartedIso,
    gen_finished: genFinishedIso,
    time_spent: durationMs,
    send_date: formatSillyTavernSendDate(),
    ...(tokenUsage ? { token_usage: tokenUsage } : {}),
    ...(worldInfoInfo ? { world_info_activated: worldInfoInfo } : {}),
    ...(normalizedMode === 'continue'
      ? fallbackInfo
        ? { fallback_info: fallbackInfo }
        : {}
      : { fallback_info: fallbackInfo || null }),
  };

  if (normalizedMode === 'swipe' && resolvedIdx !== null) {
    return patchChatMessage(characterAvatar, chatFileName, resolvedIdx, {
      addSwipeText: finalCleanText,
      ...metaFields,
    }, false, { ephemeralPrompts });
  }
  if (normalizedMode === 'continue' && resolvedIdx !== null) {
    return patchChatMessage(characterAvatar, chatFileName, resolvedIdx, {
      appendToActiveSwipe: finalCleanText,
      ...metaFields,
    }, false, { ephemeralPrompts });
  }
  return appendChatMessage(characterAvatar, chatFileName, {
    name: charName,
    is_user: false,
    mes: finalCleanText,
    ...metaFields,
  }, false, {
    ephemeralPrompts,
    ageEphemeralPrompts: normalizedMode !== 'swipe' && normalizedMode !== 'continue',
  });
}

export function cleanStreamResponse({
  attemptResult,
  characterAvatar,
  cardOverride,
  presetOverride,
  compiled,
  normalizedMode,
}) {
  const { stoppedByUser, generatedText, generatedReasoning } = attemptResult;
  let finalCleanText = normalizedMode === 'continue'
    ? generatedText : generatedText.replace(/^\s*\r?\n/, '');
  let finalCleanReasoning = generatedReasoning.trim();

  const activeRegexScripts = resolveActiveRegexScriptsServer({
    cardAvatar: characterAvatar,
    card: cardOverride || null,
    oaiData: presetOverride?.data || null,
  });

  const aiCfg = readCustomizationConfig().chatAndAi;
  if (finalCleanText && normalizedMode !== 'continue' && !stoppedByUser) {
    finalCleanText = applyTextFormattingRules(finalCleanText, {
      trimSpaces: aiCfg.trimSpaces,
      collapseNewlines: aiCfg.collapseNewlines,
      autoFixMarkdown: aiCfg.autoFixMarkdown,
      trimIncompleteSentences: aiCfg.trimIncompleteSentences,
    });
  }

  if (activeRegexScripts.length > 0) {
    if (finalCleanText && normalizedMode !== 'continue') {
      finalCleanText = applyRegexPipeline(finalCleanText, activeRegexScripts, {
        placement: REGEX_PLACEMENT.AI_OUTPUT,
        isPermanent: true,
        depth: 0,
        charName: compiled.charName,
        userName: compiled.userName,
      });
    }
    if (finalCleanReasoning) {
      finalCleanReasoning = applyRegexPipeline(finalCleanReasoning, activeRegexScripts, {
        placement: REGEX_PLACEMENT.REASONING,
        isPermanent: true,
        depth: 0,
        charName: compiled.charName,
        userName: compiled.userName,
      });
    }
  }

  return { finalCleanText, finalCleanReasoning };
}

export async function finalizeAndPersistStreamResponse({
  attemptResult,
  characterAvatar,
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
  ephemeralPrompts,
  cleanedResponse,
}) {
  const {
    stoppedByUser,
    incomplete,
    genStartedIso,
    genFinishedIso,
    durationMs,
    ttftMs,
    reasoningDurationMs,
    tokenUsage = null,
    requestedModel =
      activeTarget.upstreamModelId || activeTarget.modelName || activeTarget.modelId || '',
    respondedModel = null,
    streaming = null,
    wireSamplers = null,
    compiledSamplers = null,
  } = attemptResult;
  const { finalCleanText, finalCleanReasoning } = cleanedResponse
    ?? cleanStreamResponse({
      attemptResult, characterAvatar, cardOverride, presetOverride,
      compiled, normalizedMode,
    });

  if (!stoppedByUser && !finalCleanText.trim()) {
    const emptyErr = new Error(formatEmptyResponseErrorMessage());
    emptyErr.emptyResponse = true;
    recordConsoleLog({
      category: 'error',
      level: 'error',
      scope: 'LLM Error',
      title: `Empty response returned by ${activeTarget.modelName}`,
      summary: emptyErr.message,
      badges: [{ label: 'EMPTY', tone: 'danger' }],
    });
    throw emptyErr;
  }

  const savedResult = await persistGeneratedOutput({
    persist,
    characterAvatar,
    chatFileName,
    normalizedMode,
    resolvedIdx,
    charName: compiled.charName,
    finalCleanText,
    finalCleanReasoning,
    reasoningDurationMs,
    genStartedIso,
    genFinishedIso,
    durationMs,
    target: activeTarget,
    fallbackInfo,
    tokenUsage,
    worldInfoInfo: compiled?.worldInfoInfo || null,
    ephemeralPrompts,
  });

  const responseTokens = estimateTokens(finalCleanText);
  const reasoningTokens = finalCleanReasoning ? estimateTokens(finalCleanReasoning) : 0;
  const outputTokens = responseTokens + reasoningTokens;
  const tokensPerSec =
    durationMs > 0 && outputTokens > 0
      ? Number(((outputTokens / durationMs) * 1000).toFixed(1))
      : null;

  const cachedTok = Number(tokenUsage?.cachedTokens) || 0;
  const cacheWriteTok = Number(tokenUsage?.cacheWriteTokens) || 0;
  const promptTok = Number(tokenUsage?.promptTokens) || 0;
  const cachePct =
    promptTok > 0 && cachedTok > 0 ? Math.min(100, Math.round((cachedTok / promptTok) * 100)) : 0;

  const resolvedRequestedModel =
    requestedModel || activeTarget.upstreamModelId || activeTarget.modelName || activeTarget.modelId || '';
  const resolvedRespondedModel = respondedModel || null;
  const resolvedStreaming =
    streaming && typeof streaming === 'object'
      ? streaming
      : {
          modeKey: compiled?.samplers?.stream === false
            ? compiled?.samplers?.upstream_non_streaming === true
              ? 'off_no_sse'
              : 'off_sse'
            : 'on',
          modeLabel: compiled?.samplers?.stream === false
            ? compiled?.samplers?.upstream_non_streaming === true
              ? 'Off (No SSE)'
              : 'Off (Buffered SSE)'
            : 'On (SSE)',
          clientStream: compiled?.samplers?.stream !== false,
          upstreamStream: !(compiled?.samplers?.stream === false && compiled?.samplers?.upstream_non_streaming === true),
          status: stoppedByUser ? 'stopped' : 'finished',
          statusText: stoppedByUser ? 'streaming request stopped' : 'streaming request finished',
        };
  const resolvedStreamBadgeLabel =
    resolvedStreaming.modeKey === 'on'
      ? 'STREAM: ON'
      : resolvedStreaming.modeKey === 'off_sse'
        ? 'STREAM: OFF (SSE)'
        : 'STREAM: OFF (NO-SSE)';

  const outputStatus = stoppedByUser ? 'stopped' : incomplete ? 'incomplete' : 'completed';
  const outputLabel = stoppedByUser ? 'Stopped' : incomplete ? 'Incomplete' : 'Completed';
  recordConsoleLog({
    category: 'output',
    level: stoppedByUser || incomplete ? 'warn' : 'success',
    scope: 'LLM Output',
    title: `${outputLabel} ${normalizedMode.toUpperCase()} from ` +
      `${activeTarget.connectionName} → ${resolvedRespondedModel || activeTarget.modelName}`,
    summary: `~${outputTokens} tok in ${(durationMs / 1000).toFixed(2)}s${
      tokensPerSec ? ` (${tokensPerSec} tok/s)` : ''
    }${
      resolvedRespondedModel && resolvedRespondedModel !== resolvedRequestedModel
        ? ` • Actual: ${resolvedRespondedModel}`
        : ''
    }${
      cachedTok > 0
        ? ` • Cached ${cachedTok.toLocaleString('en-US')} tok (${cachePct}%)`
        : cacheWriteTok > 0
          ? ` • Cache write ${cacheWriteTok.toLocaleString('en-US')} tok`
          : ''
    }${chatFileName ? ` • Saved to "${chatFileName}"` : ''}`,
    badges: [
      {
        label: stoppedByUser ? 'STOPPED' : incomplete ? 'INCOMPLETE' : 'OK',
        tone: stoppedByUser || incomplete ? 'warn' : 'ok',
      },
      { label: resolvedStreamBadgeLabel, tone: resolvedStreaming.modeKey === 'on' ? 'ok' : 'warn' },
      ...(resolvedRespondedModel && resolvedRespondedModel !== resolvedRequestedModel
        ? [{ label: `ACTUAL: ${resolvedRespondedModel}`, tone: 'accent' }]
        : []),
      { label: `~${outputTokens} tok`, tone: 'neutral' },
      { label: `${durationMs}ms`, tone: 'neutral' },
      ...(tokensPerSec ? [{ label: `${tokensPerSec} t/s`, tone: 'accent' }] : []),
      ...(cachedTok > 0
        ? [{ label: `CACHE ${cachePct}%`, tone: 'ok' }]
        : cacheWriteTok > 0
          ? [{ label: 'CACHE WRITE', tone: 'accent' }]
          : []),
    ],
    details: {
      status: outputStatus,
      connectionName: activeTarget.connectionName,
      modelName: activeTarget.modelName,
      modelId: activeTarget.upstreamModelId,
      requestedModel: resolvedRequestedModel,
      respondedModel: resolvedRespondedModel,
      streaming: resolvedStreaming,
      wireSamplers: wireSamplers || null,
      compiledSamplers: compiledSamplers || compiled?.samplers || null,
      mode: normalizedMode,
      ttftMs: ttftMs || null,
      durationMs,
      reasoningDurationMs: reasoningDurationMs || null,
      responseTokens,
      reasoningTokens,
      outputTokens,
      tokensPerSec,
      tokenUsage: tokenUsage || null,
      reasoning: finalCleanReasoning,
      response: finalCleanText,
      savedFile: chatFileName || null,
      fallbackInfo: fallbackInfo || null,
    },
  });

  return {
    type: 'done',
    mode: normalizedMode,
    stopped: stoppedByUser,
    ...(incomplete && { incomplete: true }),
    text: normalizedMode === 'continue' ? `${baseContinueText}${finalCleanText}` : finalCleanText,
    appendedText: finalCleanText,
    reasoning: finalCleanReasoning,
    durationMs,
    reasoningDurationMs,
    api: activeTarget.connectionName,
    model: activeTarget.modelName,
    requestedModel: resolvedRequestedModel,
    respondedModel: resolvedRespondedModel,
    fallbackInfo: fallbackInfo || null,
    tokenUsage: tokenUsage || null,
    worldInfoInfo: compiled?.worldInfoInfo || null,
    totalMessages: savedResult?.totalMessages ?? null,
    message: savedResult?.message ?? null,
    hub: getApiHubState(),
  };
}

