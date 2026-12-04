import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeGalleryColumns, resolveGalleryGridGap, DESKTOP_CARD_SIZE_DEFAULT } from '../src/features/characters/galleryDensity.js';

describe('character gallery density', () => {
  it('uses Medium cards and tighter gaps on desktop only', () => {
    assert.equal(DESKTOP_CARD_SIZE_DEFAULT, 74);
    assert.equal(resolveGalleryGridGap(false), 6);
    assert.equal(resolveGalleryGridGap(true), 8);
  });

  it('fits more cards without overflowing the grid', () => {
    assert.equal(computeGalleryColumns(480, 88, 8), 5);
    assert.equal(computeGalleryColumns(480, 74, 6), 6);
    assert.equal(computeGalleryColumns(474, 74, 6), 6);
    assert.equal(computeGalleryColumns(473, 74, 6), 5);
    assert.equal(computeGalleryColumns(50, 74, 6), 1);
    for (const width of [320, 380, 480, 550, 760]) {
      const columns = computeGalleryColumns(width, 74, 6);
      assert.ok(columns * 74 + (columns - 1) * 6 <= width);
    }
  });
});