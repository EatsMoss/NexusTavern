import React from 'react';
import { PopoverSheet } from '../PopoverSheet/PopoverSheet.jsx';
import { ToggleGroup } from '../ToggleGroup/ToggleGroup.jsx';
import { SettingsCard, SettingsGroup } from '../SettingsCard/SettingsCard.jsx';
import { PrivacyModeButton } from '../PrivacyModeButton/PrivacyModeButton.jsx';
import { IconToggleButton } from '../IconToggleGroup/IconToggleGroup.jsx';
import { useViewport } from '@core/hooks/useViewport.js';
import './LibraryViewToolbar.css';

/** Shared library view options with quick privacy and selection actions. */
export function LibraryViewToolbar({
  navigation,
  cardSizePreset = 'medium',
  onCardSizeChange,
  privacyMode = 'off',
  onPrivacyChange,
  splitView = false,
  onSplitViewChange,
  canSplitView = false,
  layoutMode = 'grid',
  onLayoutChange,
  showDisplay = true,
  sortOptions = [],
  sortHint = '',
  viewOpen,
  onViewOpenChange,
  multiSelectActive = false,
  onMultiSelectChange,
}) {
  const { isMobile } = useViewport();
  return (
    <div className={`bb-library-view-toolbar${navigation ? ' bb-library-view-toolbar--with-navigation' : ''}`}>
      {navigation && <div className="bb-library-view-toolbar__navigation">{navigation}</div>}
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
      <PopoverSheet
        open={viewOpen}
        onOpenChange={onViewOpenChange}
        icon="sliders"
        ghostTrigger
        title="Library view"
        size={isMobile ? 'md' : 'sm'}
        appearance="picker"
        triggerClassName="bb-library-view-toolbar__view-trigger"
        width={320}
        maxHeight="var(--bb-bottom-sheet-max-height)"
      >
        <div className="bb-library-view-options">
          <SettingsGroup surface="plain" spacing="compact">
            {showDisplay && onLayoutChange && (
              <SettingsCard title="Display">
                <ToggleGroup
                  size="sm"
                  className="bb-library-view-options__toggle"
                  value={layoutMode}
                  onChange={onLayoutChange}
                  title="Display mode"
                  options={[
                    { value: 'grid', icon: 'gridView', label: 'Grid' },
                    { value: 'list', icon: 'bars', label: 'List' },
                  ]}
                />
              </SettingsCard>
            )}
            {sortOptions.length > 0 ? (
              <SettingsCard title="Sort order" description="Select the active option again to reverse the order.">
                <ToggleGroup
                  size="sm"
                  className="bb-library-view-options__toggle"
                  title="Sort order"
                  value={sortOptions.find((option) => option.active)?.id}
                  onChange={(id) => sortOptions.find((option) => option.id === id)?.onClick?.()}
                  options={sortOptions.map((option) => ({
                    value: option.id,
                    label: option.label,
                    icon: option.icon,
                    title: option.title,
                  }))}
                />
              </SettingsCard>
            ) : sortHint ? <SettingsCard title="Sort order" description={sortHint} /> : null}
            <SettingsCard title="Card size">
              <ToggleGroup
                size="sm"
                className="bb-library-view-options__toggle"
                value={cardSizePreset}
                onChange={onCardSizeChange}
                title="Card size"
                options={[
                  { value: 'small', label: 'Small' },
                  { value: 'medium', label: 'Medium' },
                  { value: 'big', label: 'Large' },
                ]}
              />
            </SettingsCard>
            {canSplitView && (
              <SettingsCard
                title="Separate Starred section"
                description="Show Starred and All in separate sections."
                checked={splitView}
                onToggle={onSplitViewChange}
              />
            )}
          </SettingsGroup>
        </div>
      </PopoverSheet>
    </div>
  );
}