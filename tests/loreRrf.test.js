import assert from 'node:assert/strict';
import test from 'node:test';
import { fuseRankedLists } from '../src/core/lore/rrf.js';

test('RRF computes weighted reciprocal ranks rather than using input scores', () => {
  const result = fuseRankedLists([
    { weight: 2, items: [{ id: 'a', score: 100 }, { id: 'b', score: 1 }] },
    { weight: 1, items: [{ id: 'b', score: 999 }, { id: 'c', score: 4 }] },
  ]);
  assert.deepEqual(result.map((row) => row.id), ['b', 'a', 'c']);
  assert.equal(result[0].score, 2 / 62 + 1 / 61);
  assert.equal(result[1].score, 2 / 61);
  assert.equal(result[2].score, 1 / 62);
});

test('one active mechanism preserves exact order and leaves input immutable', () => {
  const lists = [{ weight: 1, items: [{ id: 'z', score: 1 }, { id: 'a', score: 100 }, { id: 0 }] },
    { weight: 0, items: [{ id: 'ignored' }] }];
  const before = JSON.stringify(lists);
  assert.deepEqual(fuseRankedLists(lists).map((row) => row.id), ['z', 'a', 0]);
  assert.equal(JSON.stringify(lists), before);
});

test('duplicate IDs contribute once per mechanism and ties use first appearance', () => {
  const result = fuseRankedLists([
    { weight: 1, items: [{ id: 'a' }, { id: 'a' }, { id: 'b' }] },
    { weight: 1, items: [{ id: 'b' }, { id: 'c' }, { id: 'a' }] },
  ]);
  assert.equal(result[0].id, 'a');
  assert.equal(result[0].score, 1 / 61 + 1 / 63);
  assert.equal(result[1].score, result[0].score);
});

test('invalid lists, weights and IDs are ignored; offset is configurable', () => {
  assert.deepEqual(fuseRankedLists(null), []);
  assert.deepEqual(fuseRankedLists([null, { weight: -1, items: [{ id: 1 }] },
    { weight: Infinity, items: [{ id: 1 }] }, { weight: 1, items: null }]), []);
  assert.deepEqual(fuseRankedLists([{ weight: 1, items: [null, { id: {} }, { id: NaN }, { id: 'x' }] }], { k: 0 }),
    [{ id: 'x', score: 1 / 4 }]);
  assert.deepEqual(fuseRankedLists([{ weight: 1, items: [{ id: 'x' }] }], { k: -1 }), [{ id: 'x', score: 1 / 61 }]);
});