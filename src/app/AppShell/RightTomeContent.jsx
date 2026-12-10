import React, { lazy, Suspense } from 'react';
import { ProgressIndicator, ViewTransitionStage } from '@ui/index.js';
import { CharacterSheet } from '@features/characters/CharacterSheet/CharacterSheet.jsx';
import { PluginsTomeContent } from './PluginsTomeContent.jsx';
import { MediaTomeContent } from './MediaTomeContent.jsx';
import { PromptsTomeContent } from './PromptsTomeContent.jsx';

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
  comfyWorkspace,
  refusalCatcher,
  regexWorkspace,
  onNotifyToast,
  activeExtensionId: controlledExtensionId,
  onChangeExtensionId,
}) {
  const {
    matchedActiveCardFull,
    isActiveCardDirty,
    cardSaving,
    handleSaveCardToPng: onSaveCardToPng,
    handleDiscardCardChanges: onDiscardCardChanges,
  } = characterWs;
  return (
    <ViewTransitionStage viewKey={rightTab} mode="tab" fill={rightTab === 'selected' || rightTab === 'advanced'}>
      {rightTab === 'selected' && (
        <CharacterSheet {...characterSheetSharedProps} isExpanded={false} />
      )}
      {rightTab === 'advanced' && (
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
          />
        </Suspense>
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
          regexWorkspace={regexWorkspace} comfyWorkspace={comfyWorkspace} onNotifyToast={onNotifyToast}
          activeExtensionId={controlledExtensionId} onChangeExtensionId={onChangeExtensionId}
        />
      )}
    </ViewTransitionStage>
  );
}
