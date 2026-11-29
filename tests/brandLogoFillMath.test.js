import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BRAND_LOGO_GLYPH_TOP_Y,
  BRAND_LOGO_GLYPH_BOTTOM_Y,
  normalizeLogoFillProgress,
  computeVesselFillGeometry,
  stepSmoothLogoProgress,
} from '../src/ui/atoms/BrandLogo/brandLogoFillMath.js';

describe('brandLogoFillMath — M3 celestial bottom-to-top vessel geometry', () => {
  it('classifies indeterminate vs clamped determinate progress values cleanly', () => {
    assert.deepEqual(normalizeLogoFillProgress(null), {
      mode: 'indeterminate',
      percent: null,
      ratio: null,
    });
    assert.deepEqual(normalizeLogoFillProgress(undefined), {
      mode: 'indeterminate',
      percent: null,
      ratio: null,
    });
    assert.deepEqual(normalizeLogoFillProgress(Number.NaN), {
      mode: 'indeterminate',
      percent: null,
      ratio: null,
    });
    assert.deepEqual(normalizeLogoFillProgress(-25), {
      mode: 'determinate',
      percent: 0,
      ratio: 0,
    });
    assert.deepEqual(normalizeLogoFillProgress(145), {
      mode: 'determinate',
      percent: 100,
      ratio: 1,
    });
  });

  it('maps 0..100% strictly across the glyph vertical bounds without viewBox margin dead zones', () => {
    const empty = computeVesselFillGeometry(0);
    const half = computeVesselFillGeometry(50);
    const full = computeVesselFillGeometry(100);

    assert.equal(empty.isEmpty, true);
    assert.equal(empty.isComplete, false);
    assert.equal(empty.translateY, 0);
    assert.ok(empty.levelY > BRAND_LOGO_GLYPH_BOTTOM_Y);
    assert.equal(empty.meniscusOpacity, 0);

    assert.equal(half.isEmpty, false);
    assert.equal(half.isComplete, false);
    assert.equal(half.meniscusOpacity, 1);
    assert.ok(half.levelY < BRAND_LOGO_GLYPH_BOTTOM_Y && half.levelY > BRAND_LOGO_GLYPH_TOP_Y);
    assert.ok(half.translateY < -240 && half.translateY > -280);

    assert.equal(full.isComplete, true);
    assert.equal(full.isEmpty, false);
    assert.ok(full.levelY < BRAND_LOGO_GLYPH_TOP_Y);
    assert.equal(full.meniscusOpacity, 0);
  });

  it('returns indeterminate geometry when progress is omitted', () => {
    const ind = computeVesselFillGeometry(null);
    assert.equal(ind.mode, 'indeterminate');
    assert.equal(ind.isComplete, false);
    assert.equal(ind.isEmpty, false);
  });

  it('glides smoothly from 0% to 100% over ~1 second without instant single-frame jumps', () => {
    let current = 0;
    let frames = 0;
    while (current < 100 && frames < 240) {
      current = stepSmoothLogoProgress(current, 100, 16.67);
      frames += 1;
    }
    assert.equal(current, 100);
    // At 60fps, ~40..95 frames (~0.65s..1.55s) gives a crisp, readable fill animation
    assert.ok(frames >= 35 && frames <= 110, `expected 35..110 frames, got ${frames}`);
  });
});
