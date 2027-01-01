import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import { transformWithEsbuild } from 'vite';
import { characterSortOptions } from '../src/features/characters/gallerySort.js';

const source = readFileSync(new URL('../src/ui/molecules/LibraryViewToolbar/LibraryViewToolbar.jsx', import.meta.url), 'utf8');
const { code } = await transformWithEsbuild(source.slice(source.indexOf('export function LibraryViewToolbar(')), 'library-view-options.jsx', {
  loader: 'jsx', format: 'cjs', jsx: 'transform',
});

function renderToolbar(props = {}, isMobile = false) {
  const components = {
    SettingsGroup: () => null,
    SettingsCard: () => null,
    ToggleGroup: () => null,
    PopoverSheet: () => null,
    PrivacyModeButton: () => null,
    IconToggleButton: () => null,
  };
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module, exports: module.exports, React, ...components,
    useViewport: () => ({ isMobile }),
  });
  return { tree: module.exports.LibraryViewToolbar(props), components };
}

function elements(node) {
  if (!React.isValidElement(node)) return [];
  return [node, ...React.Children.toArray(node.props.children).flatMap(elements)];
}

function ofType(node, type) {
  return elements(node).filter((element) => element.type === type);
}

test('the toolbar delegates view options to one adaptive sheet and keeps quick actions outside it', () => {
  for (const isMobile of [false, true]) {
    const onViewOpenChange = () => {};
    const { tree, components } = renderToolbar({ viewOpen: true, onViewOpenChange }, isMobile);
    const [sheet] = ofType(tree, components.PopoverSheet);
    assert.equal(ofType(tree, components.PopoverSheet).length, 1);
    assert.equal(sheet.props.label, undefined);
    assert.equal(sheet.props.ghostTrigger, true);
    assert.equal(sheet.props.title, 'Library view');
    assert.equal(sheet.props.appearance, 'picker');
    assert.equal(sheet.props.maxHeight, 'var(--bb-bottom-sheet-max-height)');
    assert.equal(sheet.props.size, isMobile ? 'md' : 'sm');
    assert.equal(sheet.props.open, true);
    assert.equal(sheet.props.onOpenChange, onViewOpenChange);
    assert.equal(sheet.props.mobileSheet, undefined, 'uses the adaptive sheet default');
    assert.equal(ofType(sheet, components.PrivacyModeButton).length, 0);
    assert.equal(ofType(tree, components.PrivacyModeButton).length, 1);
    assert.equal(ofType(tree, components.ToggleGroup).length, ofType(sheet, components.ToggleGroup).length);
    const children = React.Children.toArray(tree.props.children);
    assert.equal(children.at(-1).type, components.PopoverSheet, 'View is the rightmost control at every width');
  }
});

test('display, density and split controls forward the existing state without coupling changes', () => {
  const calls = [];
  const { tree, components } = renderToolbar({
    layoutMode: 'list', cardSizePreset: 'medium', splitView: true, canSplitView: true,
    onLayoutChange: (value) => calls.push(['layout', value]),
    onCardSizeChange: (value) => calls.push(['size', value]),
    onSplitViewChange: (value) => calls.push(['split', value]),
  });
  const toggles = ofType(tree, components.ToggleGroup);
  const display = toggles.find((element) => element.props.title === 'Display mode');
  const density = toggles.find((element) => element.props.title === 'Card size');
  const split = ofType(tree, components.SettingsCard).find((element) => element.props.title === 'Separate Starred section');
  assert.equal(display.props.value, 'list');
  assert.equal(density.props.value, 'medium');
  assert.equal(split.props.checked, true);
  assert.equal(display.props.options.map((option) => option.value).join(','), 'grid,list');
  density.props.onChange('small');
  assert.deepEqual(calls, [['size', 'small']]);
  display.props.onChange('grid');
  split.props.onToggle(false);
  split.props.onToggle(true);
  assert.deepEqual(calls, [['size', 'small'], ['layout', 'grid'], ['split', false], ['split', true]]);
});

