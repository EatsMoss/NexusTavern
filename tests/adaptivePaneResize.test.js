import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  computeAdaptiveTomeGeometry,
  MIN_CHAT_COLUMN_WIDTH,
  CHAT_COLUMN_GUTTER,
} from '../src/core/hooks/adaptivePanesMath.js';
import { WORKSPACE_NAV_RAIL_WIDTH, WORKSPACE_PANEL_GAP } from '../src/core/session/workspaceNavigation.js';

describe('adaptive pane resizing', () => {
  it('lets either docked panel reach the reading column and narrow it to 360px without overlap', () => {
    for (const viewportWidth of [1800, 1920, 2560, 3840]) {
      for (const navigationRailWidth of [0, WORKSPACE_NAV_RAIL_WIDTH]) {
        const geometry = computeAdaptiveTomeGeometry({
          layoutMode: 'expanded-dual', viewportWidth, navigationRailWidth,
          leftOpen: true, rightOpen: true, leftWidth: 2400, rightWidth: 2400,
        });
        const leftInset = geometry.effectiveLeftWidth + navigationRailWidth + WORKSPACE_PANEL_GAP * 2;
        const rightInset = geometry.effectiveRightWidth + WORKSPACE_PANEL_GAP * 2;
        const centerWidth = viewportWidth - 2 * Math.max(leftInset, rightInset);
        const readingWidth = centerWidth - CHAT_COLUMN_GUTTER * 2;
        assert.ok(readingWidth >= MIN_CHAT_COLUMN_WIDTH);
        assert.ok(readingWidth <= MIN_CHAT_COLUMN_WIDTH + 1);
        assert.equal(geometry.maxRightTomeWidth - geometry.maxLeftTomeWidth, navigationRailWidth);
      }
    }
  });

  it('does not reserve the maximum chat width or toggle clearance in pane limits', () => {
    const options = { layoutMode: 'expanded-dual', viewportWidth: 1920, leftWidth: 700, rightWidth: 750 };
    const narrow = computeAdaptiveTomeGeometry({ ...options, chatColumnMaxWidth: 620 });
    const wide = computeAdaptiveTomeGeometry({ ...options, chatColumnMaxWidth: 1280 });
    assert.deepEqual(narrow, wide);
    assert.equal(wide.effectiveLeftWidth, 682);
    assert.equal(wide.effectiveRightWidth, 746);
  });

  it('resizes overlay drawers independently of chat size and keeps rail plus drawer within the window', () => {
    for (const viewportWidth of [768, 1024, 1366, 1679]) {
      const options = { layoutMode: 'medium', viewportWidth, leftWidth: 2400, rightWidth: 2400 };
      const geometry = computeAdaptiveTomeGeometry(options);
      assert.equal(geometry.allowResize, true);
      assert.equal(geometry.isOverlayDrawer, true);
      assert.equal(geometry.leftTomeInset, 0);
      assert.equal(geometry.rightTomeInset, 0);
      assert.ok(geometry.effectiveLeftWidth + WORKSPACE_NAV_RAIL_WIDTH + WORKSPACE_PANEL_GAP * 2 <= viewportWidth * 0.86);
      assert.ok(geometry.effectiveRightWidth + WORKSPACE_PANEL_GAP * 2 <= viewportWidth * 0.86);
      assert.deepEqual(geometry, computeAdaptiveTomeGeometry({ ...options, chatColumnMaxWidth: 1280 }));
      assert.ok(computeAdaptiveTomeGeometry({ ...options, leftWidth: 380 }).effectiveLeftWidth < geometry.effectiveLeftWidth);
    }
  });

  it('uses total left-panel width for drag readout, pixel entry and reset without changing stored content widths', () => {
    const layout = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.css', import.meta.url), 'utf8');
    assert.match(layout, /width=\{leftWidth \+ leftWidthOffset\}/);
    assert.match(layout, /minWidth=\{resizeLinked \? linkedBounds.minWidth : minTomeWidth \+ leftWidthOffset\}/);
    assert.match(layout, /maxWidth=\{resizeLinked \? linkedBounds.maxWidth : maxLeftTomeWidth \+ leftWidthOffset\}/);
    assert.match(layout, /defaultWidth=\{defaultTomeWidth \+ leftWidthOffset\}/);
    assert.match(layout, /onChangeLeftWidth\(width - leftWidthOffset\)/);
    assert.match(layout, /const showResizeCurtain = Boolean\(allowResize && !isCompact\)/);
    assert.doesNotMatch(css, /width: min\(460px, 86vw\) !important/);
  });
});