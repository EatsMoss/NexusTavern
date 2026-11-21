import React from 'react';
import { PALETTE_OVERRIDE_SLOTS } from '@core/customization/customizationDefaults.js';
import { buildDerivedTavernPalette } from '@core/customization/paletteEngine.js';
import {
  Badge,
  Button,
  ToggleGroup,
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  ColorField,
  PaletteStrip,
} from '@ui/index.js';

export function ColorSchemeSection({ customization, forceOpen = false }) {
  const { config, updateConfig, handleExtractFromPortrait } = customization;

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
      <SettingsGroup title="Theme Mode & Harmony" icon="sun">
        <SettingsCard
          icon={config.themeMode === 'light' ? 'sun' : 'moon'}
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

        <SettingsCard
          icon="palette"
          title="Color Harmony"
          description="Dual primary + accent seeds or single monochrome tonal scale"
          wrapNarrow
          control={
            <ToggleGroup
              size="sm"
              value={config.colorScheme}
              onChange={(colorScheme) => updateConfig({ colorScheme, activePresetId: 'custom' })}
              options={[
                { value: 'two-color', label: 'Two-Color' },
                { value: 'monochrome', label: 'Monochrome' },
              ]}
            />
          }
        />

        <SettingsCard
          icon="sparkles"
          title="Auto Portrait Palette"
          description="Sample colors from the active character portrait (click again to cycle variants)"
          control={
            <Button variant="b2" size="sm" icon="sparkles" onClick={handleExtractFromPortrait}>
              Auto Portrait
            </Button>
          }
        >
          {portraitSwatches?.length > 0 && (
            <div className="bb-cust-portrait-bar">
              <span className="bb-caption-text">Portrait Clusters (click to apply):</span>
              <div className="bb-cust-portrait-swatches">
                {portraitSwatches.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className="bb-cust-portrait-dot"
                    style={{ backgroundColor: hex, cursor: 'pointer' }}
                    title={`Apply ${hex} as accent seed`}
                    onClick={() => updateConfig({ accentColor: hex, activePresetId: 'custom' })}
                  />
                ))}
              </div>
            </div>
          )}
        </SettingsCard>
      </SettingsGroup>

      <SettingsGroup title="Color Seeds & Surface Overrides" icon="eyedropper">
        <SettingsCard
          icon="eyedropper"
          title="Seed Colors"
          description="Base Material You anchors for surfaces, controls & iridescence"
        >
          <ColorField
            label="Primary Surface Seed"
            description="Derives deep workspace, side tome, card & border tones"
            value={config.primaryColor}
            defaultValue="#6D6D83"
            swatches={portraitSwatches}
            onChange={(primaryColor) => updateConfig({ primaryColor, activePresetId: 'custom' })}
          />

          {config.colorScheme === 'two-color' && (
            <ColorField
              label="Secondary Accent Seed"
              description="Derives active controls, spoken quotes & shader iridescence"
              value={config.accentColor}
              defaultValue="#6575B3"
              swatches={portraitSwatches}
              onChange={(accentColor) => updateConfig({ accentColor, activePresetId: 'custom' })}
            />
          )}
        </SettingsCard>

        <SettingsExpander
          icon="sliders"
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
      </SettingsGroup>
    </>
  );
}
