import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCardEdgeMaskCss } from '@core/customization/chatEdgeFadeMath.js';

test('chatEdgeFadeMath — simultaneous per-card edge fade & backdrop-filter support', async (t) => {
  await t.test('returns empty string when card sits cleanly inside the central safe reading zone', () => {
    const mask = computeCardEdgeMaskCss({
      cardTop: 140,
      cardBottom: 320,
      streamTop: 100,
      streamBottom: 800,
      fadeTop: true,
      fadeBottom: true,
    });
    assert.equal(mask, '');
  });

  await t.test('computes exact screen-space top fade mask for partially scrolled-up cards', () => {
    const midZoneMask = computeCardEdgeMaskCss({
      cardTop: 112,
      cardBottom: 280,
      streamTop: 100,
      streamBottom: 800,
      fadeTop: true,
      fadeBottom: false,
    });
    assert.equal(
      midZoneMask,
      'linear-gradient(to bottom, rgba(0, 0, 0, 0.5) 0px, #000 12px, #000 100%)',
    );

    const clippedTopMask = computeCardEdgeMaskCss({
      cardTop: 90,
      cardBottom: 290,
      streamTop: 100,
      streamBottom: 800,
      fadeTop: true,
      fadeBottom: false,
    });
    assert.equal(
      clippedTopMask,
      'linear-gradient(to bottom, transparent 0px, transparent 10px, #000 34px, #000 100%)',
    );
  });

  await t.test('computes simultaneous top + bottom fade on a single tall card spanning both edges', () => {
    const tallCardMask = computeCardEdgeMaskCss({
      cardTop: 50,
      cardBottom: 900,
      streamTop: 100,
      streamBottom: 800,
      fadeTop: true,
      fadeBottom: true,
    });
    assert.equal(
      tallCardMask,
      'linear-gradient(to bottom, transparent 0px, transparent 50px, #000 74px, #000 710px, transparent 750px, transparent 100%)',
    );
  });
});
