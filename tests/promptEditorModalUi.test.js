import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('desktop prompt editor reuses the modal shell without changing mobile workspace or save guards', () => {
  const shell = read('src/app/AppShell/CenterWorkspaceSheets.jsx');
  const promptBranch = shell.slice(shell.indexOf('if (visibleEditingPrompt) {'), shell.indexOf('if (resolvedEditingIntro && matchedActiveCardFull) {'));
  assert.match(promptBranch, /isMobile \? 'section' : EditorModal/);
  assert.match(promptBranch, /className: 'bb-center-column__sheet'/);
  assert.match(promptBranch, /onClose: requestCloseActiveWorkspaceSheet/);
  assert.match(promptBranch, /ref=\{centerSheetSurfaceRef\}/);
  assert.match(promptBranch, /onDirtyChange=\{onPromptDirtyChange\}/);
  assert.match(promptBranch, /onSavePrompt=\{onSaveEditedPromptInDoc\}/);
  assert.match(promptBranch, /onSaveGroup=\{onSaveEditedGroupInDoc\}/);

  const modal = read('src/ui/organisms/EditorModal/EditorModal.jsx');
  assert.match(modal, /<Modal/);
  assert.match(modal, /showHeader = false/);
  assert.match(modal, /showHeader=\{showHeader\}/);
  assert.match(modal, /bodyScrollable=\{false\}/);
  assert.match(read('src/ui/organisms/Modal/Modal.jsx'), /showHeader = true/);
});

test('editor layout places the title above left text and collapsible options on the right', () => {
  const css = read('src/ui/organisms/PromptManager/PromptEditorSheet.css');
  const editor = read('src/ui/organisms/PromptManager/PromptEditorSheet.jsx');
  assert.match(css, /grid-template-columns: minmax\(0, 1fr\) var\(--bb-editor-options-width\)/);
  assert.match(css, /\.bb-pm-sheet__sidebar\s*\{[^}]*grid-column: 2;[^}]*grid-row: 2 \/ 4/);
  assert.match(css, /\.bb-pm-sheet \.bb-pm-sheet__header\s*\{[^}]*grid-column: 1 \/ -1;[^}]*grid-row: 1/);
  assert.match(css, /\.bb-pm-sheet__unsaved-bar\s*\{[^}]*position: static;[^}]*grid-column: 1;/);
  assert.match(css, /@media \(max-width: 767px\)/);
  assert.match(editor, /viewportClassName="bb-pm-sheet__sidebar-content"/);
  assert.ok(editor.indexOf('</header>') < editor.indexOf('className="bb-pm-sheet__sidebar"'));
  assert.ok(editor.indexOf('</OverlayScrollArea>') < editor.indexOf('className="bb-pm-sheet__stage"'));
  assert.equal((editor.match(/fillHeight/g) || []).length, 5);

  const frameCss = read('src/ui/organisms/EditorModal/EditorModal.css');
  assert.match(frameCss, /--bb-editor-expanded-width: min\(1200px,/);
  assert.match(frameCss, /height: 85dvh/);
  assert.match(frameCss, /border-radius: var\(--md-sys-shape-corner-md, 16px\)/);
  assert.match(read('src/ui/index.js'), /export \{ EditorModal \}/);
  assert.match(read('src/ui/tokens/OrganismsShowcase.jsx'), /<EditorModal/);
});

