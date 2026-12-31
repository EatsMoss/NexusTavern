import React, { useState, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { ProgressIndicator } from '../../atoms/ProgressIndicator/ProgressIndicator.jsx';
import { ViewTransitionStage } from '../../atoms/ViewTransitionStage/ViewTransitionStage.jsx';
import { BookmarkRibbons } from '../../molecules/BookmarkRibbons/BookmarkRibbons.jsx';
import { Divider } from '../../atoms/Divider/Divider.jsx';
import { Dropdown } from '../../molecules/Dropdown/Dropdown.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';
import { PanelScreenHeader } from '../../molecules/PanelScreenHeader/PanelScreenHeader.jsx';
import { useViewport } from '@core/hooks/useViewport.js';
import { AvatarStack } from '../../molecules/AvatarStack/AvatarStack.jsx';
import { SettingsGroup } from '../../molecules/SettingsCard/SettingsCard.jsx';
import {
  CharacterLinkActionButton,
  CharacterBindingBar,
} from '../../molecules/CharacterBindingBar/CharacterBindingBar.jsx';
import { PromptManager } from '../PromptManager/PromptManager.jsx';
import {
  PresetSamplersCard,
  PresetSamplersTab,
} from './PresetSamplersTab.jsx';
import { PresetManageModals } from './PresetManageModals.jsx';
import './PresetVaultInspector.css';

const PRESET_SUB_TABS = [
  { id: 'prompts', label: 'Prompts' },
  { id: 'samplers', label: 'Settings' },
];

function formatPresetTimestamp(item) {
  if (!item) return { label: '', title: '' };
  const updatedMs =
    Number(item.updatedAtMs || (item.updatedAt ? Date.parse(item.updatedAt) : 0)) || 0;
  const createdMs =
    Number(item.createdAtMs || (item.createdAt ? Date.parse(item.createdAt) : 0)) || 0;
  const primaryMs = updatedMs || createdMs;
  if (!primaryMs) return { label: '', title: '' };

  try {
    const d = new Date(primaryMs);
    const nowYear = new Date().getFullYear();
    const sameYear = d.getFullYear() === nowYear;
    const datePart = d.toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      ...(sameYear ? {} : { year: 'numeric' }),
    });
    const timePart = d.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const fullFormat = {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    };
    const titleParts = [];
    if (updatedMs) {
      titleParts.push(`Updated: ${new Date(updatedMs).toLocaleString('en-US', fullFormat)}`);
    }
    if (createdMs) {
      titleParts.push(`Created: ${new Date(createdMs).toLocaleString('en-US', fullFormat)}`);
    }
    return {
      label: `${datePart} · ${timePart}`,
      title: titleParts.join(' • '),
    };
  } catch {
    return { label: '', title: '' };
  }
}

