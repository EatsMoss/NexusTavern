import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isTabCountOverflowing } from '../src/ui/molecules/BookmarkRibbons/tabCountGeometry.js';

describe('library tab counter visibility', () => {
  it('hides partially clipped counters but retains counters that fit exactly', () => {
    const tab = { tabLeft: 100, tabRight: 200, paddingLeft: 4, paddingRight: 4 };
    assert.equal(isTabCountOverflowing({ ...tab, countLeft: 160, countRight: 196 }), false);
    assert.equal(isTabCountOverflowing({ ...tab, countLeft: 160, countRight: 197 }), true);
    assert.equal(isTabCountOverflowing({ ...tab, countLeft: 103, countRight: 130 }), true);
  });

  it('restores counters as tabs widen and handles large counts without fixed breakpoints', () => {
    for (const countWidth of [22, 36, 54, 80]) {
      const geometry = { tabLeft: 0, countLeft: 70, countRight: 70 + countWidth, paddingRight: 4 };
      assert.equal(isTabCountOverflowing({ ...geometry, tabRight: 90 }), true);
      assert.equal(isTabCountOverflowing({ ...geometry, tabRight: 160 }), false);
    }
  });

  it('enables the reusable UI-kit behavior only when requested and demonstrates it in the sandbox', () => {
    const tabs = readFileSync(new URL('../src/ui/molecules/BookmarkRibbons/BookmarkRibbons.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/molecules/BookmarkRibbons/BookmarkRibbons.css', import.meta.url), 'utf8');
    const library = readFileSync(new URL('../src/features/characters/CharacterTome.jsx', import.meta.url), 'utf8');
    const sandbox = readFileSync(new URL('../src/ui/tokens/AtomsMoleculesShowcase.jsx', import.meta.url), 'utf8');
    assert.match(tabs, /hideOverflowCounts = false/);
    assert.match(tabs, /hideOverflowCounts && variant === 'secondary'/);
    assert.match(tabs, /hideOverflowCounts && variant === 'secondary' && !compact/);
    assert.match(tabs, /aria-hidden=\{countHidden \|\| undefined\}/);
    assert.match(css, /\.bb-m3-tab__count--hidden\s*\{\s*visibility: hidden;/);
    assert.match(library, /ariaLabel="Library view"\s+hideOverflowCounts/);
    assert.match(sandbox, /ariaLabel="Library tabs demo"\s+hideOverflowCounts/);
  });
});