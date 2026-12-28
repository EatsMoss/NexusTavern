import React, { lazy, Suspense } from 'react';
import { usePromptPreview } from './usePromptPreview.js';
import { PromptTracePanel } from '@ui/organisms/PromptTracePanel/PromptTracePanel.jsx';
import { ProgressIndicator } from '@ui/index.js';

const LazyPresetVaultInspector = lazy(() =>
  import('@ui/organisms/PresetVaultInspector/PresetVaultInspector.jsx').then((m) => ({
    default: m.PresetVaultInspector,
  })),
);
export function PromptsTomeContent({ characterWs, chat, apiHub, presets, aiSubTab, setAiSubTab, promptTokenContext }) {
  const promptPreview = usePromptPreview({ characterWs, chat, presets, apiHub });
  const { cards, activeCharacter, hasActiveCharacter, handleSelectCard: onSelectCard } = characterWs;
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
            promptPreviewSlot={<PromptTracePanel {...promptPreview} />}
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
            onCreateEmptyPreset={presets.handleCreateEmptyPreset}
            onExportAllPresets={presets.handleExportAllPresets}
            exportingPresets={presets.exportingPresets}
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
  );
}
