import React, { useState, useEffect } from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Input } from '../../atoms/Input/Input.jsx';
import { SettingsGroup, SettingsCard } from '../../molecules/SettingsCard/SettingsCard.jsx';
import { Modal } from '../Modal/Modal.jsx';
import { UnsavedChangesModal } from '../UnsavedChangesModal/UnsavedChangesModal.jsx';

export function PresetManageModals({
  currentCategory = 'openai',
  currentSelectedName = '',
  activeDoc = null,
  saveAsModalOpen = false,
  setSaveAsModalOpen,
  saveAsDraftName = '',
  setSaveAsDraftName,
  onSaveAsPreset,
  createEmptyPresetMode = false,
  onCreateEmptyPreset,
  onCreatedPreset,
  renameModalOpen = false,
  setRenameModalOpen,
  renameDraftName = '',
  setRenameDraftName,
  onRenamePreset,
  exportModalOpen = false,
  setExportModalOpen,
  exportWithConnection = false,
  setExportWithConnection,
  onExportPreset,
  deleteModalOpen = false,
  setDeleteModalOpen,
  onDeletePreset,
  unsavedSwitchTarget = null,
  setUnsavedSwitchTarget,
  onSelectPreset,
  onSaveActiveDoc,
}) {
  const [initialSaveAsName, setInitialSaveAsName] = useState('');
  const [creatingPreset, setCreatingPreset] = useState(false);
  const [createError, setCreateError] = useState('');
  const [saveAsUnsavedOpen, setSaveAsUnsavedOpen] = useState(false);
  const [renameUnsavedOpen, setRenameUnsavedOpen] = useState(false);

  useEffect(() => {
    if (saveAsModalOpen) {
      setCreateError('');
      setInitialSaveAsName(saveAsDraftName);
      setSaveAsUnsavedOpen(false);
    } else {
      setSaveAsUnsavedOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveAsModalOpen]);

  useEffect(() => {
    if (!renameModalOpen) {
      setRenameUnsavedOpen(false);
    }
  }, [renameModalOpen]);

  const isSaveAsDirty =
    saveAsModalOpen && saveAsDraftName.trim() !== initialSaveAsName.trim();
  const canConfirmSaveAs = Boolean(saveAsDraftName.trim()) && !creatingPreset;

  const handleRequestCloseSaveAs = () => {
    if (creatingPreset) return;
    if (isSaveAsDirty) {
      setSaveAsUnsavedOpen(true);
      return;
    }
    setSaveAsModalOpen(false);
  };

  const handleConfirmSaveAs = async () => {
    const clean = saveAsDraftName.trim();
    if (!clean || creatingPreset) return;
    if (createEmptyPresetMode) {
      setCreatingPreset(true);
      setCreateError('');
      try {
        const preset = await onCreateEmptyPreset(clean);
        setSaveAsUnsavedOpen(false);
        setSaveAsModalOpen(false);
        onCreatedPreset?.(preset);
      } catch (err) {
        setCreateError(err.message || 'Failed to create preset');
      } finally {
        setCreatingPreset(false);
      }
      return;
    }
    onSaveAsPreset?.(currentCategory, clean, activeDoc);
    setSaveAsUnsavedOpen(false);
    setSaveAsModalOpen(false);
  };

  const isRenameDirty =
    renameModalOpen && renameDraftName.trim() !== (currentSelectedName || '').trim();
  const canConfirmRename =
    Boolean(renameDraftName.trim()) && renameDraftName.trim() !== currentSelectedName;

  const handleRequestCloseRename = () => {
    if (isRenameDirty) {
      setRenameUnsavedOpen(true);
      return;
    }
    setRenameModalOpen(false);
  };

  const handleConfirmRename = () => {
    const clean = renameDraftName.trim();
    if (!clean || clean === currentSelectedName) return;
    onRenamePreset?.(currentCategory, currentSelectedName, clean);
    setRenameUnsavedOpen(false);
    setRenameModalOpen(false);
  };

  return (
    <>
      <Modal
        open={saveAsModalOpen}
        onClose={handleRequestCloseSaveAs}
        title={createEmptyPresetMode ? 'New Prompt Preset' : 'Save Preset As'}
        subtitle={createEmptyPresetMode ? 'Base RP structure with empty Main and Last prompts' : 'New Chat Completion preset'}
        icon="plus"
        width={420}
        footer={
          <>
            <Button variant="b1" emphasis="outlined" onClick={handleRequestCloseSaveAs}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              icon="check"
              disabled={!canConfirmSaveAs}
              onClick={handleConfirmSaveAs}
            >
              {creatingPreset ? 'Creating...' : createEmptyPresetMode ? 'Create Preset' : 'Save New Preset'}
            </Button>
          </>
        }
      >
        {createError && <p role="alert">{createError}</p>}
        <Input
          label="Preset Name"
          value={saveAsDraftName}
          disabled={creatingPreset}
          onChange={(e) => setSaveAsDraftName(e.target.value)}
          placeholder="Enter preset name..."
          onKeyDown={(e) => {
            if (e.key === 'Enter' && canConfirmSaveAs) {
              e.preventDefault();
              handleConfirmSaveAs();
            }
          }}
        />
      </Modal>

      <Modal
        open={renameModalOpen}
        onClose={handleRequestCloseRename}
        title="Rename Preset"
        subtitle={currentSelectedName ? `Current: ${currentSelectedName}` : undefined}
        icon="edit"
        width={420}
        footer={
          <>
            <Button variant="b1" emphasis="outlined" onClick={handleRequestCloseRename}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              icon="check"
              disabled={!canConfirmRename}
              onClick={handleConfirmRename}
            >
              Rename
            </Button>
          </>
        }
      >
        <Input
          label="Preset Name"
          value={renameDraftName}
          onChange={(e) => setRenameDraftName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && canConfirmRename) {
              e.preventDefault();
              handleConfirmRename();
            }
          }}
        />
      </Modal>

      <Modal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title="Export Preset"
        subtitle={currentSelectedName}
        icon="fileExport"
        width={440}
        footer={
          <>
            <Button variant="b1" emphasis="outlined" onClick={() => setExportModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              icon="fileExport"
              onClick={() => {
                onExportPreset?.(currentCategory, currentSelectedName, exportWithConnection);
                setExportModalOpen(false);
              }}
            >
              Export .json
            </Button>
          </>
        }
      >
        <div className="bb-export-preset-modal">
          <SettingsGroup>
            <SettingsCard
              icon="plug"
              title="Include Connection Settings"
              description="Export API source, model names, custom proxy URLs and headers (API keys in secrets.json are never exported)"
              checked={exportWithConnection}
              onToggle={setExportWithConnection}
            />
          </SettingsGroup>

          {exportWithConnection && (
            <div className="bb-export-preset-warning">
              <div className="bb-export-preset-warning-title">
                <Icon name="warning" size={14} />
                <span>Contains Private Proxy URLs</span>
              </div>
              <div>
                Do not share this exported file publicly if it includes private proxy URLs or custom headers.
              </div>
            </div>
          )}
        </div>
      </Modal>

      <Modal
        open={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Delete Preset"
        subtitle={currentSelectedName}
        icon="trash"
        width={420}
        footer={
          <>
            <Button variant="b1" emphasis="outlined" onClick={() => setDeleteModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="b4"
              icon="trash"
              onClick={() => {
                onDeletePreset?.(currentCategory, currentSelectedName);
                setDeleteModalOpen(false);
              }}
            >
              Delete Preset
            </Button>
          </>
        }
      >
        <div className="bb-unsaved-modal__message">
          Delete preset <strong>&ldquo;{currentSelectedName}&rdquo;</strong>? A backup copy is saved
          automatically to <code>backups/</code>.
        </div>
      </Modal>

      <UnsavedChangesModal
        open={Boolean(unsavedSwitchTarget)}
        title="Unsaved Preset Changes"
        subtitle={`You have unsaved edits in "${currentSelectedName}"`}
        saveLabel="Save & Switch"
        discardLabel="Discard & Switch"
        onCancel={() => setUnsavedSwitchTarget(null)}
        onDiscard={() => {
          const target = unsavedSwitchTarget;
          setUnsavedSwitchTarget(null);
          if (target) onSelectPreset?.(target.category, target.name);
        }}
        onSave={async () => {
          const target = unsavedSwitchTarget;
          setUnsavedSwitchTarget(null);
          await onSaveActiveDoc?.();
          if (target) onSelectPreset?.(target.category, target.name);
        }}
        message={
          <>
            Would you like to save your changes to <strong>{currentSelectedName}</strong> before switching to{' '}
            <strong>{unsavedSwitchTarget?.name}</strong>?
          </>
        }
      />

      <UnsavedChangesModal
        open={saveAsUnsavedOpen && saveAsModalOpen}
        subtitle={createEmptyPresetMode ? 'New Prompt Preset' : 'Save Preset As'}
        itemName={saveAsDraftName.trim() || 'New Preset'}
        saveLabel="Save New Preset"
        canSave={canConfirmSaveAs}
        cannotSaveReason="Preset name cannot be empty."
        onCancel={() => setSaveAsUnsavedOpen(false)}
        onDiscard={() => {
          setSaveAsUnsavedOpen(false);
          setSaveAsModalOpen(false);
        }}
        onSave={handleConfirmSaveAs}
      />

      <UnsavedChangesModal
        open={renameUnsavedOpen && renameModalOpen}
        subtitle={`Rename Preset "${currentSelectedName}"`}
        itemName={renameDraftName.trim() || currentSelectedName}
        saveLabel="Rename"
        canSave={canConfirmRename}
        cannotSaveReason="Preset name cannot be empty."
        onCancel={() => setRenameUnsavedOpen(false)}
        onDiscard={() => {
          setRenameUnsavedOpen(false);
          setRenameModalOpen(false);
        }}
        onSave={handleConfirmRename}
      />
    </>
  );
}
