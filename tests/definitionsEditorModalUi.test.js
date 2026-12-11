import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Definitions modal tabs fit their grid column with the shared right gutter', () => {
  const css = read('src/features/characters/CharacterSheet/CharacterSheet.css');
  const rule = css.match(/\.bb-definitions-editor > \.bb-cs-tabs\s*\{([^}]+)\}/)?.[1];
  assert.ok(rule);
  assert.match(rule, /width: auto;/);
  assert.match(rule, /margin-right: var\(--bb-space-4\);/);
  assert.match(rule, /min-width: 0;/);
});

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
  assert.match(header, /bb-definitions-editor__aside/);
  assert.match(header, /bb-definitions-editor__identity/);
  assert.match(header, /bb-definitions-editor__icon-badge/);
  assert.match(header, /onChange=\{onChangeSubtitle\}/);
  assert.match(header, /onToggleExpand && !editorLayout/);
  assert.match(css, /grid-template-columns: calc\(120px \+ 2 \* var\(--bb-space-4\)\) minmax\(0, 1fr\)/);
  assert.match(css, /\.bb-definitions-editor__aside\s*\{[\s\S]*?grid-row: 2 \/ 5/);
  assert.match(css, /\.bb-definitions-editor__identity\s*\{[\s\S]*?grid-row: 2/);
  assert.match(css, /\.bb-definitions-editor \.bb-definitions-editor__unsaved-bar\s*\{\s*position: static/);
  assert.match(read('src/app/AppShell/CenterWorkspaceSheets.jsx'), /editorLayout=\{!isMobile\}/);
});

test('Definitions opens Advanced from a header button while retaining the mobile tab and back control', () => {
  const sheet = read('src/features/characters/CharacterSheet/CharacterSheet.jsx');
  const header = read('src/features/characters/CharacterSheet/CharacterSheetHeader.jsx');
  const tabs = sheet.slice(sheet.indexOf('const tabs = compactMode'), sheet.indexOf('const isAdvancedView'));
  assert.match(tabs, /const tabs = compactMode\s*\?/);
  assert.match(tabs, /\{ id: 'advanced', label: 'Advanced' \}/);
  assert.match(sheet, /\{resolvedSheetTab === 'advanced' && \(compactMode \|\| editorLayout\) && \(/);
  assert.match(sheet, /onExitAdvanced=\{\(\) => setSheetTab\('description'\)\}/);
  assert.match(sheet, /onOpenAdvanced=\{editorLayout \? \(\) => setSheetTab\('advanced'\) : compactMode \? onOpenAdvanced : undefined\}/);
  assert.match(sheet, /isAdvancedActive=\{\(compactMode \|\| editorLayout\) && resolvedSheetTab === 'advanced'\}/);
  const back = header.slice(header.indexOf('{isAdvancedActive && ('), header.indexOf('bb-definitions-editor__icon-badge'));
  assert.match(back, /icon="arrowLeft"/);
  assert.match(back, /onClick=\{onExitAdvanced\}/);
  assert.match(header, /Advanced Definitions/);
  assert.doesNotMatch(header, /PanelScreenHeader/);
});

test('Definitions places the portrait gallery in the identity area above the tabs without a scrolling portrait sidebar', () => {
  const header = read('src/features/characters/CharacterSheet/CharacterSheetHeader.jsx');
  const sheet = read('src/features/characters/CharacterSheet/CharacterSheet.jsx');
  const css = read('src/features/characters/CharacterSheet/CharacterSheet.css');
  const aside = header.slice(header.indexOf('<aside'), header.indexOf('</aside>'));
  assert.match(aside, /\{portrait\}/);
  assert.doesNotMatch(aside, /portraitGallery/);
  assert.match(header, /className="bb-definitions-editor__identity">\s*\{name\}\s*\{subtitle\}\s*\{portraitGallery\}/);
  assert.match(sheet, /\{sheetHeader\}\s*\{!isAdvancedView && sheetTabs\}/);
  const asideStyles = css.slice(css.indexOf('.bb-definitions-editor__aside {'), css.indexOf('.bb-character-sheet.bb-definitions-editor .bb-definitions-editor__aside'));
  assert.doesNotMatch(asideStyles, /overflow/);
  assert.match(css, /\.bb-definitions-editor__identity \.bb-cs-gallery\s*\{[^}]*min-width: 0/);
});

test('Definitions modal actions place favorite and Advanced before New Chat', () => {
  const header = read('src/features/characters/CharacterSheet/CharacterSheetHeader.jsx');
  const actions = header.slice(header.indexOf('<div className="bb-definitions-editor__actions">'), header.indexOf('</header>', header.indexOf('<div className="bb-definitions-editor__actions">')));
  assert.ok(actions.indexOf('{favoriteButton}') < actions.indexOf('onClick={onOpenAdvanced}'));
  assert.ok(actions.indexOf('onClick={onOpenAdvanced}') < actions.indexOf('onClick={() => onStartNewChat?.()}'));
  assert.match(actions, /active=\{isAdvancedActive\}/);
});