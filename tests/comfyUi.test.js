import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');

test('ComfyUI uses canonical plugin containers and header controls', async () => {
  const [panel, fields, styles] = await Promise.all([
    read('src/features/comfyui/ComfyTomePanel.jsx'),
    read('src/features/comfyui/ComfyWorkflowFields.jsx'),
    read('src/features/comfyui/ComfyTomePanel.css'),
  ]);
  assert.match(panel, /<PanelScreenHeader/);
  assert.match(panel, /<Switch bare/);
  assert.match(panel, /badge={<Badge/);
  assert.match(panel, /<SettingsGroup title="Connection" icon="plug" padded>/);
  assert.match(panel, /<ComfyPrefixSettings workspace=\{workspace\}/);
  assert.match(panel, /<SettingsGroup title="Workflow" icon="fileCode" surface="plain">/);
  assert.match(fields, /<SettingsGroup title=\{generationOnly \? undefined : 'Generation Settings'\} icon="sliders" surface=\{generationOnly \? 'plain' : 'container'\}/);
  assert.match(fields, /<SettingsExpander title="Models"/);
  assert.doesNotMatch(fields, /title="Prompts"|title="Positive Prompt"|title="Negative Prompt"|nodes\.map\(/);
  assert.match(fields, /<SettingsExpander/);
  assert.match(styles, /gap: var\(--bb-space-3, 12px\)/);
  assert.doesNotMatch(panel + fields, /role="alert"|role="status"|saveStatus|bindingError|bb-comfy-panel__error/);
});

test('ComfyUI routes operation notifications to the existing global toast queue', async () => {
  const [shell, hook, route, fields] = await Promise.all([
    read('src/app/AppShell/AppShell.jsx'),
    read('src/features/comfyui/useComfyWorkspace.js'),
    read('src/app/AppShell/RightTomeContent.jsx'),
    read('src/features/comfyui/ComfyWorkflowFields.jsx'),
  ]);
  assert.match(shell, /useComfyWorkspace\(\{\s*enabled: backgroundReady,\s*onNotify: \(message, tone = 'info'\) => pushToast\(\{ variant: tone, message \}\)/);
  assert.doesNotMatch(hook, /notify\([^\n]*(?:changes saved|All changes saved)/);
  assert.match(hook, /notify\(`ComfyUI save failed:/);
  assert.match(hook, /issues\.map\(\(issue\) => issue\.message\)\.join\('\\n'\), 'warning'/);
  assert.match(fields, /onError=\{\(message\) => notify/);
  assert.match(route, /comfyWorkspace=\{comfyWorkspace\}/);
});

test('workflow import presents the file and action in one reusable tonal surface', async () => {
  const [panel, field, styles, sandbox] = await Promise.all([
    read('src/features/comfyui/ComfyTomePanel.jsx'),
    read('src/ui/molecules/FileImportField/FileImportField.jsx'),
    read('src/ui/molecules/FileImportField/FileImportField.css'),
    read('src/ui/tokens/TokenSandbox.jsx'),
  ]);
  assert.match(panel, /title=\{imported \? imported.filename : 'No workflow imported'\}/);
  assert.match(panel, /label=\{imported \? 'Replace' : 'Import'\}/);
  assert.match(panel, /icon="codeBranch"/);
  assert.match(panel, /accept=".png,image\/png,.json,application\/json"/);
  assert.match(field, /<Icon name=\{icon\}/);
  assert.match(panel, /description=\{imported \? '' :/);
  assert.match(panel, /badge=\{imported && !imported.prompt \? <Badge/);
  assert.doesNotMatch(panel, /Executable|executable nodes|editor nodes/);
  assert.doesNotMatch(panel, /<SettingsCard title=\{imported.filename\}/);
  assert.match(field, /bb-file-import-field__summary/);
  assert.match(field, /\{description\}/);
  assert.match(field, /\{badge\}/);
  assert.match(field, /aria-describedby=\{hint \? hintId : undefined\}/);
  assert.match(field, /tabIndex=\{disabled \? -1 : 0\}/);
  assert.match(styles, /border: 1px solid var\(--bb-page-border-subtle/);
  assert.match(styles, /flex-wrap: wrap/);
  assert.match(styles, /overflow-wrap: anywhere/);
  assert.doesNotMatch(styles, /dashed/);
  assert.match(sandbox, /title=\{importedFilename\}/);
});

test('compact file import retains file selection, drop and clipboard guards', async () => {
  const field = await read('src/ui/molecules/FileImportField/FileImportField.jsx');
  assert.match(field, /if \(disabled\) return/);
  assert.match(field, /files.length !== 1/);
  assert.match(field, /accept=\{accept\}/);
  assert.match(field, /onDrop=/);
  assert.match(field, /receiveFiles\(Array.from\(event.dataTransfer.files\)\)/);
  assert.match(field, /onPaste=/);
  assert.match(field, /Array.from\(event.clipboardData.files\)/);
  assert.match(field, /receiveFiles\(Array.from\(event.target.files\)\)/);
  assert.match(field, /event.target.value = ''/);
  assert.match(field, /inputRef.current\?\.click\(\)/);
});

test('typed value fields retain invalid drafts and notify on blur instead of rendering inline alerts', async () => {
  const [field, sandbox] = await Promise.all([
    read('src/ui/molecules/TypedValueField/TypedValueField.jsx'),
    read('src/ui/tokens/TokenSandbox.jsx'),
  ]);
  assert.match(field, /setDraft\(raw\)/);
  assert.match(field, /'aria-invalid': Boolean\(error\)/);
  assert.match(field, /onBlur: \(\) => \{ if \(error\) onError\?\./);
  assert.doesNotMatch(field, /role="alert"|Not saved:|hint: error/);
  assert.match(sandbox, /<ToastStack toasts=\{toasts\} onDismiss=\{dismissToast\}/);
  assert.match(sandbox, /onError=\{\(message\) => pushToast\(\{ message, variant: 'error' \}\)/);
});