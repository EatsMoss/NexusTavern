import React from 'react';
import {
  Dropdown,
  Slider,
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  SettingsSubRow,
  ColorField,
} from '@ui/index.js';
import { AmbientStageLightsExpander } from './AmbientStageLightsExpander.jsx';
import { LowGpuWarningIcon } from './LowGpuWarningIcon.jsx';
import { SplashTransitionExpander } from './SplashTransitionExpander.jsx';
import { StageBackdropSection } from './StageBackdropSection.jsx';
import { resolveWorkspaceSurfaceSettings } from '@core/customization/workspaceSurfaces.js';

export function LayoutAndSurfacesSection({
  customization,
  forceOpen = false,
  visibleKeys = null,
}) {
  const { config, derivedPalette, effectiveAmbientColors, updateConfig } = customization;
  const lowGpu = Boolean(config.system?.lowGpu);
  const lowGpuOverrides = config.system?.lowGpuOverrides || {};
  const setLowGpuOverride = (key, enabled, extraPatch = {}) => {
    if (!lowGpu) {
      updateConfig(extraPatch);
      return;
    }
    const nextOverrides = { ...lowGpuOverrides };
    if (enabled) nextOverrides[key] = true;
    else delete nextOverrides[key];
    updateConfig({
      ...extraPatch,
      system: { ...config.system, lowGpuOverrides: nextOverrides },
    });
  };
  const portraitSwatches = config.portraitPalette?.swatches || undefined;
  const surfaces = resolveWorkspaceSurfaceSettings(config);
  const show = (key) => !visibleKeys || visibleKeys.has(key);
  const showAnyColumn =
    show('stage-column-width') ||
    show('stage-message-glass') ||
    show('stage-edge-fade');
  const showAnyAtmosphere =
    show('stage-ambient-lights') ||
    show('stage-reply-shader') ||
    show('stage-splash-transition');
  const chatEdgeFadeActive = lowGpu
    ? Boolean(lowGpuOverrides.chatEdgeFade && config.chatEdgeFade)
    : Boolean(config.chatEdgeFade);
  const replyShaderActive = lowGpu
    ? Boolean(lowGpuOverrides.replyShader && config.shaderStyle !== 'off')
    : config.shaderStyle !== 'off';
  const effectiveMesBlur =
    lowGpu && !lowGpuOverrides.mesBackdropBlur ? 0 : config.mesBackdropBlur;
  const effectiveTomeBlur =
    lowGpu && !lowGpuOverrides.tomeBackdropBlur ? 0 : config.tomeBackdropBlur;

  return (
    <>
      {showAnyColumn && (
        <SettingsGroup title="Reading Column & Message Cards">
          {show('stage-column-width') && (
            <Slider
              variant="row"
              label="Chat Reading Column Width"
              description="Maximum width of messages, composer & top bar; docked panels can narrow it"
              value={config.chatColumnMaxWidth}
              min={620}
              max={1280}
              defaultValue={750}
              unit="px"
              onChange={(chatColumnMaxWidth) => updateConfig({ chatColumnMaxWidth })}
            />
          )}

          {show('stage-message-glass') && (
            <>
              <Slider
                variant="row"
                label="Message Card & Border Opacity"
                description="Changes message card backgrounds and borders together, including the latest reply effect; text and portraits stay opaque"
                value={config.mesBgOpacity}
                min={0}
                max={100}
                defaultValue={100}
                unit="%"
                onChange={(mesBgOpacity) => updateConfig({ mesBgOpacity })}
              />
              {config.mesBgOpacity < 100 && (
                <Slider
                  variant="row"
                  label="Message Card Backdrop Blur"
                  description="Softens the backdrop behind translucent message cards"
                  value={effectiveMesBlur}
                  min={0}
                  max={32}
                  defaultValue={0}
                  unit="px"
                  controlsPrefix={<LowGpuWarningIcon visible={lowGpu} />}
                  onChange={(mesBackdropBlur) =>
                    setLowGpuOverride('mesBackdropBlur', mesBackdropBlur > 0, { mesBackdropBlur })
                  }
                />
              )}
              <SettingsCard
                title="Keep Last Message Opaque"
                description="Exclude the latest message from card opacity changes; keep its background, border and reply effect at full opacity"
                checked={Boolean(config.keepLastMessageOpaque)}
                onToggle={(keepLastMessageOpaque) => updateConfig({ keepLastMessageOpaque })}
              />
            </>
          )}

          {show('stage-edge-fade') && (
            <SettingsCard
              title="Chat Edge Soft Fade"
              description="Subtle top and bottom scroll mask on the message stream"
              control={<LowGpuWarningIcon visible={lowGpu} />}
              checked={chatEdgeFadeActive}
              onToggle={(chatEdgeFade) =>
                setLowGpuOverride(
                  'chatEdgeFade',
                  chatEdgeFade,
                  chatEdgeFade ? { chatEdgeFade: true } : lowGpu ? {} : { chatEdgeFade: false },
                )
              }
            />
          )}
        </SettingsGroup>
      )}

      {show('stage-workspace-frame') && (
        <SettingsGroup title="Workspace Frame">
          <Slider
            variant="row"
            label="Workspace Frame Opacity"
            description={surfaces.imageMode || surfaces.patternMode
              ? 'Frame opacity saved separately for image, pattern and plain backgrounds'
              : 'Theme-colored outer frame and gaps between desktop windows'}
            value={surfaces.frameOpacity}
            min={0}
            max={100}
            defaultValue={surfaces.defaultFrameOpacity}
            unit="%"
            onChange={(value) => updateConfig({ [surfaces.frameKey]: value })}
          />
        </SettingsGroup>
      )}

      {show('stage-tomes-glass') && (
        <SettingsGroup title="Workspace Windows & Panels">
          <Slider
            variant="row"
            label="Workspace Window Opacity"
            description={surfaces.imageMode || surfaces.patternMode
              ? 'Chat and side window fills; image and pattern values are saved separately'
              : 'Chat and side window fills; chat inherits this unless configured separately'}
            value={surfaces.windowOpacity}
            min={0}
            max={100}
            defaultValue={surfaces.defaultWindowOpacity}
            unit="%"
            onChange={(value) => updateConfig({ [surfaces.windowKey]: value })}
          />
          <SettingsExpander
            title="Separate Chat Window Opacity"
            description="Stop inheriting workspace window opacity and customize the chat window fill"
            checked={surfaces.separateChatOpacity}
            onToggle={(separateChatWindowOpacity) => updateConfig({ separateChatWindowOpacity })}
            defaultOpen={surfaces.separateChatOpacity}
            forceOpen={forceOpen}
          >
            <SettingsSubRow>
              <Slider
                variant="row"
                label="Chat Window Opacity"
                description="Only the chat window fill; the latest reply effect keeps its own opacity setting"
                value={surfaces.chatOpacity}
                min={0}
                max={100}
                defaultValue={67}
                unit="%"
                onChange={(chatWindowOpacity) => updateConfig({ chatWindowOpacity })}
              />
            </SettingsSubRow>
          </SettingsExpander>
          <Slider
            variant="row"
            label="Tome Inner Card Opacity"
            description="Separate fill opacity for cards, groups & rows inside side panels"
            value={config.tomeCardOpacity}
            min={0}
            max={100}
            defaultValue={100}
            unit="%"
            onChange={(tomeCardOpacity) => updateConfig({ tomeCardOpacity })}
          />
          {(surfaces.windowOpacity < 100 || surfaces.chatOpacity < 100) && (
            <Slider
              variant="row"
              label="Workspace Window Backdrop Blur"
              description="Shared frosted glass blur behind translucent chat and side windows"
              value={effectiveTomeBlur}
              min={0}
              max={32}
              defaultValue={0}
              unit="px"
              controlsPrefix={<LowGpuWarningIcon visible={lowGpu} />}
              onChange={(tomeBackdropBlur) =>
                setLowGpuOverride('tomeBackdropBlur', tomeBackdropBlur > 0, { tomeBackdropBlur })
              }
            />
          )}
          <SettingsExpander
            title="Tome Idle Translucency"
            description="Softly dim side tomes while your cursor rests in the chat"
            checked={Boolean(config.idleFade)}
            onToggle={(idleFade) => updateConfig({ idleFade })}
            defaultOpen={Boolean(config.idleFade)}
            forceOpen={forceOpen}
          >
            <SettingsSubRow>
              <Slider
                variant="flat"
                label="Idle Tome Opacity"
                value={config.tomeIdleOpacity}
                min={20}
                max={100}
                defaultValue={55}
                unit="%"
                onChange={(tomeIdleOpacity) => updateConfig({ tomeIdleOpacity })}
              />
            </SettingsSubRow>
          </SettingsExpander>
        </SettingsGroup>
      )}

      <StageBackdropSection
        customization={customization}
        forceOpen={forceOpen}
        visibleKeys={visibleKeys}
      />

      {showAnyAtmosphere && (
        <SettingsGroup title="Stage Atmosphere & Shaders">
          {show('stage-ambient-lights') && (
            <AmbientStageLightsExpander
              config={config}
              effectiveAmbientColors={effectiveAmbientColors}
              portraitSwatches={portraitSwatches}
              lowGpu={lowGpu}
              forceOpen={forceOpen}
              updateConfig={updateConfig}
            />
          )}

          {show('stage-reply-shader') && (
            <SettingsExpander
              title="Latest Reply Pearlescent Shader"
              description={
                lowGpu && !lowGpuOverrides.replyShader
                  ? 'Paused by Low-GPU Mode — toggle on to override'
                  : 'Iridescent WebGL glow across the complete latest-message card'
              }
              actions={<LowGpuWarningIcon visible={lowGpu} />}
              checked={replyShaderActive}
              onToggle={(on) =>
                setLowGpuOverride(
                  'replyShader',
                  on,
                  on
                    ? { shaderStyle: config.shaderStyle === 'off' ? 'caustics' : config.shaderStyle }
                    : lowGpu
                      ? {}
                      : { shaderStyle: 'off' },
                )
              }
              defaultOpen={replyShaderActive}
              forceOpen={forceOpen}
            >
              <SettingsSubRow
                title="Shader Pattern"
                description="Choose organic pearl nacre or flowing caustic waves"
                control={
                  <Dropdown
                    searchable={false}
                    allowStars={false}
                    value={config.shaderStyle === 'off' ? 'caustics' : config.shaderStyle}
                    onChange={(shaderStyle) =>
                      setLowGpuOverride('replyShader', true, { shaderStyle })
                    }
                    options={[
                      { value: 'nacre', label: 'Pearl Nacre' },
                      { value: 'caustics', label: 'Chaotic Flow' },
                    ]}
                  />
                }
              />
              {replyShaderActive && (
                <SettingsSubRow>
                  <Slider
                    variant="flat"
                    label="Shader Intensity"
                    value={config.shaderIntensity}
                    min={15}
                    max={100}
                    defaultValue={15}
                    unit="%"
                    onChange={(shaderIntensity) => updateConfig({ shaderIntensity })}
                  />
                  <ColorField
                    label="Shader Iridescent Tint"
                    description="Follows active M3 accent automatically or uses custom tint"
                    value={config.shaderTintColor}
                    autoValue={derivedPalette.slots.accentHex}
                    isAuto={config.shaderTintAuto}
                    onToggleAuto={(shaderTintAuto) => updateConfig({ shaderTintAuto })}
                    onChange={(shaderTintColor) =>
                      updateConfig({ shaderTintAuto: false, shaderTintColor })
                    }
                  />
                </SettingsSubRow>
              )}
            </SettingsExpander>
          )}
          {show('stage-splash-transition') && (
            <SplashTransitionExpander
              config={config}
              lowGpu={lowGpu}
              forceOpen={forceOpen}
              updateConfig={updateConfig}
            />
          )}
        </SettingsGroup>
      )}
    </>
  );
}

