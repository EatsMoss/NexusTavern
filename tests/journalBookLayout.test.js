import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('lorebook page layout', () => {
  const page = read('src/features/worlds/JournalBookView.jsx');

  it('wires bulk strategies, owner-scoped editor actions and guarded Inspector navigation', () => {
    const workspace = read('src/features/worlds/useWorldsWorkspace.js');
    const tome = read('src/features/worlds/JournalTomePanel.jsx');
    const sheets = read('src/app/AppShell/CenterWorkspaceSheets.jsx');
    assert.match(page, /onBulkSetEntriesStrategy\?\.\(selectedUids, strategy\)/);
    assert.match(tome, /onBulkSetEntriesStrategy=\{handleBulkSetEntriesStrategy\}/);
    assert.match(read('src/app/AppShell/LoreSettingsContent.jsx'), /handleOpenInspectorEntry\(item, onOpenBeforeLoreEditor\)/);
    assert.match(sheets, /handleEditorEntryAction\('duplicate', target\)/);
    assert.match(sheets, /handleEditorEntryAction\('delete', target\)/);
    const actions = workspace.slice(workspace.indexOf('const handleEditorEntryAction'), workspace.indexOf('const handleTransferEntries'));
    assert.match(actions, /handleDuplicateEntry\(target.entry.uid, target.bookName\)/);
    assert.match(actions, /handleDeleteEntries\(\[target.entry.uid\], target.bookName\)/);
    assert.match(actions, /runWithWorkspaceUnsavedGuard\(proceed, \{ targetKind: 'loreEntry' \}\)/);
    assert.match(actions, /runWithWorkspaceUnsavedGuard\(proceed\)/);
    assert.match(actions, /fetchWorldBook\(item.book\)/);
    assert.match(actions, /if \(!entry\) throw new Error/);
  });

  it('keeps the sticky book header, global switch and character bindings above the full-width search', () => {
    const scrollStart = page.indexOf('<OverlayScrollArea');
    const toolbarStart = page.indexOf('className="bb-journal-book__toolbar"');
    const head = page.slice(scrollStart, toolbarStart);
    assert.match(head, /bb-journal-book__sticky-bar/);
    assert.match(head, /<PanelScreenHeader/);
    assert.doesNotMatch(head, /aria-label="New entry"/);
    assert.match(head, /<KebabMenu/);
    assert.match(head, /inlineLabel=\{<Icon name="globe" size=\{16\} \/>\}/);
    assert.doesNotMatch(head, /inlineLabel="Global"/);
    assert.equal((page.match(/title="Enable this lorebook globally across all chats"/g) || []).length, 1);
    assert.match(read('src/features/chat/ChatComposer.jsx'), /id: 'web-search',\s+icon: webSearchMode === 'custom' \? 'link' : 'globe'/);
    assert.match(head, /globally across all chats/);
    assert.match(head, /checked=\{isGlobal\}/);
    assert.match(head, /<CharacterBindingBar/);
    assert.equal((head.match(/<Divider fullBleed \/>/g) || []).length, 3);
    assert.doesNotMatch(head, /<SearchInput/);
    const css = read('src/features/worlds/JournalTomePanel.css');
    assert.match(css, /\.bb-journal-book__sticky-bar\s*\{[^}]*position: sticky;[^}]*top: 8px;/);
    assert.match(css, /\.bb-journal-book__sticky-bar\.is-stuck\s*\{[^}]*box-shadow: var\(--md-sys-elevation-3\);/);
    assert.match(head, /className="bb-journal-book__bindings"/);
    assert.match(head, /<JournalBookEmbeddingStatus/);
    assert.doesNotMatch(head, /<SettingsCard|<SettingsGroup/);
    assert.match(page, /<CharacterBindingBar\s+inline\s+entityLabel="lorebook"\s+entityName=\{[^\n]+\}\s+description=""\s+showAvatarStack/);
    assert.match(page, /<OverlayScrollArea\s+className="bb-journal-book__entries-scroll-wrap"/);
    assert.match(css, /\.bb-journal-book__search\s*\{\s*width: 100%;/);
  });

  it('shows bound avatars immediately before the link action in prompts and lorebooks without header descriptions', () => {
    const binding = read('src/ui/molecules/CharacterBindingBar/CharacterBindingBar.jsx');
    const presets = read('src/ui/organisms/PresetVaultInspector/PresetVaultInspector.jsx');
    assert.match(presets, /<CharacterBindingBar\s+inline\s+entityName=\{currentSelectedName\}\s+description=""\s+showAvatarStack/);
    const inline = binding.slice(binding.indexOf('if (inline) {'), binding.indexOf('<SettingsExpander'));
    assert.match(inline, /<AvatarStack size=\{28\} maxVisible=\{4\}/);
    assert.match(inline, /avatarUrl: ch.thumbnailUrl \|\| ch.avatarUrl \|\| null/);
    assert.ok(inline.indexOf('<AvatarStack') < inline.indexOf('className="bb-char-bind-inline__current"'));
    assert.match(binding, /showAvatarStack = false/);
    assert.match(binding, /showAvatarStack && linkedCharacters.length > 0/);
    assert.match(binding, /<AvatarStack\s+size=\{24\}\s+maxVisible=\{3\}/);
    assert.match(binding, /avatarUrl: character.thumbnailUrl \|\| character.avatarUrl \|\| null/);
    const actions = binding.slice(binding.indexOf('actions={'));
    assert.ok(actions.indexOf('<AvatarStack') < actions.indexOf('icon="link"'));
    assert.match(actions, /<\/AvatarStack>|\/>\s*\)}\s*\{hasRealActive &&/);
  });

  it('opens the existing floating selection menu with its current public props', () => {
    assert.match(page, /<MultiSelectBar\s+open=\{multiSelect\}/);
    assert.match(page, /totalSelectable=\{filteredEntries.length\}/);
    assert.match(page, /onClose=\{\(\) => \{\s+setMultiSelect\(false\);/);
    assert.doesNotMatch(page, /totalCount=|onExit=/);
    const barStart = page.indexOf('<MultiSelectBar');
    assert.ok(page.indexOf('</OverlayScrollArea>') < barStart);
    const binding = read('src/ui/molecules/CharacterBindingBar/CharacterBindingBar.jsx');
    assert.match(binding, /description=\{description\}/);
    assert.doesNotMatch(binding, /description=\{subtitleText\}/);
  });

  it('reuses secondary library tabs and places selection next to the entries counter', () => {
    assert.match(page, /id: 'constant', label: 'Permanent'/);
    assert.match(page, /<BookmarkRibbons\s+tabs=\{ENTRY_FILTERS\}\s+variant="secondary"\s+ariaLabel="Lorebook entry filters"/);
    const tabs = page.slice(page.indexOf('<BookmarkRibbons'), page.indexOf('/>', page.indexOf('<BookmarkRibbons')));
    assert.doesNotMatch(tabs, /scrollable/);
    assert.doesNotMatch(page, /FilterChipStrip/);
    assert.match(page, /<SectionHeading as="h2" title="Lorebook Entries" icon="bookOpen">\s+<Badge counter size="sm" mono>/);
    assert.match(page, /<IconToggleButton\s+variant="ghost"\s+icon="selectAll"/);
    assert.match(page, /onToggle=\{\(next\) => \{\s+setMultiSelect\(next\);\s+setSelectedUids\(\[\]\);/);
  });

  it('keeps selection by the entries heading and creation actions in the footer dock', () => {
    const header = page.slice(page.indexOf('<PanelScreenHeader'), page.indexOf('className="bb-journal-book__toolbar"'));
    assert.doesNotMatch(header, /id: 'new-section'|id: 'new-entry-folder'/);
    const actions = page.slice(page.indexOf('className="bb-journal-book__entries-actions"'), page.indexOf('className="bb-journal-book__entries-list"'));
    assert.equal((actions.match(/<IconToggleButton/g) || []).length, 1);
    assert.match(actions, /icon="selectAll"/);
    const footer = page.slice(page.indexOf('className="bb-journal-book__footer"'), page.indexOf('{multiSelect && ('));
    assert.equal((footer.match(/<Button/g) || []).length, 3);
    assert.ok(footer.indexOf('icon="bookmark"') < footer.indexOf('icon="folderPlus"'));
    assert.ok(footer.indexOf('icon="folderPlus"') < footer.indexOf('icon="plusSquare"'));
    assert.match(footer, /aria-label="New section"\s+onClick=\{\(\) => onOpenCreateSection\?\.\(\)\}/);
    assert.match(footer, /aria-label="New entry folder"\s+onClick=\{\(\) => onOpenCreateFolder\?\.\(\)\}/);
  });

  it('keeps open-book dividers within an edge-to-edge viewport instead of clipping a shifted viewport', () => {
    const css = read('src/features/worlds/JournalTomePanel.css');
    assert.match(css, /\.bb-app-shell \.bb-journal-tome__scroll\.is-scroll-disabled\s*\{\s*width: 100%;\s*margin-inline: 0;/);
    assert.match(css, /\.bb-app-shell--compact \.bb-mobile-pane:has\(\.bb-journal-book\)\s*\{\s*padding-inline: 0;/);
    assert.equal((page.match(/<Divider fullBleed \/>/g) || []).length, 4);
    assert.doesNotMatch(page, /<Divider \/>/);
  });

  it('extends the open book through desktop page gutters and removes borders duplicating explicit dividers', () => {
    const css = read('src/features/worlds/JournalTomePanel.css');
    assert.match(css, /\.bb-tome__body:has\(\.bb-journal-book\)\s*\{\s*--bb-divider-inset: 12px;\s*width: calc\(100% \+ 2 \* var\(--bb-divider-inset\)\);\s*margin-inline: calc\(-1 \* var\(--bb-divider-inset\)\);\s*padding-inline: 0;/);
    assert.match(css, /\.bb-journal-book__bindings \.bb-char-bind-bar,\s*\.bb-journal-book__toolbar > \.bb-m3-tabs\s*\{\s*border-bottom: none;/);
    const header = page.slice(page.indexOf('<PanelScreenHeader'), page.indexOf('<Divider fullBleed'));
    assert.doesNotMatch(header, /\sfullBleed/);
  });

  it('keeps Global in the header and stacks bindings and index with their divider', () => {
    assert.match(page, /className="bb-journal-book__bindings"/);
    assert.doesNotMatch(page, /bb-journal-book__enable-row/);
    const css = read('src/features/worlds/JournalTomePanel.css');
    assert.match(css, /\.bb-journal-book__bindings\s*\{[^}]*flex-direction: column;/);
    assert.match(css, /\.bb-journal-book__bindings\s*\{[^}]*gap: var\(--bb-space-2, 8px\);/);
    assert.match(css, /\.bb-journal-book__bindings > \.bb-journal-index\s*\{[^}]*padding-block: 4px;/);
    const bindings = page.slice(page.indexOf('className="bb-journal-book__bindings"'), page.indexOf('className="bb-journal-book__toolbar"'));
    assert.doesNotMatch(bindings, /<Switch/);
    assert.match(bindings, /<\/CharacterBindingBar>|\/>\s*<Divider fullBleed \/>\s*<JournalBookEmbeddingStatus/);
  });

  it('scrolls the whole open book page while pinning the top save bar and bottom creation dock', () => {
    const scrollStart = page.indexOf('<OverlayScrollArea');
    const scrollEnd = page.indexOf('</OverlayScrollArea>', scrollStart);
    const scrollContent = page.slice(scrollStart, scrollEnd);
    assert.match(scrollContent, /<PanelScreenHeader/);
    assert.match(scrollContent, /<CharacterBindingBar/);
    assert.match(scrollContent, /<SearchInput/);
    assert.match(scrollContent, /<BookmarkRibbons/);
    assert.match(scrollContent, /<JournalEntryTree/);
    assert.match(scrollContent, /bb-journal-book__footer/);
    const css = read('src/features/worlds/JournalTomePanel.css');
    assert.match(css, /\.bb-journal-book__footer\s*\{[^}]*position: sticky;[^}]*bottom: 0;[^}]*margin-top: auto;/);
    const presetCss = read('src/ui/organisms/PresetVaultInspector/PresetVaultInspector.css');
    assert.match(presetCss, /\.bb-preset-sticky-bar\s*\{[^}]*position: sticky;[^}]*top: 8px;/);
    assert.match(presetCss, /\.bb-preset-sticky-bar\.is-stuck\s*\{[^}]*box-shadow: var\(--md-sys-elevation-3\);/);
  });

  it('connects the reusable binding picker to arbitrary character bindings', () => {
    const panel = read('src/features/worlds/JournalTomePanel.jsx');
    const shell = read('src/app/AppShell/JournalTomeContent.jsx');
    const workspace = read('src/features/characters/useCharacterBindings.js');
    assert.match(panel, /availableCharacters=\{cards\}/);
    assert.match(panel, /onToggleBindCharacter\?\.\(avatar, selectedBookName, true\)/);
    assert.match(panel, /onToggleBindCharacter\?\.\(avatar, selectedBookName, false\)/);
    assert.match(shell, /handleToggleWorldOnCharacter\(avatar, worldName, nextBound\)/);
    assert.match(workspace, /await fetchCharacterCard\(avatar\)/);
    assert.match(workspace, /await updateCharacterLoreBindings\(avatar, payload\)/);
    assert.match(workspace, /updated && activeCardFull\?\.avatar === avatar/);
  });

  it('removes the tester and its unused preview plumbing without removing the generation scanner', () => {
    for (const path of [
      'src/features/worlds/JournalBookView.jsx',
      'src/features/worlds/JournalTomePanel.jsx',
      'src/features/worlds/useWorldsWorkspace.js',
      'src/core/worlds/worldsApi.js',
      'server/routes/worlds.js',
    ]) {
      assert.doesNotMatch(read(path), /LiveScanTester|liveScanResult|scanningPreview|scan-preview|testWorldScanOnServer/);
    }
    assert.match(read('server/services/worldInfoScanner.js'), /runWorldInfoEngine/);
  });
});