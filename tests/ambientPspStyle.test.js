import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeCustomizationConfig } from '../src/core/customization/customizationDefaults.js';
import { resolveAmbientLightsDomVars } from '../src/core/customization/customizationDom.js';
import { buildDerivedTavernPalette } from '../src/core/customization/paletteEngine.js';
import { drawAmbientFallback2d } from '../src/ui/atoms/AmbientStageLights/ambientLightsShader.js';
import { resolvePspWaveRibbonOpacity } from '../src/ui/atoms/AmbientStageLights/ambientLightsMath.js';

test('PSP mood survives settings serialization and reaches themed DOM tokens', () => {
  const config = normalizeCustomizationConfig({ ambientLightsEnabled: true, ambientLightsStyle: 'psp' });
  assert.equal(normalizeCustomizationConfig(JSON.parse(JSON.stringify(config))).ambientLightsStyle, 'psp');
  for (const themeMode of ['dark', 'light']) {
    const themed = normalizeCustomizationConfig({ ...config, themeMode });
    assert.equal(resolveAmbientLightsDomVars(themed, buildDerivedTavernPalette(themed)).vars['--bb-ambient-style'], 'psp');
  }
  const settings = readFileSync(new URL('../src/features/customization/sections/AmbientStageLightsExpander.jsx', import.meta.url), 'utf8');
  assert.match(settings, /value: 'psp', label: 'Waves'/);
});

test('PSP fallback paints a transparent gradient and four two-pass wave strokes', () => {
  let clears = 0;
  let paths = 0;
  let strokes = 0;
  let points = 0;
  let gradients = 0;
  let fills = 0;
  const ctx = {
    clearRect() { clears++; }, fillRect() {},
    createLinearGradient() { gradients++; return { addColorStop() {} }; },
    beginPath() { paths++; }, moveTo() { points++; }, lineTo() { points++; },
    stroke() { strokes++; },
    closePath() {}, fill() { fills++; },
  };
  drawAmbientFallback2d(ctx, { width: 400, height: 240 }, {
    style: 'psp', transparentBg: true, isLightTheme: false, intensity: 0.5, scale: 1,
    palette: { baseRgb: [0.1, 0.1, 0.1], colorARgb: [0.3, 0.4, 0.7], colorBRgb: [0.5, 0.3, 0.6], colorCRgb: [0.4, 0.5, 0.8] },
  }, 10);
  assert.equal(clears, 1);
  assert.equal(gradients, 1);
  assert.equal(paths, 68);
  assert.equal(strokes, 8);
  assert.equal(points, 10692);
  assert.equal(fills, 64);
  assert.equal(ctx.globalCompositeOperation, 'source-over');
});

test('PSP ribbons fade toward the center from the two lower and two upper waves', () => {
  for (let index = 0; index < 4; index++) {
    const side = index < 2 ? 1 : -1;
    assert.equal(resolvePspWaveRibbonOpacity(-side * 0.01, index), 0);
    assert.equal(resolvePspWaveRibbonOpacity(0, index), 1);
    const near = resolvePspWaveRibbonOpacity(side * 0.02, index);
    const far = resolvePspWaveRibbonOpacity(side * 0.08, index);
    assert.ok(near > far && far > 0);
    assert.equal(resolvePspWaveRibbonOpacity(side * 0.2, index), 0);
  }
});