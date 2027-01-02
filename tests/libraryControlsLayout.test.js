import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { transformWithEsbuild } from 'vite';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const tabsSource = read('ui/molecules/BookmarkRibbons/BookmarkRibbons.jsx');
const { code } = await transformWithEsbuild(tabsSource.slice(tabsSource.indexOf('export function BookmarkRibbons(')), 'library-tabs.jsx', {
  loader: 'jsx', format: 'cjs', jsx: 'transform',
});
const badgeSource = read('ui/atoms/Badge/Badge.jsx');
const { code: badgeCode } = await transformWithEsbuild(badgeSource.slice(badgeSource.indexOf('export function Badge(')), 'library-badge.jsx', {
  loader: 'jsx', format: 'cjs', jsx: 'transform',
});
const Tooltip = ({ children }) => children;
const Icon = ({ name }) => React.createElement('span', { 'data-icon': name });
const badgeModule = { exports: {} };
vm.runInNewContext(badgeCode, { module: badgeModule, exports: badgeModule.exports, React, Tooltip, Icon });
const { Badge } = badgeModule.exports;

function renderTabs(props, labelsHidden = false, countHidden = false) {
  const module = { exports: {} };
  const ChipScrollStrip = ({ children, role, ariaLabel, trackClassName }) => React.createElement('nav', {
    role, 'aria-label': ariaLabel, className: trackClassName,
  }, children);
  vm.runInNewContext(code, {
    module, exports: module.exports, React, ChipScrollStrip, Tooltip, Icon, Badge,
    useCompactTabLabels: (enabled) => ({ containerRef: { current: null }, labelsHidden: enabled && labelsHidden }),
    useTabCountVisibility: (enabled) => ({ tabRef: { current: null }, countRef: { current: null }, countHidden: enabled && countHidden }),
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
    assert.equal(child.props.compact, true);
    assert.equal(child.props.hideOverflowCounts, false, 'content-sized counters must not be hidden by overflow measurements');
  }
});

test('compact library tabs render counters, including zero, even when labels collapse', () => {
  const tabs = [
    { id: 'characters', label: 'All', icon: 'gridView', count: 1200 },
    { id: 'pinned', label: 'Starred', icon: 'star', count: 0 },
    { id: 'groups', label: 'Groups', icon: 'users', count: 12 },
    { id: 'tags', label: 'Tags', icon: 'tags', count: 345 },
  ];
  for (const labelsHidden of [false, true]) {
    const { tree } = renderTabs({ tabs, variant: 'secondary', compact: true, scrollable: true, hideOverflowCounts: true }, labelsHidden, true);
    const markup = renderToStaticMarkup(tree);
    assert.equal((markup.match(/bb-m3-badge--counter/g) || []).length, tabs.length);
    assert.doesNotMatch(markup, /bb-m3-tab__count--hidden|aria-hidden="true"/);
    for (const tab of tabs) {
      assert.ok(markup.includes(`<span class="bb-m3-badge__label">${tab.count}</span>`));
      if (labelsHidden) assert.ok(markup.includes(`aria-label="${tab.label}"`));
    }
  }
});

test('counter restoration preserves plain tabs, opt-in overflow handling and invalid-count rejection', () => {
  for (const props of [{}, { variant: 'secondary' }, { compact: true }]) {
    const { tree } = renderTabs({ tabs: [{ id: 'empty', label: 'Empty', count: 0 }], ...props });
    assert.doesNotMatch(renderToStaticMarkup(tree), /bb-m3-badge--counter/);
  }
  const { tree } = renderTabs({
    tabs: [{ id: 'counted', label: 'Counted', count: 3 }], variant: 'secondary', hideOverflowCounts: true,
  }, false, true);
  assert.match(renderToStaticMarkup(tree), /bb-m3-tab__count--hidden/);
  for (const count of [-1, NaN, Infinity, '12', undefined]) {
    const { tree: invalid } = renderTabs({ tabs: [{ id: 'invalid', label: 'Invalid', count }], variant: 'secondary', compact: true });
    assert.doesNotMatch(renderToStaticMarkup(invalid), /bb-m3-badge--counter/);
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
  assert.match(css, /\.bb-m3-tabs--secondary \.bb-m3-tab\s*\{[^}]*min-height: calc\(var\(--bb-search-height, 38px\) - 2px\);[^}]*padding: 4px 4px 5px;/, 'secondary tabs match search height');
});

test('compact library tabs use the same explicit gap between pills and within their content', () => {
  const css = read('ui/molecules/BookmarkRibbons/BookmarkRibbons.css');
  assert.match(css, /\.bb-m3-tabs\.bb-m3-tabs--compact\s*\{\s*gap: var\(--bb-space-1\);/);
  assert.match(css, /\.bb-m3-tabs--compact \.bb-m3-tab__content\s*\{\s*gap: var\(--bb-space-1\);/);
  const compact = css.slice(css.indexOf('/* Content-sized secondary navigation'));
  assert.doesNotMatch(compact, /justify-content: space-between|margin-inline|padding-inline-start|padding-inline-end/);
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
  assert.match(css, /\.bb-m3-tabs--compact\.bb-m3-tabs--icon-only \.bb-m3-tab--with-icon \.bb-m3-tab__title\s*\{\s*position: absolute;\s*visibility: hidden;/);
  assert.doesNotMatch(css, /bb-m3-tabs--icon-only[^}]*bb-m3-tab__count/);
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

test('character library supplies filtered counters on both desktop and mobile, retaining split and drop behavior', () => {
  const tome = read('features/characters/CharacterTome.jsx');
  const start = tome.indexOf('tabs={[', tome.indexOf('<LibraryViewToolbar')) + 'tabs={'.length;
  const end = tome.indexOf('.filter(Boolean)', start) + '.filter(Boolean)'.length;
  const expression = tome.slice(start, end);
  for (const isMobile of [false, true]) {
    const context = {
      isMobile, isSplitMode: false, visibleCards: [{}, {}], cards: [{}, {}, {}],
      visibleGroups: [{}], groups: [{}, {}], filteredPinnedEntries: [{}],
      pinnedDropHovered: true, matchingTagsCount: 0,
    };
    const tabs = vm.runInNewContext(expression, context);
    assert.deepEqual(Array.from(tabs, (tab) => [tab.id, tab.count]), [['characters', 2], ['pinned', 1], ['groups', 1], ['tags', 0]]);
    assert.equal(tabs[1].highlighted, true);
    assert.equal(tabs[1].dataAttrs['data-bb-pin-drop-tab'], 'true');
    const fallback = vm.runInNewContext(expression, { ...context, visibleCards: null, visibleGroups: null, isSplitMode: true });
    assert.deepEqual(Array.from(fallback, (tab) => [tab.id, tab.count]), [['characters', 3], ['groups', 2], ['tags', 0]]);
  }
});
