import assert from 'node:assert/strict';
import test from 'node:test';
import { reorderWorldEntries } from '../src/core/worlds/worldEntryOrder.js';

const entries = [0, 1, 2, 3].map((uid) => ({
  uid, order: (uid + 1) * 10, displayIndex: uid, content: `Entry ${uid}`,
}));

test('reorders once and preserves slot priorities and entry content', () => {
  const result = reorderWorldEntries(entries, 0, 2);
  assert.deepEqual(result.map((entry) => entry.uid), [1, 2, 0, 3]);
  assert.deepEqual(result.map((entry) => entry.order), [10, 20, 30, 40]);
  assert.equal(result[2].content, 'Entry 0');
  assert.deepEqual(entries.map((entry) => entry.uid), [0, 1, 2, 3]);
});

test('filtered reordering retains hidden entries unchanged', () => {
  const result = reorderWorldEntries(entries, 0, 1, [entries[0], entries[2]]);
  assert.deepEqual(result.map((entry) => entry.uid), [2, 1, 0, 3]);
  assert.equal(result[1], entries[1]);
  assert.equal(result[3], entries[3]);
});

test('invalid indices and unknown or duplicate entries leave the document unchanged', () => {
  assert.equal(reorderWorldEntries(entries, -1, 2), entries);
  assert.equal(reorderWorldEntries(entries, 0, 8), entries);
  assert.equal(reorderWorldEntries(entries, 0, 0), entries);
  assert.equal(reorderWorldEntries(entries, 0, 1, [entries[0], { uid: 9 }]), entries);
  assert.equal(reorderWorldEntries(entries, 0, 1, [entries[0], entries[0]]), entries);
});