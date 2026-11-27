import React from 'react';
import {
  JRPG_BACKDROP_PATTERNS,
  buildJrpgPatternDataUri,
} from '@core/customization/jrpgPatterns.js';
import {
  ToggleGroup,
  Slider,
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  SettingsSubRow,
  ColorField,
  PatternTileCard,
} from '@ui/index.js';
import { AmbientStageLightsExpander } from './AmbientStageLightsExpander.jsx';

export function LayoutAndSurfacesSection({
  customization,
  forceOpen = false,
  visibleKeys = null,
  subView = 'all', // 'all' | 'chat-shader' | 'tomes-backdrop'
}) {
  const { config, derivedPalette, effectiveAmbientColors, updateConfig } = customization;
  const lowGpu = Boolean(config.system?.lowGpu);
  const portraitSwatches = config.portraitPalette?.swatches || undefined;
  const show = (key) => !visibleKeys || visibleKeys.has(key);
  const showChatShader = subView === 'all' || subView === 'chat-shader';
  const showTomesBackdrop = subView === 'all' || subView === 'tomes-backdrop';
  const showAnyColumn =
    showChatShader &&
    (show('stage-column-width') || show('stage-message-glass') || show('stage-edge-fade'));
  const showAnyAtmosphere =
    (showTomesBackdrop &&
      (show('stage-ambient-lights') ||
        show('stage-jrpg-pattern') ||
        show('stage-screen-dim'))) ||
    (showChatShader && show('stage-reply-shader'));

  return (
    <>
      {showAnyColumn && (
        <SettingsGroup title="Reading Column & Message Glass">
          {show('stage-column-width') && (
            <Slider
              variant="row"
              label="Chat Reading Column Width"
              description="Maximum width of messages, composer & top bar"
              value={config.chatColumnMaxWidth}
              min={620}
              max={1280}
              defaultValue={784}
              unit="px"
              onChange={(chatColumnMaxWidth) => updateConfig({ chatColumnMaxWidth })}
            />
          )}

          {show('stage-message-glass') && (
            <>
              <Slider
                variant="row"
                label="Message Card Opacity"
                description="Lower to reveal stage patterns, lights, or scenario backgrounds"
                value={config.mesBgOpacity}
                min={0}
                max={100}
                defaultValue={84}
                unit="%"
                onChange={(mesBgOpacity) => updateConfig({ mesBgOpacity })}
              />
              <Slider
                variant="row"
                label="Message Backdrop Blur"
                description={
                  lowGpu
                    ? 'Paused while Low-GPU Mode is active'
                    : 'Frosted glass blur behind translucent message cards'
                }
                value={config.mesBackdropBlur}
                min={0}
                max={32}
                defaultValue={0}
                unit="px"
                disabled={lowGpu}
                onChange={(mesBackdropBlur) => updateConfig({ mesBackdropBlur })}
              />
            </>
          )}

          {show('stage-edge-fade') && (
            <SettingsCard
              title="Chat Edge Soft Fade"
              description="Subtle top and bottom scroll mask on the message stream"
              checked={Boolean(config.chatEdgeFade)}
              onToggle={(chatEdgeFade) => updateConfig({ chatEdgeFade })}
            />
          )}
        </SettingsGroup>
      )}

      {showTomesBackdrop && show('stage-tomes-glass') && (
        <SettingsGroup title="Side Tomes & Panels">
          <Slider
            variant="row"
            label="Side Tome Opacity"
            description="Active surface opacity for left and right workspace panels"
            value={config.tomeSurfaceOpacity}
            min={45}
            max={100}
            defaultValue={92}
            unit="%"
            onChange={(tomeSurfaceOpacity) => updateConfig({ tomeSurfaceOpacity })}
          />
          <Slider
            variant="row"
            label="Side Tome Backdrop Blur"
            description={
              lowGpu
                ? 'Paused while Low-GPU Mode is active'
                : 'Frosted glass backdrop behind open side panels'
            }
            value={config.tomeBackdropBlur}
            min={0}
            max={32}
            defaultValue={0}
            unit="px"
            disabled={lowGpu}
            onChange={(tomeBackdropBlur) => updateConfig({ tomeBackdropBlur })}
          />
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

      {showAnyAtmosphere && (
        <SettingsGroup title="Stage Atmosphere & Shaders">
          {showTomesBackdrop && show('stage-ambient-lights') && (
            <AmbientStageLightsExpander
              config={config}
              effectiveAmbientColors={effectiveAmbientColors}
              portraitSwatches={portraitSwatches}
              lowGpu={lowGpu}
              forceOpen={forceOpen}
              updateConfig={updateConfig}
            />
          )}

          {showChatShader && show('stage-reply-shader') && (
            <SettingsExpander
              title="Latest Reply Pearlescent Shader"
              description={
                lowGpu
                  ? 'Paused while Low-GPU Mode is active'
                  : 'Iridescent WebGL glow behind the latest AI reply'
              }
              checked={config.shaderStyle !== 'off'}
              onToggle={(on) => updateConfig({ shaderStyle: on ? 'nacre' : 'off' })}
              defaultOpen={config.shaderStyle !== 'off'}
              forceOpen={forceOpen}
            >
              <SettingsSubRow
                title="Shader Pattern"
                description="Choose organic pearl nacre or flowing caustic waves"
                control={
                  <ToggleGroup
                    size="sm"
                    value={config.shaderStyle === 'off' ? 'nacre' : config.shaderStyle}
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
                    defaultValue={38}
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

          {showTomesBackdrop && show('stage-jrpg-pattern') && (
            <SettingsExpander
              title="JRPG Geometric Stage Pattern"
              description="Subtle vector lattice rendered across the background stage"
              checked={config.backdropMode === 'jrpg-pattern'}
              onToggle={(on) => updateConfig({ backdropMode: on ? 'jrpg-pattern' : 'solid' })}
              defaultOpen={config.backdropMode === 'jrpg-pattern'}
              forceOpen={forceOpen}
              paddedContent
            >
              <div
                className="bb-cust-patterns-grid"
                role="radiogroup"
                aria-label="JRPG backdrop patterns"
              >
                {JRPG_BACKDROP_PATTERNS.map((pat) => {
                  const preview = buildJrpgPatternDataUri(
                    pat.id,
                    derivedPalette.slots.inkMainHex,
                    derivedPalette.slots.accentHex,
                  );
                  const thumbW = Math.round(preview.baseWidth * 0.62);
                  const thumbH = Math.round(preview.baseHeight * 0.62);
                  return (
                    <PatternTileCard
                      key={pat.id}
                      name={pat.name}
                      patternDataUri={preview.dataUri}
                      patternSize={`${thumbW}px ${thumbH}px`}
                      surfaceBg={derivedPalette.slots.bgDeepHex}
                      active={config.bgPatternId === pat.id}
                      onSelect={() =>
                        updateConfig({ backdropMode: 'jrpg-pattern', bgPatternId: pat.id })
                      }
                    />
                  );
                })}
              </div>
              <Slider
                variant="flat"
                label="Pattern Opacity"
                value={config.bgPatternOpacity}
                min={0}
                max={100}
                defaultValue={36}
                unit="%"
                onChange={(bgPatternOpacity) => updateConfig({ bgPatternOpacity })}
              />
              <Slider
                variant="flat"
                label="Pattern Scale"
                value={config.bgPatternScale}
                min={50}
                max={300}
                defaultValue={150}
                unit="%"
                onChange={(bgPatternScale) => updateConfig({ bgPatternScale })}
              />
            </SettingsExpander>
          )}

          {showTomesBackdrop && show('stage-screen-dim') && (
            <Slider
              variant="row"
              label="Global Screen Dimming"
              description="Soft dark veil across the stage background"
              value={config.screenDimOpacity}
              min={0}
              max={85}
              defaultValue={0}
              unit="%"
              onChange={(screenDimOpacity) => updateConfig({ screenDimOpacity })}
            />
          )}
        </SettingsGroup>
      )}
    </>
  );
}

