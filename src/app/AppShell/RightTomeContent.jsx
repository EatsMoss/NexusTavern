import React, { lazy, Suspense } from 'react';
import { EmptyState, ViewTransitionStage } from '@ui/index.js';
import { GroupMemberSwitcherBar } from '@features/groups/GroupMemberSwitcherBar.jsx';
import { MediaTomeContent } from './MediaTomeContent.jsx';
import { PromptsTomeContent } from './PromptsTomeContent.jsx';

const LazyPluginsTomeContent = lazy(() =>
  import('./PluginsTomeContent.jsx').then((m) => ({
    default: m.PluginsTomeContent,
  })),
);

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
  inspectedGroupMemberId = '',
  onSelectInspectedGroupMember = null,
}) {
  const isGroup = Boolean(characterWs?.isGroupSelected && characterWs?.activeGroup);
  const hasGroupParticipants = Boolean(
    isGroup &&
      (characterWs.activeGroup.scenarioCard ||
        (Array.isArray(characterWs.activeGroup.members) && characterWs.activeGroup.members.length > 0)),
  );

  return (
    <ViewTransitionStage viewKey={rightTab} mode="tab" fill={rightTab === 'selected'}>
      {rightTab === 'selected' && (
        <Suspense fallback={null}>
          {isGroup ? (
            <div className="bb-group-switcher-wrap">
              <GroupMemberSwitcherBar
                group={characterWs.activeGroup}
                cards={characterWs.cards}
                activeMemberId={inspectedGroupMemberId}
                onSelectMember={onSelectInspectedGroupMember}
              />
              {hasGroupParticipants ? (
                <LazyCharacterSheet {...characterSheetSharedProps} isExpanded={false} />
              ) : (
                <EmptyState
                  icon="users"
                  title="No Participants Yet"
                  description="Open the group menu in the top bar or drag character cards onto the top bar title to add members."
                />
              )}
            </div>
          ) : (
            <LazyCharacterSheet {...characterSheetSharedProps} isExpanded={false} />
          )}
        </Suspense>
      )}

      {rightTab === 'aiconfig' && (
        <PromptsTomeContent characterWs={characterWs} chat={chat} apiHub={apiHub} presets={presets} aiSubTab={aiSubTab} setAiSubTab={setAiSubTab} promptTokenContext={promptTokenContext} />
      )}
      {rightTab === 'media' && <MediaTomeContent {...mediaProps} />}
      {rightTab === 'extensions' && (
        <Suspense fallback={null}>
          <LazyPluginsTomeContent
            pluginManager={pluginManager}
            characterWs={characterWs} personasWs={personasWs} apiHub={apiHub} presets={presets}
            chat={chat} promptTokenContext={promptTokenContext} savedChatTokens={savedChatTokens}
            stImporter={stImporter} messageRecap={messageRecap} autoTitle={autoTitle} refusalCatcher={refusalCatcher}
            regexWorkspace={regexWorkspace} comfyWorkspace={comfyWorkspace} onNotifyToast={onNotifyToast}
            activeExtensionId={controlledExtensionId} onChangeExtensionId={onChangeExtensionId}
          />
        </Suspense>
      )}
    </ViewTransitionStage>
  );
}
