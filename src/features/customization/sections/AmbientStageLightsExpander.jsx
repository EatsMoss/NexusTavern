import React from 'react';
import {
  ToggleGroup,
  Slider,
  SettingsExpander,
  SettingsSubRow,
  ColorField,
} from '@ui/index.js';

const AMBIENT_STYLE_OPTIONS = [
  { value: 'aura', label: 'Velvet Aura' },
  { value: 'bokeh', label: 'Soft Bokeh' },
  { value: 'fireflies', label: 'Fireflies' },
];

export function AmbientStageLightsExpander({
  config,
  effectiveAmbientColors,
  portraitSwatches,
  lowGpu = false,
  forceOpen = false,
  updateConfig,
}) {
  const autoA = effectiveAmbientColors?.autoColorA || config.ambientLightsColorA;
  const autoB = effectiveAmbientColors?.autoColorB || config.ambientLightsColorB;
  const isAuto = Boolean(config.ambientLightsColorAuto);

  return (
    <SettingsExpander
      title="Ambient Stage Lights"
      description={
        lowGpu
          ? 'Paused while Low-GPU Mode is active'
          : 'Muted, intimate iridescent lights drifting softly across the stage'
      }
      checked={Boolean(config.ambientLightsEnabled)}
      onToggle={(ambientLightsEnabled) => updateConfig({ ambientLightsEnabled })}
      defaultOpen={Boolean(config.ambientLightsEnabled)}
      forceOpen={forceOpen}
    >
      <SettingsSubRow
        title="Light Mood"
        description="Velvet peripheral aura, out-of-focus bokeh orbs, or drifting nocturnal fireflies"
        control={
          <ToggleGroup
            size="sm"
            value={config.ambientLightsStyle}
            onChange={(ambientLightsStyle) =>
              updateConfig({ ambientLightsEnabled: true, ambientLightsStyle })
            }
            options={AMBIENT_STYLE_OPTIONS}
          />
        }
      />

      {config.ambientLightsEnabled && (
        <>
          <SettingsSubRow>
            <Slider
              variant="flat"
              label="Glow Intensity"
              hint="Subtle chamber illumination without washing out prose"
              value={config.ambientLightsIntensity}
              min={5}
              max={100}
              defaultValue={34}
              unit="%"
              disabled={lowGpu}
              onChange={(ambientLightsIntensity) => updateConfig({ ambientLightsIntensity })}
            />
            <Slider
              variant="flat"
              label="Flow Speed"
              hint={
                config.reducedMotion
                  ? 'Motion paused while Reduced Motion is active'
                  : 'Set to 0% for a still atmospheric light wash'
              }
              value={config.ambientLightsSpeed}
              min={0}
              max={100}
              defaultValue={45}
              unit="%"
              disabled={lowGpu || Boolean(config.reducedMotion)}
              onChange={(ambientLightsSpeed) => updateConfig({ ambientLightsSpeed })}
            />
            <Slider
              variant="flat"
              label="Light Diffusion Scale"
              value={config.ambientLightsScale}
              min={50}
              max={180}
              defaultValue={100}
              unit="%"
              disabled={lowGpu}
              onChange={(ambientLightsScale) => updateConfig({ ambientLightsScale })}
            />
          </SettingsSubRow>

          <SettingsSubRow
            title="Auto Material You Color Harmony"
            description="Follow active Material You & Auto Portrait theme or pick dual custom tints"
            checked={isAuto}
            onToggle={(nextAuto) =>
              updateConfig(
                nextAuto
                  ? { ambientLightsColorAuto: true }
                  : {
                      ambientLightsColorAuto: false,
                      ambientLightsColorA: autoA,
                      ambientLightsColorB: autoB,
                    },
              )
            }
          >
            {!isAuto && (
              <>
                <ColorField
                  label="Primary Glow Tint"
                  description="Main chamber light hue"
                  value={config.ambientLightsColorA}
                  autoValue={autoA}
                  isAuto={false}
                  showAutoSwitch={false}
                  swatches={portraitSwatches}
                  onChange={(nextHex) =>
                    updateConfig({
                      ambientLightsColorAuto: false,
                      ambientLightsColorA: nextHex,
                      ambientLightsColorB: config.ambientLightsColorB,
                    })
                  }
                />
                <ColorField
                  label="Secondary Shimmer Tint"
                  description="Companion iridescent cross-fade hue"
                  value={config.ambientLightsColorB}
                  autoValue={autoB}
                  isAuto={false}
                  showAutoSwitch={false}
                  swatches={portraitSwatches}
                  onChange={(nextHex) =>
                    updateConfig({
                      ambientLightsColorAuto: false,
                      ambientLightsColorB: nextHex,
                      ambientLightsColorA: config.ambientLightsColorA,
                    })
                  }
                />
              </>
            )}
          </SettingsSubRow>
        </>
      )}
    </SettingsExpander>
  );
}