test('collapsing options shrinks the centered dialog by exactly the options width', () => {
  const css = read('src/ui/organisms/EditorModal/EditorModal.css');
  assert.match(css, /:has\(\.bb-pm-sheet.has-collapsed-options\)/);
  assert.match(css, /width: calc\(var\(--bb-editor-expanded-width\) - var\(--bb-editor-options-width\)\)/);
  assert.match(read('src/ui/organisms/PromptManager/PromptEditorSheet.css'), /\.bb-pm-sheet.has-collapsed-options\s*\{\s*grid-template-columns: minmax\(0, 1fr\) 0px/);
  const editor = read('src/ui/organisms/PromptManager/PromptEditorSheet.jsx');
  assert.match(editor, /aria-expanded=\{!optionsCollapsed\}/);
  assert.match(editor, /aria-controls=\{optionsId\}/);
  assert.match(editor, /inert=\{!isMobile && optionsCollapsed \? true : undefined\}/);
  assert.match(editor, /\{optionsCollapsed \? 'Show Options' : 'Hide Options'\}/);
});

test('prompt triggers reuse the Regex Editor checkbox dropdown and allow no restrictions', () => {
  const prompt = read('src/ui/organisms/PromptManager/PromptEditorSheet.jsx');
  const regex = read('src/ui/organisms/RegexManager/RegexEditorModal.jsx');
  assert.match(regex, /<Dropdown\s+label="Apply To"\s+multiple/);
  assert.match(prompt, /<Dropdown\s+multiple\s+label="Generation triggers"/);
  assert.match(prompt, /placeholder="All generation types"/);
  assert.match(prompt, /value=\{draft.injection_trigger \|\| \[\]\}/);
  assert.match(prompt, /onChange=\{\(injection_trigger\) => setDraft\(\(prev\) => \(\{ \.\.\.prev, injection_trigger \}\)\)\}/);
  assert.doesNotMatch(prompt, /FilterChipStrip|handleToggleTrigger|minSelected=/);
});

test('prompt options use the same canonical settings groups and cards as application Settings', () => {
  const prompt = read('src/ui/organisms/PromptManager/PromptEditorSheet.jsx');
  const settings = read('src/features/customization/sections/ChatAndAiSection.jsx');
  for (const source of [prompt, settings]) {
    assert.match(source, /<SettingsGroup/);
    assert.match(source, /<SettingsCard/);
  }
  for (const title of ['Role', 'Position', 'Depth', 'Order', 'Triggers', 'Models', 'Lock Override']) {
    assert.match(prompt, new RegExp(`<SettingsCard\\s+title="${title}"`));
  }
  assert.match(prompt, /onToggle=\{\(val\) =>\s+setDraft\(\(prev\) => \(\{ \.\.\.prev, forbid_overrides: val \}\)\)/);
});

test('editor close button lives in the shared header controls without a floating duplicate', () => {
  const modal = read('src/ui/organisms/Modal/Modal.jsx');
  const buttonStart = modal.indexOf('<button', modal.indexOf('</header>}'));
  assert.ok(buttonStart > modal.indexOf('</header>}'));
  assert.ok(buttonStart < modal.indexOf('<OverlayScrollArea'));
  assert.equal((modal.match(/className="bb-modal-close-btn"/g) || []).length, 1);
  assert.match(read('src/ui/organisms/Modal/Modal.css'), /\.bb-modal-close-btn\s*\{\s*position: absolute;\s*top: var\(--bb-space-3\);\s*right: max\(var\(--bb-space-4\), var\(--bb-safe-area-right, 0px\)\)/);
  assert.match(modal, /showCloseButton = true/);
  const editorModal = read('src/ui/organisms/EditorModal/EditorModal.jsx');
  assert.match(editorModal, /showHeader = false/);
  assert.match(editorModal, /showCloseButton=\{showHeader\}/);
  const prompt = read('src/ui/organisms/PromptManager/PromptEditorSheet.jsx');
  const header = prompt.slice(prompt.indexOf('<header'), prompt.indexOf('</header>'));
  assert.match(header, /className="bb-pm-sheet__header-controls"/);
  assert.match(header, /aria-label="Close prompt editor"/);
  assert.match(header, /onClick=\{onClose\}/);
  const editor = read('src/ui/organisms/EditorModal/EditorModal.css');
  assert.doesNotMatch(editor, /bb-settings-group__head/);
  assert.doesNotMatch(editor, /padding-top:/);
  assert.doesNotMatch(editor, /padding-right:/);
});

test('prompt modal matches the expanded character surface corner token', () => {
  const character = read('src/features/characters/CharacterSheet/CharacterSheet.css');
  const modal = read('src/ui/organisms/EditorModal/EditorModal.css');
  const corner = 'border-radius: var(--md-sys-shape-corner-md, 16px)';
  assert.ok(character.includes(corner));
  assert.ok(modal.includes(corner));
});

test('options toggle stays beside close in a compact header group and does not change the chat top bar', () => {
  const css = read('src/ui/organisms/PromptManager/PromptEditorSheet.css');
  assert.match(css, /\.bb-pm-sheet__header-controls\s*\{\s*display: flex;\s*align-items: center;\s*gap: var\(--bb-space-2\);\s*flex-shrink: 0;/);
  assert.doesNotMatch(css, /:not\(\.has-collapsed-options\) \.bb-pm-sheet__header-controls/);
  assert.doesNotMatch(read('src/app/AppShell/AppShell.jsx'), /promptEditorOpen=/);
  assert.doesNotMatch(read('src/ui/organisms/TopBar/TopBar.jsx'), /promptEditorOpen/);
});

test('prompt dialog retains its target during immediate M3 exit instead of unmounting at close request', () => {
  const shell = read('src/app/AppShell/CenterWorkspaceSheets.jsx');
  assert.match(shell, /useEditorModalPresence\(resolvedEditingPrompt, !isMobile\)/);
  assert.match(shell, /open: Boolean\(resolvedEditingPrompt\)/);
  assert.match(shell, /target=\{visibleEditingPrompt.target\}/);
  const presence = read('src/ui/organisms/EditorModal/useEditorModalPresence.js');
  assert.match(presence, /EDITOR_MODAL_EXIT_MS = 120/);
  assert.match(presence, /clearTimeout\(timer\)/);
  assert.match(read('src/ui/organisms/EditorModal/EditorModal.jsx'), /closeDurationMs=\{EDITOR_MODAL_EXIT_MS\}/);
  const css = read('src/ui/organisms/EditorModal/EditorModal.css');
  assert.match(css, /bb-modal-backdrop-out 120ms cubic-bezier\(0.4, 0, 1, 1\)/);
  assert.match(css, /bb-modal-pop-out 120ms cubic-bezier\(0.4, 0, 1, 1\)/);
  assert.match(read('src/ui/organisms/BottomSheet/useBottomSheetDrag.js'), /isClosing: !open && \(isClosing \|\| rendered\)/);
});

test('inherited delivery hints appear immediately on disabled controls rather than occupying a banner', () => {
  const prompt = read('src/ui/organisms/PromptManager/PromptEditorSheet.jsx');
  assert.doesNotMatch(prompt, /bb-pm-sheet__inherited-banner/);
  assert.equal((prompt.match(/<InheritedControl inherited=\{isInherited\}>/g) || []).length, 4);
  assert.match(prompt, /<Tooltip content=\{INHERITED_DELIVERY_HINT\} disabled=\{!inherited\} delayMs=\{0\}/);
  assert.match(prompt, /tabIndex=\{inherited \? 0 : undefined\}/);
});

test('desktop prompt modal overlays the mounted chat instead of replacing it', () => {
  const shell = read('src/app/AppShell/CenterWorkspaceSheets.jsx');
  const branch = shell.slice(shell.indexOf('let promptOverlay = null;'), shell.indexOf('if (resolvedEditingIntro && matchedActiveCardFull) {'));
  assert.match(branch, /if \(isMobile\) return promptWorkspace/);
  assert.match(branch, /promptOverlay = promptWorkspace/);
  assert.doesNotMatch(branch, /return \(/);
  const chat = shell.slice(shell.indexOf('    <ChatViewport'));
  assert.match(chat, /\/>\s*\{promptOverlay\}\s*\{createCharacterOverlay\}\s*\{personaOverlay\}\s*\{definitionsOverlay\}\s*<\/>/);
  const dismiss = read('src/app/AppShell/useWorkspaceSheetDismiss.js');
  const closePrompt = dismiss.slice(dismiss.indexOf('if (resolvedEditingPrompt) {'), dismiss.indexOf('if (resolvedEditingIntro) {'));
  assert.doesNotMatch(closePrompt, /scrollToChatBottom/);
  assert.match(read('src/ui/organisms/PromptManager/PromptEditorSheet.css'), /\.bb-pm-sheet__header \.bb-pm-sheet__head-main\s*\{\s*align-items: flex-start;\s*text-align: left/);
});