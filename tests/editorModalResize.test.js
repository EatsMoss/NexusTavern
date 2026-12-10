import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveResizeSize } from '../src/ui/molecules/TomeResizeCurtain/resizeCurtainMath.js';
import { loadEditorModalWidth, saveEditorModalWidth } from '../src/ui/organisms/EditorModal/editorModalWidthStorage.js';

const resize = (side, clientX, symmetric = true) => resolveResizeSize({
  startSize: 1000, startX: 100, clientX, side, symmetric, minSize: 600, maxSize: 1400,
});

test('editor widths persist independently, reset individually and tolerate invalid or blocked storage', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  saveEditorModalWidth('prompts', 1400, storage);
  saveEditorModalWidth('create-character', 950.4, storage);
  saveEditorModalWidth('definitions', 1100, storage);
  assert.equal(loadEditorModalWidth('prompts', storage), 1400);
  assert.equal(loadEditorModalWidth('create-character', storage), 950);
  assert.equal(loadEditorModalWidth('definitions', storage), 1100);
  saveEditorModalWidth('prompts', null, storage);
  assert.equal(loadEditorModalWidth('prompts', storage), null);
  assert.equal(loadEditorModalWidth('create-character', storage), 950);
  assert.equal(loadEditorModalWidth('missing', storage), null);
  for (const value of ['broken', '-10', '599', 'Infinity']) {
    assert.equal(loadEditorModalWidth('prompts', { getItem: () => value }), null);
  }
  const blocked = {
    getItem() { throw new Error('Blocked'); },
    setItem() { throw new Error('Blocked'); },
    removeItem() { throw new Error('Blocked'); },
  };
  assert.equal(loadEditorModalWidth('prompts', blocked), null);
  assert.doesNotThrow(() => saveEditorModalWidth('prompts', 1000, blocked));
  assert.doesNotThrow(() => saveEditorModalWidth('prompts', null, blocked));
});

test('symmetric resizing moves both dialog edges equally and respects bounds', () => {
  assert.equal(resize('left', 150), 1100);
  assert.equal(resize('right', 50), 1100);
  assert.equal(resize('left', 50), 900);
  assert.equal(resize('right', 150), 900);
  assert.equal(resize('left', 1000), 1400);
  assert.equal(resize('right', 1000), 600);
  assert.equal(resize('left', 150, false), 1050);
});

test('editor dialogs reuse both UI-kit curtains without enabling resize on ordinary or mobile modals', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const editor = read('src/ui/organisms/EditorModal/EditorModal.jsx');
  assert.match(editor, /!isMobile && open/);
  assert.match(editor, /\['right', 'left'\]\.map/);
  assert.match(editor, /<TomeResizeCurtain/);
  assert.match(editor, /symmetric/);
  assert.match(editor, /width \+ size.options/);
  assert.match(editor, /observer.disconnect\(\)/);
  assert.match(editor, /frameActions=\{curtains\}/);
  assert.match(read('src/ui/organisms/Modal/Modal.jsx'), /frameActions = null/);
});