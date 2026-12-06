import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getLinkedPaneResizeBounds, resolveLinkedPaneWidths } from '../src/ui/layouts/WorkspaceLayout/linkedPaneResizeMath.js';
import { computeAdaptiveTomeGeometry } from '../src/core/hooks/adaptivePanesMath.js';

describe('linked workspace panel resizing', () => {
  it('defaults to linked resizing while retaining an explicitly saved separate mode', () => {
    const shell = readFileSync(new URL('../src/app/AppShell/AppShell.jsx', import.meta.url), 'utf8');
    const layout = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.jsx', import.meta.url), 'utf8');
    assert.match(shell, /linked: parsed\?\.linked !== false/);
    assert.match(shell, /return \{ left: def, right: def, linked: true \}/);
    assert.match(layout, /linkedPaneWidths = true/);
    for (const saved of [undefined, null, {}, { linked: true }, { linked: false }]) {
      assert.equal(saved?.linked !== false, saved?.linked === false ? false : true);
    }
  });
  it('gives both panels equal total widths while excluding the rail from stored left content width', () => {
    const bounds = getLinkedPaneResizeBounds({ minWidth: 400, maxLeftWidth: 682, maxRightWidth: 746, leftWidthOffset: 64 });
    assert.deepEqual(bounds, { minWidth: 464, maxWidth: 746 });
    assert.deepEqual(resolveLinkedPaneWidths(600, bounds, 64), { leftWidth: 536, rightWidth: 600 });
    assert.deepEqual(resolveLinkedPaneWidths(2000, bounds, 64), { leftWidth: 682, rightWidth: 746 });
    assert.deepEqual(resolveLinkedPaneWidths(100, bounds, 64), { leftWidth: 400, rightWidth: 464 });
  });

  it('supports linked widths in desktop and overlay modes, with and without the rail', () => {
    for (const layoutMode of ['expanded-dual', 'medium']) {
      for (const leftWidthOffset of [0, 64]) {
        const geometry = computeAdaptiveTomeGeometry({ layoutMode, viewportWidth: 1920, navigationRailWidth: leftWidthOffset });
        const bounds = getLinkedPaneResizeBounds({
          minWidth: geometry.minTomeWidth,
          maxLeftWidth: geometry.maxLeftTomeWidth,
          maxRightWidth: geometry.maxRightTomeWidth,
          leftWidthOffset,
        });
        for (const requested of [0, 500, 614, 900, 2400]) {
          const next = resolveLinkedPaneWidths(requested, bounds, leftWidthOffset);
          assert.equal(next.leftWidth + leftWidthOffset, next.rightWidth);
          assert.ok(next.leftWidth >= geometry.minTomeWidth);
          assert.ok(next.leftWidth <= geometry.maxLeftTomeWidth);
          assert.ok(next.rightWidth <= geometry.maxRightTomeWidth);
        }
      }
    }
  });

  it('reuses the send-form ghost toggle in both pixel editors without affecting horizontal split handles', () => {
    const curtain = readFileSync(new URL('../src/ui/molecules/TomeResizeCurtain/TomeResizeCurtain.jsx', import.meta.url), 'utf8');
    const layout = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.jsx', import.meta.url), 'utf8');
    const shell = readFileSync(new URL('../src/app/AppShell/AppShell.jsx', import.meta.url), 'utf8');
    assert.match(curtain, /\{onToggleLinked && \(\s*<IconToggleButton\s+variant="ghost"\s+size="sm"\s+icon="link"/);
    assert.match(curtain, /onToggle=\{onToggleLinked\}/);
    assert.equal((layout.match(/linked=\{resizeLinked\}/g) || []).length, 2);
    assert.equal((layout.match(/onChangeWidth=\{resizeLinked \? applyLinkedWidth/g) || []).length, 2);
    assert.match(shell, /linked: linkedPaneWidths/);
    assert.match(shell, /onToggleLinkedPaneWidths=\{setLinkedPaneWidths\}/);
  });
});