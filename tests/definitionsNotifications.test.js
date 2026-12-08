import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('definitions does not insert action notifications into its fixed header', () => {
  const sheet = read('src/features/characters/CharacterSheet/CharacterSheet.jsx');
  assert.doesNotMatch(sheet, /statusMsg|bb-cs-status-pill|role="status"/);
  assert.doesNotMatch(read('src/features/characters/CharacterSheet/CharacterSheet.css'), /bb-cs-status-pill/);
  assert.doesNotMatch(read('src/app/AppShell/buildCharacterSheetSharedProps.js'), /statusMsg: characterWs.cardSaveStatus/);
  assert.match(sheet, /<CharacterSheetHeader/);
  assert.match(sheet, /<AvatarGalleryStrip/);
  assert.match(sheet, /<BookmarkRibbons/);
});

test('definitions retains explicit save/discard controls and persisted link actions', () => {
  const sheet = read('src/features/characters/CharacterSheet/CharacterSheet.jsx');
  assert.match(sheet, /<UnsavedChangesBar/);
  assert.match(sheet, /onSave=\{onSaveCard\}/);
  assert.match(sheet, /onDiscard=\{onDiscardChanges\}/);
  assert.match(read('src/features/characters/useCharacterWorkspace.js'), /await updateCharacterLoreBindings/);
});