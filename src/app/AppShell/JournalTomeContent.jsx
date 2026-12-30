import React, { lazy, Suspense } from 'react';
import { ProgressIndicator } from '@ui/index.js';

const LazyJournalTomePanel = lazy(() =>
  import('@features/worlds/JournalTomePanel.jsx').then((m) => ({
    default: m.JournalTomePanel,
  })),
);

export function JournalTomeContent({ characterWs, personasWs, worldsWs, chat, onOpenBeforeLoreEditor, onNotifyToast }) {
  const { cards, activeCharacter, hasActiveCharacter, selectedCardId } = characterWs;
  const { committedChatCardId, activeChatFile } = chat;
  const { activePersonaObj, personaName } = personasWs;
  const resolvedPersonaName = activePersonaObj?.name || personaName;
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
