import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('multi-select floating surfaces do not inherit translucent tome sheet backgrounds', () => {
  const css = read('ui/organisms/MultiSelectBar/MultiSelectBar.css');
  assert.match(css, /\.bb-m3-multiselect-bar__popover-wrap\s*\{[^}]*background: var\(--md-sys-color-surface-container-high\);/);
  assert.match(css, /\.bb-m3-multiselect-bar__surface\s*\{[^}]*background: color-mix\(in srgb, var\(--md-sys-color-surface-container-high\) 100%, var\(--md-sys-color-background\)\);/);
});

test('folder cards have no removal button while pointer drag extraction remains available', () => {
  const folder = read('features/characters/FolderPopover.jsx');
  assert.doesNotMatch(folder, /bb-folder-member-remove|onRemoveCardFromFolder/);
  assert.match(folder, /sourceOrigin: 'folder-popover'/);
  assert.match(read('features/characters/CharacterTome.jsx'), /ctrl.removeCardFromFolder\?\.\(meta.sourceFolderId, meta.card.id, false\)/);
  assert.doesNotMatch(read('features/characters/PinnedSection.css'), /bb-folder-member-remove/);
});

test('library view options use the canonical settings controls and retain mobile toolbar targets', () => {
  const toolbar = read('ui/molecules/LibraryViewToolbar/LibraryViewToolbar.jsx');
  assert.equal((toolbar.match(/<ToggleGroup\s+size="sm"/g) || []).length, 3);
  assert.match(toolbar, /<SettingsGroup surface="plain" spacing="compact">/);
  assert.match(toolbar, /checked=\{splitView\}\s+onToggle=\{onSplitViewChange\}/);
  const css = read('ui/molecules/LibraryViewToolbar/LibraryViewToolbar.css');
  assert.doesNotMatch(css.slice(css.indexOf('.bb-library-view-options {')), /min-height:|font-size:/);
  assert.match(css, /\.bb-library-view-toolbar__actions \.bb-icon-toggle-btn\s*\{[^}]*min-height: var\(--bb-touch-target-min\)/);
  assert.match(read('ui/molecules/SortDisplayToolbar/SortDisplayToolbar.jsx'), /size=\{isMobile \? 'sm' : 'xs'\}/);
});

test('sort buttons use compact desktop spacing and icons while keeping mobile dimensions', () => {
  const toolbar = read('ui/molecules/SortDisplayToolbar/SortDisplayToolbar.jsx');
  assert.match(toolbar, /isMobile \? '' : ' bb-sort-display-toolbar--compact'/);
  assert.match(toolbar, /iconSize=\{isMobile \? 15 : 12\}/);
  const css = read('ui/molecules/SortDisplayToolbar/SortDisplayToolbar.css');
  assert.match(css, /\.bb-sort-display-toolbar--compact[^}]*height: calc\(var\(--bb-control-height-sm\) - 4px\);[^}]*padding-inline: 4px;[^}]*font-size: calc\(11.5px/);
});