import React from 'react';
import { PALETTE_OVERRIDE_SLOTS } from '@core/customization/customizationDefaults.js';
import { buildDerivedTavernPalette } from '@core/customization/paletteEngine.js';
import {
  Badge,
  Button,
  Tooltip,
  ToggleGroup,
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  ColorField,
  PaletteStrip,
} from '@ui/index.js';

import { ChatTextColorsSection } from './ChatTextColorsSection.jsx';

export function ColorSchemeSection({
  customization,
  forceOpen = false,
  visibleKeys = null,
}) {
  const {
    config,
    effectiveBackdropState,
    activePortraitUrl,
    updateConfig,
    handleExtractFromPortrait,
    handleExtractFromBackground,
  } = customization;
  const hasActivePortrait = Boolean(activePortraitUrl);
  const hasAnyBackdropImage =
    config.backdropMode === 'image' && Boolean(effectiveBackdropState?.imageFile);
  const sampledSourceKind = config.portraitPalette?.sourceKind || 'portrait';
  const showSampledSwatches =
    portraitSwatches?.length > 0 &&
    (sampledSourceKind === 'background' ? hasAnyBackdropImage : hasActivePortrait);
  const show = (key) => !visibleKeys || visibleKeys.has(key);
  const showBasePalette =
    show('theme-mode') ||
    show('theme-harmony') ||
    show('theme-auto-portrait') ||
    show('theme-seeds');
  const showAdvancedOverrides =
    show('theme-surface-slots') || show('theme-rp-text-colors');

  const baseAutoPalette = buildDerivedTavernPalette({
    themeMode: config.themeMode,
    colorScheme: config.colorScheme,
    primaryColor: config.primaryColor,
    accentColor: config.accentColor,
    paletteOverrides: null,
  });

  const portraitSwatches = config.portraitPalette?.swatches || undefined;
  const activeOverrides = config.paletteOverrides || {};

  const handlePatchSlot = (slotKey, nextHex) => {
    const nextOverrides = { ...activeOverrides };
    if (!nextHex) {
      delete nextOverrides[slotKey];
    } else {
      nextOverrides[slotKey] = nextHex;
    }
    updateConfig({
      activePresetId: 'custom',
      paletteOverrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : null,
    });
  };

  const stripSlots = PALETTE_OVERRIDE_SLOTS.map((slot) => {
    const autoHex = baseAutoPalette.slots[slot.key];
    const isOverridden = Boolean(activeOverrides[slot.key]);
    return {
      key: slot.key,
      shortLabel: slot.shortLabel,
      label: slot.label,
      hint: slot.hint,
      value: activeOverrides[slot.key] || autoHex,
      autoValue: autoHex,
      isOverridden,
    };
  });

  const overrideCount = Object.keys(activeOverrides).length;

  return (
    <>
      {showBasePalette && (
        <SettingsGroup title="Mode, Harmony & Seed Colors" icon="eyedropper">
          {show('theme-mode') && (
            <SettingsCard
              title="Appearance Mode"
              description="Switch between nocturnal dark slate and crisp daylight parchment"
              wrapNarrow
              control={
                <ToggleGroup
                  size="sm"
                  value={config.themeMode}
                  onChange={(themeMode) => updateConfig({ themeMode, activePresetId: 'custom' })}
                  options={[
                    { value: 'dark', icon: 'moon', label: 'Dark' },
                    { value: 'light', icon: 'sun', label: 'Light' },
                  ]}
                />
              }
            />
          )}

          {show('theme-harmony') && (
            <SettingsCard
              title="Color Harmony"
              description="Dual primary + accent seeds or single monochrome tonal scale"
              wrapNarrow
              control={
                <ToggleGroup
                  size="sm"
                  value={config.colorScheme}
                  onChange={(colorScheme) =>
                    updateConfig({ colorScheme, activePresetId: 'custom' })
                  }
                  options={[
                    { value: 'two-color', label: 'Two-Color' },
                    { value: 'monochrome', label: 'Monochrome' },
                  ]}
                />
              }
            />
          )}

          {show('theme-auto-portrait') && (hasActivePortrait || hasAnyBackdropImage) && (
            <SettingsCard
              title="Auto Palette from Artwork"
              description="Derive harmonious M3 & RP colors from the active portrait or stage wallpaper (click again to cycle variants)"
              wrapNarrow
              control={
                <div className="bb-cust-toolbar">
                  {hasActivePortrait && (
                    <Button
                      variant="b2"
                      size="sm"
                      icon="sparkles"
                      onClick={handleExtractFromPortrait}
                    >
                      Auto Portrait
                    </Button>
                  )}
                  {hasAnyBackdropImage && (
                    <Button
                      variant="b2"
                      size="sm"
                      icon="image"
                      title="Match theme colors to the active background image"
                      onClick={handleExtractFromBackground}
                    >
                      Auto Backdrop
                    </Button>
                  )}
                </div>
              }
            >
              {showSampledSwatches && (
                <div className="bb-cust-portrait-bar">
                  <span className="bb-caption-text">
                    {sampledSourceKind === 'background'
                      ? 'Backdrop Clusters (click to apply):'
                      : 'Portrait Clusters (click to apply):'}
                  </span>
                  <div className="bb-cust-portrait-swatches">
                    {portraitSwatches.map((hex) => (
                      <Tooltip key={hex} content={`Apply ${hex} as accent seed`} mono>
                        <button
                          type="button"
                          className="bb-cust-portrait-dot"
                          style={{ backgroundColor: hex }}
                          onClick={() => updateConfig({ accentColor: hex, activePresetId: 'custom' })}
                        />
                      </Tooltip>
                    ))}
                  </div>
                </div>
              )}
            </SettingsCard>
          )}

          {show('theme-seeds') && (
            <SettingsCard
              title="Seed Colors"
              description="Base Material You anchors for surfaces, controls & iridescence"
            >
              <ColorField
                label="Primary Surface Seed"
                description="Derives deep workspace, side tome, card & border tones"
                value={config.primaryColor}
                defaultValue="#6D6D83"
                swatches={portraitSwatches}
                onChange={(primaryColor) =>
                  updateConfig({ primaryColor, activePresetId: 'custom' })
                }
              />

              {config.colorScheme === 'two-color' && (
                <ColorField
                  label="Secondary Accent Seed"
                  description="Derives active controls, spoken quotes & shader iridescence"
                  value={config.accentColor}
                  defaultValue="#6575B3"
                  swatches={portraitSwatches}
                  onChange={(accentColor) =>
                    updateConfig({ accentColor, activePresetId: 'custom' })
                  }
                />
              )}
            </SettingsCard>
          )}
        </SettingsGroup>
      )}

      {showAdvancedOverrides && (
        <SettingsGroup title="Advanced Color Overrides" icon="sliders">
          {show('theme-surface-slots') && (
            <SettingsExpander
              title="Fine-Tune 7 Derived Surface Slots"
              description="Override individual M3 surface, ink, or accent slots manually"
              defaultOpen={overrideCount > 0}
              forceOpen={forceOpen}
              paddedContent
              badge={
                overrideCount > 0 ? (
                  <Badge variant="tonal" size="sm" mono>
                    {overrideCount} custom
                  </Badge>
                ) : null
              }
            >
              <PaletteStrip
                label="Derived Palette"
                hint="Click any swatch to customize"
                slots={stripSlots}
                swatches={portraitSwatches}
                onSlotChange={(slotKey, hex) => handlePatchSlot(slotKey, hex)}
                onSlotReset={(slotKey) => handlePatchSlot(slotKey, null)}
                onResetAll={() => updateConfig({ paletteOverrides: null })}
              />
            </SettingsExpander>
          )}

          {show('theme-rp-text-colors') && (
            <ChatTextColorsSection
              customization={customization}
              forceOpen={forceOpen}
            />
          )}
        </SettingsGroup>
      )}
    </>
  );
}
