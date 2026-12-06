import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAmbientBufferSize,
  normalizeAmbientLightStyle,
  parseCssColorToUnitRgb,
  resolveAmbientRuntimeParams,
  resolveEffectiveLightPalette,
  styleToShaderIndex,
  resolvePspWaveHeight,
  PSP_WAVE_PROFILES,
} from '../src/ui/atoms/AmbientStageLights/ambientLightsMath.js';

describe('ambientLightsMath — M3 AmbientStageLights normalization, buffer downscaling & palette', () => {
  it('normalizes light style variants and shader indices cleanly', () => {
    assert.equal(normalizeAmbientLightStyle('aura'), 'aura');
    assert.equal(normalizeAmbientLightStyle(' "Bokeh" '), 'bokeh');
    assert.equal(normalizeAmbientLightStyle('FIREFLIES'), 'fireflies');
    assert.equal(normalizeAmbientLightStyle('candlelight'), 'fireflies');
    assert.equal(normalizeAmbientLightStyle('unknown-mode'), 'aura');

    assert.equal(styleToShaderIndex('aura'), 0.0);
    assert.equal(styleToShaderIndex('bokeh'), 1.0);
    assert.equal(styleToShaderIndex('fireflies'), 2.0);
    assert.equal(normalizeAmbientLightStyle('PSP'), 'psp');
    assert.equal(styleToShaderIndex('psp'), 3.0);
  });

  it('keeps PSP waves smooth, separated and inside the scene across supported scales', () => {
    for (const scale of [0.45, 1, 2.2]) {
      for (const time of [0, 10, 100, 1000]) {
        for (let index = 0; index < 4; index++) {
          for (let step = 0; step <= 100; step++) {
            const x = step / 100;
            const y = resolvePspWaveHeight(x, time, index, scale);
            assert.ok(Number.isFinite(y) && y > 0 && y < 1);
            assert.ok(index < 2 ? y < 1 / 3 : y > 2 / 3);
            assert.ok(Math.abs(resolvePspWaveHeight(x, time + 0.01, index, scale) - y) < 0.001);
          }
        }
      }
    }
    assert.notEqual(resolvePspWaveHeight(0.5, 0, 0), resolvePspWaveHeight(0.5, 0, 3));
  });

  it('spreads PSP arcs across the scene instead of collapsing into one parallel band', () => {
    for (const time of [0, 10, 100, 1000]) {
      for (const x of [0, 0.25, 0.5, 0.75, 1]) {
        const heights = Array.from({ length: 4 }, (_, index) => resolvePspWaveHeight(x, time, index));
        assert.ok(Math.max(...heights) - Math.min(...heights) > 0.18);
      }
    }
    const shapes = Array.from({ length: 4 }, (_, index) => {
      const left = resolvePspWaveHeight(0, 10, index);
      const right = resolvePspWaveHeight(1, 10, index);
      return Array.from({ length: 21 }, (_, step) => {
        const x = step / 20;
        return resolvePspWaveHeight(x, 10, index) - (left + (right - left) * x);
      });
    });
    assert.ok(Math.max(...shapes[0].map(Math.abs)) < 0.035);
    for (const shape of shapes.slice(1)) assert.ok(Math.max(...shape.map(Math.abs)) > 0.035);
    assert.ok(shapes[0].some((bend, step) => Math.abs(bend - shapes[1][step]) > 0.05));
  });

  it('gives each PSP line independent amplitude, wavelength and motion', () => {
    for (const key of ['amplitude', 'frequency', 'speed', 'secondarySpeed', 'phase']) {
      assert.equal(new Set(PSP_WAVE_PROFILES.map((profile) => profile[key])).size, 4);
    }
    const [quiet, swell, ripples, longArc] = PSP_WAVE_PROFILES;
    assert.ok(swell.amplitude >= quiet.amplitude * 4);
    assert.ok(ripples.frequency >= longArc.frequency * 4);
    assert.ok(quiet.speed > 0 && swell.speed < 0 && ripples.speed > 0 && longArc.speed < 0);
  });

  it('parses HEX and rgb/rgba CSS color strings to unit [0..1] RGB', () => {
    const hex6 = parseCssColorToUnitRgb('#6575B3');
    assert.ok(Math.abs(hex6[0] - 101 / 255) < 0.001);
    assert.ok(Math.abs(hex6[1] - 117 / 255) < 0.001);
    assert.ok(Math.abs(hex6[2] - 179 / 255) < 0.001);

    const hex3 = parseCssColorToUnitRgb('#fff');
    assert.deepEqual(hex3, [1, 1, 1]);

    const rgba = parseCssColorToUnitRgb('rgba(51, 102, 204, 0.8)');
    assert.ok(Math.abs(rgba[0] - 0.2) < 0.001);
    assert.ok(Math.abs(rgba[1] - 0.4) < 0.001);
    assert.ok(Math.abs(rgba[2] - 0.8) < 0.001);
  });

  it('caps internal canvas buffer dimensions for ultra-low GPU overhead even on 4K displays', () => {
    const fhd = computeAmbientBufferSize(1920, 1080, 1);
    assert.ok(fhd.width <= 560 && fhd.width >= 64);
    assert.ok(fhd.height <= 560 && fhd.height >= 64);

    const uhd4k = computeAmbientBufferSize(3840, 2160, 2);
    assert.equal(uhd4k.width, 560);
    assert.ok(uhd4k.height > 280 && uhd4k.height <= 330);
  });

  it('resolves runtime params from CSS tokens and explicit prop overrides', () => {
    const fromCss = resolveAmbientRuntimeParams({
      cssEnabled: '1',
      cssStyle: 'bokeh',
      cssIntensity: '0.42',
      cssSpeed: '0.6',
      cssScale: '1.25',
    });
    assert.equal(fromCss.enabled, true);
    assert.equal(fromCss.style, 'bokeh');
    assert.equal(fromCss.intensity, 0.42);
    assert.equal(fromCss.speed, 0.6);
    assert.equal(fromCss.scale, 1.25);

    const disabledCss = resolveAmbientRuntimeParams({ cssEnabled: '0' });
    assert.equal(disabledCss.enabled, false);

    const overridden = resolveAmbientRuntimeParams({
      propEnabled: true,
      propStyle: 'fireflies',
      propIntensity: 0.28,
      cssEnabled: '0',
      cssStyle: 'aura',
    });
    assert.equal(overridden.enabled, true);
    assert.equal(overridden.style, 'fireflies');
    assert.equal(overridden.intensity, 0.28);
    assert.equal(overridden.transparentBg, false);

    const overBackdropImg = resolveAmbientRuntimeParams({
      domHasBackdropImage: true,
    });
    assert.equal(overBackdropImg.transparentBg, true);

    const overPattern = resolveAmbientRuntimeParams({ domHasBackdropPattern: true });
    assert.equal(overPattern.transparentBg, true);
    assert.equal(resolveAmbientRuntimeParams({
      domHasBackdropPattern: true, propTransparentBg: false,
    }).transparentBg, false);

    const explicitOpaque = resolveAmbientRuntimeParams({
      propTransparentBg: false,
      domHasBackdropImage: true,
    });
    assert.equal(explicitOpaque.transparentBg, false);
  });

  it('infuses warm golden bioluminescence in fireflies mode while keeping M3 seed harmony', () => {
    const coolIndigo = [0.35, 0.42, 0.72];
    const slate = [0.42, 0.42, 0.52];
    const auraPal = resolveEffectiveLightPalette({
      style: 'aura',
      colorARgb: coolIndigo,
      colorBRgb: slate,
    });
    const firefliesPal = resolveEffectiveLightPalette({
      style: 'fireflies',
      colorARgb: coolIndigo,
      colorBRgb: slate,
    });

    assert.equal(auraPal.colorARgb[0], coolIndigo[0]);
    assert.ok(firefliesPal.colorCRgb[0] > auraPal.colorCRgb[0]);
    assert.ok(firefliesPal.colorCRgb[1] > auraPal.colorCRgb[1]);
  });
});
