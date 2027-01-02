import assert from 'node:assert/strict';
import test from 'node:test';
import { WI_POSITION } from '../src/core/worlds/worldInfoModel.js';
import {
  compareWorldEntriesByOrder,
  compareWorldEntriesByPromptPriority,
  sortWorldEntries,
} from '../src/core/worlds/worldEntrySort.js';
import { runWorldInfoEngine } from '../src/core/worlds/worldInfoEngine.js';

test('compareWorldEntriesByOrder breaks ties by constant -> insertion placement -> uid', () => {
  const entries = [
    { uid: 9, order: 100, constant: false, position: WI_POSITION.BEFORE_CHAR },
    { uid: 2, order: 100, constant: false, position: WI_POSITION.BEFORE_CHAR },
    { uid: 5, order: 100, constant: true, position: WI_POSITION.AFTER_CHAR },
    { uid: 7, order: 100, constant: true, position: WI_POSITION.BEFORE_CHAR },
    { uid: 4, order: 100, constant: false, position: WI_POSITION.AT_DEPTH, depth: 2, role: 0 },
    { uid: 3, order: 100, constant: false, position: WI_POSITION.AT_DEPTH, depth: 4, role: 0 },
    { uid: 1, order: 50, constant: false, position: WI_POSITION.AFTER_CHAR },
    { uid: 8, order: 200, constant: true, position: WI_POSITION.BEFORE_CHAR },
  ];

  const sorted = [...entries].sort(compareWorldEntriesByOrder);
  assert.deepEqual(
    sorted.map((e) => e.uid),
    [
      1, // order 50 always precedes order 100
      7, // order 100, constant, BEFORE_CHAR
      5, // order 100, constant, AFTER_CHAR
      2, // order 100, non-constant, BEFORE_CHAR, uid 2
      9, // order 100, non-constant, BEFORE_CHAR, uid 9
      3, // order 100, non-constant, AT_DEPTH depth 4 (earlier in chat)
      4, // order 100, non-constant, AT_DEPTH depth 2 (closer to generation)
      8, // order 200 always follows order 100 even when constant
    ],
  );
});

test('runWorldInfoEngine applies deterministic constant -> placement -> uid tie-breaking on equal order', () => {
  const books = [
    {
      name: 'Alpha',
      entries: [
        { uid: 10, key: ['magic'], content: 'Keyword late UID', order: 100, constant: false, position: WI_POSITION.BEFORE_CHAR },
        { uid: 3, key: ['magic'], content: 'Keyword early UID', order: 100, constant: false, position: WI_POSITION.BEFORE_CHAR },
        { uid: 20, key: [], content: 'Constant after char', order: 100, constant: true, position: WI_POSITION.AFTER_CHAR },
        { uid: 15, key: [], content: 'Constant before char', order: 100, constant: true, position: WI_POSITION.BEFORE_CHAR },
      ],
    },
  ];

  const result = runWorldInfoEngine({
    books,
    scanSettings: { recursive: false },
    messages: ['magic'],
  });

  assert.deepEqual(
    result.activated.map((item) => item.entry.uid),
    [15, 20, 3, 10],
  );
  assert.deepEqual(
    result.positions.beforeChar.map((item) => item.entry.uid),
    [15, 3, 10],
  );
});

test('sortWorldEntries sorts visually without mutating entries or their order', () => {
  const entries = [
    { uid: 5, comment: 'Zebra', content: 'Short', order: 200, probability: 50, useProbability: true, position: WI_POSITION.AFTER_CHAR },
    { uid: 1, comment: 'Alpha', content: 'A very long lore description '.repeat(20), order: 100, probability: 100, useProbability: true, position: WI_POSITION.BEFORE_CHAR },
    { uid: 3, comment: 'Mid', content: 'Medium lore text here', order: 100, constant: true, probability: 25, useProbability: false, position: WI_POSITION.AT_DEPTH, depth: 3 },
  ];
  const snapshot = JSON.stringify(entries);

  assert.deepEqual(sortWorldEntries(entries, 'manual', 'asc').map((e) => e.uid), [5, 1, 3]);
  assert.deepEqual(sortWorldEntries(entries, 'order', 'asc').map((e) => e.uid), [3, 1, 5]);
  assert.deepEqual(sortWorldEntries(entries, 'order', 'desc').map((e) => e.uid), [5, 1, 3]);
  assert.deepEqual(sortWorldEntries(entries, 'priority', 'asc').map((e) => e.uid), [1, 5, 3]);
  assert.deepEqual(sortWorldEntries(entries, 'title', 'asc').map((e) => e.uid), [1, 3, 5]);
  assert.deepEqual(sortWorldEntries(entries, 'tokens', 'desc').map((e) => e.uid), [1, 3, 5]);
  assert.deepEqual(sortWorldEntries(entries, 'uid', 'asc').map((e) => e.uid), [1, 3, 5]);
  // Entry #3 has useProbability: false -> effective probability 100% (tied with #1, constant wins)
  assert.deepEqual(sortWorldEntries(entries, 'probability', 'desc').map((e) => e.uid), [3, 1, 5]);

  assert.equal(JSON.stringify(entries), snapshot);
  assert.equal(compareWorldEntriesByPromptPriority(entries[1], entries[0]) < 0, true);
});
