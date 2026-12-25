import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { attachComposerTypeToFocus } from '../src/features/chat/composerTypeToFocus.js';

function setup({ text = '', selection, control = false } = {}) {
  let listener;
  let changes = 0;
  const doc = {
    activeElement: { closest: () => null },
    querySelectorAll: () => [],
    defaultView: {
      addEventListener: (type, callback) => { assert.equal(type, 'keydown'); listener = callback; },
      removeEventListener: (type, callback) => { assert.equal(type, 'keydown'); assert.equal(callback, listener); listener = null; },
    },
  };
  const textarea = {
    ownerDocument: doc, value: text, isConnected: true,
    closest: () => null, getClientRects: () => [{}],
    focus: (options) => { assert.equal(options.preventScroll, true); doc.activeElement = textarea; },
    setRangeText: (value, start, end, mode) => {
      assert.equal(mode, 'end');
      textarea.value = textarea.value.slice(0, start) + value + textarea.value.slice(end);
      textarea.selectionStart = textarea.selectionEnd = start + value.length;
    },
  };
  const cleanup = attachComposerTypeToFocus({
    textarea,
    getSelection: () => selection || { start: text.length, end: text.length },
    onChange: (element) => { assert.equal(element, textarea); changes += 1; },
  });
  const press = (overrides = {}) => {
    const event = {
      key: 'a', target: { closest: () => control ? {} : null },
      preventDefault() { this.defaultPrevented = true; },
      ...overrides,
    };
    listener(event);
    return event;
  };
  return { doc, textarea, press, cleanup, changes: () => changes, listening: () => Boolean(listener) };
}

test('first printable character focuses the composer and is inserted exactly once', () => {
  for (const key of ['a', 'Я', ' ', '!', '😀']) {
    const fixture = setup();
    assert.equal(fixture.press({ key }).defaultPrevented, true);
    assert.equal(fixture.doc.activeElement, fixture.textarea);
    assert.equal(fixture.textarea.value, key);
    assert.equal(fixture.changes(), 1);
    fixture.cleanup();
    assert.equal(fixture.listening(), false);
  }
});

test('typing resumes at the saved caret and replaces only the saved selection', () => {
  for (const [selection, expected] of [
    [{ start: 2, end: 2 }, 'heallo'],
    [{ start: 1, end: 4 }, 'hao'],
    [{ start: 99, end: 99 }, 'helloa'],
  ]) {
    const fixture = setup({ text: 'hello', selection });
    fixture.press();
    assert.equal(fixture.textarea.value, expected);
    assert.equal(fixture.textarea.selectionStart, Math.min(selection.start, 5) + 1);
  }
});

test('navigation, shortcuts, IME composition and already handled events are not intercepted', () => {
  for (const overrides of [
    { key: 'Enter' }, { key: 'Tab' }, { key: 'Escape' }, { key: 'Backspace' },
    { key: 'ArrowDown' }, { key: 'Dead' }, { key: 'Unidentified' }, { key: '' },
    { ctrlKey: true }, { altKey: true }, { metaKey: true },
    { isComposing: true }, { keyCode: 229 }, { defaultPrevented: true },
  ]) {
    const fixture = setup();
    fixture.press(overrides);
    assert.equal(fixture.textarea.value, '');
    assert.equal(fixture.changes(), 0);
  }
  const fixture = setup();
  fixture.press({ key: '@', ctrlKey: true, altKey: true, getModifierState: () => true });
  assert.equal(fixture.textarea.value, '@');
});

test('native controls, editable ancestors and shadow DOM controls retain keyboard ownership', () => {
  const fixtures = [setup({ control: true }), setup(), setup(), setup()];
  fixtures[1].doc.activeElement = { isContentEditable: true };
  fixtures[2].doc.activeElement = { closest: () => ({}) };
  fixtures.forEach((fixture, index) => {
    fixture.press(index === 3 ? { composedPath: () => [{ closest: () => ({}) }] } : {});
    assert.equal(fixture.changes(), 0);
  });
});

test('disabled, hidden, inert, disconnected composers and visible overlays suppress autofocus', () => {
  for (const property of ['disabled', 'readOnly']) {
    const fixture = setup();
    fixture.textarea[property] = true;
    fixture.press();
    assert.equal(fixture.changes(), 0);
  }
  for (const mutate of [
    (fixture) => { fixture.textarea.isConnected = false; },
    (fixture) => { fixture.textarea.closest = () => ({}); },
    (fixture) => { fixture.textarea.getClientRects = () => []; },
    (fixture) => { fixture.doc.querySelectorAll = () => [fixture.textarea]; },
    (fixture) => { fixture.textarea.focus = () => {}; },
  ]) {
    const fixture = setup();
    mutate(fixture);
    fixture.press();
    assert.equal(fixture.changes(), 0);
  }
});

test('hidden overlays do not block typing and subsequent native typing is not redirected', () => {
  const fixture = setup();
  fixture.doc.querySelectorAll = () => [{ isConnected: true, closest: () => ({}), getClientRects: () => [{}] }];
  fixture.press();
  fixture.press({ target: { closest: () => fixture.textarea } });
  assert.equal(fixture.textarea.value, 'a');
  assert.equal(fixture.changes(), 1);
});

test('composer shares React draft updates and macro undo history with type-to-focus', () => {
  const source = fs.readFileSync(new URL('../src/features/chat/ChatComposer.jsx', import.meta.url), 'utf8');
  assert.match(source, /recordTextareaChange\(\{ currentTarget: ta \}\)/);
  assert.match(source, /draftMsgRef\.current = val/);
  assert.match(source, /flushSync\(\(\) => commitTextareaChange\(element\)\)/);
  assert.match(source, /!hasActiveCharacter \|\| switchingCharacter \|\| loadingChat/);
  assert.match(source, /element\.setSelectionRange\(selectionStart, selectionEnd\)/);
});