test('all six character sort modes remain reachable through the sheet actions', () => {
  const cases = [
    ['messages', 'messages', 'messages-asc'], ['messages-asc', 'messages', 'messages'],
    ['added', 'added', 'added-asc'], ['added-asc', 'added', 'added'],
    ['az', 'alphabetical', 'za'], ['za', 'alphabetical', 'az'],
  ];
  for (const [mode, criterion, expected] of cases) {
    let next;
    const sortOptions = characterSortOptions(mode, (value) => { next = value; });
    const { tree, components } = renderToolbar({
      sortOptions,
    });
    const [sort] = ofType(tree, components.ToggleGroup).filter((element) => element.props.title === 'Sort order');
    assert.equal(sort.props.options.length, 3);
    assert.equal(sort.props.value, criterion);
    sort.props.onChange(criterion);
    assert.equal(next, expected);
    for (const option of sortOptions) {
      const item = sort.props.options.find((candidate) => candidate.value === option.id);
      assert.equal(item.label, option.label);
      assert.equal(item.icon, option.icon);
      assert.equal(item.title, option.title);
      sort.props.onChange(option.id);
      assert.equal(next, option.id === 'messages' ? (mode === 'messages' ? 'messages-asc' : 'messages')
        : option.id === 'added' ? (mode === 'added' ? 'added-asc' : 'added')
          : mode === 'az' ? 'za' : 'az');
    }
  }
});

test('Starred and Tags can omit unsupported controls without resetting the stored list mode', () => {
  const { tree, components } = renderToolbar({
    layoutMode: 'list', showDisplay: false, canSplitView: false,
    onLayoutChange: () => assert.fail('must not change layout while viewing Starred'),
    sortHint: 'Starred items use your custom order.',
  });
  assert.equal(ofType(tree, components.ToggleGroup).length, 1, 'only card size is shown');
  assert.ok(!ofType(tree, components.ToggleGroup).some((element) => element.props.title === 'Sort order'), 'custom order has no automatic sort actions');
  assert.ok(ofType(tree, components.SettingsCard).some((element) => element.props.description === 'Starred items use your custom order.'));
  assert.equal(ofType(tree, components.IconToggleButton).length, 0);
});

test('privacy and multi-selection keep their controlled values and callbacks', () => {
  const onPrivacyChange = () => {};
  let selection;
  const { tree, components } = renderToolbar({
    privacyMode: 'all', onPrivacyChange, multiSelectActive: true,
    onMultiSelectChange: (value) => { selection = value; },
  });
  const [privacy] = ofType(tree, components.PrivacyModeButton);
  assert.equal(privacy.props.value, 'all');
  assert.equal(privacy.props.onChange, onPrivacyChange);
  const [select] = ofType(tree, components.IconToggleButton);
  assert.equal(select.props.active, true);
  assert.equal(select.props.label, 'Exit multi-select');
  select.props.onToggle(false);
  assert.equal(selection, false);
});

test('optional library navigation shares one row without entering the view sheet', () => {
  const navigation = React.createElement('nav', { 'aria-label': 'Library view' });
  const { tree, components } = renderToolbar({ navigation, onMultiSelectChange: () => {} });
  assert.equal(tree.props.className, 'bb-library-view-toolbar bb-library-view-toolbar--with-navigation');
  assert.equal(elements(tree).filter((element) => element.type === 'nav' && element.props['aria-label'] === 'Library view').length, 1);
  const [navigationSlot] = elements(tree).filter((element) => element.props.className === 'bb-library-view-toolbar__navigation');
  assert.equal(navigationSlot.props.children, navigation);
  const [sheet] = ofType(tree, components.PopoverSheet);
  assert.equal(elements(sheet).some((element) => element.type === 'nav'), false);
  assert.equal(sheet.props.triggerClassName, 'bb-library-view-toolbar__view-trigger');
  assert.equal(renderToolbar().tree.props.className, 'bb-library-view-toolbar');
});

test('the view sheet uses flat canonical settings rows and compact controls without overriding their dimensions', () => {
  const { tree, components } = renderToolbar({ onLayoutChange: () => {}, canSplitView: true });
  assert.equal(ofType(tree, components.SettingsGroup).length, 1);
  assert.equal(ofType(tree, components.SettingsGroup)[0].props.surface, 'plain', 'the sheet is the only enclosing card surface');
  assert.equal(ofType(tree, components.SettingsCard).length, 3);
  assert.ok(ofType(tree, components.ToggleGroup).every((element) => element.props.size === 'sm'));
  const css = readFileSync(new URL('../src/ui/molecules/LibraryViewToolbar/LibraryViewToolbar.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css.slice(css.indexOf('.bb-library-view-options {')), /min-height:|font-size:|bb-library-view-options__sort-action|bb-library-view-options__label/);
});