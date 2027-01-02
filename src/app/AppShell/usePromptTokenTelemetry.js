import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchChatOlderTokenSummary } from '@core/chats/chatsApi.js';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import { latestLorebookTokens } from '@core/presets/promptTokenBreakdown.js';
import {
  estimateHistorySliceTokenBreakdown,
  estimateRecapInjectedPromptTokens,
} from '@core/presets/tokenEstimator.js';

const STREAMING_TELEMETRY_THROTTLE_MS = 450;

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
  // During 60fps LLM streaming, throttle telemetry recalculation so AppShell
  // does not run tokenEstimator + regex + buildPromptTree 60 times per second.
  const isStreaming = Array.isArray(messages) && messages.some((m) => m?.isStreaming);
  const [throttledMessages, setThrottledMessages] = useState(messages);
  const lastTelemetrySyncRef = useRef(0);
  const latestMessagesRef = useRef(messages);
  latestMessagesRef.current = messages;

  useEffect(() => {
    if (!isStreaming) {
      lastTelemetrySyncRef.current = Date.now();
      setThrottledMessages(messages);
      return undefined;
    }
    const elapsed = Date.now() - lastTelemetrySyncRef.current;
    if (elapsed >= STREAMING_TELEMETRY_THROTTLE_MS) {
      lastTelemetrySyncRef.current = Date.now();
      setThrottledMessages(messages);
      return undefined;
    }
    const timer = setTimeout(() => {
      lastTelemetrySyncRef.current = Date.now();
      setThrottledMessages(latestMessagesRef.current);
    }, STREAMING_TELEMETRY_THROTTLE_MS - elapsed);
    return () => clearTimeout(timer);
  }, [messages, isStreaming]);

  const telemetryMessages = isStreaming ? throttledMessages : messages;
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

  const chatHistoryTokenBreakdown = useMemo(() => {
    const resolvedCharName = activeCardFull?.name || activeCharacter?.name || 'Character';
    const resolvedUserName = personaName || 'User';
    const nameCtx = { charName: resolvedCharName, userName: resolvedUserName };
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
      const visible = estimateHistorySliceTokenBreakdown(telemetryMessages, nameCtx, {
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
        nameCtx,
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
    telemetryMessages,
    activeCardFull?.name,
    activeCardFull?.first_mes,
    activeCharacter?.name,
    personaName,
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

  const latestReplyCacheMetaRef = useRef(null);
  const latestReplyCacheMeta = useMemo(() => {
    if (!hasActiveCharacter || committedChatCardId !== selectedCardId || !Array.isArray(telemetryMessages)) {
      latestReplyCacheMetaRef.current = null;
      return null;
    }
    for (let i = telemetryMessages.length - 1; i >= 0; i -= 1) {
      const m = telemetryMessages[i];
      if (m && !m.isUser && !m.isStreaming) {
        const nextApi = m.api || null;
        const nextModel = m.model || null;
        const nextUsage = m.tokenUsage || null;
        const prev = latestReplyCacheMetaRef.current;
        if (prev && prev.api === nextApi && prev.model === nextModel && prev.tokenUsage === nextUsage) {
          return prev;
        }
        const next = { api: nextApi, model: nextModel, tokenUsage: nextUsage };
        latestReplyCacheMetaRef.current = next;
        return next;
      }
    }
    latestReplyCacheMetaRef.current = null;
    return null;
  }, [hasActiveCharacter, committedChatCardId, selectedCardId, telemetryMessages]);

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
      charName: activeCardFull?.name || activeCharacter?.name || 'Character',
      userName: personaName || 'User',
      charDescription: activeCardFull?.description || '',
      charPersonality: activeCardFull?.personality || '',
      scenario: activeCardFull?.scenario || '',
      mesExample: activeCardFull?.mes_example || '',
      personaDescription: activePersonaObj?.description || '',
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
      activeCardFull?.name,
      activeCardFull?.description,
      activeCardFull?.personality,
      activeCardFull?.scenario,
      activeCardFull?.mes_example,
      activeCharacter?.name,
      personaName,
      activePersonaObj?.description,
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
      ? latestLorebookTokens(telemetryMessages) : 0
  ), [hasActiveCharacter, committedChatCardId, selectedCardId, telemetryMessages]);

  return {
    chatHistoryTokenBreakdown,
    promptTokenContext,
    lorebookTokens,
  };
}
