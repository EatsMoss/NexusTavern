import React from 'react';
import {
  Badge,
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

  const badgeLabel = lowGpu
    ? 'Low-GPU'
    : !config.ambientLightsEnabled
      ? 'Off'
      : config.ambientLightsStyle === 'bokeh'
        ? 'Soft Bokeh'
        : config.ambientLightsStyle === 'fireflies'
          ? 'Fireflies'
          : 'Velvet Aura';

  return (
    <SettingsExpander
      icon="sparkles"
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
      badge={
        <Badge variant="neutral" size="sm" mono>
          {badgeLabel}
        </Badge>
      }
    >
      <SettingsSubRow
        icon="sliders"
        title="Light Mood"
        description="Velvet peripheral aura, out-of-focus bokeh orbs, or drifting nocturnal fireflies"
      >
        <div>
          <ToggleGroup
            size="sm"
            value={config.ambientLightsStyle}
            onChange={(ambientLightsStyle) =>
              updateConfig({ ambientLightsEnabled: true, ambientLightsStyle })
            }
            options={AMBIENT_STYLE_OPTIONS}
          />
        </div>
      </SettingsSubRow>

      {config.ambientLightsEnabled && (
        <>
          <SettingsSubRow icon="gauge" title="Glow, Motion & Diffusion">
            <Slider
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
            icon="palette"
            title="Iridescent Color Harmony"
            description="Follow active Material You & Auto Portrait theme or pick dual custom tints"
            badge={
              <Badge variant={isAuto ? 'tonal' : 'neutral'} size="sm" mono>
                {isAuto ? 'Auto M3' : 'Custom'}
              </Badge>
            }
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
            <ColorField
              label="Primary Glow Tint"
              description="Main chamber light hue"
              value={config.ambientLightsColorA}
              autoValue={autoA}
              isAuto={isAuto}
              showAutoSwitch={false}
              swatches={portraitSwatches}
              onChange={(nextHex) =>
                updateConfig({
                  ambientLightsColorAuto: false,
                  ambientLightsColorA: nextHex,
                  ambientLightsColorB: isAuto ? autoB : config.ambientLightsColorB,
                })
              }
            />
            <ColorField
              label="Secondary Shimmer Tint"
              description="Companion iridescent cross-fade hue"
              value={config.ambientLightsColorB}
              autoValue={autoB}
              isAuto={isAuto}
              showAutoSwitch={false}
              swatches={portraitSwatches}
              onChange={(nextHex) =>
                updateConfig({
                  ambientLightsColorAuto: false,
                  ambientLightsColorB: nextHex,
                  ambientLightsColorA: isAuto ? autoA : config.ambientLightsColorA,
                })
              }
            />
          </SettingsSubRow>
        </>
      )}
    </SettingsExpander>
  );
}
