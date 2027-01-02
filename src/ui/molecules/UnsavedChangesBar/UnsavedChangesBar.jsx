import React from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import './UnsavedChangesBar.css';

/**
 * UnsavedChangesBar — Reusable M3 Floating Unsaved Changes Action Bar Molecule.
 *
 * Used at the bottom of editable panels and sheets (`CharacterSheet`,
 * `AdvancedDefinitionsPanel`, `IntroEditorSheet`) to surface dirty state,
 * keyboard shortcut hint (`Ctrl+S`), and `Discard` / `Save` actions.
 */
export function UnsavedChangesBar({
  label = 'Unsaved changes',
  savingLabel = 'Saving...',
  discardLabel = 'Discard',
  saveLabel = 'Save',
  shortcut = 'Ctrl+S',
  saving = false,
  saveDisabled = false,
  ariaLabel = 'Unsaved changes',
  onDiscard,
  onSave,
  className = '',
}) {
  return (
    <div
      className={`bb-m3-unsaved-bar ${className}`.trim()}
      role="region"
      aria-label={ariaLabel}
    >
      <div className="bb-m3-unsaved-bar__info">
        <span className="bb-m3-unsaved-bar__dot" aria-hidden="true" />
        <span>{saving ? savingLabel : label}</span>
        {shortcut && <kbd className="bb-m3-unsaved-bar__kbd">{shortcut}</kbd>}
      </div>

      <div className="bb-m3-unsaved-bar__actions">
        <Button
          variant="b2"
          size="sm"
          icon="undo"
          disabled={saving}
          onClick={onDiscard}
        >
          {discardLabel}
        </Button>
        <Button
          variant="b1"
          size="sm"
          emphasis="filled"
          icon="check"
          disabled={saving || saveDisabled}
          onClick={onSave}
        >
          {saving ? savingLabel : saveLabel}
        </Button>
      </div>
    </div>
  );
}
