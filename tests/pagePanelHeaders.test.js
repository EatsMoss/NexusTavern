import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('desktop page headers reuse the UI-kit header and semantic edge-to-edge divider', () => {
  const header = source('ui/molecules/PanelScreenHeader/PanelScreenHeader.jsx');
  const css = source('ui/molecules/PanelScreenHeader/PanelScreenHeader.css');
  assert.match(header, /fullBleed && <Divider fullBleed/);
  assert.match(source('ui/atoms/Divider/Divider.jsx'), /<hr /);
  assert.match(css, /\.bb-panel-screen-header--page\s*\{[^}]*border-bottom: none;[^}]*animation: none;/);
  assert.match(header, /count !== null && <Badge counter size="sm" mono/);
  assert.match(source('ui/tokens/AtomsMoleculesShowcase.jsx'), /title="Characters"\s+count=\{24\}\s+variant="page"\s+fullBleed/);
});

test('subscreen headers omit the bottom border and do not add a divider by default', () => {
  const header = source('ui/molecules/PanelScreenHeader/PanelScreenHeader.jsx');
  const css = source('ui/molecules/PanelScreenHeader/PanelScreenHeader.css');
  assert.match(css, /\.bb-panel-screen-header--subscreen\s*\{[^}]*border-bottom: none;/);
  assert.match(header, /variant = 'subscreen',\s+fullBleed = false,/);
});

test('subscreen headers have equal vertical padding without changing page headers', () => {
  const css = source('ui/molecules/PanelScreenHeader/PanelScreenHeader.css');
  assert.match(css, /\.bb-panel-screen-header--subscreen\s*\{[^}]*padding: 8px 0;/);
  assert.match(css, /\.bb-panel-screen-header--page\s*\{[^}]*padding: 2px 0;/);
});

