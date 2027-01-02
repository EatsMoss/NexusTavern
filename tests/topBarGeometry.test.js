import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shouldInlineRightToggle } from '../src/ui/organisms/TopBar/topBarGeometry.js';

describe('top bar right toggle placement', () => {
  it('joins actions before the workspace edge button overlaps the reading track', () => {
    const options = { trackRight: 1335, toggleWidth: 36, gap: 8 };
    assert.equal(shouldInlineRightToggle({ ...options, edgeRight: 1400 }), false);
    assert.equal(shouldInlineRightToggle({ ...options, edgeRight: 1379 }), false);
    assert.equal(shouldInlineRightToggle({ ...options, edgeRight: 1378 }), true);
    assert.equal(shouldInlineRightToggle({ ...options, edgeRight: 1345 }), true);
  });

  it('uses actual coordinates instead of a fixed viewport or chat-width breakpoint', () => {
    for (const trackRight of [400, 800, 1500, 2400]) {
      assert.equal(shouldInlineRightToggle({ trackRight, edgeRight: trackRight + 18, toggleWidth: 36, gap: 8 }), true);
      assert.equal(shouldInlineRightToggle({ trackRight, edgeRight: trackRight + 100, toggleWidth: 36, gap: 8 }), false);
    }
    assert.equal(shouldInlineRightToggle({}), true);
  });

  it('renders exactly one toggle inline or at the workspace edge, including demo cards', () => {
    const jsx = readFileSync(new URL('../src/ui/organisms/TopBar/TopBar.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/organisms/TopBar/TopBar.css', import.meta.url), 'utf8');
    assert.match(jsx, /\{inlineRightToggle && rightToggle\}/);
    assert.match(jsx, /!inlineRightToggle && headerActionsTarget && createPortal/);
    assert.match(jsx, /<PluginButtons location="chat.header"/);
    assert.match(css, /\.bb-topbar__chat-actions \.bb-topbar__drawer-slot\s*\{\s*position: static;\s*transform: none;/);
    assert.doesNotMatch(css, /calc\(52px - var\(--bb-center-inset\)/);
  });

  it('preserves original topbar vertical spacing and the workspace-edge toggle inset', () => {
    const css = readFileSync(new URL('../src/ui/organisms/TopBar/TopBar.css', import.meta.url), 'utf8');
    const layout = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.css', import.meta.url), 'utf8');
    assert.match(css, /\.bb-topbar\s*\{[^}]*margin: 10px 0 0;[^}]*min-height: 46px;[^}]*padding: 4px 0;/);
    assert.match(css, /\.bb-topbar__center\s*\{[^}]*min-height: calc\(var\(--bb-control-height-sm, 32px\) \+ 8px\);[^}]*padding: 4px 0;/);
    assert.match(layout, /\.bb-workspace-header-actions\s*\{[^}]*top: calc\(var\(--bb-workspace-panel-gap\) \+ 15px\);/);
  });

  it('removes duplicate top padding only for the desktop right-tome group switcher', () => {
    const css = readFileSync(new URL('../src/features/groups/GroupMemberSwitcherBar.css', import.meta.url), 'utf8');
    assert.match(css, /\.bb-app-shell:not\(\.bb-app-shell--compact\) \.bb-tome--right \.bb-tome__body:has\(\.bb-group-switcher\)\s*\{\s*padding-top: 0;/);
    assert.doesNotMatch(css, /margin-top:\s*-|translateY/);
  });
});