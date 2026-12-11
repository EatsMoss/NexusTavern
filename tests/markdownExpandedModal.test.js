import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import React from 'react';
import { transformWithEsbuild } from 'vite';

const source = await fs.readFile(new URL('../src/ui/organisms/MarkdownEditor/MarkdownEditor.jsx', import.meta.url), 'utf8');
const wrapper = source.slice(source.indexOf('export function MarkdownEditor('), source.indexOf('function MarkdownEditorField('));
const { code } = await transformWithEsbuild(wrapper, 'markdown-expanded.jsx', { loader: 'jsx', format: 'cjs', jsx: 'transform' });

function renderWrapper(props) {
  const state = [false, props.defaultLiveMd ?? true];
  const Field = () => null;
  const Dialog = () => null;
  let index = 0;
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module, exports: module.exports, React,
    useState: () => { const slot = index++; return [state[slot], (value) => { state[slot] = value; }]; },
    useCallback: (callback) => callback,
    useEditorModalPresence: (value) => value,
    MarkdownEditorField: Field, EditorModal: Dialog,
    SectionHeading: () => null, Button: () => null,
  });
  return { render() { index = 0; return module.exports.MarkdownEditor(props).props.children; }, Field, Dialog };
}

test('every MarkdownEditor exposes expansion without an opt-in and opens the shared resizable modal', () => {
  const props = { label: 'Description', value: 'Original', onChange() {}, headerActions: React.createElement('span', null, 'Actions') };
  const mounted = renderWrapper(props);
  const [inline, closed] = mounted.render();
  assert.equal(closed, false);
  assert.equal(inline.type, mounted.Field);
  inline.props.onExpand();
  const [hidden, dialog] = mounted.render();
  assert.equal(hidden.props.expandedHidden, true);
  assert.equal(dialog.type, mounted.Dialog);
  assert.equal(dialog.props.title, 'Edit Text');
  assert.equal(dialog.props.icon, 'edit');
  assert.equal(dialog.props.showHeader, true);
  assert.equal(dialog.props.widthStorageKey, 'markdown-field');
  assert.equal(dialog.props.open, true);
  const expanded = dialog.props.children.props.children.props.children;
  assert.equal(expanded.type, mounted.Field);
  assert.equal(expanded.props.value, props.value);
  assert.equal(expanded.props.onChange, props.onChange);
  assert.equal(expanded.props.headerActions, props.headerActions);
  assert.equal(expanded.props.fillHeight, true);
  assert.equal(expanded.props.expanded, true);
  dialog.props.onClose();
  assert.equal(mounted.render()[1], false);
});

test('plain and live modes are shared between inline and expanded fields', () => {
  const mounted = renderWrapper({ defaultLiveMd: false });
  mounted.render()[0].props.onExpand();
  let [inline, dialog] = mounted.render();
  assert.equal(inline.props.defaultLiveMd, false);
  let expanded = dialog.props.children.props.children.props.children;
  assert.equal(expanded.props.defaultLiveMd, false);
  expanded.props.onLiveModeChange(true);
  [inline, dialog] = mounted.render();
  expanded = dialog.props.children.props.children.props.children;
  assert.equal(inline.props.defaultLiveMd, true);
  assert.equal(expanded.props.defaultLiveMd, true);
  expanded.props.onExpand();
  assert.equal(mounted.render()[1], false);
});

test('expanded fields use existing toolbar controls and preserve the source layout without duplicate input', async () => {
  const css = await fs.readFile(new URL('../src/ui/organisms/MarkdownEditor/MarkdownEditor.css', import.meta.url), 'utf8');
  assert.match(source, /inert=\{expandedHidden \|\| undefined\}/);
  assert.match(source, /aria-hidden=\{expandedHidden \|\| undefined\}/);
  assert.match(source, /tip=\{expanded \? 'Close expanded editor' : 'Expand editor'\}/);
  assert.match(source, /aria-haspopup=\{expanded \? undefined : 'dialog'\}/);
  assert.match(source, /name=\{expanded \? 'close' : 'expand'\}/);
  assert.doesNotMatch(source, /icon="x"|'x' : 'expand'|bb-md-expanded__header/);
  assert.match(css, /\.bb-md-editor-wrap--expanded-source\s*\{\s*visibility: hidden;/);
  assert.match(css, /\.bb-md-expanded__body\s*\{[^}]*min-height: 0;[^}]*padding: var\(--bb-space-4\)/);
});

test('resizable text editor delegates its heading and close button to the canonical modal', async () => {
  const [editorModal, modal] = await Promise.all([
    fs.readFile(new URL('../src/ui/organisms/EditorModal/EditorModal.jsx', import.meta.url), 'utf8'),
    fs.readFile(new URL('../src/ui/organisms/Modal/Modal.jsx', import.meta.url), 'utf8'),
  ]);
  assert.match(editorModal, /showHeader = false/);
  assert.match(editorModal, /showHeader=\{showHeader\}/);
  assert.match(editorModal, /showCloseButton=\{showHeader\}/);
  assert.match(editorModal, /icon=\{icon\}/);
  assert.match(modal, /className="bb-modal-close-btn"[\s\S]*name="close"/);
});