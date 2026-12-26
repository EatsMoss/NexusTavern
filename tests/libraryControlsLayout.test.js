import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import { transformWithEsbuild } from 'vite';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const tabsSource = read('ui/molecules/BookmarkRibbons/BookmarkRibbons.jsx');
const { code } = await transformWithEsbuild(tabsSource.slice(tabsSource.indexOf('export function BookmarkRibbons(')), 'library-tabs.jsx', {
  loader: 'jsx', format: 'cjs', jsx: 'transform',
});

function renderTabs(props, labelsHidden = false) {
  const module = { exports: {} };
  const ChipScrollStrip = () => null;
  vm.runInNewContext(code, {
    module, exports: module.exports, React, ChipScrollStrip,
    useCompactTabLabels: (enabled) => ({ containerRef: { current: null }, labelsHidden: enabled && labelsHidden }),
  });
  return { tree: module.exports.BookmarkRibbons(props), ChipScrollStrip };
}

test('compact scrollable secondary tabs retain their callbacks, counts and drop targets', () => {
  const onChange = () => {};
  const tabs = [
    { id: 'characters', label: 'All' },
    { id: 'pinned', label: 'Starred', count: 1200, highlighted: true, dataAttrs: { 'data-bb-pin-drop-tab': 'true' } },
  ];
  const { tree, ChipScrollStrip } = renderTabs({
    tabs, activeId: 'characters', onChange, variant: 'secondary', compact: true,
    scrollable: true, hideOverflowCounts: true, ariaLabel: 'Library view', fadeBg: 'var(--bb-sheet-bg)',
  });
  assert.equal(tree.type, ChipScrollStrip);
  assert.match(tree.props.trackClassName, /bb-m3-tabs--secondary.*bb-m3-tabs--scrollable.*bb-m3-tabs--compact/);
  assert.equal(tree.props.role, 'tablist');
  assert.equal(tree.props.ariaLabel, 'Library view');
  assert.equal(tree.props.fadeBg, 'var(--bb-sheet-bg)');
  const children = React.Children.toArray(tree.props.children);
  assert.equal(children.length, tabs.length);
  for (const [index, child] of children.entries()) {
    assert.equal(child.props.tab, tabs[index]);
    assert.equal(child.props.activeId, 'characters');
    assert.equal(child.props.onChange, onChange);
    assert.equal(child.props.hideOverflowCounts, true);
  }
});

