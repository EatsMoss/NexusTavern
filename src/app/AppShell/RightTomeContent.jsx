import React, { lazy, Suspense } from 'react';
import { ProgressIndicator, ViewTransitionStage } from '@ui/index.js';
import { CharacterSheet } from '@features/characters/CharacterSheet/CharacterSheet.jsx';
import { PluginsTomeContent } from './PluginsTomeContent.jsx';
import { MediaTomeContent } from './MediaTomeContent.jsx';
import { PromptsTomeContent } from './PromptsTomeContent.jsx';
import { JournalTomeContent } from './JournalTomeContent.jsx';

const LazyAdvancedDefinitionsPanel = lazy(() =>
  import('@features/characters/CharacterSheet/AdvancedDefinitionsPanel.jsx').then((m) => ({
    default: m.AdvancedDefinitionsPanel,
  })),
);
/**
 * Character and prompts router; shared mobile routes retain their existing destinations.
 */
export function RightTomeContent({
  rightTab,
  sheetExpanded,
  characterWs,
  personasWs,
  apiHub,
  presets,
  chat,
  characterSheetSharedProps,
  aiSubTab,
  setAiSubTab,
  promptTokenContext,
  savedChatTokens,
  stImporter,
  messageRecap,
  refusalCatcher,
  regexWorkspace,
  onNotifyToast,
  activeExtensionId: controlledExtensionId,
  onChangeExtensionId,
  journalProps,
}) {
  const {
    matchedActiveCardFull,
    isActiveCardDirty,
    cardSaving,
    handleSaveCardToPng: onSaveCardToPng,
    handleDiscardCardChanges: onDiscardCardChanges,
  } = characterWs;
  return (
    <ViewTransitionStage viewKey={rightTab} mode="tab" fill={rightTab === 'selected' || rightTab === 'worldinfo'}>
      {rightTab === 'worldinfo' && <JournalTomeContent {...journalProps} />}
      {rightTab === 'selected' && (
        <ViewTransitionStage
          viewKey={sheetExpanded ? 'advanced' : 'sheet'}
          depth={sheetExpanded ? 1 : 0}
          fill
        >
          {sheetExpanded ? (
            <Suspense
              fallback={
                <ProgressIndicator
                  variant="linear"
                  size="sm"
                  overlay="top"
                  ariaLabel="Loading advanced definitions"
                />
              }
            >
              <LazyAdvancedDefinitionsPanel
                card={characterSheetSharedProps.card || matchedActiveCardFull}
                isDirty={isActiveCardDirty}
                saving={cardSaving}
                onChangeCardField={characterSheetSharedProps.onChangeCardField}
                onSaveCard={onSaveCardToPng}
                onDiscardChanges={onDiscardCardChanges}
                onCollapseExpand={characterSheetSharedProps.onToggleExpand}
              />
            </Suspense>
          ) : (
            <CharacterSheet {...characterSheetSharedProps} isExpanded={false} />
          )}
        </ViewTransitionStage>
      )}

      {rightTab === 'aiconfig' && (
        <PromptsTomeContent characterWs={characterWs} apiHub={apiHub} presets={presets} aiSubTab={aiSubTab} setAiSubTab={setAiSubTab} promptTokenContext={promptTokenContext} />
      )}
      {rightTab === 'media' && <MediaTomeContent />}
      {rightTab === 'extensions' && (
        <PluginsTomeContent
          characterWs={characterWs} personasWs={personasWs} apiHub={apiHub} presets={presets}
          chat={chat} promptTokenContext={promptTokenContext} savedChatTokens={savedChatTokens}
          stImporter={stImporter} messageRecap={messageRecap} refusalCatcher={refusalCatcher}
          regexWorkspace={regexWorkspace} onNotifyToast={onNotifyToast}
          activeExtensionId={controlledExtensionId} onChangeExtensionId={onChangeExtensionId}
        />
      )}
    </ViewTransitionStage>
  );
}
