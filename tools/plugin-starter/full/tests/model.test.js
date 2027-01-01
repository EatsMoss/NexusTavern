import assert from 'node:assert/strict';
import test from 'node:test';
import { intercept, promptForNote, noteSchema } from '../src/model.js';
test('local command is cancelled without changing normal Send', () => {
  assert.deepEqual(intercept({ text: ' /note ' }), { cancel: true, clearComposer: true });
  assert.equal(intercept({ text: 'Hello' }), null);
});
test('note prompt and tool contract are bounded', () => {
  assert.equal(promptForNote('Harbour').content, 'Scene note: Harbour');
  assert.equal(promptForNote('Harbour').position, 'before-history');
  assert.equal(noteSchema.additionalProperties, false);
});