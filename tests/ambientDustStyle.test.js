import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeCustomizationConfig } from '../src/core/customization/customizationDefaults.js';
import { resolveAmbientLightsDomVars } from '../src/core/customization/customizationDom.js';
import { buildDerivedTavernPalette } from '../src/core/customization/paletteEngine.js';
import { DUST_MOTE_COUNT, normalizeAmbientLightStyle, resolveDustMote, resolveAmbientRuntimeParams, styleToShaderIndex } from '../src/ui/atoms/AmbientStageLights/ambientLightsMath.js';
import { AMBIENT_FRAGMENT_SHADER_SRC, drawAmbientFallback2d } from '../src/ui/atoms/AmbientStageLights/ambientLightsShader.js';

test('dust mood persists and reaches runtime, settings and UI kit preview', () => {
  assert.equal(normalizeAmbientLightStyle(' "Dust" '), 'dust');
  assert.equal(styleToShaderIndex('dust'), 4);
  assert.equal(resolveAmbientRuntimeParams({ cssStyle: 'dust' }).style, 'dust');
  for (const themeMode of ['dark', 'light']) {
    const config = normalizeCustomizationConfig({ ambientLightsEnabled: true, ambientLightsStyle: 'dust', themeMode });
    assert.equal(normalizeCustomizationConfig(JSON.parse(JSON.stringify(config))).ambientLightsStyle, 'dust');
    assert.equal(resolveAmbientLightsDomVars(config, buildDerivedTavernPalette(config)).vars['--bb-ambient-style'], 'dust');
  }
  const settings = readFileSync(new URL('../src/features/customization/sections/AmbientStageLightsExpander.jsx', import.meta.url), 'utf8');
  const sandbox = readFileSync(new URL('../src/ui/tokens/TokenSandbox.jsx', import.meta.url), 'utf8');
  assert.match(settings, /value: 'dust', label: 'Dust Motes'/);
  assert.match(sandbox, /lightStyle="dust"/);
  assert.match(AMBIENT_FRAGMENT_SHADER_SRC, /u_style > 3\.5/);
});

test('dust particles drift smoothly with varied sizes and constant opacity and tint', () => {
  const sizes = new Set();
  for (let index = 0; index < DUST_MOTE_COUNT; index++) {
    const initial = resolveDustMote(index, 0);
    sizes.add(initial.radius);
    assert.deepEqual(initial, resolveDustMote(index, 0));
    for (const time of [0, 10, 100, 1000, 10000]) {
      const mote = resolveDustMote(index, time);
      assert.ok(mote.x > 0 && mote.x < 1 && mote.y > 0 && mote.y < 1);
      assert.equal(mote.opacity, initial.opacity);
      assert.equal(mote.tint, initial.tint);
      const next = resolveDustMote(index, time + 0.01);
      assert.ok(Math.abs(next.x - mote.x) < 0.0001);
      assert.ok(Math.abs(next.y - mote.y) < 0.0001);
    }
    assert.equal(resolveDustMote(index, 0, 2).radius, initial.radius * 2);
    assert.notEqual(resolveDustMote(index, 10).x, initial.x);
  }
  assert.equal(sizes.size, DUST_MOTE_COUNT);
});

test('dust fallback paints bounded matte particles, without additive light pools', () => {
  for (const transparentBg of [false, true]) {
    for (const isLightTheme of [false, true]) {
      const fills = [];
      const stops = [];
      let clears = 0;
      let gradients = 0;
      const ctx = {
        clearRect() { clears++; },
        fillRect(...rect) { fills.push({ rect, composite: this.globalCompositeOperation }); },
        createRadialGradient() { gradients++; return { addColorStop(position, color) { stops.push({ position, color }); } }; },
      };
      drawAmbientFallback2d(ctx, { width: 400, height: 240 }, {
        style: 'dust', transparentBg, isLightTheme, intensity: 0.5, scale: 1,
        palette: { baseRgb: [0.1, 0.1, 0.1], colorARgb: [0.3, 0.4, 0.7], colorBRgb: [0.5, 0.3, 0.6], colorCRgb: [0.4, 0.5, 0.8] },
      }, 10);
      assert.equal(clears, transparentBg ? 1 : 0);
      assert.equal(gradients, DUST_MOTE_COUNT);
      assert.equal(fills.length, DUST_MOTE_COUNT + (transparentBg ? 0 : 1));
      for (const fill of fills.slice(transparentBg ? 0 : 1)) {
        assert.equal(fill.composite, 'source-over');
        assert.ok(fill.rect[2] < 2 && fill.rect[3] < 2);
      }
      assert.equal(stops.length, DUST_MOTE_COUNT * 3);
      assert.equal(ctx.globalCompositeOperation, 'source-over');
    }
  }
});