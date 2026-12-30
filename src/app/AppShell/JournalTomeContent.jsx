import React, { lazy, Suspense } from 'react';
import { ProgressIndicator } from '@ui/index.js';
import { resolvePromptTokenBudget } from '@core/presets/promptTokenBudget.js';
import { usePromptPreview } from './usePromptPreview.js';

const LazyJournalTomePanel = lazy(() =>
  import('@features/worlds/JournalTomePanel.jsx').then((m) => ({
    default: m.JournalTomePanel,
  })),
);

export function JournalTomeContent({ characterWs, personasWs, worldsWs, chat, activeOpenaiDoc, apiHub, onOpenBeforeLoreEditor, onNotifyToast }) {
  const { cards, activeCharacter, hasActiveCharacter, selectedCardId } = characterWs;
  const { committedChatCardId, activeChatFile } = chat;
  const { activePersonaObj, personaName } = personasWs;
  const resolvedPersonaName = activePersonaObj?.name || personaName;
  const selection = chat.pluginContext?.getSelection();
  const contextKey = JSON.stringify([worldsWs.scanSettings, worldsWs.scanSettingsPending, worldsWs.scanSettingsSaveError,
    worldsWs.worlds, activePersonaObj?.lorebook, selection?.revision, chat.activeChatWorld,
    chat.loadingChat, chat.loadingCardAndChats, chat.isGenerating]);
  const promptPreview = usePromptPreview({ characterWs, chat, presets: { activeOpenaiDoc }, apiHub: apiHub || {}, contextKey });
  return (
        <Suspense
          fallback={
            <ProgressIndicator
              variant="linear"
              size="sm"
              overlay="top"
              ariaLabel="Loading journal"
            />
          }
        >
          <LazyJournalTomePanel
            worldsWs={worldsWs}
            onNotifyToast={onNotifyToast}
            apiHub={apiHub}
            promptPreview={promptPreview}
            previewDisabled={Boolean(worldsWs.scanSettingsPending || worldsWs.scanSettingsSaveError || chat.loadingChat
              || chat.loadingCardAndChats || chat.isGenerating || !activeChatFile || committedChatCardId !== selectedCardId)}
            availableContextTokens={activeOpenaiDoc?.data ? resolvePromptTokenBudget(activeOpenaiDoc.data).tokenBudget : null}
            cards={cards}
            activeCharacter={activeCharacter}
            activeCardFull={characterWs.activeCardFull}
            hasActiveCharacter={hasActiveCharacter}
            characterName={activeCharacter?.name || ''}
            activeChatFile={committedChatCardId === selectedCardId ? activeChatFile : ''}
            activeChatWorld={chat.activeChatWorld || ''}
            activePersonaName={resolvedPersonaName}
            activePersonaLorebook={activePersonaObj?.lorebook || ''}
            busyCharacterAction={characterWs.busyLinksAction}
            onToggleBindActiveCharacter={async (worldName, nextBound) => {
              const ok = await characterWs.handleToggleWorldOnActiveCard(worldName, nextBound);
              if (ok) await worldsWs.refreshWorlds();
            }}
            onToggleBindCharacter={async (avatar, worldName, nextBound) => {
              const ok = await characterWs.handleToggleWorldOnCharacter(avatar, worldName, nextBound);
              if (ok) await worldsWs.refreshWorlds();
            }}
            onSelectCharacter={characterWs.setSelectedCardId}
            onExtractEmbeddedLore={characterWs.handleImportEmbeddedLoreOnActiveCard}
            onOpenBeforeEditor={onOpenBeforeLoreEditor}
          />
        </Suspense>
  );
}
