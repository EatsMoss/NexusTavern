import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SPLASH_EXIT_STYLE_OPTIONS,
  SPLASH_MIST_DURATION_MS,
  SPLASH_MIST_UNMOUNT_DELAY_MS,
  SPLASH_OIL_DURATION_MS,
  SPLASH_OIL_UNMOUNT_DELAY_MS,
  SPLASH_REDUCED_UNMOUNT_DELAY_MS,
  SPLASH_RESOLUTION_OPTIONS,
  easeSplashMistProgress,
  normalizeSplashExitStyle,
  normalizeSplashResolution,
  parseCssColorToUnitRgb,
  resolveSplashCanvasDimensions,
  resolveSplashExitDurationMs,
  resolveSplashUnmountDelayMs,
} from '../src/ui/organisms/SplashScreen/splashMistShader.js';
import { normalizeCustomizationConfig } from '../src/core/customization/customizationDefaults.js';

describe('splashMistShader helpers', () => {
  it('layers settings previews above overlays without raising the startup splash', () => {
    const preview = readFileSync(new URL('../src/features/customization/sections/SplashTransitionExpander.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/organisms/SplashScreen/SplashScreen.css', import.meta.url), 'utf8');
    assert.match(preview, /className="bb-splash-screen--preview"/);
    assert.match(preview, /document\.body/);
    assert.match(css, /\.bb-splash-screen\s*\{[^}]*z-index:\s*1200;/);
    assert.match(css, /\.bb-splash-screen--preview\s*\{[^}]*z-index:\s*50000;/);
  });

  it('parses 3-digit hex, 6-digit hex, and rgb/rgba strings into unit [0..1] RGB', () => {
    assert.deepEqual(parseCssColorToUnitRgb('#fff'), [1, 1, 1]);
    assert.deepEqual(parseCssColorToUnitRgb('#000000'), [0, 0, 0]);
    const rgb = parseCssColorToUnitRgb('rgb(51, 102, 255)');
    assert.ok(Math.abs(rgb[0] - 0.2) < 1e-6);
    assert.ok(Math.abs(rgb[1] - 0.4) < 1e-6);
    assert.ok(Math.abs(rgb[2] - 1.0) < 1e-6);
    const rgba = parseCssColorToUnitRgb('rgba(255, 0, 127.5, 0.5)');
    assert.ok(Math.abs(rgba[0] - 1.0) < 1e-6);
    assert.ok(Math.abs(rgba[1] - 0.0) < 1e-6);
    assert.ok(Math.abs(rgba[2] - 0.5) < 1e-6);
    assert.deepEqual(parseCssColorToUnitRgb('invalid', [0.1, 0.2, 0.3]), [0.1, 0.2, 0.3]);
  });

  it('eases progress monotonically from 0 to 1 for both mist and oil variants', () => {
    for (const style of ['mist', 'oil']) {
      assert.equal(easeSplashMistProgress(-0.5, style), 0);
      assert.equal(easeSplashMistProgress(0, style), 0);
      assert.equal(easeSplashMistProgress(1, style), 1);
      assert.equal(easeSplashMistProgress(1.5, style), 1);

      let prev = 0;
      for (let i = 1; i <= 40; i++) {
        const cur = easeSplashMistProgress(i / 40, style);
        assert.ok(cur > prev, `Expected monotonic increase for ${style} at step ${i}`);
        prev = cur;
      }
    }
  });

  it('normalizes exit styles, resolution presets, and durations', () => {
    assert.equal(SPLASH_EXIT_STYLE_OPTIONS.length, 3);
    assert.equal(SPLASH_RESOLUTION_OPTIONS.length, 4);

    assert.equal(normalizeSplashExitStyle('oil'), 'oil');
    assert.equal(normalizeSplashExitStyle('fade'), 'fade');
    assert.equal(normalizeSplashExitStyle('unknown'), 'mist');

    assert.equal(normalizeSplashResolution('native'), 'native');
    assert.equal(normalizeSplashResolution('invalid'), 'medium');

    assert.equal(resolveSplashExitDurationMs('mist'), SPLASH_MIST_DURATION_MS);
    assert.equal(resolveSplashExitDurationMs('oil'), SPLASH_OIL_DURATION_MS);
    assert.equal(resolveSplashExitDurationMs('fade'), 320);

    assert.equal(resolveSplashUnmountDelayMs('mist'), SPLASH_MIST_UNMOUNT_DELAY_MS);
    assert.equal(resolveSplashUnmountDelayMs('oil'), SPLASH_OIL_UNMOUNT_DELAY_MS);
    assert.equal(resolveSplashUnmountDelayMs('fade'), SPLASH_REDUCED_UNMOUNT_DELAY_MS);
    assert.equal(
      resolveSplashUnmountDelayMs('oil', { isReducedOrLowGpu: true }),
      SPLASH_REDUCED_UNMOUNT_DELAY_MS,
    );
  });

  it('progressively sharpens canvas dimensions from low to native resolution', () => {
    const low = resolveSplashCanvasDimensions(1920, 1080, 2, 'low');
    const med = resolveSplashCanvasDimensions(1920, 1080, 2, 'medium');
    const high = resolveSplashCanvasDimensions(1920, 1080, 2, 'high');
    const native = resolveSplashCanvasDimensions(1920, 1080, 2, 'native');

    assert.ok(low.w < med.w && med.w < high.w && high.w < native.w);
    assert.ok(low.w <= 1024);
    assert.ok(med.w <= 1600);
    assert.ok(high.w <= 2560);
    assert.ok(native.w <= 4096);
  });

  it('persists splashExitStyle and splashExitResolution in customization normalization', () => {
    const defaults = normalizeCustomizationConfig({});
    assert.equal(defaults.splashExitStyle, 'mist');
    assert.equal(defaults.splashExitResolution, 'medium');

    const custom = normalizeCustomizationConfig({
      splashExitStyle: 'oil',
      splashExitResolution: 'native',
    });
    assert.equal(custom.splashExitStyle, 'oil');
    assert.equal(custom.splashExitResolution, 'native');

    const invalid = normalizeCustomizationConfig({
      splashExitStyle: 'bogus',
      splashExitResolution: '8k',
    });
    assert.equal(invalid.splashExitStyle, 'mist');
    assert.equal(invalid.splashExitResolution, 'medium');
  });
});
