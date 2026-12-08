import React from 'react';
import { ToggleGroup } from '../ToggleGroup/ToggleGroup.jsx';
import { PrivacyModeButton } from '../PrivacyModeButton/PrivacyModeButton.jsx';
import { IconToggleButton } from '../IconToggleGroup/IconToggleGroup.jsx';
import { useViewport } from '@core/hooks/useViewport.js';
import './LibraryViewToolbar.css';

/** Shared library density, privacy and section-layout controls. */
export function LibraryViewToolbar({
  cardSizePreset = 'medium',
  onCardSizeChange,
  privacyMode = 'off',
  onPrivacyChange,
  splitView = false,
  onSplitViewChange,
  canSplitView = false,
  multiSelectActive = false,
  onMultiSelectChange,
}) {
  const { isMobile } = useViewport();
  const toggleSize = isMobile ? 'sm' : 'xs';
  return (
    <div className="bb-library-view-toolbar">
      <div className="bb-library-view-toolbar__density">
        {canSplitView && (
          <ToggleGroup
            size={toggleSize}
            value={splitView ? 'split' : 'unified'}
            onChange={(value) => onSplitViewChange?.(value === 'split')}
            title="Starred section layout"
            options={[
              { value: 'split', icon: 'splitRows', title: 'Split Starred and All' },
              { value: 'unified', icon: 'aspectPortrait', title: 'Unified library' },
            ]}
          />
        )}
        <ToggleGroup
          size={toggleSize}
          value={cardSizePreset}
          onChange={onCardSizeChange}
          title="Card size"
          options={[
            { value: 'small', label: 'S', title: 'Small cards' },
            { value: 'medium', label: 'M', title: 'Medium cards' },
            { value: 'big', label: 'L', title: 'Large cards' },
          ]}
        />
      </div>
      <div className="bb-library-view-toolbar__actions">
        <PrivacyModeButton value={privacyMode} onChange={onPrivacyChange} />
        {onMultiSelectChange && (
          <IconToggleButton
            variant="ghost"
            size="sm"
            icon="selectAll"
            active={multiSelectActive}
            label={multiSelectActive ? 'Exit multi-select' : 'Select multiple'}
            tooltip={multiSelectActive ? 'Exit multi-select mode' : 'Select multiple cards'}
            onToggle={onMultiSelectChange}
          />
        )}
      </div>
    </div>
  );
}