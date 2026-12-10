import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('character creation reuses EditorModal on desktop and retains the mobile workspace', () => {
  const shell = read('src/app/AppShell/CenterWorkspaceSheets.jsx');
  const branch = shell.slice(shell.indexOf('let createCharacterOverlay = null;'), shell.indexOf('if (personaModalOpen) {'));
  assert.match(shell, /useEditorModalPresence\(createCharacterModalOpen, !isMobile\)/);
  assert.match(branch, /isMobile \? 'section' : EditorModal/);
  assert.match(branch, /open: Boolean\(createCharacterModalOpen\)/);
  assert.match(branch, /onClose: requestCloseActiveWorkspaceSheet/);
  assert.match(branch, /if \(isMobile\) return createCharacterWorkspace/);
  assert.match(branch, /createCharacterOverlay = createCharacterWorkspace/);
  assert.match(branch, /ref=\{createCharacterSheetRef\}/);
  assert.match(branch, /onDirtyChange=\{onCreateCharacterDirtyChange\}/);
  assert.match(branch, /onCreateCharacter=\{onCreateCharacter\}/);
  assert.match(branch, /onImportCharacterFiles=\{onImportCharacterFiles\}/);
  assert.match(shell.slice(shell.indexOf('    <ChatViewport')), /\{createCharacterOverlay\}/);
});

test('character modal provides content spacing without a nested window', () => {
  const css = read('src/features/characters/CreateCharacterSheet.css');
  const surface = css.slice(0, css.indexOf('.bb-create-char-sheet {'));
  assert.match(surface, /flex: 1 1 0%/);
  assert.match(surface, /min-height: 0/);
  assert.doesNotMatch(surface, /padding:/);
  assert.doesNotMatch(surface, /border:|background:|box-shadow:|grid-template/);
  const editor = read('src/features/characters/CreateCharacterSheet.jsx');
  assert.match(editor, /<ImageCropModal/);
  assert.doesNotMatch(editor, /SegmentedGroup/);
  assert.match(editor, /<BookmarkRibbons/);
});

test('creator dialog matches prompt tonal chrome and edge-to-edge separators without negative margins', () => {
  const css = read('src/features/characters/CreateCharacterSheet.css');
  const chrome = css.slice(css.indexOf('/* Editor dialogs use edge-to-edge'));
  assert.match(chrome, /\.bb-create-char-modal-surface \.bb-create-char-sheet\s*\{\s*gap: 0;/);
  assert.match(chrome, /\.bb-create-char-sheet__header\s*\{\s*padding: var\(--bb-space-4\);\s*border-bottom: 1px solid var\(--md-sys-color-outline-variant\);\s*background: var\(--bb-sheet-header-bg\);/);
  assert.match(chrome, /\.bb-create-char-sheet__footer\s*\{\s*padding: var\(--bb-space-3\) var\(--bb-space-4\);\s*border-top: 1px solid var\(--md-sys-color-outline-variant\);\s*background: var\(--bb-sheet-header-bg\);/);
  assert.match(chrome, /\.bb-create-char-sheet__import-stage\s*\{\s*padding: var\(--bb-space-4\);/);
  assert.doesNotMatch(chrome, /margin:\s*-/);
});

test('creator places only the portrait on the left, name above text and tags below, always creating V3', () => {
  const editor = read('src/features/characters/CreateCharacterSheet.jsx');
  const css = read('src/features/characters/CreateCharacterSheet.css');
  assert.match(editor, /const mode = initialMode === 'import' \? 'import' : 'create'/);
  assert.doesNotMatch(editor, /setMode|value=\{mode\}/);
  assert.doesNotMatch(editor, /SegmentedGroup|specVersion|__spec-toggle|__meta-card|__meta-scroll/);
  assert.match(editor, /spec: 'chara_card_v3'/);
  const portrait = editor.slice(editor.indexOf('className="bb-create-char-sheet__portrait-panel"'), editor.indexOf('className="bb-create-char-sheet__text-panel"'));
  assert.match(portrait, /<SafeImage portrait/);
  assert.doesNotMatch(portrait, /<Input|Tags/);
  assert.ok(editor.indexOf('label="Character Name *"') < editor.indexOf('className="bb-create-char-sheet__editor-stage"'));
  assert.ok(editor.indexOf('className="bb-create-char-sheet__editor-stage"') < editor.indexOf('label="Tags (comma-separated)"'));
  assert.match(css, /@media \(min-width: 768px\)/);
  assert.match(css, /grid-template-columns: 120px minmax\(0, 1fr\)/);
  assert.doesNotMatch(css, /__meta-card|__meta-scroll|__spec-toggle|__top-fields|__name-row/);
  assert.match(editor, /onImportCharacterFiles\?\.\(importFiles, \{ importEmbeddedTags \}\)/);
});

test('closing the desktop creator preserves chat scroll while mobile keeps its existing return behavior', () => {
  const dismiss = read('src/app/AppShell/useWorkspaceSheetDismiss.js');
  const close = dismiss.slice(dismiss.indexOf('const performCloseActiveWorkspaceSheet'), dismiss.indexOf('const requestCloseActiveWorkspaceSheet'));
  const creator = close.slice(close.indexOf('if (createCharacterModalOpen)'), close.indexOf('if (personaModalOpen)'));
  assert.match(creator, /setCreateCharacterModalOpen\(false\)/);
  assert.match(creator, /if \(isMobile\) scrollToChatBottom\(\)/);
});