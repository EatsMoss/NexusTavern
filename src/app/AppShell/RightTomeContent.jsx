import React, { lazy, Suspense } from 'react';
import { ProgressIndicator, ViewTransitionStage } from '@ui/index.js';
import { CharacterSheet } from '@features/characters/CharacterSheet/CharacterSheet.jsx';
import { PluginsTomeContent } from './PluginsTomeContent.jsx';
import { MediaTomeContent } from './MediaTomeContent.jsx';

const LazyAdvancedDefinitionsPanel = lazy(() =>
  import('@features/characters/CharacterSheet/AdvancedDefinitionsPanel.jsx').then((m) => ({
    default: m.AdvancedDefinitionsPanel,
  })),
);
const LazyPresetVaultInspector = lazy(() =>
  import('@ui/organisms/PresetVaultInspector/PresetVaultInspector.jsx').then((m) => ({
    default: m.PresetVaultInspector,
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
}) {
  const {
    matchedActiveCardFull,
    isActiveCardDirty,
    cardSaving,
    handleSaveCardToPng: onSaveCardToPng,
    handleDiscardCardChanges: onDiscardCardChanges,
    cards,
    activeCharacter,
    hasActiveCharacter,
    handleSelectCard: onSelectCard,
  } = characterWs;
  const {
    openaiPresets,
    activePresets,
    starredPresets,
    presetCategoryMeta,
    handleSelectPreset: onSelectPreset,
    handleRevertPreset: onRevertPreset,
    handlePresetMetaPatch: onPresetMetaPatch,
    handleSaveAsPreset: onSaveAsPreset,
    handleRenamePreset: onRenamePreset,
    handleDuplicatePreset: onDuplicatePreset,
    handleDeletePreset: onDeletePreset,
    handleBulkDeletePresets: onBulkDeletePresets,
    handleExportPreset: onExportPreset,
    handleImportPresetFiles: onImportPresetFiles,
    isCurrentPresetDirty,
    activeOpenaiDoc,
    setActiveOpenaiDoc,
    handleSavePresetDoc: onSavePresetDoc,
    savingPreset,
    loadingPreset,
    editingPromptSelection,
    handleChangeEditingPromptSelection: onChangeEditingPromptSelection,
    handleBindPresetToCharacter: onBindPresetToCharacter,
    handleUnbindAllCharactersFromPreset: onUnbindAllCharactersFromPreset,
  } = presets;
  const { activeModelMeta } = apiHub;
  return (
    <ViewTransitionStage viewKey={rightTab} mode="tab" fill={rightTab === 'selected'}>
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
        <Suspense
          fallback={
            <ProgressIndicator
              variant="linear"
              size="sm"
              overlay="top"
              ariaLabel="Loading prompt inspector"
            />
          }
        >
          <LazyPresetVaultInspector
            openaiPresets={openaiPresets}
            activePresets={activePresets}
            onSelectPreset={onSelectPreset}
            starredPresets={presetCategoryMeta.openai?.starred || starredPresets}
            onToggleStarPreset={(val, cat = 'openai') =>
              onPresetMetaPatch(cat, { toggleStar: val })
            }
            presetFolders={presetCategoryMeta.openai?.folders || []}
            onCreatePresetFolder={(cat, name, names) =>
              onPresetMetaPatch(cat, { createFolder: { name, names } })
            }
            onRenamePresetFolder={(cat, folderId, name) =>
              onPresetMetaPatch(cat, { renameFolder: { folderId, name } })
            }
            onDeletePresetFolder={(cat, folderId) =>
              onPresetMetaPatch(cat, { deleteFolder: { folderId } })
            }
            onAssignPresetFolder={(cat, names, folderId) =>
              onPresetMetaPatch(cat, { assignFolder: { names, folderId } })
            }
            onSaveAsPreset={onSaveAsPreset}
            onRenamePreset={onRenamePreset}
            onDuplicatePreset={onDuplicatePreset}
            onDeletePreset={onDeletePreset}
            onBulkDeletePresets={onBulkDeletePresets}
            onExportPreset={onExportPreset}
            onImportPresetFiles={onImportPresetFiles}
            onRevertPreset={onRevertPreset}
            isPresetDirty={isCurrentPresetDirty}
            activeOpenaiDoc={activeOpenaiDoc}
            onChangeOpenaiDoc={setActiveOpenaiDoc}
            onSaveOpenaiDoc={() => onSavePresetDoc('openai', activeOpenaiDoc)}
            aiSubTab={aiSubTab}
            onChangeAiSubTab={setAiSubTab}
            savingPreset={savingPreset}
            loadingPreset={loadingPreset}
            promptTokenContext={promptTokenContext}
            activeModelMeta={activeModelMeta}
            editingPromptSelection={editingPromptSelection}
            onChangeEditingPromptSelection={onChangeEditingPromptSelection}
            cards={cards}
            activeCharacter={activeCharacter}
            hasActiveCharacter={hasActiveCharacter}
            characterBindings={presetCategoryMeta.openai?.characterBindings || {}}
            onBindCharacterPreset={(avatar, presetName) =>
              onBindPresetToCharacter(avatar, presetName, 'openai')
            }
            onUnbindAllCharactersFromPreset={(presetName) =>
              onUnbindAllCharactersFromPreset(presetName, 'openai')
            }
            onSelectCharacter={onSelectCard}
          />
        </Suspense>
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
