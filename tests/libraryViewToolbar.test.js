import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('library view options reuse the adaptive sheet and retain quick privacy and selection actions', () => {
  const toolbar = read('ui/molecules/LibraryViewToolbar/LibraryViewToolbar.jsx');
  assert.match(toolbar, /onChange=\{onCardSizeChange\}/);
  assert.doesNotMatch(toolbar, /setLayoutMode|localStorage/);
  assert.match(toolbar, /onChange=\{onLayoutChange\}/);
  for (const label of ['Small', 'Medium', 'Large']) assert.ok(toolbar.includes(`label: '${label}'`));
  assert.match(toolbar, /<PopoverSheet[\s\S]*?ghostTrigger[\s\S]*?appearance="picker"/);
  assert.doesNotMatch(toolbar, /label="View"/);
  assert.match(toolbar, /canSplitView &&/);
  assert.match(toolbar, /title="Separate Starred section"[\s\S]*?checked=\{splitView\}\s+onToggle=\{onSplitViewChange\}/);
  assert.doesNotMatch(toolbar, /cardPortrait|<Icon /);
  assert.ok(toolbar.indexOf('icon="selectAll"') < toolbar.indexOf('<PopoverSheet'));
  assert.ok(toolbar.indexOf('<PrivacyModeButton') < toolbar.indexOf('icon="selectAll"'));
  assert.match(toolbar, /onToggle=\{onMultiSelectChange\}/);
  assert.doesNotMatch(read('features/characters/CharacterGallery.jsx'), /icon="selectAll"/);
  assert.doesNotMatch(read('features/characters/CharacterGallery.jsx'), /setLayoutMode\?\.\('grid'\)/);
  const tome = read('features/characters/CharacterTome.jsx');
  assert.match(tome, /<LibraryViewToolbar\s+navigation=\{\s*<BookmarkRibbons/);
  assert.doesNotMatch(tome, /bb-char-tome__search-actions/);
  assert.match(tome, /onLayoutChange=\{gallery.setLayoutMode\}/);
  assert.match(tome, /characterSortOptions\(gallery.sortMode, gallery.setSortMode\)/);
  assert.doesNotMatch(tome, /<Divider fullBleed \/>\s*<LibraryViewToolbar/);
  const gallery = read('features/characters/CharacterGallery.jsx');
  assert.doesNotMatch(gallery, /SortDisplayToolbar|resolveSortSubtitleLabel/);
  assert.match(gallery, /\(isSplitMode \|\| isFilteredSubset\) &&/);
  assert.match(gallery, /Showing \{totalShown\} of \{baseCount\}/);
  assert.match(tome, /anchorHeaderRef=\{isSplitMode \? allChromeRef : topChromeRef\}/);
  assert.match(read('ui/tokens/AtomsMoleculesShowcase.jsx'), /<LibraryViewToolbar/);
  assert.match(read('ui/index.js'), /export \{ LibraryViewToolbar \}/);
});