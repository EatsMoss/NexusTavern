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
  personaName = 'User',
  latestMessageText = '',
  onNotify,
  onBack = null,
}) {
  if (!workspace) return null;

  return (
    <RegexManager
      onBack={onBack}
      masterEnabled={workspace.masterEnabled}
      onToggleMaster={workspace.handleToggleMaster}
      activeScope={workspace.activeScope}
      onChangeScope={workspace.setActiveScope}
      globalScripts={workspace.globalScripts}
      cardScripts={workspace.cardScripts}
      presetScripts={workspace.presetScripts}
      hasActiveCharacter={hasActiveCharacter}
      characterName={activeCharacterName}
      presetName={activePresetName}
      userName={personaName}
      sampleSeedText={latestMessageText}
      scopeFolders={workspace.scopeFolders}
      scopeAssignments={workspace.scopeAssignments}
      onSaveScripts={workspace.handleSaveScripts}
      onSaveFolders={workspace.handleSaveFolders}
      onTransferScript={workspace.handleTransferScript}
      onNotify={onNotify}
    />
  );
}