test('compact library styling is opt-in and does not alter primary or existing secondary tabs', () => {
  for (const props of [{}, { variant: 'secondary' }, { compact: true }]) {
    const { tree } = renderTabs(props);
    assert.equal(tree.type, 'nav');
    assert.doesNotMatch(tree.props.className, /bb-m3-tabs--compact/);
  }
  const css = read('ui/molecules/BookmarkRibbons/BookmarkRibbons.css');
  assert.match(css, /\.bb-m3-tabs--compact \.bb-m3-tab\s*\{[^}]*flex: 0 0 auto;[^}]*min-width: max-content;[^}]*min-height: var\(--bb-control-height-md\)/);
  assert.match(css, /\.bb-m3-tabs--compact \.bb-m3-tab__count\s*\{\s*position: static;\s*transform: none;/);
  assert.match(css, /@media \(max-width: 767px\)\s*\{\s*\.bb-m3-tabs\.bb-m3-tabs--compact \.bb-m3-tab\s*\{\s*min-height: var\(--bb-touch-target-min\)/);
});

test('compact library tabs use a selected capsule instead of an underline at every width', () => {
  const css = read('ui/molecules/BookmarkRibbons/BookmarkRibbons.css');
  assert.match(css, /\.bb-m3-tabs--compact \.bb-m3-tab--active\s*\{\s*background: var\(--md-sys-color-secondary-container\);\s*color: var\(--md-sys-color-on-secondary-container\);/);
  assert.match(css, /\.bb-m3-tabs--compact \.bb-m3-tab::after\s*\{\s*content: none;/);
  assert.match(css, /\.bb-m3-tabs--compact \.bb-m3-tab--active \.bb-m3-tab__icon,[^}]*\.bb-m3-tab__count\s*\{\s*color: inherit;/);
  assert.match(css, /\.bb-m3-tab--active::after\s*\{\s*transform: scaleX\(1\);/, 'default tabs retain their indicator');
});

test('compact library tabs add two horizontal pixels using spacing tokens without changing vertical padding', () => {
  const css = read('ui/molecules/BookmarkRibbons/BookmarkRibbons.css');
  const tokens = read('styles/tokens.css');
  const rule = css.match(/\.bb-m3-tabs\.bb-m3-tabs--compact \.bb-m3-tab\s*\{([^}]*)\}/)?.[1];
  assert.ok(rule, 'compact library tabs must define their own padding');
  assert.match(rule, /padding: var\(--bb-space-1\) calc\(var\(--bb-space-2\) \+ var\(--bb-space-1\) \/ 2\);/);
  const spacing = (name) => Number(tokens.match(new RegExp(`--${name}: (\\d+)px;`))?.[1]);
  assert.equal(spacing('bb-space-1'), 4, 'vertical padding remains four pixels');
  assert.equal(spacing('bb-space-2') + spacing('bb-space-1') / 2, 10, 'horizontal padding increases from eight to ten pixels');
  assert.match(css, /\.bb-m3-tabs--secondary \.bb-m3-tab\s*\{[^}]*padding: 7px 4px 9px;/, 'other secondary tabs retain their padding');
});

test('library navigation can shrink while quick actions and icon-only View stay fixed', () => {
  const css = read('ui/molecules/LibraryViewToolbar/LibraryViewToolbar.css');
  assert.match(css, /\.bb-library-view-toolbar--with-navigation\s*\{\s*width: 100%;/);
  assert.match(css, /\.bb-library-view-toolbar__navigation\s*\{[^}]*flex: 1 1 auto;[^}]*min-width: 0;/);
  assert.match(css, /\.bb-library-view-toolbar__actions\s*\{[^}]*flex-shrink: 0;/);
  assert.doesNotMatch(css, /bb-m3-btn__label|@container library-controls/);
  assert.match(css, /width: var\(--bb-touch-target-min\);/);
  assert.doesNotMatch(css, /flex-wrap: wrap/);
  assert.match(read('ui/molecules/PopoverSheet/PopoverSheet.jsx'), /title=\{title\}\s+aria-label=\{title\}/);
  assert.match(read('ui/molecules/PopoverSheet/PopoverSheet.css'), /\.bb-popover-sheet__trigger--ghost\.bb-m3-btn,[^}]*color: var\(--bb-ink-muted, var\(--md-sys-color-on-surface-muted\)\)/);
});

test('compact tabs collapse labels only when requested and preserve accessible tab names', () => {
  const tabs = [{ id: 'characters', label: 'All', icon: 'gridView' }, { id: 'pinned', label: 'Starred', icon: 'star' }];
  const { tree } = renderTabs({ tabs, variant: 'secondary', compact: true, scrollable: true }, true);
  assert.match(tree.props.trackClassName, /bb-m3-tabs--icon-only/);
  assert.ok(React.Children.toArray(tree.props.children).every((child) => child.props.labelsHidden));
  for (const props of [{ tabs }, { tabs, variant: 'secondary' }, { tabs, compact: true }]) {
    assert.doesNotMatch(renderTabs(props, true).tree.props.className, /bb-m3-tabs--icon-only/);
  }
  const css = read('ui/molecules/BookmarkRibbons/BookmarkRibbons.css');
  assert.match(css, /\.bb-m3-tabs--compact \.bb-m3-tab\s*\{[^}]*border-radius: var\(--md-sys-shape-corner-full\)/);
  assert.match(css, /bb-m3-tabs--icon-only[^}]*bb-m3-tab__title,[^}]*bb-m3-tab__count\s*\{\s*position: absolute;\s*visibility: hidden;/);
  assert.match(tabsSource, /aria-label=\{labelsHidden \? tab.label : undefined\}/);
  assert.match(tabsSource, /tab.title \|\| \(labelsHidden \? tab.label : undefined\)/);
});

test('character search remains independent of the controls and the Starred drop target is clipped to the tab strip', () => {
  const tome = read('features/characters/CharacterTome.jsx');
  const search = tome.slice(tome.indexOf('<div className="bb-char-tome__search-bar">'), tome.indexOf('<LibraryViewToolbar'));
  assert.match(search, /<SearchInput/);
  assert.match(search, /isMobile && <div className="bb-char-tome__create-actions">\{primaryActions\}/);
  assert.match(tome, /<LibraryViewToolbar\s+navigation=\{\s*<BookmarkRibbons[\s\S]*?compact\s+scrollable/);
  assert.match(tome, /pinTabEl\?\.closest\('\[role="tablist"\]'\)/);
  assert.match(tome, /ev.clientX >= pinTabViewportBox.left &&\s+ev.clientX <= pinTabViewportBox.right/);
  const css = read('features/characters/CharacterTome.css');
  assert.doesNotMatch(css, /bb-char-tome__search-actions/);
  assert.doesNotMatch(css, /\.bb-char-tome__search-bar\s*\{[^}]*flex-wrap: wrap/);
  assert.match(read('ui/tokens/AtomsMoleculesShowcase.jsx'), /<LibraryViewToolbar\s+navigation=\{\s*<BookmarkRibbons/);
});