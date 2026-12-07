import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeCustomizationConfig } from '../src/core/customization/customizationDefaults.js';
import { resolveAmbientLightsDomVars } from '../src/core/customization/customizationDom.js';
import { buildDerivedTavernPalette } from '../src/core/customization/paletteEngine.js';
import { normalizeAmbientLightStyle, resolveAmbientRuntimeParams, styleToShaderIndex } from '../src/ui/atoms/AmbientStageLights/ambientLightsMath.js';
import { COSMOS_CLOUD_COLUMNS, COSMOS_CLOUD_STOPS, resolveCosmosStar, resolveMilkyWayField } from '../src/ui/atoms/AmbientStageLights/ambientCosmosMath.js';
import { AMBIENT_FRAGMENT_SHADER_SRC, drawAmbientFallback2d } from '../src/ui/atoms/AmbientStageLights/ambientLightsShader.js';

test('cosmos mood survives serialization, reaches DOM tokens and has a UI kit preview', () => {
  assert.equal(normalizeAmbientLightStyle(' "COSMOS" '), 'cosmos');
  assert.equal(styleToShaderIndex('cosmos'), 5);
  assert.equal(resolveAmbientRuntimeParams({ cssStyle: 'cosmos' }).style, 'cosmos');
  for (const themeMode of ['dark', 'light']) {
    const config = normalizeCustomizationConfig({ ambientLightsEnabled: true, ambientLightsStyle: 'cosmos', themeMode });
    assert.equal(normalizeCustomizationConfig(JSON.parse(JSON.stringify(config))).ambientLightsStyle, 'cosmos');
    assert.equal(resolveAmbientLightsDomVars(config, buildDerivedTavernPalette(config)).vars['--bb-ambient-style'], 'cosmos');
    const reduced = normalizeCustomizationConfig({ ...config, reducedMotion: true });
    assert.equal(resolveAmbientLightsDomVars(reduced, buildDerivedTavernPalette(reduced)).vars['--bb-ambient-speed'], '0');
    assert.equal(resolveAmbientLightsDomVars(config, buildDerivedTavernPalette(config), { lowGpu: true }).vars['--bb-ambient-enabled'], '0');
  }
  const settings = readFileSync(new URL('../src/features/customization/sections/AmbientStageLightsExpander.jsx', import.meta.url), 'utf8');
  const sandbox = readFileSync(new URL('../src/ui/tokens/TokenSandbox.jsx', import.meta.url), 'utf8');
  assert.match(settings, /value: 'cosmos', label: 'Milky Way'/);
  assert.match(sandbox, /lightStyle="cosmos"/);
  assert.ok(AMBIENT_FRAGMENT_SHADER_SRC.indexOf('if (u_style > 4.5)') < AMBIENT_FRAGMENT_SHADER_SRC.indexOf('if (u_style > 3.5)'));
});

test('cosmos stars stay fixed, vary in size and brightness and never blink out', () => {
  let visible = 0;
  const sizes = new Set();
  for (let column = 0; column < 30; column++) {
    for (let row = 0; row < 20; row++) {
      const initial = resolveCosmosStar(column, row, 0);
      assert.deepEqual(initial, resolveCosmosStar(column, row, 0));
      if (!initial.visible) continue;
      visible++;
      sizes.add(initial.radius);
      for (const time of [10, 100, 1000, 10000]) {
        const star = resolveCosmosStar(column, row, time);
        assert.equal(star.x, initial.x);
        assert.equal(star.y, initial.y);
        assert.equal(star.tint, initial.tint);
        assert.ok(star.brightness >= 0.35 * 0.92 && star.brightness <= 1);
        assert.ok(Math.abs(star.brightness - initial.brightness) <= 0.08);
        assert.ok(Math.abs(resolveCosmosStar(column, row, time + 0.01).brightness - star.brightness) < 0.0001);
      }
    }
  }
  assert.ok(visible > 250 && visible < 450);
  assert.ok(sizes.size > 200);
});

test('galactic clouds remain bounded, drift gently and concentrate along a diagonal band', () => {
  for (const scale of [0.45, 1, 2.2]) {
    for (const time of [0, 10, 100, 10000]) {
      for (let column = 0; column <= 20; column++) {
        for (let row = 0; row <= 20; row++) {
          const x = column / 20;
          const y = row / 20;
          const field = resolveMilkyWayField(x, y, time, scale);
          assert.ok(Number.isFinite(field.opacity) && field.opacity >= 0 && field.opacity <= 1);
          assert.ok(field.tint >= 0.2 && field.tint <= 0.8);
          assert.ok(Math.abs(resolveMilkyWayField(x, y, time + 0.01, scale).opacity - field.opacity) < 0.001);
        }
      }
    }
  }
  assert.ok(resolveMilkyWayField(0.5, 0.55, 0).opacity > resolveMilkyWayField(0.5, 0, 0).opacity * 100);
  assert.notDeepEqual(resolveMilkyWayField(0.5, 0.55, 0), resolveMilkyWayField(0.5, 0.55, 10));
});

test('cosmos Canvas fallback paints bounded cloud gradients and stars in both themes and backdrop modes', () => {
  for (const transparentBg of [false, true]) {
    for (const isLightTheme of [false, true]) {
      const render = (time) => {
        const fills = [];
        const stops = [];
        let clears = 0;
        let clouds = 0;
        let stars = 0;
        const gradient = { addColorStop(position, color) { stops.push({ position, color }); } };
        const ctx = {
          clearRect() { clears++; },
          fillRect(...rect) { fills.push({ rect, composite: this.globalCompositeOperation }); },
          createLinearGradient() { clouds++; return gradient; },
          createRadialGradient() { stars++; return gradient; },
        };
        drawAmbientFallback2d(ctx, { width: 400, height: 240 }, {
          style: 'cosmos', transparentBg, isLightTheme, intensity: 0.5, scale: 1,
          palette: { baseRgb: [0.1, 0.1, 0.1], colorARgb: [0.3, 0.4, 0.7], colorBRgb: [0.5, 0.3, 0.6], colorCRgb: [0.4, 0.5, 0.8] },
        }, time);
        assert.equal(clears, transparentBg ? 1 : 0);
        assert.equal(clouds, COSMOS_CLOUD_COLUMNS);
        assert.ok(stars > 250 && stars < 450);
        assert.equal(stops.length, clouds * (COSMOS_CLOUD_STOPS + 1) + stars * 2);
        for (const fill of fills) {
          assert.equal(fill.composite, 'source-over');
          assert.ok(fill.rect.every(Number.isFinite));
        }
        assert.equal(ctx.globalCompositeOperation, 'source-over');
        return { fills, stops };
      };
      assert.deepEqual(render(10), render(10));
      assert.notDeepEqual(render(10).stops, render(20).stops);
    }
  }
});