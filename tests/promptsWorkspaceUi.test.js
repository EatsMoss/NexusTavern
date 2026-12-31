import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('prompts opens the shared modal without replacing the left page or opening a second editor', () => {
  const shell = read('src/app/AppShell/AppShell.jsx');
  assert.match(shell, /if \(id === 'aiconfig' && layoutMode !== 'compact'\) \{\s*setPromptsOpen\(true\);\s*return;/);
  assert.match(shell, /resolvedEditingPrompt: promptsOpen \? null : resolvedEditingPrompt/);
  const workspace = read('src/app/AppShell/PromptsWorkspace.jsx');
  assert.match(workspace, /CategoryWorkspaceModal open=\{open\} title="Prompts" widthStorageKey="prompts"/);
  assert.match(workspace, /Selected prompt settings/);
  assert.match(workspace, /view === 'prompts' && selected && <PromptEditorSheet/);
  assert.match(workspace, /buildPromptTree\(ordered, promptTokenContext\)/);
  assert.match(workspace, /sections\.map\(/);
});

test('workspace reuses preset management and sortable prompt manager, and settings-only editor keeps existing defaults', () => {
  const inspector = read('src/ui/organisms/PresetVaultInspector/PresetVaultInspector.jsx');
  assert.match(inspector, /createPortal\(content, workspaceSlots\.sidebar\)/);
  assert.match(inspector, /<PromptManager/);
  assert.match(inspector, /<PresetManageModals/);
  const editor = read('src/ui/organisms/PromptManager/PromptEditorSheet.jsx');
  assert.match(editor, /settingsOnly = false/);
  assert.match(editor, /settingsOnly && isDirty\) handleApply\(\)/);
  assert.match(editor, /!settingsOnly && <div className="bb-pm-sheet__stage"/);
});