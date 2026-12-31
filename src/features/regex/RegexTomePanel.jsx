import React from 'react';
import { RegexManager } from '@ui/organisms/RegexManager/RegexManager.jsx';

/**
 * RegexTomePanel — Right Tome `Plugins` tab panel backed by `useRegexWorkspace`.
 */
export function RegexTomePanel({
  workspace,
  hasActiveCharacter = false,
  activeCharacterName = '',
  activePresetName = '',
  activeCardAvatar = '',
  cards = [],
  personaName = 'User',
  latestMessageText = '',
  onNotify,
  onBack = null,
  hideBackButton = false,
}) {
  if (!workspace) return null;

  return (
    <RegexManager
      onBack={onBack}
      hideBackButton={hideBackButton}
      masterEnabled={workspace.masterEnabled}
      onToggleMaster={workspace.handleToggleMaster}
      globalScripts={workspace.globalScripts}
      activeScripts={workspace.activeScripts}
      bindings={workspace.bindings}
      cards={cards}
      activeCardAvatar={activeCardAvatar}
      hasActiveCharacter={hasActiveCharacter}
      characterName={activeCharacterName}
      presetName={activePresetName}
      userName={personaName}
      sampleSeedText={latestMessageText}
      scopeFolders={workspace.scopeFolders}
      scopeAssignments={workspace.scopeAssignments}
      onSaveScripts={workspace.handleSaveScripts}
      onSaveFolders={workspace.handleSaveFolders}
      onToggleBinding={workspace.handleToggleBinding}
      onNotify={onNotify}
    />
  );
}


