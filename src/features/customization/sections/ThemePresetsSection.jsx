import React, { useState, useRef } from 'react';
import { buildPresetPreviewSwatches } from '@core/customization/paletteEngine.js';
import { normalizeThemePreset } from '@core/customization/customizationDefaults.js';
import { downloadCustomizationJsonFile } from '@core/customization/customizationApi.js';
import {
  Icon,
  Button,
  Input,
  SettingsGroup,
  ThemePresetCard,
  Modal,
} from '@ui/index.js';

export function ThemePresetsSection({ customization, onNotify }) {
  const {
    config,
    allPresets,
    activeCustomPreset,
    isActiveCustomPresetDirty,
    matchedCharacterPreset,
    onClearCharacterTheme,
    applyPreset,
    handleSavePreset,
    handleDeletePreset,
    resetAppearanceToDefault,
  } = customization;

  const [modalMode, setModalMode] = useState(null);
  const [draftName, setDraftName] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const importInputRef = useRef(null);

  const canUpdatePreset = Boolean(activeCustomPreset);

  const handleUpdateCurrentPreset = async () => {
    if (!activeCustomPreset) return;
    await handleSavePreset(activeCustomPreset.name, activeCustomPreset.id);
  };

  const handleConfirmModal = async () => {
    const clean = draftName.trim();
    if (!clean) return;
    if (modalMode?.type === 'rename' && modalMode.preset) {
      await handleSavePreset(clean, modalMode.preset.id, modalMode.preset);
    } else {
      await handleSavePreset(clean, null);
    }
    setModalMode(null);
  };

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const norm = normalizeThemePreset({ ...parsed, id: undefined, builtin: false });
      if (!norm) throw new Error('Invalid theme preset JSON file.');
      const saved = await handleSavePreset(norm.name, null, norm);
      if (saved) {
        applyPreset({ ...norm, id: saved.id, name: saved.name, builtin: false });
      }
    } catch (err) {
      onNotify?.(err.message || 'Failed to import theme preset JSON', 'error');
    }
  };

  return (
    <>
      <SettingsGroup
        title="Theme Library"
        icon="palette"
        surface="plain"
        actions={
          <div className="bb-cust-toolbar">
            <Button
              variant="b1"
              size="sm"
              emphasis={isActiveCustomPresetDirty ? 'filled' : 'tonal'}
              icon="check"
              disabled={!canUpdatePreset}
              title={
                canUpdatePreset
                  ? `Overwrite "${activeCustomPreset.name}" with current theme settings`
                  : 'Built-in themes are read-only — use Save As to create a custom preset'
              }
              onClick={handleUpdateCurrentPreset}
            >
              Update
            </Button>
            <Button
              variant="b1"
              size="sm"
              emphasis="tonal"
              icon="plus"
              title="Save current theme colors as a new custom preset"
              onClick={() => {
                setDraftName('');
                setModalMode({ type: 'create', preset: null });
              }}
            >
              Save As
            </Button>
            <Button
              variant="b2"
              size="sm"
              icon="fileImport"
              title="Import theme preset (.json)"
              onClick={() => importInputRef.current?.click()}
            >
              Import
            </Button>
            <Button
              variant="b2"
              size="sm"
              icon="refresh"
              title="Reset appearance to default Indigo Slate"
              onClick={() => setConfirmResetOpen(true)}
            />
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={handleImportFile}
            />
          </div>
        }
      >
        {matchedCharacterPreset && (
          <div className="bb-cust-character-override">
            <div className="bb-cust-character-override__copy">
              <Icon name="link" size={14} />
              <span>
                Active card is overriding theme with{' '}
                <strong>{matchedCharacterPreset.name}</strong>
              </span>
            </div>
            {typeof onClearCharacterTheme === 'function' && (
              <Button
                variant="b2"
                size="sm"
                icon="unlink"
                onClick={() => {
                  onClearCharacterTheme();
                  onNotify?.('Unlinked character theme override', 'info');
                }}
              >
                Unlink
              </Button>
            )}
          </div>
        )}

        <div className="bb-cust-presets-grid">
          {allPresets.map((preset) => {
            const isBuiltin = Boolean(preset.builtin);
            const menuItems = [
              !isBuiltin && {
                id: 'update',
                label: 'Overwrite with Current',
                icon: 'check',
                onClick: () => handleSavePreset(preset.name, preset.id),
              },
              !isBuiltin && {
                id: 'rename',
                label: 'Rename Preset',
                icon: 'edit',
                onClick: () => {
                  setDraftName(preset.name);
                  setModalMode({ type: 'rename', preset });
                },
              },
              {
                id: 'export',
                label: 'Export JSON',
                icon: 'fileExport',
                onClick: () =>
                  downloadCustomizationJsonFile(
                    `${preset.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-theme.json`,
                    preset,
                  ),
              },
              !isBuiltin && {
                id: 'delete',
                label: 'Delete Preset',
                icon: 'trash',
                danger: true,
                onClick: () => handleDeletePreset(preset.id),
              },
            ].filter(Boolean);

            return (
              <ThemePresetCard
                key={preset.id}
                name={preset.name}
                subtitle={`${preset.themeMode === 'light' ? 'Light' : 'Dark'} · ${
                  preset.colorScheme === 'monochrome' ? 'Monochrome' : 'Two-Color'
                }${isBuiltin ? '' : ' · Custom'}`}
                themeMode={preset.themeMode}
                isDefault={preset.isDefault}
                previewColors={buildPresetPreviewSwatches(preset)}
                active={config.activePresetId === preset.id}
                menuItems={menuItems}
                onSelect={() => applyPreset(preset)}
              />
            );
          })}
        </div>
      </SettingsGroup>

      <Modal
        open={Boolean(modalMode)}
        onClose={() => setModalMode(null)}
        title={modalMode?.type === 'rename' ? 'Rename Theme Preset' : 'Save New Theme Preset'}
        subtitle="Saves current palette, scheme & RP prose colors to .nexustavern/themes/"
        icon="palette"
        width={420}
        footer={
          <>
            <Button variant="b2" onClick={() => setModalMode(null)}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              disabled={!draftName.trim()}
              onClick={handleConfirmModal}
            >
              Save
            </Button>
          </>
        }
      >
        <Input
          label="Preset Name"
          placeholder="e.g. Midnight Velvet"
          value={draftName}
          autoFocus
          onChange={(e) => setDraftName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleConfirmModal();
          }}
        />
      </Modal>

      <Modal
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        title="Reset Appearance to Default?"
        subtitle="Restores Indigo Slate palette, typography & surface defaults."
        icon="refresh"
        width={420}
        footer={
          <>
            <Button variant="b2" onClick={() => setConfirmResetOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="b4"
              icon="refresh"
              onClick={() => {
                resetAppearanceToDefault();
                setConfirmResetOpen(false);
              }}
            >
              Reset Appearance
            </Button>
          </>
        }
      >
        <div className="bb-modal-message">
          All active palette overrides, font scales, surface sliders, and custom CSS will return to
          the clean NexusTavern baseline.
        </div>
      </Modal>
    </>
  );
}

