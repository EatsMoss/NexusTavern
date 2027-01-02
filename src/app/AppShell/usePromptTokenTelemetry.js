import { useEffect, useMemo, useRef, useState } from 'react';
import { createDisplayContext } from '@core/templates/context.js';
import { fetchChatOlderTokenSummary } from '@core/chats/chatsApi.js';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import { latestLorebookTokens } from '@core/presets/promptTokenBreakdown.js';
import {
  estimateHistorySliceTokenBreakdown,
  estimateRecapInjectedPromptTokens,
} from '@core/presets/tokenEstimator.js';

/**
 * Computes live prompt token telemetry (`chatHistoryTokenBreakdown` +
 * `promptTokenContext`) across the active character card, persona, visible/older
 * chat window, active prompt-scoped regex scripts, and Message Recap plugin.
 */
export function usePromptTokenTelemetry({
  hasActiveCharacter,
  committedChatCardId,
  selectedCardId,
  activeChatFile = '',
  chatMetaStats,
  messages,
  activeCardFull,
  activeCharacter,
  personaName,
  activePersonaObj,
  regexWorkspace,
  recapConfig,
  autoTitleConfig = null,
  promptCachingConfig = null,
  activeModelMeta = null,
}) {
  const activePromptRegexScripts = useMemo(() => {
    if (!regexWorkspace.masterEnabled) return [];
    return regexWorkspace.activeScripts || [];
  }, [
    regexWorkspace.masterEnabled,
    regexWorkspace.activeScripts,
  ]);

  const compressionSignature = useMemo(() => {
    const recapPart = recapConfig
      ? `${recapConfig.enabled ? 1 : 0}|${recapConfig.stripEnabled ? 1 : 0}|${
          recapConfig.keepFullDepth ?? 4
        }|${recapConfig.stripFindRegex || ''}`
      : 'none';
    const rxPart = activePromptRegexScripts
      .filter((s) => s && !s.disabled && s.promptOnly)
      .map(
        (s) =>
          `${s.id}:${s.findRegex}:${s.replaceString}:${s.minDepth ?? ''}:${s.maxDepth ?? ''}`,
      )
      .join(';');
    return `${recapPart}::${rxPart}`;
  }, [recapConfig, activePromptRegexScripts]);

  const windowScopeKey = `${selectedCardId || ''}::${activeChatFile || ''}::${
    chatMetaStats.startIndex || 0
  }`;
  const [olderOverride, setOlderOverride] = useState(null);
  const lastCompressionSigRef = useRef(compressionSignature);

  useEffect(() => {
    const sigChanged = lastCompressionSigRef.current !== compressionSignature;
    lastCompressionSigRef.current = compressionSignature;

    if (
      !sigChanged ||
      !hasActiveCharacter ||
      !selectedCardId ||
      isDemoCardId(selectedCardId) ||
      committedChatCardId !== selectedCardId ||
      !chatMetaStats.hasMoreOlder ||
      !(Number(chatMetaStats.startIndex) > 0)
    ) {
      return undefined;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetchChatOlderTokenSummary(selectedCardId, {
          file: activeChatFile || null,
          beforeIndex: Number(chatMetaStats.startIndex) || 0,
        });
        if (!cancelled && res?.ok && res.found) {
          setOlderOverride({
            scopeKey: windowScopeKey,
            olderHistoryTokens: Number(res.olderHistoryTokens || 0),
            olderHistoryRawTokens: Number(
              res.olderHistoryRawTokens ?? res.olderHistoryTokens ?? 0,
            ),
          });
        }
      } catch {
        // Ignore transient network errors; visible window tokens still update immediately
      }
    }, 380);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    compressionSignature,
    hasActiveCharacter,
    selectedCardId,
    committedChatCardId,
    activeChatFile,
    chatMetaStats.hasMoreOlder,
    chatMetaStats.startIndex,
    windowScopeKey,
  ]);

  const templateContext = useMemo(() => createDisplayContext({
    card: activeCardFull || activeCharacter || {},
    persona: activePersonaObj, userName: personaName || 'User',
    messages, chatId: activeChatFile, modelId: activeModelMeta?.modelId,
    metadata: chatMetaStats.chatMetadata || {},
    globalVariables: chatMetaStats.globalMacroVariables,
  }), [activeCardFull, activeCharacter, activePersonaObj, personaName,
    messages, activeChatFile, activeModelMeta?.modelId,
    chatMetaStats.chatMetadata, chatMetaStats.globalMacroVariables]);

  const chatHistoryTokenBreakdown = useMemo(() => {
    if (hasActiveCharacter && committedChatCardId === selectedCardId) {
      const matchedOverride =
        olderOverride && olderOverride.scopeKey === windowScopeKey ? olderOverride : null;
      const olderActive = chatMetaStats.hasMoreOlder
        ? Number(
            matchedOverride
              ? matchedOverride.olderHistoryTokens
              : chatMetaStats.olderHistoryTokens || 0,
          )
        : 0;
      const olderRaw = chatMetaStats.hasMoreOlder
        ? Number(
            matchedOverride
              ? matchedOverride.olderHistoryRawTokens
              : (chatMetaStats.olderHistoryRawTokens ?? olderActive),
          )
        : 0;
      const visible = estimateHistorySliceTokenBreakdown(messages, templateContext, {
        regexScripts: activePromptRegexScripts,
        recapConfig,
      });
      const activeTokens = olderActive + visible.activeTokens;
      const rawTokens = Math.max(activeTokens, olderRaw + visible.rawTokens);
      return {
        activeTokens,
        rawTokens,
        savedTokens: Math.max(0, rawTokens - activeTokens),
      };
    }
    if (hasActiveCharacter && activeCardFull?.first_mes) {
      return estimateHistorySliceTokenBreakdown(
        [{ isUser: false, text: activeCardFull.first_mes }],
        templateContext,
        {
          regexScripts: activePromptRegexScripts,
          recapConfig,
        },
      );
    }
    return { activeTokens: 0, rawTokens: 0, savedTokens: 0 };
  }, [
    hasActiveCharacter,
    committedChatCardId,
    selectedCardId,
    chatMetaStats.hasMoreOlder,
    chatMetaStats.olderHistoryTokens,
    chatMetaStats.olderHistoryRawTokens,
    olderOverride,
    windowScopeKey,
    messages,
    templateContext,
    activeCardFull?.first_mes,
    activePromptRegexScripts,
    recapConfig,
  ]);

  const recapPluginPromptTokens = useMemo(
    () =>
      estimateRecapInjectedPromptTokens(recapConfig, {
        charName: activeCardFull?.name || activeCharacter?.name || 'Character',
        userName: personaName || 'User',
      }),
    [recapConfig, activeCardFull?.name, activeCharacter?.name, personaName],
  );

  const latestReplyCacheMeta = useMemo(() => {
    if (!hasActiveCharacter || committedChatCardId !== selectedCardId || !Array.isArray(messages)) {
      return null;
    }
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m && !m.isUser && !m.isStreaming) {
        return {
          api: m.api || null,
          model: m.model || null,
          tokenUsage: m.tokenUsage || null,
        };
      }
    }
    return null;
  }, [hasActiveCharacter, committedChatCardId, selectedCardId, messages]);

  const promptCacheInfo = useMemo(
    () => ({
      config: promptCachingConfig || null,
      activeModelMeta: activeModelMeta || null,
      latestReplyMeta: latestReplyCacheMeta,
    }),
    [promptCachingConfig, activeModelMeta, latestReplyCacheMeta],
  );

  const promptTokenContext = useMemo(
    () => ({
      ...templateContext,
      chatHistoryTokens: chatHistoryTokenBreakdown.activeTokens,
      chatHistoryRawTokens: chatHistoryTokenBreakdown.rawTokens,
      chatHistorySavedTokens: chatHistoryTokenBreakdown.savedTokens,
      pluginExtraPromptTokens: recapPluginPromptTokens,
      recapConfig: recapConfig || null,
      autoTitleConfig: autoTitleConfig || null,
      promptCacheInfo,
      activeModelMeta: activeModelMeta || null,
    }),
    [
      templateContext,
      chatHistoryTokenBreakdown,
      recapPluginPromptTokens,
      recapConfig,
      autoTitleConfig,
      promptCacheInfo,
      activeModelMeta,
    ],
  );

  const lorebookTokens = useMemo(() => (
    hasActiveCharacter && committedChatCardId === selectedCardId
      ? latestLorebookTokens(messages) : 0
  ), [hasActiveCharacter, committedChatCardId, selectedCardId, messages]);

  return {
    chatHistoryTokenBreakdown,
    promptTokenContext,
    lorebookTokens,
  };
}