export function PresetVaultInspector({
  openaiPresets = [],
  activePresets = {},
  onSelectPreset,
  starredPresets = [],
  onToggleStarPreset,
  presetFolders = [],
  onCreatePresetFolder,
  onRenamePresetFolder,
  onDeletePresetFolder,
  onAssignPresetFolder,
  onSaveAsPreset,
  onCreateEmptyPreset,
  onExportAllPresets,
  exportingPresets = false,
  onRenamePreset,
  onDuplicatePreset,
  onDeletePreset,
  onBulkDeletePresets,
  onExportPreset,
  onImportPresetFiles,
  onRevertPreset,
  isPresetDirty = false,
  activeOpenaiDoc = null,
  onChangeOpenaiDoc,
  onSaveOpenaiDoc,
  aiSubTab: controlledAiSubTab,
  onChangeAiSubTab,
  savingPreset = false,
  loadingPreset = false,
  promptTokenContext = null,
  promptManagerSlot = null,
  activeModelMeta = null,
  editingPromptSelection = null,
  onChangeEditingPromptSelection,
  cards = [],
  activeCharacter = null,
  hasActiveCharacter = false,
  characterBindings = {},
  onBindCharacterPreset,
  onUnbindAllCharactersFromPreset,
  onSelectCharacter,
  workspaceSlots = null,
}) {
  const { isMobile } = useViewport();
  const [internalAiSubTab, setInternalAiSubTab] = useState('prompts'); // 'prompts' | 'samplers' (Settings)
  const rawSubTab = controlledAiSubTab || internalAiSubTab;
  const aiSubTab =
    rawSubTab === 'prompt-settings' && workspaceSlots ? 'prompt-settings' : rawSubTab === 'samplers' || rawSubTab === 'settings' ? 'samplers' : 'prompts';
  const renderSidebar = (content) => workspaceSlots ? workspaceSlots.sidebar && createPortal(content, workspaceSlots.sidebar) : content;
  const renderSettings = (content) => workspaceSlots ? workspaceSlots.settings && createPortal(content, workspaceSlots.settings) : content;
  const handleSelectAiSubTab = (val) => {
    setInternalAiSubTab(val);
    onChangeAiSubTab?.(val);
  };

  // Preset Management Modals State
  const [saveAsModalOpen, setSaveAsModalOpen] = useState(false);
  const [createEmptyPresetMode, setCreateEmptyPresetMode] = useState(false);
  const [saveAsDraftName, setSaveAsDraftName] = useState('');
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [renameDraftName, setRenameDraftName] = useState('');
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportWithConnection, setExportWithConnection] = useState(false);
  const [unsavedSwitchTarget, setUnsavedSwitchTarget] = useState(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const fileInputRef = useRef(null);

  const cardsByAvatar = useMemo(() => {
    const map = new Map();
    for (const c of cards) {
      const av = c?.avatar || c?.id;
      if (av) map.set(av, c);
    }
    return map;
  }, [cards]);

  const boundCharactersByPreset = useMemo(() => {
    const byPreset = new Map();
    if (!characterBindings || typeof characterBindings !== 'object') return byPreset;
    for (const [avatar, presetName] of Object.entries(characterBindings)) {
      if (!avatar || !presetName) continue;
      const cardObj = cardsByAvatar.get(avatar);
      if (!cardObj) continue;
      const list = byPreset.get(presetName) || [];
      list.push(cardObj);
      byPreset.set(presetName, list);
    }
    return byPreset;
  }, [characterBindings, cardsByAvatar]);

  const enrichedAvailableCharacters = useMemo(
    () =>
      cards
        .filter((c) => c && (c.avatar || c.id) && !String(c.id || '').startsWith('c_'))
        .map((c) => {
          const av = c.avatar || c.id;
          return {
            ...c,
            boundPresetName: characterBindings?.[av] || '',
          };
        }),
    [cards, characterBindings],
  );

  const effectiveActiveCharacter = useMemo(() => {
    if (!hasActiveCharacter || !activeCharacter) return null;
    const av = activeCharacter.avatar || activeCharacter.id || '';
    if (!av || av.startsWith('c_')) return null;
    return cardsByAvatar.get(av) || activeCharacter;
  }, [hasActiveCharacter, activeCharacter, cardsByAvatar]);

  const currentCategory = 'openai';
  const currentList = openaiPresets;
  const currentSelectedName = activePresets.openai;
  const oaiData = activeOpenaiDoc?.data || {};
  const orderedPrompts = activeOpenaiDoc?.orderedPrompts || [];
  const unlinkedPrompts = activeOpenaiDoc?.unlinkedPrompts || [];

  const patchOaiField = (patch) => {
    if (!activeOpenaiDoc) return;
    onChangeOpenaiDoc?.({
      ...activeOpenaiDoc,
      data: { ...oaiData, ...patch },
    });
  };

  const handleRequestSwitchPreset = (nextName) => {
      if (!nextName || (nextName === currentSelectedName && activeOpenaiDoc)) return;
      if (isPresetDirty) {
        setUnsavedSwitchTarget({ category: currentCategory, name: nextName });
        return;
      }
      onSelectPreset?.(currentCategory, nextName);
    };

    const handleFilesImport = async (fileList) => {
      if (!fileList || fileList.length === 0) return;
      const parsedItems = [];
      for (const file of Array.from(fileList)) {
        try {
          const text = await file.text();
          const json = JSON.parse(text);
          const cleanName = file.name.replace(/\.(json|settings)$/i, '').trim();
          parsedItems.push({ name: cleanName || 'Imported Preset', data: json });
        } catch {
          // skip invalid JSON file
        }
      }
      if (parsedItems.length > 0) {
        onImportPresetFiles?.(currentCategory, parsedItems);
      }
    };

    const manageMenuItems = [
      {
        id: 'save-as',
        label: 'Save As / New Preset...',
        icon: 'plus',
        onClick: () => {
          setCreateEmptyPresetMode(false);
          setSaveAsDraftName(`${currentSelectedName || 'Preset'} (Custom)`);
          setSaveAsModalOpen(true);
        },
      },
      {
        id: 'rename',
        label: 'Rename Preset...',
        icon: 'edit',
        onClick: () => {
          setRenameDraftName(currentSelectedName || '');
          setRenameModalOpen(true);
        },
      },
      {
        id: 'duplicate',
        label: 'Duplicate Preset',
        icon: 'copy',
        onClick: () => onDuplicatePreset?.(currentCategory, currentSelectedName),
      },
      { divider: true },
      {
        id: 'import',
        label: 'Import JSON Preset(s)...',
        icon: 'fileImport',
        onClick: () => fileInputRef.current?.click(),
      },
      {
        id: 'export',
        label: 'Export Preset...',
        icon: 'fileExport',
        onClick: () => {
          setExportWithConnection(false);
          setExportModalOpen(true);
        },
      },
      ...(isPresetDirty
        ? [
            {
              id: 'revert',
              label: 'Revert Unsaved Edits',
              icon: 'undo',
              onClick: () => onRevertPreset?.(currentCategory, currentSelectedName),
            },
          ]
        : []),
      { divider: true },
      {
        id: 'delete',
        label: 'Delete Preset...',
        icon: 'trash',
        danger: true,
        onClick: () => setDeleteModalOpen(true),
      },
    ];

    return (
      <div className="bb-aiconfig-root">
        {renderSidebar(<div className="bb-prompts-preset-tools">
        {(!isMobile || workspaceSlots) && <PanelScreenHeader title="Prompt Presets" count={currentList.length}
          variant="page" fullBleed actions={
            <>
              <Button variant="b1" emphasis="outlined" size="sm" icon="fileImport"
                title="Import JSON preset(s)" onClick={() => fileInputRef.current?.click()}>
                Import
              </Button>
              <Button variant="b1" emphasis="filled" size="sm" icon="plus"
                title="Create a new prompt preset" onClick={() => {
                  setCreateEmptyPresetMode(true);
                  setSaveAsDraftName('');
                  setSaveAsModalOpen(true);
                }}>
                New
              </Button>
              <KebabMenu size="sm" title="Preset library actions" items={[
                { id: 'export-all-presets', label: 'Export All Presets', icon: 'fileExport',
                  disabled: exportingPresets || currentList.length === 0, onClick: onExportAllPresets },
              ]} />
            </>
          } />}
        {(loadingPreset || savingPreset) && (
          <ProgressIndicator
            variant="linear"
            size="sm"
            overlay="top"
            ariaLabel={savingPreset ? 'Saving preset' : 'Loading preset'}
          />
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.settings"
          multiple
          className="bb-preset-file-input"
          onChange={(e) => {
            handleFilesImport(e.target.files);
            e.target.value = '';
          }}
        />

        <section
          className={`bb-preset-dropzone bb-preset-header-bar ${isDraggingFiles ? 'is-dragging-file' : ''}`}
          onDragOver={(e) => {
            if (e.dataTransfer?.types?.includes('Files')) {
              e.preventDefault();
              setIsDraggingFiles(true);
            }
          }}
          onDragLeave={() => setIsDraggingFiles(false)}
          onDrop={(e) => {
            if (e.dataTransfer?.files?.length) {
              e.preventDefault();
              setIsDraggingFiles(false);
              handleFilesImport(e.dataTransfer.files);
            }
          }}
        >
          {isDraggingFiles && (
            <div className="bb-preset-dropzone-overlay">
              <Icon name="fileImport" size={22} />
              <span>Drop .json preset file(s) to import</span>
            </div>
          )}

          <Dropdown
              options={currentList.map((item) => {
                const ts = formatPresetTimestamp(item);
                return {
                  value: item.name,
                  label: item.name,
                  folderId: item.folderId || null,
                  createdAt: item.createdAt,
                  createdAtMs: item.createdAtMs,
                  updatedAt: item.updatedAt,
                  updatedAtMs: item.updatedAtMs,
                  timestamp: ts.label,
                  timestampTitle: ts.title,
                  meta:
                    item.promptsCount !== undefined
                      ? `${item.promptsCount} prompts`
                      : `${Math.max(1, Math.round((item.fileSize || 0) / 1024))} KB`,
                };
              })}
              value={currentSelectedName || ''}
              triggerSuffix={isPresetDirty ? '· unsaved edits' : ''}
              onChange={handleRequestSwitchPreset}
              starredValues={starredPresets}
              onToggleStar={(val) => onToggleStarPreset?.(val, currentCategory)}
              sortable
              enableFolders
              folders={presetFolders}
              onCreateFolder={(folderName, selectedNames) =>
                onCreatePresetFolder?.(currentCategory, folderName, selectedNames)
              }
              onRenameFolder={(folderId, newName) =>
                onRenamePresetFolder?.(currentCategory, folderId, newName)
              }
              onDeleteFolder={(folderId) =>
                onDeletePresetFolder?.(currentCategory, folderId)
              }
              onAssignFolder={(names, folderId) =>
                onAssignPresetFolder?.(currentCategory, names, folderId)
              }
              enableBulkEdit
              onBulkDelete={(names) => onBulkDeletePresets?.(currentCategory, names)}
              triggerAction={
                <div className="bb-preset-action-group">
                  {isPresetDirty && (
                    <Tooltip content="Revert unsaved edits">
                      <Button
                        variant="b2"
                        size="md"
                        icon="undo"
                        aria-label="Revert unsaved edits"
                        onClick={() => onRevertPreset?.(currentCategory, currentSelectedName)}
                      />
                    </Tooltip>
                  )}
                  <Tooltip
                    content={
                      savingPreset
                        ? 'Saving preset...'
                        : 'Save changes to active preset file'
                    }
                  >
                    <Button
                      variant="b1"
                      emphasis="filled"
                      size="md"
                      icon="save"
                      disabled={savingPreset}
                      aria-label={
                        savingPreset
                          ? 'Saving preset'
                          : 'Save changes to active preset file'
                      }
                      onClick={onSaveOpenaiDoc}
                    />
                  </Tooltip>
                  <KebabMenu size="md" items={manageMenuItems} title="More preset actions" />
                </div>
              }
              renderTriggerTail={() => {
                const selectedBound =
                  boundCharactersByPreset.get(currentSelectedName) || [];
                if (selectedBound.length === 0) return null;
                return (
                  <AvatarStack
                    size={20}
                    maxVisible={3}
                    overlap={0.35}
                    items={selectedBound.map((ch) => ({
                      id: ch.avatar || ch.id,
                      name: ch.name || ch.avatar,
                      initials: ch.initials,
                      avatarUrl: ch.thumbnailUrl || ch.avatarUrl || null,
                      title: `Bound to ${ch.name || ch.avatar}`,
                    }))}
                  />
                );
              }}
              renderOptionTail={(opt) => {
                const rowBound = boundCharactersByPreset.get(opt.value) || [];
                const activeAv =
                  effectiveActiveCharacter?.avatar || effectiveActiveCharacter?.id || '';
                const activeCurrentPreset = activeAv
                  ? characterBindings?.[activeAv] || ''
                  : '';
                return (
                  <CharacterLinkActionButton
                    targetLabel={opt.label}
                    linkedCharacters={rowBound}
                    activeCharacter={effectiveActiveCharacter}
                    activeCharacterBoundOther={
                      activeCurrentPreset && activeCurrentPreset !== opt.value
                        ? activeCurrentPreset
                        : ''
                    }
                    onToggleActiveCharacter={
                      activeAv && onBindCharacterPreset
                        ? (nextBound) =>
                            onBindCharacterPreset(
                              activeAv,
                              nextBound ? opt.value : null,
                            )
                        : undefined
                    }
                  />
                );
              }}
            />
        </section>
        </div>)}

        {!workspaceSlots && <Divider fullBleed />}
        {!workspaceSlots && <BookmarkRibbons
          variant="secondary"
          tabs={PRESET_SUB_TABS}
          activeId={aiSubTab}
          onChange={handleSelectAiSubTab}
        />}

        {renderSettings(<>
        {currentSelectedName && (!workspaceSlots || aiSubTab === 'samplers') && (
          <SettingsGroup title="Scope & Samplers" icon="sliders">
            <CharacterBindingBar
              entityName={currentSelectedName}
              description=""
              showAvatarStack
              linkedCharacters={boundCharactersByPreset.get(currentSelectedName) || []}
              availableCharacters={enrichedAvailableCharacters}
              activeCharacter={effectiveActiveCharacter}
              activeCharacterBoundOther={(() => {
                const activeAv =
                  effectiveActiveCharacter?.avatar || effectiveActiveCharacter?.id || '';
                const cur = activeAv ? characterBindings?.[activeAv] || '' : '';
                return cur && cur !== currentSelectedName ? cur : '';
              })()}
              onBindCharacter={(av) =>
                onBindCharacterPreset?.(av, currentSelectedName)
              }
              onUnbindCharacter={(av) => onBindCharacterPreset?.(av, null)}
              onUnbindAll={
                onUnbindAllCharactersFromPreset
                  ? () => onUnbindAllCharactersFromPreset(currentSelectedName)
                  : undefined
              }
              onSelectCharacter={onSelectCharacter}
            />

            <PresetSamplersCard
              oaiData={oaiData}
              patchOaiField={patchOaiField}
              activeModelMeta={activeModelMeta}
              defaultOpen={Boolean(workspaceSlots)}
            />
          </SettingsGroup>
        )}

        <ViewTransitionStage
          viewKey={aiSubTab}
          mode="tab"
          className="bb-preset-subtab-stage"
        >
        {aiSubTab === (workspaceSlots ? 'prompt-settings' : 'samplers') && (
          <PresetSamplersTab
            oaiData={oaiData}
            patchOaiField={patchOaiField}
            activeModelMeta={activeModelMeta}
          />
        )}
        </ViewTransitionStage>
        </>)}

        {activeOpenaiDoc && (workspaceSlots || aiSubTab === 'prompts') &&
          renderSidebar(promptManagerSlot || (
            <PromptManager
              orderedPrompts={orderedPrompts}
              unlinkedPrompts={unlinkedPrompts}
              oaiData={oaiData}
              onPatchOaiField={patchOaiField}
              tokenContext={promptTokenContext}
              activeEditorSelection={editingPromptSelection}
              onChangeEditorSelection={(selection) => {
                if (workspaceSlots) handleSelectAiSubTab('prompts');
                onChangeEditingPromptSelection?.(selection);
              }}
              onChangePrompts={({ orderedPrompts: nextOrdered, unlinkedPrompts: nextUnlinked }) => {
                onChangeOpenaiDoc?.({
                  ...activeOpenaiDoc,
                  orderedPrompts: nextOrdered,
                  unlinkedPrompts: nextUnlinked,
                });
              }}
            />
          ))}

        <PresetManageModals
          currentCategory={currentCategory}
          currentSelectedName={currentSelectedName}
          activeDoc={activeOpenaiDoc}
          saveAsModalOpen={saveAsModalOpen}
          setSaveAsModalOpen={setSaveAsModalOpen}
          saveAsDraftName={saveAsDraftName}
          setSaveAsDraftName={setSaveAsDraftName}
          onSaveAsPreset={onSaveAsPreset}
          createEmptyPresetMode={createEmptyPresetMode}
          onCreateEmptyPreset={onCreateEmptyPreset}
          onCreatedPreset={(preset) => handleRequestSwitchPreset(preset.name)}
          renameModalOpen={renameModalOpen}
          setRenameModalOpen={setRenameModalOpen}
          renameDraftName={renameDraftName}
          setRenameDraftName={setRenameDraftName}
          onRenamePreset={onRenamePreset}
          exportModalOpen={exportModalOpen}
          setExportModalOpen={setExportModalOpen}
          exportWithConnection={exportWithConnection}
          setExportWithConnection={setExportWithConnection}
          onExportPreset={onExportPreset}
          deleteModalOpen={deleteModalOpen}
          setDeleteModalOpen={setDeleteModalOpen}
          onDeletePreset={onDeletePreset}
          unsavedSwitchTarget={unsavedSwitchTarget}
          setUnsavedSwitchTarget={setUnsavedSwitchTarget}
          onSelectPreset={onSelectPreset}
          onSaveActiveDoc={onSaveOpenaiDoc}
        />
      </div>
    );
}
