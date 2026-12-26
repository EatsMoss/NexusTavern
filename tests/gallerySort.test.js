import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sortCards } from '../src/features/characters/tagFilters.js';
import { CHARACTER_SORT_MODES, characterSortOptions, nextCharacterSortMode } from '../src/features/characters/gallerySort.js';
import { visibleSortActionCount } from '../src/ui/molecules/SortDisplayToolbar/sortToolbarGeometry.js';

test('sort overflow reserves the display selector and keeps hidden actions reachable in the menu', () => {
  assert.equal(visibleSortActionCount(400, [80, 80, 50], 70), 3);
  assert.equal(visibleSortActionCount(240, [80, 80, 50], 70), 1);
  assert.equal(visibleSortActionCount(100, [80, 80, 50], 70), 0);
  assert.equal(visibleSortActionCount(216, [80, 80, 50]), 3);
  assert.equal(visibleSortActionCount(215, [80, 80, 50]), 2);
});

test('sort actions switch criterion and reverse on repeated activation', () => {
  assert.equal(nextCharacterSortMode('messages', 'messages'), 'messages-asc');
  assert.equal(nextCharacterSortMode('messages-asc', 'messages'), 'messages');
  assert.equal(nextCharacterSortMode('az', 'added'), 'added');
  assert.equal(nextCharacterSortMode('added', 'added'), 'added-asc');
  assert.equal(nextCharacterSortMode('added-asc', 'added'), 'added');
  assert.equal(nextCharacterSortMode('az', 'alphabetical'), 'za');
  assert.equal(nextCharacterSortMode('za', 'alphabetical'), 'az');
  assert.equal(characterSortOptions('messages-asc')[0].icon, 'arrowUp');
  assert.equal(characterSortOptions('added-asc')[1].icon, 'arrowUp');
  assert.equal(characterSortOptions('za')[2].label, 'Z–A');
  let selected;
  characterSortOptions('messages', (mode) => { selected = mode; })[0].onClick();
  assert.equal(selected, 'messages-asc');
  assert.ok(CHARACTER_SORT_MODES.includes(selected));
});

test('date sorting supports both directions without moving empty chats to the top or mutating data', () => {
  const cards = [
    { name: 'New', lastMessageTimestampMs: 20, addedTimestampMs: 200 },
    { name: 'Empty', lastMessageTimestampMs: 0, addedTimestampMs: 300 },
    { name: 'Old', lastMessageTimestampMs: 10, addedTimestampMs: 100 },
  ];
  const names = (mode) => sortCards(cards, mode).map((card) => card.name);
  assert.deepEqual(names('messages'), ['New', 'Old', 'Empty']);
  assert.deepEqual(names('messages-asc'), ['Old', 'New', 'Empty']);
  assert.deepEqual(names('added'), ['Empty', 'New', 'Old']);
  assert.deepEqual(names('added-asc'), ['Old', 'New', 'Empty']);
  assert.deepEqual(cards.map((card) => card.name), ['New', 'Empty', 'Old']);
});

test('sort/display toolbar uses measured overflow, kebab actions and icon-only display controls', () => {
  const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  const toolbar = read('ui/molecules/SortDisplayToolbar/SortDisplayToolbar.jsx');
  assert.match(toolbar, /new ResizeObserver\(measure\)/);
  assert.match(toolbar, /<KebabMenu title="More sort options" items=\{options.slice\(visibleCount\)\}/);
  assert.match(toolbar, /value: 'grid', icon: 'gridView', title: 'Cards grid'/);
  assert.doesNotMatch(toolbar, /label: 'Cards'|label: 'List'/);
  const gallery = read('features/characters/CharacterGallery.jsx');
  assert.doesNotMatch(gallery, /<SortDisplayToolbar/);
  assert.match(read('features/characters/CharacterTome.jsx'), /sortOptions=\{isPinnedMode \? \[\] : characterSortOptions\(gallery.sortMode, gallery.setSortMode\)\}/);
  assert.doesNotMatch(gallery, /PopoverSheet|View & Sort|CharacterGalleryHeaderActions/);
  assert.doesNotMatch(read('features/characters/CharacterTome.jsx'), /CharacterGalleryHeaderActions/);
  assert.match(read('ui/tokens/AtomsMoleculesShowcase.jsx'), /<SortDisplayToolbar/);
});