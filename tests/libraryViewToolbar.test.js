import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('library density controls preserve list mode and reuse the UI kit', () => {
  const toolbar = read('ui/molecules/LibraryViewToolbar/LibraryViewToolbar.jsx');
  assert.match(toolbar, /onChange=\{onCardSizeChange\}/);
  assert.doesNotMatch(toolbar, /setLayoutMode|onLayoutChange/);
  for (const label of ['S', 'M', 'L']) assert.ok(toolbar.includes(`label: '${label}'`));
  assert.match(toolbar, /canSplitView &&/);
  assert.match(toolbar, /icon: 'splitRows'/);
  assert.doesNotMatch(toolbar, /cardPortrait|<Icon /);
  assert.match(toolbar, /value: 'unified', icon: 'aspectPortrait'/);
  assert.ok(toolbar.indexOf('title="Starred section layout"') < toolbar.indexOf('title="Card size"'));
  assert.ok(toolbar.indexOf('<PrivacyModeButton') < toolbar.indexOf('icon="selectAll"'));
  assert.match(toolbar, /onToggle=\{onMultiSelectChange\}/);
  assert.doesNotMatch(read('features/characters/CharacterGallery.jsx'), /icon="selectAll"/);
  assert.doesNotMatch(read('features/characters/CharacterGallery.jsx'), /setLayoutMode\?\.\('grid'\)/);
  assert.match(read('features/characters/CharacterTome.jsx'), /<Divider fullBleed \/>\s*<LibraryViewToolbar[\s\S]*?\/>\s*<Divider fullBleed \/>/);
  assert.match(read('ui/tokens/AtomsMoleculesShowcase.jsx'), /<LibraryViewToolbar/);
  assert.match(read('ui/index.js'), /export \{ LibraryViewToolbar \}/);
});