import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Button,
  Dropdown,
  SettingsExpander,
  SettingsSubRow,
  SplashScreen,
  SPLASH_EXIT_STYLE_OPTIONS,
  SPLASH_RESOLUTION_OPTIONS,
} from '@ui/index.js';
import { resolveSplashUnmountDelayMs } from '@ui/organisms/SplashScreen/splashMistShader.js';
import { LowGpuWarningIcon } from './LowGpuWarningIcon.jsx';

export function SplashTransitionExpander({
  config,
  lowGpu = false,
  forceOpen = false,
  updateConfig,
}) {
  const style = config.splashExitStyle || 'mist';
  const resolution = config.splashExitResolution || 'medium';
  const lowGpuOverrides = config.system?.lowGpuOverrides || {};
  const effectiveLowGpu = lowGpu && !lowGpuOverrides.splashTransition;
  const isShaderActive = lowGpu
    ? Boolean(lowGpuOverrides.splashTransition && style !== 'fade')
    : style !== 'fade';

  const setSplashOverride = (enabled, extraPatch = {}) => {
    if (!lowGpu) {
      updateConfig(extraPatch);
      return;
    }
    const nextOverrides = { ...lowGpuOverrides };
    if (enabled) nextOverrides.splashTransition = true;
    else delete nextOverrides.splashTransition;
    updateConfig({
      ...extraPatch,
      system: { ...config.system, lowGpuOverrides: nextOverrides },
    });
  };

  const lastShaderStyleRef = useRef(style === 'oil' ? 'oil' : 'mist');
  if (style === 'mist' || style === 'oil') {
    lastShaderStyleRef.current = style;
  }

  const [previewPhase, setPreviewPhase] = useState('idle'); // 'idle' | 'hold' | 'exiting'
  const timersRef = useRef([]);

  const clearPreviewTimers = () => {
    for (const t of timersRef.current) clearTimeout(t);
    timersRef.current = [];
  };

  useEffect(() => () => clearPreviewTimers(), []);

  const handlePreview = () => {
    clearPreviewTimers();
    setPreviewPhase('hold');

    const holdTimer = setTimeout(() => {
      setPreviewPhase('exiting');
      const unmountMs = resolveSplashUnmountDelayMs(style, {
        isReducedOrLowGpu: effectiveLowGpu || Boolean(config.reducedMotion),
      });
      const doneTimer = setTimeout(() => {
        setPreviewPhase('idle');
      }, unmountMs);
      timersRef.current.push(doneTimer);
    }, 420);

    timersRef.current.push(holdTimer);
  };

  const previewOverlay =
    previewPhase !== 'idle' && typeof document !== 'undefined'
      ? createPortal(
          <SplashScreen
            open
            className="bb-splash-screen--preview"
            exiting={previewPhase === 'exiting'}
            progress={100}
            stepLabel={
              style === 'oil'
                ? 'Preview · Cursed Oil Tide'
                : style === 'fade'
                  ? 'Preview · Simple Fade'
                  : 'Preview · Celestial Mist'
            }
            lowGpu={effectiveLowGpu}
            exitStyle={style}
            exitResolution={resolution}
          />,
          document.body,
        )
      : null;

  return (
    <>
      <SettingsExpander
        title="Splash Screen Exit Shader"
        description={
          effectiveLowGpu
            ? 'Uses Simple Fade in Low-GPU Mode — toggle on to override'
            : 'Diagonal WebGL transition when the startup splash clears — gentle mist, cursed oil tide, or simple fade'
        }
        actions={<LowGpuWarningIcon visible={lowGpu} />}
        checked={isShaderActive}
        onToggle={(on) =>
          setSplashOverride(
            on,
            on
              ? { splashExitStyle: style === 'fade' ? lastShaderStyleRef.current : style }
              : lowGpu
                ? {}
                : { splashExitStyle: 'fade' },
          )
        }
        defaultOpen={isShaderActive}
        forceOpen={forceOpen}
      >
        <SettingsSubRow
          title="Exit Style"
          description="Choose gentle Celestial Mist, heavy Cursed Oil Tide, or classic Simple Fade"
          control={
            <Dropdown
              searchable={false}
              allowStars={false}
              value={style}
              onChange={(splashExitStyle) =>
                setSplashOverride(splashExitStyle !== 'fade', { splashExitStyle })
              }
              options={SPLASH_EXIT_STYLE_OPTIONS}
            />
          }
        />

        {isShaderActive && (
          <SettingsSubRow
            title="Render Resolution"
            description="Higher quality sharpens mist & oil edges. Native matches display resolution, up to 4096px"
            control={
              <Dropdown
                searchable={false}
                allowStars={false}
                value={resolution}
                onChange={(splashExitResolution) => updateConfig({ splashExitResolution })}
                options={SPLASH_RESOLUTION_OPTIONS}
              />
            }
          />
        )}

        <SettingsSubRow
          title="Live Preview"
          description="Play the selected splash exit animation right now"
          control={
            <Button
              variant="b1"
              emphasis="tonal"
              size="sm"
              icon="play"
              disabled={previewPhase !== 'idle'}
              onClick={handlePreview}
            >
              Preview
            </Button>
          }
        />
      </SettingsExpander>

      {previewOverlay}
    </>
  );
}
