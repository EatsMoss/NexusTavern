import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyNotebook, readNotebook, sceneKey, saveScene, stopRequest } from '../src/model.js';

test('new notebook starts with explicit schema and setting', () => {
  assert.deepEqual(readNotebook(null), { schemaVersion: 1, compact: false, notes: {} });
});
test('corruption is not treated as empty notes', () => {
  for (const value of [{}, [], { ...emptyNotebook(), schemaVersion: 2 }, { ...emptyNotebook(), compact: 'yes' }]) {
    assert.throws(() => readNotebook(value), { code: 'SCENE_NOTES_INVALID' });
  }
});
test('scene identity includes card and file and rejects loading', () => {
  assert.equal(sceneKey({ chat: { cardId: 'A', chatFile: 'B', loading: false } }), '["A","B"]');
  assert.equal(sceneKey({ chat: { loading: true } }), null); assert.equal(sceneKey({ chat: null }), null);
});
test('saving preserves other scenes and does not mutate input', () => {
  const original = emptyNotebook(); const first = saveScene(original, 'one', 'Hello');
  assert.deepEqual(original.notes, {}); assert.deepEqual(saveScene(first, 'two', 'World').notes, { one: 'Hello', two: 'World' });
});
test('notes and entry count have bounded author limits', () => {
  assert.throws(() => saveScene(emptyNotebook(), 'one', 'x'.repeat(3001)));
  assert.throws(() => readNotebook({ ...emptyNotebook(), notes: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [i, ''])) }));
});
test('data returned to editor is detached', () => {
  const original = { ...emptyNotebook(), notes: { one: 'hello' } }; readNotebook(original).notes.one = 'changed';
  assert.equal(original.notes.one, 'hello');
});
test('Stop contains only current target and selection epoch', () => {
  const request = stopRequest({ selectionRevision: 7, chat: { cardId: 'A', chatFile: 'B', loading: false, secret: 'not forwarded' } });
  assert.deepEqual(request, { target: { cardId: 'A', chatFile: 'B' }, selectionRevision: 7 });
});
test('Stop rejects unavailable scene rather than guessing a target', () => assert.throws(() => stopRequest({ chat: null })));
