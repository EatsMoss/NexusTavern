import React, { lazy, Suspense } from 'react';
import { ViewTransitionStage } from '@ui/index.js';
import { PluginsTomeContent } from './PluginsTomeContent.jsx';
import { MediaTomeContent } from './MediaTomeContent.jsx';
import { PromptsTomeContent } from './PromptsTomeContent.jsx';

const LazyCharacterSheet = lazy(() =>
  import('@features/characters/CharacterSheet/CharacterSheet.jsx').then((m) => ({
    default: m.CharacterSheet,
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
  autoTitle,
  comfyWorkspace,
  refusalCatcher,
  regexWorkspace,
  onNotifyToast,
  activeExtensionId: controlledExtensionId,
  onChangeExtensionId,
  pluginManager,
  mediaProps,
}) {
  return (
    <ViewTransitionStage viewKey={rightTab} mode="tab" fill={rightTab === 'selected'}>
      {rightTab === 'selected' && (
        <Suspense fallback={null}>
          <LazyCharacterSheet {...characterSheetSharedProps} isExpanded={false} />
        </Suspense>
      )}

      {rightTab === 'aiconfig' && (
        <PromptsTomeContent characterWs={characterWs} chat={chat} apiHub={apiHub} presets={presets} aiSubTab={aiSubTab} setAiSubTab={setAiSubTab} promptTokenContext={promptTokenContext} />
      )}
      {rightTab === 'media' && <MediaTomeContent {...mediaProps} />}
      {rightTab === 'extensions' && (
        <PluginsTomeContent
          pluginManager={pluginManager}
          characterWs={characterWs} personasWs={personasWs} apiHub={apiHub} presets={presets}
          chat={chat} promptTokenContext={promptTokenContext} savedChatTokens={savedChatTokens}
          stImporter={stImporter} messageRecap={messageRecap} autoTitle={autoTitle} refusalCatcher={refusalCatcher}
          regexWorkspace={regexWorkspace} comfyWorkspace={comfyWorkspace} onNotifyToast={onNotifyToast}
          activeExtensionId={controlledExtensionId} onChangeExtensionId={onChangeExtensionId}
        />
      )}
    </ViewTransitionStage>
  );
}
