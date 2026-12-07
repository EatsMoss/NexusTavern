import React from 'react';
import { AMBIENT_RESOLUTION_OPTIONS } from '@ui/atoms/AmbientStageLights/ambientLightsMath.js';
import {
  Dropdown,
  Slider,
  SettingsExpander,
  SettingsSubRow,
  ColorField,
} from '@ui/index.js';

const AMBIENT_STYLE_OPTIONS = [
  { value: 'aura', label: 'Velvet Aura' },
  { value: 'bokeh', label: 'Soft Bokeh' },
  { value: 'fireflies', label: 'Fireflies' },
  { value: 'psp', label: 'Waves' },
  { value: 'dust', label: 'Dust Motes' },
  { value: 'cosmos', label: 'Milky Way' },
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
        description="Aura, bokeh, fireflies, waves, drifting dust, or a star-filled Milky Way"
        control={
          <Dropdown
            searchable={false}
            allowStars={false}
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
          <SettingsSubRow
            title="Render Resolution"
            description="Low saves GPU power; Medium and High sharpen details. Native uses display resolution up to 4096px and costs the most GPU power"
            control={
              <Dropdown
                searchable={false}
                allowStars={false}
                value={config.ambientLightsResolution}
                onChange={(ambientLightsResolution) => updateConfig({ ambientLightsResolution })}
                options={AMBIENT_RESOLUTION_OPTIONS}
                disabled={lowGpu}
              />
            }
          />
          <SettingsSubRow>
            <Slider
              variant="flat"
              label="Glow Intensity"
              hint="Subtle chamber illumination without washing out prose"
              value={config.ambientLightsIntensity}
              min={5}
              max={100}
              defaultValue={15}
              unit="%"
              disabled={lowGpu}
              onChange={(ambientLightsIntensity) => updateConfig({ ambientLightsIntensity })}
            />
            {!config.reducedMotion && (
              <Slider
                variant="flat"
                label="Flow Speed"
                hint="Set to 0% for a still atmospheric light wash"
                value={config.ambientLightsSpeed}
                min={0}
                max={100}
                defaultValue={54}
                unit="%"
                disabled={lowGpu}
                onChange={(ambientLightsSpeed) => updateConfig({ ambientLightsSpeed })}
              />
            )}
            <Slider
              variant="flat"
              label="Light Diffusion Scale"
              value={config.ambientLightsScale}
              min={50}
              max={180}
              defaultValue={77}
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
