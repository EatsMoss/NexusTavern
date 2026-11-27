import React from 'react';
import {
  JRPG_BACKDROP_PATTERNS,
  buildJrpgPatternDataUri,
} from '@core/customization/jrpgPatterns.js';
import {
  Badge,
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

  return (
    <>
      {showChatShader && show('appearance-column') && (
        <SettingsGroup title="Chat Reading Column & Message Cards" icon="comments">
          <SettingsCard
            icon="expand"
            title="Chat Reading Column Width"
            description="Maximum width of messages, composer & top bar"
          >
            <Slider
              label="Column Width"
              value={config.chatColumnMaxWidth}
              min={620}
              max={1280}
              defaultValue={784}
              unit="px"
              onChange={(chatColumnMaxWidth) => updateConfig({ chatColumnMaxWidth })}
            />
          </SettingsCard>

          <SettingsCard
            icon="layers"
            title="Message Card Glass & Opacity"
            description={
              lowGpu
                ? 'Backdrop blur is paused while Low-GPU Mode is active'
                : 'Adjust surface translucency and frosted backdrop blur'
            }
          >
            <Slider
              label="Message Card Opacity"
              hint="Lower to reveal stage patterns or scenario backgrounds"
              value={config.mesBgOpacity}
              min={0}
              max={100}
              defaultValue={84}
              unit="%"
              onChange={(mesBgOpacity) => updateConfig({ mesBgOpacity })}
            />
            <Slider
              label="Message Backdrop Blur"
              value={config.mesBackdropBlur}
              min={0}
              max={32}
              defaultValue={0}
              unit="px"
              disabled={lowGpu}
              onChange={(mesBackdropBlur) => updateConfig({ mesBackdropBlur })}
            />
          </SettingsCard>

          <SettingsCard
            icon="eye"
            title="Chat Edge Soft Fade"
            description="Subtle top and bottom scroll mask on the message stream"
            checked={Boolean(config.chatEdgeFade)}
            onToggle={(chatEdgeFade) => updateConfig({ chatEdgeFade })}
          />
        </SettingsGroup>
      )}

      {showChatShader && show('appearance-shader') && (
        <SettingsGroup title="Latest Reply Shader" icon="sparkles">
          <SettingsExpander
            icon="sparkles"
            title="Pearlescent WebGL Shader"
            description="Iridescent ambient glow behind the latest AI reply"
            checked={config.shaderStyle !== 'off'}
            onToggle={(on) => updateConfig({ shaderStyle: on ? 'nacre' : 'off' })}
            defaultOpen={config.shaderStyle !== 'off'}
            forceOpen={forceOpen}
            badge={
              <Badge variant="neutral" size="sm" mono>
                {config.shaderStyle === 'off'
                  ? 'Off'
                  : config.shaderStyle === 'caustics'
                    ? 'Chaotic Flow'
                    : 'Pearl Nacre'}
              </Badge>
            }
          >
            <SettingsSubRow
              icon="sliders"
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
              <SettingsSubRow icon="gauge" title="Intensity & Iridescent Tint">
                <Slider
                  label="Shader Intensity"
                  value={config.shaderIntensity}
                  min={15}
                  max={100}
                  defaultValue={38}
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
        </SettingsGroup>
      )}

      {showTomesBackdrop && (show('appearance-tomes-backdrop') || show('appearance-ambient-lights')) && (
        <>
          {show('appearance-tomes-backdrop') && (
            <SettingsGroup title="Side Tomes & Glass" icon="bookOpen">
              <SettingsExpander
                icon="eye"
                title="Tome Idle Translucency"
                description="Softly dim side tomes while your cursor rests in the chat"
                checked={Boolean(config.idleFade)}
                onToggle={(idleFade) => updateConfig({ idleFade })}
                defaultOpen={Boolean(config.idleFade)}
                forceOpen={forceOpen}
              >
                <SettingsSubRow icon="sliders" title="Idle Opacity Level">
                  <Slider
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

              <SettingsCard
                icon="layers"
                title="Side Tome Surface & Blur"
                description="Active panel opacity and frosted glass backdrop"
              >
                <Slider
                  label="Tome Surface Opacity"
                  value={config.tomeSurfaceOpacity}
                  min={45}
                  max={100}
                  defaultValue={92}
                  unit="%"
                  onChange={(tomeSurfaceOpacity) => updateConfig({ tomeSurfaceOpacity })}
                />
                <Slider
                  label="Tome Backdrop Blur"
                  value={config.tomeBackdropBlur}
                  min={0}
                  max={32}
                  defaultValue={0}
                  unit="px"
                  disabled={lowGpu}
                  onChange={(tomeBackdropBlur) => updateConfig({ tomeBackdropBlur })}
                />
              </SettingsCard>
            </SettingsGroup>
          )}

          <SettingsGroup title="Stage Backdrop & Atmosphere" icon="image">
            {show('appearance-ambient-lights') && (
              <AmbientStageLightsExpander
                config={config}
                effectiveAmbientColors={effectiveAmbientColors}
                portraitSwatches={portraitSwatches}
                lowGpu={lowGpu}
                forceOpen={forceOpen}
                updateConfig={updateConfig}
              />
            )}

            {show('appearance-tomes-backdrop') && (
              <>
                <SettingsExpander
                  icon="sparkles"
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
                label="Pattern Opacity"
                value={config.bgPatternOpacity}
                min={0}
                max={100}
                defaultValue={36}
                unit="%"
                onChange={(bgPatternOpacity) => updateConfig({ bgPatternOpacity })}
              />
              <Slider
                label="Pattern Scale"
                value={config.bgPatternScale}
                min={50}
                max={300}
                defaultValue={150}
                unit="%"
                onChange={(bgPatternScale) => updateConfig({ bgPatternScale })}
              />
            </SettingsExpander>

            <SettingsCard
              icon="moon"
              title="Global Screen Dimming"
              description="Soft dark veil across the stage background"
            >
              <Slider
                label="Dimming Veil"
                value={config.screenDimOpacity}
                min={0}
                max={85}
                defaultValue={0}
                unit="%"
                onChange={(screenDimOpacity) => updateConfig({ screenDimOpacity })}
              />
            </SettingsCard>
              </>
            )}
          </SettingsGroup>
        </>
      )}
    </>
  );
}

