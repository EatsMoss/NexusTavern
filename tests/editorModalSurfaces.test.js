import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('dark editor dialogs use opaque page-depth surfaces and raised shared card and input tokens', () => {
  const css = read('src/ui/organisms/EditorModal/EditorModal.css');
  const dark = css.slice(css.indexOf(':root:not'), css.indexOf('.bb-modal-body'));
  assert.match(css, /background: var\(--bb-editor-window-bg, var\(--bb-sheet-bg\)\)/);
  assert.match(dark, /:root:not\(\[data-theme='light'\]\) \.bb-modal-frame\.bb-editor-modal/);
  assert.match(dark, /--bb-editor-window-bg: var\(--md-sys-color-background\)/);
  assert.match(dark, /--bb-sheet-header-bg: var\(--bb-editor-window-bg\)/);
  for (const token of ['sheet-well-bg', 'list-card-bg', 'page-card-bg', 'page-input-bg', 'list-surface-bg']) {
    assert.ok(dark.includes(`--bb-${token}: var(--bb-editor-card-bg, var(--md-sys-color-surface-container-low))`));
  }
  const customization = read('src/core/customization/customizationDom.js');
  assert.match(customization, /'--bb-tome-card-bg': hexToRgba\(listCardHex, cardAlpha\)/);
  assert.match(customization, /'--bb-editor-card-bg': listCardHex/);
  assert.doesNotMatch(dark, /rgba|#[a-f0-9]{3,8}|opacity:|bb-tome-/i);
});

test('modal Live Markdown shares Definitions palette surfaces without changing other fields or dialog chrome', () => {
  const customization = read('src/core/customization/customizationDom.js');
  const css = read('src/ui/organisms/EditorModal/EditorModal.css');
  const markdown = css.slice(css.indexOf('.bb-editor-modal .bb-md-editor-wrap'), css.indexOf('.bb-editor-modal-overlay.is-closing'));
  const surfaces = { well: 'wellHex', header: 'headerHex', sheet: 'sheetHex', card: 'cardHex', input: 'deepHex' };
  for (const [surface, paletteValue] of Object.entries(surfaces)) {
    assert.ok(customization.includes(`'--bb-editor-markdown-${surface}-bg': ${paletteValue}`));
    assert.ok(markdown.includes(`var(--bb-editor-markdown-${surface}-bg,`));
  }
  assert.doesNotMatch(markdown, /--bb-ink|--bb-chat|rgba|#[a-f0-9]{3,8}/i);
});

test('creator, prompt options, inputs and markdown reuse the editor-scoped tonal hierarchy', () => {
  assert.match(read('src/features/characters/CreateCharacterSheet.css'), /background: var\(--bb-sheet-header-bg\)/);
  assert.match(read('src/ui/organisms/PromptManager/PromptEditorSheet.css'), /background: var\(--bb-sheet-header-bg\)/);
  assert.match(read('src/ui/atoms/Input/Input.css'), /background-color: var\(--bb-sheet-well-bg, var\(--bb-page-input-bg\)\)/);
  assert.match(read('src/ui/organisms/MarkdownEditor/MarkdownEditor.css'), /background-color: var\(--bb-sheet-well-bg, var\(--bb-page-input-bg\)\)/);
  assert.match(read('src/ui/molecules/SettingsCard/SettingsCard.css'), /background: var\(--bb-list-card-bg, var\(--md-sys-color-surface-container-low\)\)/);
});

test('standard editor modal headers use the same surface token as the prompt editor header', () => {
  const editor = read('src/ui/organisms/EditorModal/EditorModal.css');
  const prompt = read('src/ui/organisms/PromptManager/PromptEditorSheet.css');
  const editorHeader = editor.match(/\.bb-editor-modal > \.bb-modal-header\s*\{([^}]+)\}/)?.[1];
  const promptHeader = prompt.match(/\.bb-pm-sheet \.bb-pm-sheet__header\s*\{([^}]+)\}/)?.[1];
  assert.ok(editorHeader);
  assert.ok(promptHeader);
  for (const rule of [editorHeader, promptHeader]) {
    assert.match(rule, /background: var\(--bb-sheet-header-bg\);/);
  }
});

test('modals and floating overlays never become translucent in Low-GPU mode', () => {
  const css = read('src/styles/backdropImage.css');
  const overlaySection = css.slice(css.indexOf('8. Dropdown Menus, Popovers'));
  assert.match(overlaySection, /\[data-glass-stage='true'\]\[data-gpu-mode='low'\] body\s*\{[^}]*--bb-glass-surface-overlay:\s*var\(--md-sys-color-background\)/);
  assert.match(overlaySection, /\[data-glass-stage='true'\]\[data-gpu-mode='low'\]\[data-theme='light'\] body\s*\{[^}]*--bb-glass-surface-overlay:\s*var\(--md-sys-color-surface-bright\)/);
  for (const selector of ['.bb-modal-frame', '.bb-modal-header', '.bb-modal-footer', '.bb-bottom-sheet', '.bb-nav-drawer', '.bb-popover-sheet__surface']) {
    assert.ok(overlaySection.includes(`[data-glass-stage='true']:not([data-gpu-mode='low']) body ${selector}`), `expected low-GPU guard for ${selector}`);
    assert.ok(!overlaySection.includes(`[data-glass-stage='true'] body ${selector}`), `unexpected unguarded glass rule for ${selector}`);
  }
});