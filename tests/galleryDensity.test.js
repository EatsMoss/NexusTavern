import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeGalleryColumns, resolveGalleryGridGap, DESKTOP_CARD_SIZE_DEFAULT } from '../src/features/characters/galleryDensity.js';

describe('character gallery density', () => {
  it('keeps Medium desktop cards with the original 8px library gaps', () => {
    assert.equal(DESKTOP_CARD_SIZE_DEFAULT, 74);
    assert.equal(resolveGalleryGridGap(false), 8);
    assert.equal(resolveGalleryGridGap(true), 8);
  });

  it('retains original library chrome spacing without desktop compression', () => {
    const css = readFileSync(new URL('../src/features/characters/CharacterTome.css', import.meta.url), 'utf8');
    assert.match(css, /\.bb-char-tome\s*\{[^}]*gap: 8px;[^}]*padding-top: 2px;/);
    assert.match(css, /\.bb-char-tome__top-chrome\s*\{[^}]*gap: 7px;/);
    assert.match(css, /\.bb-char-tome__search-bar\s*\{[^}]*gap: 6px;/);
    assert.doesNotMatch(css, /--bb-char-chrome-gap/);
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