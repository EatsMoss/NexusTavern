import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');

test('section headings use the chars type role and share a theme-aware text/icon color', async () => {
  const [component, css, exports, sandbox] = await Promise.all([
    read('src/ui/molecules/SectionHeading/SectionHeading.jsx'),
    read('src/ui/molecules/SectionHeading/SectionHeading.css'),
    read('src/ui/index.js'),
    read('src/ui/tokens/TokenSandbox.jsx'),
  ]);
  assert.match(component, /icon = 'folder'/);
  assert.match(component, /icon !== false && <Icon/);
  assert.match(component, /size=\{13\}/);
  assert.match(component, /as: Component = 'span'/);
  assert.match(component, /\{children\}/);
  assert.match(css, /font-size: var\(--bb-t3-size\)/);
  assert.match(css, /\.bb-section-heading\s*\{[^}]*color: var\(--md-sys-color-primary\)/);
  assert.match(css, /\.bb-section-heading__icon\s*\{[^}]*color: inherit/);
  assert.doesNotMatch(css, /--bb-ink-heading/);
  assert.match(css, /text-overflow: ellipsis/);
  assert.match(css, /flex-shrink: 0/);
  assert.doesNotMatch(css, /@media|#[a-f\d]{3,8}\b|font-size: \d/i);
  assert.match(exports, /export \{ SectionHeading \}/);
  assert.match(sandbox, /<SectionHeading title="Starred" icon="star"/);
  assert.match(sandbox, /<SettingsGroup title="Scope & Samplers" icon="sliders"/);
});

test('section containers share the title without changing individual setting labels', async () => {
  const [groups, folder, folderCss, expander, samplers] = await Promise.all([
    read('src/ui/molecules/SettingsCard/SettingsCard.jsx'),
    read('src/ui/molecules/FolderCard/FolderCard.jsx'),
    read('src/ui/molecules/FolderCard/FolderCard.css'),
    read('src/ui/molecules/SettingsCard/SettingsExpander.jsx'),
    read('src/ui/organisms/PresetVaultInspector/PresetSamplersTab.jsx'),
  ]);
  assert.match(groups, /<SectionHeading title=\{title\} icon=\{icon \|\| false\}/);
  assert.match(groups, /<span className="bb-settings-card__title">\{title\}<\/span>/);
  assert.match(folder, /<SectionHeading as="h3" title=\{title\} icon=\{icon\}/);
  assert.doesNotMatch(folderCss, /\.bb-m3-folder__title\s*\{|\.bb-m3-folder__icon\s*\{/);
  assert.match(expander, /sectionHeading = false/);
  const samplersHeader = samplers.slice(samplers.indexOf('<SettingsExpander'), samplers.indexOf('{oaiData._nexus_has_proxy_password'));
  assert.match(samplersHeader, /title="Samplers & Context"\s+className="bb-samplers-context"\s+defaultOpen=\{defaultOpen\}/);
  assert.doesNotMatch(samplersHeader, /sectionHeading|\bicon=|\bdescription=/);
  assert.match(samplersHeader, /<Badge counter variant="neutral" size="sm" mono>/);
});

test('library and character section headings preserve counts and semantic levels', async () => {
  const [pinned, gallery, hub, book] = await Promise.all([
    read('src/features/characters/PinnedSection.jsx'),
    read('src/features/characters/CharacterGallery.jsx'),
    read('src/features/worlds/JournalHubView.jsx'),
    read('src/features/worlds/JournalBookView.jsx'),
  ]);
  assert.match(pinned, /<SectionHeading title="Starred" icon="star">/);
  assert.match(gallery, /<SectionHeading title=\{sectionLabel\} icon=\{sectionIcon\}>/);
  assert.match(hub, /<SectionHeading icon="bookAtlas" title=\{`All Lorebooks/);
  assert.match(book, /<SectionHeading as="h2" title="Lorebook Entries" icon="bookOpen">/);
  assert.match(book, /<TokenCountChip tokens=\{enabledTokens\}/);
});

test('Definitions and Advanced editor headings opt into the shared title without changing other labels', async () => {
  const [editor, description, sheet, advanced, sandbox] = await Promise.all([
    read('src/ui/organisms/MarkdownEditor/MarkdownEditor.jsx'),
    read('src/features/characters/CharacterSheet/DescriptionTab.jsx'),
    read('src/features/characters/CharacterSheet/CharacterSheet.jsx'),
    read('src/features/characters/CharacterSheet/AdvancedDefinitionsPanel.jsx'),
    read('src/ui/tokens/TokenSandbox.jsx'),
  ]);
  assert.match(editor, /labelIcon = ''/);
  assert.match(editor, /<SectionHeading title=\{label\} icon=\{labelIcon\}/);
  assert.match(editor, /<span className="bb-md-editor-label">\{label\}<\/span>/);
  assert.match(description, /label="Character Description"\s+labelIcon="addressCard"/);
  assert.match(sheet, /label="Creator's Notes"\s+labelIcon="paragraph"/);
  for (const block of advanced.matchAll(/<MarkdownEditor\b[\s\S]*?label="[^"]+"\s+labelIcon="[^"]+"/g)) {
    assert.match(block[0], /labelIcon=/);
  }
  assert.equal((advanced.match(/<MarkdownEditor\b/g) || []).length, 6);
  assert.equal((advanced.match(/labelIcon=/g) || []).length, 6);
  assert.match(sandbox, /<MarkdownEditor label="Character Description" labelIcon="addressCard"/);
});