import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeAmbientBufferSize, resolveAmbientRuntimeParams } from '../src/ui/atoms/AmbientStageLights/ambientLightsMath.js';
import { normalizeCustomizationConfig } from '../src/core/customization/customizationDefaults.js';
import { resolveAmbientLightsDomVars } from '../src/core/customization/customizationDom.js';
import { buildDerivedTavernPalette } from '../src/core/customization/paletteEngine.js';

test('ambient resolution keeps Low compatible and progressively sharpens the buffer', () => {
  const sizes = ['low', 'medium', 'high', 'native'].map((quality) => computeAmbientBufferSize(1920, 1080, 1, quality));
  assert.deepEqual(sizes[0], computeAmbientBufferSize(1920, 1080));
  assert.deepEqual(sizes.slice(1), [{ width: 960, height: 540 }, { width: 1440, height: 810 }, { width: 1920, height: 1080 }]);
  assert.deepEqual(computeAmbientBufferSize(1920, 1080, 2, 'native'), { width: 3840, height: 2160 });
  assert.equal(computeAmbientBufferSize(7680, 4320, 3, 'native').width, 4096);
});

test('ambient resolution persists and follows DOM tokens with explicit prop precedence', () => {
  assert.equal(normalizeCustomizationConfig({}).ambientLightsResolution, 'low');
  assert.equal(normalizeCustomizationConfig({ ambientLightsResolution: 'invalid' }).ambientLightsResolution, 'low');
  for (const quality of ['low', 'medium', 'high', 'native']) {
    const config = normalizeCustomizationConfig({ ambientLightsResolution: quality });
    assert.equal(normalizeCustomizationConfig(JSON.parse(JSON.stringify(config))).ambientLightsResolution, quality);
    assert.equal(resolveAmbientLightsDomVars(config, buildDerivedTavernPalette(config)).vars['--bb-ambient-resolution'], quality);
    assert.equal(resolveAmbientRuntimeParams({ cssResolution: quality }).resolution, quality);
  }
  assert.equal(resolveAmbientRuntimeParams({ cssResolution: 'native', propResolution: 'medium' }).resolution, 'medium');
});

test('ambient surface copies use the selected quality and invalidate their geometry on changes', () => {
  const source = readFileSync(new URL('../src/ui/atoms/AmbientStageLights/AmbientSurfaceProvider.jsx', import.meta.url), 'utf8');
  assert.match(source, /sourceRef\.current\?\.resolution !== resolution/);
  assert.match(source, /computeAmbientBufferSize\(target.rect.width, target.rect.height, window.devicePixelRatio \|\| 1, resolution\)/);
});