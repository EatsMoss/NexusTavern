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
import { StageBackdropSection } from './StageBackdropSection.jsx';
import { resolveWorkspaceSurfaceSettings } from '@core/customization/workspaceSurfaces.js';

export function LayoutAndSurfacesSection({
  customization,
  forceOpen = false,
  visibleKeys = null,
}) {
  const { config, derivedPalette, effectiveAmbientColors, updateConfig } = customization;
  const lowGpu = Boolean(config.system?.lowGpu);
  const portraitSwatches = config.portraitPalette?.swatches || undefined;
  const surfaces = resolveWorkspaceSurfaceSettings(config);
  const show = (key) => !visibleKeys || visibleKeys.has(key);
  const showAnyColumn =
    show('stage-chat-layout') ||
    show('stage-column-width') ||
    show('stage-message-glass') ||
    (!lowGpu && show('stage-edge-fade'));
  const showAnyAtmosphere =
    !lowGpu && (show('stage-ambient-lights') || show('stage-reply-shader'));

  return (
    <>
      {showAnyColumn && (
        <SettingsGroup title="Reading Column & Message Glass" icon="layers">
          {show('stage-chat-layout') && (
            <SettingsSubRow
              title="Chat Layout"
              description="Classic keeps portraits inside cards; Overlapping Portraits centers cards with portraits over the edge"
              control={
                <Dropdown
                  searchable={false}
                  allowStars={false}
                  value={config.chatLayout}
                  onChange={(chatLayout) => updateConfig({ chatLayout })}
                  options={[
                    { value: 'classic', label: 'Classic' },
                    { value: 'overlapping', label: 'Overlapping Portraits' },
                  ]}
                />
              }
            />
          )}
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
        <SettingsGroup title="Workspace Windows & Panels" icon="book">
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
                description="Only the chat window fill; messages keep their own opacity setting"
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
          {!lowGpu && (surfaces.windowOpacity < 100 || surfaces.chatOpacity < 100) && (
            <Slider
              variant="row"
              label="Workspace Window Backdrop Blur"
              description="Shared frosted glass blur behind translucent chat and side windows"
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
                  <Dropdown
                    searchable={false}
                    allowStars={false}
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

