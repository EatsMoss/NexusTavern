import { useEffect, useState } from 'react';
import { compilePromptDryRun } from '@core/api/apiHubApi.js';
import { isDemoCardId } from '@core/cards/cardsApi.js';

const EMPTY_CONTRIBUTIONS = Object.freeze([]);

/** Keep the last successful snapshot while editing; never carry it to another chat. */
export function useExtensionPromptSnapshot({ characterWs, chat, presets, apiHub, enabled }) {
  const cardId = characterWs.selectedCardId || '';
  const chatFile = chat.committedChatCardId === cardId ? chat.activeChatFile || '' : '';
  const key = JSON.stringify([cardId, chatFile, presets.activeOpenaiDoc?.name, apiHub.apiHubState?.activeModelId]);
  const [snapshot, setSnapshot] = useState(null);
  useEffect(() => {
    if (!enabled || !presets.activeOpenaiDoc) return;
    const controller = new AbortController();
    let disposed = false;
    let timer;
    let pending = false;
    const schedule = (delayMs) => {
      if (disposed || document.visibilityState === 'hidden') return;
      clearTimeout(timer);
      timer = setTimeout(refresh, delayMs);
    };
    const refresh = async () => {
      if (disposed || document.visibilityState === 'hidden' || pending) return;
      pending = true;
      try {
        const isGroup = Boolean(characterWs.isGroupSelected);
        const preview = await compilePromptDryRun({
          characterAvatar: isDemoCardId(cardId) ? '' : cardId,
          isGroup,
          groupId: isGroup ? cardId : '',
          cardOverride: isGroup ? null : characterWs.activeCardFull || null, chatFileName: chatFile,
          presetOverride: presets.activeOpenaiDoc || null, generationType: 'normal',
          targetModel: { modelId: apiHub.apiHubState?.activeModelId || '',
            upstreamModelId: apiHub.activeModelMeta?.upstreamModelId || apiHub.apiHubState?.activeModelId || '',
            protocol: apiHub.activeModelMeta?.protocol || 'openai' },
        }, { signal: controller.signal });
        if (!controller.signal.aborted) setSnapshot({ key, items: preview.pluginContributions || [] });
      } catch { /* Retain a successful snapshot; a later refresh can recover. */ }
      finally {
        pending = false;
        schedule(30000);
      }
    };
    const onVisibilityChange = () => {
      clearTimeout(timer);
      if (document.visibilityState !== 'hidden') schedule(250);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    schedule(250);
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      controller.abort();
    };
  }, [enabled, key, cardId, chatFile, characterWs.isGroupSelected, characterWs.activeCardFull, presets.activeOpenaiDoc,
    apiHub.apiHubState?.activeModelId, apiHub.activeModelMeta?.upstreamModelId, apiHub.activeModelMeta?.protocol]);
  return snapshot?.key === key ? snapshot.items : EMPTY_CONTRIBUTIONS;
}