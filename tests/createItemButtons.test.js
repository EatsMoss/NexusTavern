import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('new entry and prompt buttons are circular with the shared rounded-square plus icon', () => {
  const entry = read('features/worlds/JournalBookView.jsx');
  const prompt = read('ui/organisms/PromptManager/PromptManager.jsx');
  assert.match(entry, /size="md"\s+icon="plusSquare"\s+aria-label="New entry"[\s\S]*?onClick=\{\(\) => onStartNewEntry\?\.\(\)\}/);
  assert.match(prompt, /size="md"\s+icon="plusSquare"\s+title="Create a new prompt"[\s\S]*?onClick=\{handleCreateNewPrompt\}/);
  for (const source of [entry, prompt]) {
    assert.match(source, /size="md"\s+icon="folderPlus"/);
  }
  assert.match(read('features/worlds/JournalTomePanel.css'), /\.bb-journal-book__new-btn\.bb-m3-btn--icon-only\s*\{\s*border-radius: var\(--md-sys-shape-corner-full, 9999px\);/);
  assert.match(read('ui/organisms/PromptManager/PromptManager.css'), /\.bb-pm-footer-btn--accent-circle\.bb-m3-btn--icon-only\s*\{\s*border-radius: var\(--md-sys-shape-corner-full, 9999px\);/);
  const icon = read('ui/atoms/Icon/Icon.jsx').split('plusSquare: (')[1].split('  ),')[0];
  assert.match(icon, /<path fill="currentColor" fillRule="evenodd"/);
  assert.match(icon, /M8 3h8a5 5 0 0 1 5 5/);
  assert.match(icon, /Zm3 4v4H7v2h4v4h2v-4h4v-2h-4V7h-2Z/);
  assert.doesNotMatch(icon, /fill="none"|stroke=/);
});