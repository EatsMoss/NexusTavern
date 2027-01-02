import { getApiHubState } from './apiHubStore.js';
import {
  appendChatMessage,
  patchChatMessage,
  patchChatMetadata,
  formatSillyTavernSendDate,
} from './chatStore.js';
import {
  extractAutoChatTitle,
  extractAutoStartSummary,
} from '../../src/core/chats/chatAutoTitle.js';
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
import { persistGlobalMacroVariables } from './macroVariablePersistence.js';
import { readUserSettings } from './cardStore.js';
import { resolveChatFilePath, readParsedJsonlChat } from './chatStore.js';
import { applyAutoTitleToBranchOrCheckpoint } from './chatMessageTimeline.js';
import { buildMacroHistory } from '../../src/core/macros/macroHistory.js';
import { resolveComfyReplyOutcome } from '../../src/core/comfyui/chatMessages.js';
import { extractGroupCharacterMentions } from '../../src/core/groups/groupReplyParser.js';

export async function persistGeneratedOutput({
  persist,
  characterAvatar,
  isGroup = false,
  groupMembers = [],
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
  macroVariableChanges = null,
  imageReply = null,
  imageMessage = null,
  agentActivity = null,
}) {
  const hasAnyOutput =
    finalCleanText.length > 0 ||
    finalCleanReasoning.length > 0 ||
    Boolean(imageMessage) ||
    Boolean(agentActivity);
  if (!persist || !characterAvatar || !chatFileName || !hasAnyOutput) {
    return null;
  }

  const metaFields = {
    macroVariableChanges: macroVariableChanges?.local,
    ...(imageReply ? { extra: { nexustavern: { imageReply } } } : {}),
    ...(agentActivity ? { agent_activity: agentActivity } : {}),
    api: target.connectionName,
    model: target.modelName,
    reasoning: finalCleanReasoning,
    ...(Number.isFinite(reasoningDurationMs) ? { reasoning_duration: reasoningDurationMs } : {}),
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

  if (imageMessage && !imageMessage.is_system) {
    return patchChatMessage(characterAvatar, chatFileName, imageMessage.index, {
      mes: finalCleanText, ...metaFields,
    }, Boolean(isGroup));
  }

  if (normalizedMode === 'swipe' && resolvedIdx !== null) {
    return patchChatMessage(characterAvatar, chatFileName, resolvedIdx, {
      addSwipeText: finalCleanText,
      ...metaFields,
    }, Boolean(isGroup));
  }
  if (normalizedMode === 'continue' && resolvedIdx !== null) {
    return patchChatMessage(characterAvatar, chatFileName, resolvedIdx, {
      appendToActiveSwipe: finalCleanText,
      ...metaFields,
    }, Boolean(isGroup));
  }

  if (isGroup) {
    const { firstMention } = extractGroupCharacterMentions(finalCleanText, groupMembers);
    return appendChatMessage(
      characterAvatar,
      chatFileName,
      {
        name: firstMention?.name || charName,
        is_user: false,
        mes: finalCleanText,
        ...(firstMention?.avatar ? { force_avatar: firstMention.avatar } : {}),
        ...metaFields,
      },
      true,
    );
  }

  return appendChatMessage(characterAvatar, chatFileName, {
    name: charName,
    is_user: false,
    mes: finalCleanText,
    ...metaFields,
  }, false);
}

export async function finalizeAndPersistStreamResponse({
  attemptResult,
  characterAvatar,
  isGroup = false,
  cardOverride,
  chatFileName,
  compiled,
  normalizedMode,
  resolvedIdx,
  baseContinueText,
  persist,
  activeTarget,
  fallbackInfo,
  autoTitlePlan = null,
}) {
  const {
    stoppedByUser,
    streamingTimeout = null,
    timeoutMessage = '',
    generatedText,
    generatedReasoning,
    genStartedIso,
    genFinishedIso,
    durationMs,
    ttftMs,
    reasoningDurationMs,
    tokenUsage = null,
    requestedModel = activeTarget.upstreamModelId || activeTarget.modelName || activeTarget.modelId || '',
    respondedModel = null,
    streaming = null,
    wireSamplers = null,
    compiledSamplers = null,
    imageMessages = [],
    agentActivity = null,
  } = attemptResult;

  const showThoughts =
    compiled?.samplers?.show_thoughts !== false && !compiled?.samplers?.reasoning_hidden;
  const rawCleanText =
    normalizedMode === 'continue' ? generatedText : generatedText.replace(/^\s*\r?\n/, '');
  const rawCleanReasoning = showThoughts ? generatedReasoning.trim() : '';

  const activeRegexScripts = resolveActiveRegexScriptsServer({
    cardAvatar: characterAvatar,
    card: cardOverride || null,
    presetName: compiled?.presetName || '',
  });

  let finalCleanText = rawCleanText;
  let finalCleanReasoning = rawCleanReasoning;

  const aiCfg = readCustomizationConfig().chatAndAi;
  if (finalCleanText && normalizedMode !== 'continue' && !stoppedByUser && !streamingTimeout) {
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

  const imageOutcome = resolveComfyReplyOutcome(finalCleanText, finalCleanReasoning, imageMessages);
  const { imageOnly } = imageOutcome;
  finalCleanText = imageOutcome.text;
  finalCleanReasoning = imageOutcome.reasoning;

  let extractedAutoChatTitle = '';
  let extractedStartSummary = '';
  if (finalCleanText && normalizedMode === 'reply') {
    const extractedSummary = extractAutoStartSummary(finalCleanText);
    extractedStartSummary = extractedSummary.summary;
    finalCleanText = extractedSummary.cleanText;

    const extracted = extractAutoChatTitle(finalCleanText);
    extractedAutoChatTitle = extracted.title;
    finalCleanText = extracted.cleanText;
  }

  if (!stoppedByUser && !streamingTimeout && !finalCleanText.trim() && !imageOnly && !agentActivity) {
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
    isGroup: Boolean(isGroup || compiled?.isGroup),
    groupMembers: compiled?.groupMembers || [],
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
    macroVariableChanges: compiled?.macroVariableChanges,
    imageReply: imageOutcome.imageReply || attemptResult.imageReply,
    imageMessage: imageMessages.at(-1)?.message,
    agentActivity,
  });
  if (savedResult) await persistGlobalMacroVariables(compiled?.macroVariableChanges?.global);
  let persistedAutoChatTitle = '';
  if (savedResult && extractedAutoChatTitle && persist && characterAvatar && chatFileName) {
    const canPersistTitle =
      !autoTitlePlan?.isManualLocked &&
      (!autoTitlePlan || autoTitlePlan.shouldTriggerRename);
    if (canPersistTitle) {
      try {
        if (autoTitlePlan?.target === 'branch' || autoTitlePlan?.target === 'checkpoint') {
          await applyAutoTitleToBranchOrCheckpoint(characterAvatar, chatFileName, {
            target: autoTitlePlan.target,
            title: extractedAutoChatTitle,
            forkIndex: autoTitlePlan.forkIndex,
            forkSwipeId: autoTitlePlan.forkSwipeId,
            checkpointIndex: autoTitlePlan.checkpointIndex,
            checkpointSwipeId: autoTitlePlan.checkpointSwipeId,
            nextAiReplyCount: autoTitlePlan.nextAiReplyCount || 1,
          });
        } else {
          await patchChatMetadata(characterAvatar, chatFileName, {
            chat_title: extractedAutoChatTitle,
            timeline_title: extractedAutoChatTitle,
            auto_title_generated: true,
            chat_title_source: 'auto',
            auto_title_last_ai_count: autoTitlePlan?.nextAiReplyCount || 1,
          }, Boolean(isGroup || compiled?.isGroup));
          persistedAutoChatTitle = extractedAutoChatTitle;
        }
      } catch {
        // Non-fatal: message is already persisted.
      }
    }
  }
  let persistedAutoStartSummary = '';
  if (
    savedResult &&
    extractedStartSummary &&
    persist &&
    characterAvatar &&
    chatFileName &&
    (!autoTitlePlan || autoTitlePlan.shouldTriggerStartSummary)
  ) {
    try {
      await patchChatMetadata(characterAvatar, chatFileName, {
        start_summary: extractedStartSummary,
        start_summary_generated: true,
      }, Boolean(isGroup || compiled?.isGroup));
      persistedAutoStartSummary = extractedStartSummary;
    } catch {
      // Non-fatal: message is already persisted.
    }
  }
  const savedChat = savedResult ? readParsedJsonlChat(resolveChatFilePath(characterAvatar, chatFileName, Boolean(isGroup || compiled?.isGroup)).filePath) : null;
  const savedMacroState = savedChat ? {
    chatMetadata: savedChat.header?.chat_metadata || {},
    macroHistory: buildMacroHistory(savedChat.messages),
    globalMacroVariables: readUserSettings().extension_settings?.variables?.global || {},
  } : {};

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

  recordConsoleLog({
    category: 'output',
    level: streamingTimeout || stoppedByUser ? 'warn' : 'success',
    scope: 'LLM Output',
    title: `${streamingTimeout ? 'Timed out' : stoppedByUser ? 'Stopped' : 'Completed'} ${normalizedMode.toUpperCase()} from ${activeTarget.connectionName} → ${resolvedRespondedModel || activeTarget.modelName}`,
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
      { label: streamingTimeout ? 'TIMEOUT' : stoppedByUser ? 'STOPPED' : 'OK', tone: streamingTimeout || stoppedByUser ? 'warn' : 'ok' },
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
      status: streamingTimeout ? 'timed_out' : stoppedByUser ? 'stopped' : 'completed',
      streamingTimeout,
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
    ...savedMacroState,
    mode: normalizedMode,
    stopped: stoppedByUser,
    ...(streamingTimeout ? { streamingTimeout, error: timeoutMessage } : {}),
    text: normalizedMode === 'continue' && !imageMessages.length ? `${baseContinueText}${finalCleanText}` : finalCleanText,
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
    imageOnly,
    ...(agentActivity ? { agentActivity } : {}),
    totalMessages: savedResult?.totalMessages ?? imageMessages.at(-1)?.totalMessages ?? null,
    message: savedResult?.message ?? null,
    ...(Array.isArray(savedResult?.messages) && savedResult.messages.length > 0
      ? { messages: savedResult.messages }
      : {}),
    ...(persistedAutoChatTitle ? { autoChatTitle: persistedAutoChatTitle } : {}),
    ...(persistedAutoStartSummary ? { autoStartSummary: persistedAutoStartSummary } : {}),
    hub: getApiHubState(),
  };
}

