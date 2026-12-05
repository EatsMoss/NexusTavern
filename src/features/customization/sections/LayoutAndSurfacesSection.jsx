import React from 'react';
import {
  ToggleGroup,
  Slider,
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  SettingsSubRow,
  ColorField,
} from '@ui/index.js';
import { AmbientStageLightsExpander } from './AmbientStageLightsExpander.jsx';
import { StageBackdropSection } from './StageBackdropSection.jsx';

export function LayoutAndSurfacesSection({
  customization,
  forceOpen = false,
  visibleKeys = null,
}) {
  const { config, derivedPalette, effectiveAmbientColors, updateConfig } = customization;
  const lowGpu = Boolean(config.system?.lowGpu);
  const portraitSwatches = config.portraitPalette?.swatches || undefined;
  const show = (key) => !visibleKeys || visibleKeys.has(key);
  const showAnyColumn =
    show('stage-column-width') ||
    show('stage-message-glass') ||
    (!lowGpu && show('stage-edge-fade'));
  const showAnyAtmosphere =
    !lowGpu && (show('stage-ambient-lights') || show('stage-reply-shader'));

  return (
    <>
      {showAnyColumn && (
        <SettingsGroup title="Reading Column & Message Glass" icon="layers">
          {show('stage-column-width') && (
            <Slider
              variant="row"
              label="Chat Reading Column Width"
              description="Maximum width of messages, composer & top bar"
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
                label="Message Card Opacity"
                description="Applies to all chat messages and the latest reply surface"
                value={config.mesBgOpacity}
                min={0}
                max={100}
                defaultValue={100}
                unit="%"
                onChange={(mesBgOpacity) => updateConfig({ mesBgOpacity })}
              />
              {!lowGpu && config.mesBgOpacity < 100 && (
                <Slider
                  variant="row"
                  label="Message Backdrop Blur"
                  description="Frosted glass blur behind translucent message cards & latest reply"
                  value={config.mesBackdropBlur}
                  min={0}
                  max={32}
                  defaultValue={0}
                  unit="px"
                  onChange={(mesBackdropBlur) => updateConfig({ mesBackdropBlur })}
                />
              )}
            </>
          )}

          {!lowGpu && show('stage-edge-fade') && (
            <SettingsCard
              title="Chat Edge Soft Fade"
              description="Subtle top and bottom scroll mask on the message stream"
              checked={Boolean(config.chatEdgeFade)}
              onToggle={(chatEdgeFade) => updateConfig({ chatEdgeFade })}
            />
          )}
        </SettingsGroup>
      )}

      {show('stage-workspace-frame') && (
        <SettingsGroup title="Workspace Frame" icon="window">
          <Slider
            variant="row"
            label="Workspace Frame Opacity"
            description="Theme-colored outer frame and gaps between desktop windows; lower values reveal the stage background"
            value={config.workspaceFrameOpacity}
            min={0}
            max={100}
            defaultValue={100}
            unit="%"
            onChange={(workspaceFrameOpacity) => updateConfig({ workspaceFrameOpacity })}
          />
        </SettingsGroup>
      )}

      {show('stage-tomes-glass') && (
        <SettingsGroup title="Side Tomes & Panels" icon="book">
          <Slider
            variant="row"
            label="Side Tome Opacity"
            description="Active surface opacity for left and right workspace panels"
            value={config.tomeSurfaceOpacity}
            min={45}
            max={100}
            defaultValue={67}
            unit="%"
            onChange={(tomeSurfaceOpacity) => updateConfig({ tomeSurfaceOpacity })}
          />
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
          {!lowGpu && config.tomeSurfaceOpacity < 100 && (
            <Slider
              variant="row"
              label="Side Tome Backdrop Blur"
              description="Frosted glass backdrop behind open side panels"
              value={config.tomeBackdropBlur}
              min={0}
              max={32}
              defaultValue={0}
              unit="px"
              onChange={(tomeBackdropBlur) => updateConfig({ tomeBackdropBlur })}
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
        <SettingsGroup title="Stage Atmosphere & Shaders" icon="sparkles">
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
                lowGpu
                  ? 'Paused while Low-GPU Mode is active'
                  : 'Iridescent WebGL glow behind the latest AI reply'
              }
              checked={config.shaderStyle !== 'off'}
              onToggle={(on) => updateConfig({ shaderStyle: on ? 'caustics' : 'off' })}
              defaultOpen={config.shaderStyle !== 'off'}
              forceOpen={forceOpen}
            >
              <SettingsSubRow
                title="Shader Pattern"
                description="Choose organic pearl nacre or flowing caustic waves"
                control={
                  <ToggleGroup
                    size="sm"
                    value={config.shaderStyle === 'off' ? 'caustics' : config.shaderStyle}
                    onChange={(shaderStyle) => updateConfig({ shaderStyle })}
                    options={[
                      { value: 'nacre', label: 'Pearl Nacre' },
                      { value: 'caustics', label: 'Chaotic Flow' },
                    ]}
                  />
                }
              />
              {config.shaderStyle !== 'off' && (
                <SettingsSubRow>
                  <Slider
                    variant="flat"
                    label="Shader Intensity"
                    value={config.shaderIntensity}
                    min={15}
                    max={100}
                    defaultValue={15}
                    unit="%"
                    disabled={lowGpu}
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
        </SettingsGroup>
      )}
    </>
  );
}

