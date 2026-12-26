import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeSplitLayout, clampPinnedDrag, normalizeSplitRatio, SPLIT_DEFAULTS } from '../src/features/characters/splitGeometry.js';
import { clampResizeSize, resolveResizeSize } from '../src/ui/molecules/TomeResizeCurtain/resizeCurtainMath.js';

const source = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

describe('character split windows', () => {
  it('reserves the shared 8px gutter and one usable row per window', () => {
    assert.equal(SPLIT_DEFAULTS.splitterH, 8);
    assert.match(source('styles/tokens.css'), /--bb-workspace-panel-gap:\s*8px/);
    for (const ratio of [0, 0.2, 0.36, 0.8, 1]) {
      const layout = computeSplitLayout({ totalH: 700, pinnedHeaderH: 40, allChromeH: 50, extraPinnedH: 20, oneRowH: 120, ratio });
      assert.equal(layout.availableH, 692);
      assert.ok(layout.pinnedH >= 180);
      assert.ok(layout.availableH - layout.pinnedH >= 170);
      const stored = normalizeSplitRatio(JSON.parse(JSON.stringify(layout.pinnedH / layout.availableH)));
      assert.equal(computeSplitLayout({ totalH: 700, pinnedHeaderH: 40, allChromeH: 50, extraPinnedH: 20, oneRowH: 120, ratio: stored }).pinnedH, layout.pinnedH);
    }
  });

  it('uses the same resize math for horizontal and vertical curtains with bounds', () => {
    const base = { startSize: 200, startX: 100, startY: 100, minSize: 80, maxSize: 300 };
    assert.equal(resolveResizeSize({ ...base, clientX: 170, clientY: 500 }), 270);
    assert.equal(resolveResizeSize({ ...base, clientX: 170, clientY: 500, side: 'right' }), 130);
    assert.equal(resolveResizeSize({ ...base, clientX: 500, clientY: 170, orientation: 'horizontal' }), 270);
    assert.equal(resolveResizeSize({ ...base, clientX: 500, clientY: -200, orientation: 'horizontal' }), 80);
    assert.equal(resolveResizeSize({ ...base, clientX: 500, clientY: 500, orientation: 'horizontal' }), 300);
    assert.equal(clampResizeSize(999, 80, 300), 300);
    assert.equal(clampResizeSize(200.4, 80, 300), 200);
    assert.equal(clampResizeSize(20, 80, 30), 80);
  });

  it('converts pixel input into the persisted split ratio without losing bounds', () => {
    const layout = computeSplitLayout({ totalH: 700 });
    const next = clampPinnedDrag({ startPinnedH: layout.pinnedH, dy: 400 - layout.pinnedH, ...layout });
    assert.equal(next.pinnedH, 400);
    assert.equal(next.ratio, 400 / 692);
    assert.equal(computeSplitLayout({ totalH: 700, ratio: next.ratio }).pinnedH, 400);
  });

  it('retains split section primitives and frameless spacing', () => {
    const character = source('features/characters/CharacterTome.jsx');
    const shell = source('app/AppShell/AppShell.jsx');
    const css = source('features/characters/CharacterTome.css');
    assert.match(shell, /leftPanelFrameless=\{leftTab === 'characters' && Boolean\(characterWs.gallery\?\.splitView\) && layoutMode !== 'compact'\}/);
    assert.match(character, /<WorkspacePanel\s+className="bb-char-tome__pinned"/);
    assert.match(character, /<WorkspacePanel\s+rounded=\{isSplitMode\}\s+className="bb-char-tome__all-wrap"/);
    assert.match(character, /<TomeResizeCurtain\s+orientation="horizontal"/);
    assert.doesNotMatch(character, /bb-char-splitter|handleSplitterPointerDown/);
    assert.match(css, /--bb-workspace-panel-bg:\s*var\(--bb-tome-surface-bg/);
    assert.match(css, /border-radius:\s*var\(--bb-workspace-panel-radius\)/);
    assert.match(source('ui/layouts/WorkspaceLayout/WorkspaceLayout.css'), /\.bb-tome\.bb-tome--frameless[^}]*background:\s*transparent/);
  });

  it('joins search, pinned and all sections with M3 dividers in non-compact layouts', () => {
    const css = source('features/characters/CharacterTome.css');
    assert.match(css, /\.bb-app-shell:not\(\.bb-app-shell--compact\) \.bb-char-tome--split-windows\s*\{\s*gap:\s*0;\s*padding-top:\s*0;/);
    assert.match(css, /\.bb-app-shell:not\(\.bb-app-shell--compact\) \.bb-char-tome--split-windows \.bb-char-tome__top-chrome,[\s\S]*?\.bb-char-tome__pinned,[\s\S]*?\.bb-char-tome__all-wrap\s*\{\s*background-color:\s*transparent;\s*border-radius:\s*0;/);
    assert.match(source('features/characters/CharacterTome.jsx'), /<LibraryViewToolbar[\s\S]*?onSplitViewChange=\{gallery.setSplitView\}/);
    assert.match(source('features/characters/CharacterTome.jsx'), /<Divider fullBleed \/>\s*<\/div>\s*<div className=\{isSplitMode/);
    assert.match(css, /--bb-divider-inset: 12px;/);
    assert.match(css, /\.bb-app-shell:not\(\.bb-app-shell--compact\) \.bb-char-tome--split-windows \.bb-tome-curtain--horizontal::after\s*\{[^}]*height:\s*1px;[^}]*background-color:\s*var\(--md-sys-color-outline-variant\);[^}]*pointer-events:\s*none;/);
    const curtainCss = source('ui/molecules/TomeResizeCurtain/TomeResizeCurtain.css');
    assert.match(curtainCss, /\.bb-tome-curtain\.bb-tome-curtain--horizontal\s*\{[^}]*flex:\s*0 0 var\(--bb-workspace-panel-gap\);/);
  });

  it('retains pixel editor, drag feedback, keyboard reset and cleanup in the shared UI-kit curtain', () => {
    const curtain = source('ui/molecules/TomeResizeCurtain/TomeResizeCurtain.jsx');
    assert.match(curtain, /aria-orientation=\{orientation\}/);
    assert.match(curtain, /tabIndex=\{0\}/);
    assert.match(curtain, /horizontal \? 'ArrowUp' : 'ArrowLeft'/);
    assert.match(curtain, /e.key === 'Home'/);
    assert.match(curtain, /draftValue: String\(currentW\)/);
    assert.match(curtain, /Math.round\(tooltip.widthPx\)/);
    assert.match(source('ui/molecules/TomeResizeCurtain/TomeResizeCurtain.css'), /\.bb-tome-curtain--horizontal\.bb-tome-curtain--gutter\.bb-tome-curtain--right,[\s\S]*?\{\s*inset: auto;/);
    assert.match(curtain, /useEffect\(\(\) => \(\) => dragCleanupRef.current\?\.\(\), \[\]\)/);
    assert.match(source('features/characters/usePinnedSplit.js'), /if \(!isDraggingRef.current\) \{\s*persistSplitRatio/);
  });
});