test('desktop page actions and counts reuse existing components without mobile relocation', () => {
  const characters = source('features/characters/CharacterTome.jsx');
  const chats = source('ui/organisms/TimelineBranchList/TimelineBranchList.jsx');
  const worlds = source('features/worlds/JournalHubView.jsx');
  const prompts = source('ui/organisms/PresetVaultInspector/PresetVaultInspector.jsx');
  assert.match(characters, /!isMobile && \(\s*<PanelScreenHeader title="Characters" count=\{cards\?\.length \|\| 0\} variant="page" fullBleed actions=\{primaryActions\}/);
  assert.match(characters, /isMobile && <div className="bb-char-tome__create-actions">\{primaryActions\}/);
  assert.match(chats, /!isMobile && \(\s*<PanelScreenHeader\s+title="Chats"\s+variant="page"\s+actions=\{pageActions\}/);
  assert.match(chats, /isMobile && pageActions/);
  const chatActions = chats.slice(chats.indexOf('const pageActions ='), chats.indexOf('  return (', chats.indexOf('const pageActions =')));
  assert.equal((chatActions.match(/<Button/g) || []).length, 2);
  assert.equal((chatActions.match(/<KebabMenu/g) || []).length, 1);
  assert.match(chats, /id: 'import-chats'/);
  assert.match(worlds, /isMobile \? pageActions : \(\s*<PanelScreenHeader title="Worlds" count=\{worlds.length\} variant="page" fullBleed actions=/);
  assert.match(prompts, /!isMobile && <PanelScreenHeader title="Prompt Presets" count=\{currentList.length\}\s+variant="page" fullBleed actions=/);
  const libraryActions = prompts.slice(prompts.indexOf('<PanelScreenHeader title="Prompt Presets"'), prompts.indexOf('{(loadingPreset || savingPreset)'));
  assert.deepEqual([...libraryActions.matchAll(/icon="([^"]+)"/g)].map((match) => match[1]), ['fileImport', 'plus']);
  assert.match(libraryActions, /id: 'export-all-presets'/);
  assert.match(libraryActions, /setCreateEmptyPresetMode\(true\)/);
  assert.doesNotMatch(prompts, /const pageActions =|\.\.\.\(isMobile \? \[\{\s*id: 'import'/);
  assert.match(prompts, /id: 'import'/);
  assert.match(prompts, /id: 'export'/);
  const presetActions = prompts.slice(prompts.indexOf('triggerAction={'), prompts.indexOf('renderTriggerTail='));
  assert.match(presetActions, /icon="save"/);
  assert.match(presetActions, /<KebabMenu size="md" items=\{manageMenuItems\}/);
  assert.doesNotMatch(presetActions, /isMobile \?/);
  assert.doesNotMatch(prompts, /label="Chat Completion Presets"|labelMeta=/);
  assert.match(characters, /id: 'export-all-characters'/);
  assert.match(worlds, /id: 'export-all-lorebooks'/);
});

test('chats search sits between edge-to-edge dividers above the character heading', () => {
  const chats = source('ui/organisms/TimelineBranchList/TimelineBranchList.jsx');
  const header = chats.slice(chats.indexOf('<div className="bb-tl-branch-list__header">'), chats.indexOf('<div className="bb-tl-branch-list__stage">'));
  assert.ok(header.indexOf('<Divider fullBleed />') < header.indexOf('<SearchInput'));
  assert.ok(header.indexOf('<SearchInput') < header.lastIndexOf('<Divider fullBleed />'));
  assert.ok(header.lastIndexOf('<Divider fullBleed />') < header.indexOf('className="bb-tl-branch-list__char-name"'));
  assert.equal((header.match(/<Divider/g) || []).length, 2);
  assert.match(source('ui/organisms/TimelineBranchList/TimelineBranchList.css'), /\.bb-tl-branch-list__char-name\s*\{[^}]*color: var\(--bb-ink-heading, var\(--md-sys-color-on-surface\)\);/);
});

test('chats header shows icon counters for all chat files and timelines without the old summary', () => {
  const chats = source('ui/organisms/TimelineBranchList/TimelineBranchList.jsx');
  assert.match(chats, /const totalChatFilesCount = Array\.isArray\(chats\) \? chats.length : 0;/);
  assert.match(chats, /const totalTimelines = forest.groups.length;/);
  assert.match(chats, /<Badge counter size="sm" mono icon="comments"[^>]*>\s*\{totalChatFilesCount\}/);
  assert.match(chats, /<Badge counter size="sm" mono icon="timeline"[^>]*>\s*\{totalTimelines\}/);
  assert.doesNotMatch(chats, /totalEndpoints|bb-tl-branch-list__subtitle|active branches/);
});

test('multi-select sits to the right of the character name, not beside search', () => {
  const chats = source('ui/organisms/TimelineBranchList/TimelineBranchList.jsx');
  const searchStart = chats.indexOf('<div className="bb-tl-branch-list__search-row">');
  const searchRow = chats.slice(searchStart, chats.indexOf('<Divider fullBleed />', searchStart));
  assert.match(searchRow, /<SearchInput/);
  assert.doesNotMatch(searchRow, /IconToggleButton/);
  const titleRow = chats.slice(chats.indexOf('<div className="bb-tl-branch-list__title-row">'), chats.indexOf('<div className="bb-tl-branch-list__stage">'));
  assert.match(titleRow, /bb-tl-branch-list__char-name[\s\S]*bb-tl-branch-list__title-actions[\s\S]*<IconToggleButton/);
  assert.match(titleRow, /active=\{multiSelectActive\}/);
  assert.match(titleRow, /onToggle=\{handleToggleMultiSelectMode\}/);
  assert.match(titleRow, /allVisibleRowFiles.length > 0 \|\| multiSelectActive/);
  assert.match(source('ui/organisms/TimelineBranchList/TimelineBranchList.css'), /\.bb-tl-branch-list__title-actions,[\s\S]*?flex-shrink: 0;/);
});

test('characters and chats share the standard token-driven search input', () => {
  assert.match(source('features/characters/CharacterTome.jsx'), /<SearchInput\s+size="md"/);
  assert.match(source('ui/organisms/TimelineBranchList/TimelineBranchList.jsx'), /<SearchInput[\s\S]*?size="md"/);
  const css = source('ui/atoms/Input/Input.css');
  const searchStyle = css.match(/\.bb-m3-search \.bb-m3-input\s*\{([^}]+)\}/)[1];
  for (const token of ['height', 'radius', 'font-size', 'padding-start', 'padding-end']) {
    assert.ok(searchStyle.includes(`var(--bb-search-${token})`));
    assert.ok(source('styles/tokens.css').includes(`--bb-search-${token}:`));
  }
});

test('all page headers begin at the same desktop panel inset, including split characters', () => {
  const layout = source('ui/layouts/WorkspaceLayout/WorkspaceLayout.css');
  assert.match(layout, /\.bb-tome__body:has\(\.bb-panel-screen-header--page\)\s*\{[^}]*padding-top: 0;/);
  assert.match(layout, /\.bb-tome--frameless \.bb-tome__body:has\(\.bb-panel-screen-header--page\)\s*\{[^}]*padding-top: 10px;/);
  assert.match(source('features/characters/CharacterTome.css'), /\.bb-char-tome--split-windows \.bb-char-tome__top-chrome\s*\{[^}]*--bb-divider-inset: 12px;[^}]*padding-top: 0;/);
  assert.match(source('features/worlds/JournalTomePanel.css'), /\.bb-journal-tome__scroll\s*\{[^}]*width: calc[^}]*padding-top: 0;/);
});

test('desktop divider gutters extend the viewport instead of clipping at content padding', () => {
  const layout = source('ui/layouts/WorkspaceLayout/WorkspaceLayout.css');
  assert.match(layout, /\.bb-app-shell:not\(\.bb-app-shell--compact\) \.bb-tome__body:has\(\.bb-panel-screen-header--page\)\s*\{[^}]*width: calc\(100% \+ 2 \* var\(--bb-divider-inset\)\);[^}]*padding-inline: var\(--bb-divider-inset\);/);
  assert.match(layout, /\.bb-tome--frameless \.bb-tome__body:has\(\.bb-panel-screen-header--page\)\s*\{[^}]*width: 100%;[^}]*margin-inline: 0;/);
  assert.match(source('features/worlds/JournalTomePanel.css'), /\.bb-app-shell:not\(\.bb-app-shell--compact\) \.bb-journal-tome__scroll\s*\{[^}]*width: calc\(100% \+ 2 \* var\(--bb-divider-inset, 12px\)\);/);
});