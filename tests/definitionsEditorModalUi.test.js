import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Definitions expand reuses the resizable editor modal while preserving the mobile workspace', () => {
  const shell = read('src/app/AppShell/CenterWorkspaceSheets.jsx');
  const branch = shell.slice(shell.indexOf('let definitionsOverlay = null;'), shell.indexOf('    <ChatViewport'));
  assert.match(branch, /isMobile \? 'section' : EditorModal/);
  assert.match(branch, /widthStorageKey: 'definitions'/);
  assert.match(branch, /open: Boolean\(sheetExpanded\)/);
  assert.match(branch, /className: 'bb-center-column__sheet'/);
  assert.match(branch, /if \(isMobile\) return definitionsWorkspace/);
  assert.match(branch, /definitionsOverlay = definitionsWorkspace/);
  assert.match(branch, /<CharacterSheet\s+\{\.\.\.characterSheetSharedProps\}/);
  assert.match(shell, /useEditorModalPresence\(sheetExpanded, !isMobile\)/);
  assert.ok(shell.indexOf('{definitionsOverlay}') > shell.indexOf('<ChatViewport'));
});

test('Definitions modal close controls share the unsaved guard and do not scroll desktop chat', () => {
  const shell = read('src/app/AppShell/CenterWorkspaceSheets.jsx');
  const branch = shell.slice(shell.indexOf('let definitionsOverlay = null;'), shell.indexOf('    <ChatViewport'));
  assert.match(branch, /onClose: requestCloseActiveWorkspaceSheet/);
  assert.match(branch, /onToggleExpand=\{requestCloseActiveWorkspaceSheet\}/);
  const dismiss = read('src/app/AppShell/useWorkspaceSheetDismiss.js');
  const close = dismiss.slice(dismiss.indexOf('    if (sheetExpanded) {'), dismiss.indexOf('  }, [', dismiss.indexOf('    if (sheetExpanded) {')));
  assert.match(close, /if \(isMobile\) scrollToChatBottom\(\)/);
});

test('Definitions modal uses a full-width flex surface without duplicating the dialog frame', () => {
  const css = read('src/features/characters/CharacterSheet/CharacterSheet.css');
  const surface = css.slice(css.indexOf('.bb-definitions-modal-surface'), css.indexOf('.bb-character-sheet {'));
  assert.match(surface, /min-width: 0/);
  assert.match(surface, /min-height: 0/);
  const frame = surface.slice(0, surface.indexOf('.bb-character-sheet.bb-definitions-editor'));
  assert.doesNotMatch(frame, /bb-chat-column|background:|border:|box-shadow:/);
});

test('Definitions follows the creator and persona layout with portrait left, text right and edge-to-edge chrome', () => {
  const sheet = read('src/features/characters/CharacterSheet/CharacterSheet.jsx');
  const header = read('src/features/characters/CharacterSheet/CharacterSheetHeader.jsx');
  const css = read('src/features/characters/CharacterSheet/CharacterSheet.css');
  assert.match(sheet, /portraitGallery=\{editorLayout \? portraitGallery : null\}/);
  assert.match(header, /bb-definitions-editor__header/);
  assert.match(header, /bb-definitions-editor__portrait/);
  assert.match(header, /Subtitle \/ Tag \(optional\)/);
  assert.match(header, /onChange=\{onChangeSubtitle\}/);
  assert.match(header, /onToggleExpand && !editorLayout/);
  assert.match(css, /grid-template-columns: calc\(120px \+ 2 \* var\(--bb-space-4\)\) minmax\(0, 1fr\)/);
  assert.match(css, /\.bb-definitions-editor__subtitle\s*\{\s*grid-column: 2;\s*grid-row: 5/);
  assert.match(css, /\.bb-definitions-editor \.bb-definitions-editor__unsaved-bar\s*\{\s*position: static/);
  assert.match(read('src/app/AppShell/CenterWorkspaceSheets.jsx'), /editorLayout=\{!isMobile\}/);
});