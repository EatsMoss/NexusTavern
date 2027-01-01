import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('persona creation and editing reuse EditorModal with separate width and retain mobile navigation and save guards', () => {
  const shell = read('src/app/AppShell/CenterWorkspaceSheets.jsx');
  const branch = shell.slice(shell.indexOf('let personaOverlay = null;'), shell.indexOf('let promptOverlay = null;'));
  assert.match(shell, /useEditorModalPresence\(personaModalOpen, !isMobile\)/);
  assert.match(branch, /isMobile \? 'section' : EditorModal/);
  assert.match(branch, /widthStorageKey: 'personas'/);
  assert.match(branch, /onClose: requestCloseActiveWorkspaceSheet/);
  assert.match(branch, /if \(isMobile\) return personaWorkspace/);
  assert.match(branch, /personaOverlay = personaWorkspace/);
  for (const prop of ['onCreatePersona', 'onSavePersona', 'onUploadPersonaAvatar', 'onDuplicatePersona', 'onDeletePersona', 'onSelectPersonaInChat', 'onConfirmReplacePersonaInChat', 'onDirtyChange']) {
    assert.ok(branch.includes(`${prop}={`));
  }
  const dismiss = read('src/app/AppShell/useWorkspaceSheetDismiss.js');
  const close = dismiss.slice(dismiss.indexOf('const performCloseActiveWorkspaceSheet'), dismiss.indexOf('const requestCloseActiveWorkspaceSheet'));
  assert.match(close.slice(close.indexOf('if (personaModalOpen)'), close.indexOf('if (resolvedEditingPrompt)')), /if \(isMobile\) scrollToChatBottom\(\)/);
});

test('persona layout matches character creation: bare portrait left, name above editor, subtitle below', () => {
  const sheet = read('src/features/personas/PersonaSheet.jsx');
  const css = read('src/features/personas/PersonaSheet.css');
  assert.doesNotMatch(sheet + css, /__meta-card/);
  const portrait = sheet.slice(sheet.indexOf('className="bb-persona-sheet__portrait-panel"'), sheet.indexOf('className="bb-persona-sheet__text-panel"'));
  assert.match(portrait, /<SafeImage portrait/);
  assert.doesNotMatch(portrait, /<Input/);
  assert.ok(sheet.indexOf('label="Display Name *"') < sheet.indexOf('<ViewTransitionStage'));
  assert.ok(sheet.indexOf('</ViewTransitionStage>') < sheet.indexOf('label="Subtitle / Tag (optional)"'));
  assert.match(css, /grid-template-columns: 120px minmax\(0, 1fr\)/);
  assert.match(css, /\.bb-persona-modal-surface \.bb-persona-sheet__header\s*\{[^}]*background: var\(--bb-sheet-header-bg\)/);
  assert.match(css, /\.bb-persona-modal-surface \.bb-persona-sheet__footer\s*\{[^}]*border-top: 1px solid var\(--md-sys-color-outline-variant\)/);
  assert.match(sheet, /label="Persona Description"/);
  assert.match(sheet, /Persona Lorebook/);
  assert.match(sheet, /<ImageCropModal/);
});