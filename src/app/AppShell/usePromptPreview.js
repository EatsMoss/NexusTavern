import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { compilePromptDryRun } from '@core/api/apiHubApi.js';
import { isDemoCardId } from '@core/cards/cardsApi.js';

/** Request ownership in app composition. Preview is inspection only; no provider request or save. */
export function usePromptPreview({ characterWs, chat, presets, apiHub }) {
  const [state, setState] = useState(null);
  const request = useRef(null);
  const payload = useMemo(() => ({
    characterAvatar: !isDemoCardId(characterWs.selectedCardId) ? characterWs.selectedCardId || '' : '',
    cardOverride: characterWs.activeCardFull || null,
    chatFileName: chat?.committedChatCardId === characterWs.selectedCardId ? chat.activeChatFile || '' : '',
    presetOverride: presets.activeOpenaiDoc || null, generationType: 'normal',
    targetModel: { connectionId: apiHub.apiHubState?.activeConnectionId || '', modelId: apiHub.apiHubState?.activeModelId || '',
      upstreamModelId: apiHub.activeModelMeta?.upstreamModelId || apiHub.apiHubState?.activeModelId || '',
      protocol: apiHub.activeModelMeta?.protocol || 'openai' },
  }), [characterWs.selectedCardId, characterWs.activeCardFull, chat?.committedChatCardId, chat?.activeChatFile,
    presets.activeOpenaiDoc, apiHub.apiHubState?.activeConnectionId, apiHub.apiHubState?.activeModelId,
    apiHub.activeModelMeta?.upstreamModelId, apiHub.activeModelMeta?.protocol]);
  useEffect(() => () => { request.current?.abort(); request.current = null; }, [payload]);
  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    const selection = chat?.pluginContext?.getSelection();
    setState({ payload, loading: true });
    try {
      const preview = await compilePromptDryRun(payload, { signal: controller.signal });
      const current = chat?.pluginContext?.getSelection();
      if (controller.signal.aborted || request.current !== controller) return;
      if (selection && (selection.revision !== current?.revision || selection.cardId !== current?.cardId
        || selection.chatFile !== current?.chatFile)) throw new Error('Stale preview');
      setState({ payload, preview, loading: false });
    } catch (_error) {
      if (!controller.signal.aborted && request.current === controller) setState({ payload, loading: false,
        error: 'Preview unavailable or chat changed. Refresh to inspect the current prompt.' });
    } finally { if (request.current === controller) request.current = null; }
  }, [payload, chat?.pluginContext]);
  const cancel = useCallback(() => {
    request.current?.abort(); request.current = null; setState(null);
  }, []);
  return { ...(state?.payload === payload ? state : {}), refresh, cancel };
}
