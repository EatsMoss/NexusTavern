import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { formatCompactTokens } from '../src/ui/molecules/TokenCountChip/tokenCountMath.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('counter badges reduce opacity by 35% through one shared theme-independent token', async () => {
  const [tokens, badge, css, chips, manager, managerCss, showcase] = await Promise.all([
    read('src/styles/tokens.css'),
    read('src/ui/atoms/Badge/Badge.jsx'),
    read('src/ui/atoms/Badge/Badge.css'),
    read('src/ui/molecules/TokenCountChip/TokenCountChip.jsx'),
    read('src/ui/organisms/PromptManager/PromptManager.jsx'),
    read('src/ui/organisms/PromptManager/PromptManager.css'),
    read('src/ui/tokens/AtomsMoleculesShowcase.jsx'),
  ]);
  assert.equal((tokens.match(/--bb-counter-chip-opacity:/g) || []).length, 1);
  assert.match(tokens, /--bb-counter-chip-opacity: 0\.65;/);
  assert.match(badge, /counter = false/);
  assert.match(badge, /counter \? 'bb-m3-badge--counter' : ''/);
  assert.match(css, /\.bb-m3-badge--counter\s*\{\s*opacity: var\(--bb-counter-chip-opacity\);/);
  assert.match(css, /opacity: calc\(0\.52 \* var\(--bb-counter-chip-opacity\)\);/);
  assert.equal((chips.match(/<Badge[^>]*\bcounter\b/g) || []).length, 2);
  assert.equal((manager.match(/<Badge counter size="sm" mono/g) || []).length, 6);
  assert.match(managerCss, /\.bb-pm-tokens-raw\s*\{[^}]*opacity: calc\(0\.62 \* var\(--bb-counter-chip-opacity\)\);/);
  assert.match(showcase, /<Badge counter mono icon="comments">12 chats/);
  assert.match(showcase, /<Badge counter mono muted>0 items/);
});

test('custom counter pills use the same opacity token and preserve their existing muted states', async () => {
  const counters = [
    ['src/ui/atoms/TagChip/TagChip.css', 'bb-tag-chip__count'],
    ['src/ui/molecules/CharacterCardRow/CharacterCardRow.css', 'bb-char-row__chats-pill'],
    ['src/ui/molecules/Dropdown/Dropdown.css', 'bb-custom-select-trigger-count'],
    ['src/ui/molecules/FilterChipStrip/FilterChipStrip.css', 'bb-filter-chip-strip__count'],
    ['src/ui/molecules/FolderTile/FolderTile.css', 'bb-folder-tile__count'],
    ['src/ui/organisms/ConsoleDrawer/ConsoleDrawer.css', 'bb-console-drawer__count'],
    ['src/ui/organisms/MultiSelectBar/MultiSelectBar.css', 'bb-m3-multiselect-bar__badge'],
    ['src/ui/organisms/ChatMessageCard/ChatMessageCard.css', 'bb-chat-msg-card__pill--tokens'],
    ['src/ui/organisms/ChatMessageCard/ChatMessageCard.css', 'bb-chat-msg-card__pill--timer'],
  ];
  await Promise.all(counters.map(async ([path, selector]) => {
    assert.match(await read(path), new RegExp(`\\.${selector}\\s*\\{[^}]*opacity: var\\(--bb-counter-chip-opacity\\);`), path);
  }));
  assert.match(await read('src/ui/molecules/CharacterCardRow/CharacterCardRow.css'), /\.bb-char-row__chats-pill\.is-zero\s*\{\s*opacity: calc\(0\.62 \* var\(--bb-counter-chip-opacity\)\);/);
  assert.match(await read('src/ui/organisms/ChatMessageCard/ChatMessageCard.css'), /\.bb-chat-msg-card__lore-badge\s*\{[^}]*opacity: calc\(0\.92 \* var\(--bb-counter-chip-opacity\)\);/);
});

test('token stack glyph uses two circular layers and counter icon sizing leaves other badges unchanged', async () => {
  const [icons, badge] = await Promise.all([
    read('src/ui/atoms/Icon/Icon.jsx'),
    read('src/ui/atoms/Badge/Badge.jsx'),
  ]);
  assert.match(icons, /tokenStack:\s*\(\s*<g fill="currentColor">\s*<path d="M8\.67 6\.01A7 7[\s\S]*?<circle cx="9" cy="15" r="7"/);
  assert.match(badge, /size=\{iconSize \?\? \(size === 'md' \? 13 : size === 'xs' \? 10 : 11\)\}/);
});

test('counter chips reuse the Chats badge atom with icons, exact accessible values and compact numbers', async () => {
  const [chips, css, exports, showcase] = await Promise.all([
    read('src/ui/molecules/TokenCountChip/TokenCountChip.jsx'),
    read('src/ui/molecules/TokenCountChip/TokenCountChip.css'),
    read('src/ui/index.js'),
    read('src/ui/tokens/AtomsMoleculesShowcase.jsx'),
  ]);
  assert.match(chips, /icon = 'tokenStack'/);
  assert.equal((chips.match(/iconSize=\{11 \* 1\.15\}/g) || []).length, 2);
  assert.match(chips, /<Badge size="sm" mono counter icon="font"/);
  assert.match(chips, /title=\{tooltip\} aria-label=\{tooltip\}/);
  assert.match(chips, /toLocaleString\('en-US'\)/);
  assert.match(chips, /\{prefix\}\{formatCompactTokens\(count\)\}/);
  assert.match(css, /flex-shrink: 0/);
  assert.doesNotMatch(css, /font-size:|height:|background:|border-radius:/);
  assert.match(exports, /TokenCountChip, CharacterCountChip/);
  assert.match(showcase, /<CharacterCountChip count=\{0\}/);
  assert.equal(formatCompactTokens(0), '0');
  assert.equal(formatCompactTokens(48), '48');
  assert.equal(formatCompactTokens(12480), '12.5k');
});

test('every MarkdownEditor uses aligned character/token chips without the old plain counter', async () => {
  const [editor, css, persona] = await Promise.all([
    read('src/ui/organisms/MarkdownEditor/MarkdownEditor.jsx'),
    read('src/ui/organisms/MarkdownEditor/MarkdownEditor.css'),
    read('src/features/personas/PersonaSheet.jsx'),
  ]);
  assert.match(editor, /<CharacterCountChip count=\{strValue.length\}/);
  assert.match(editor, /<TokenCountChip tokens=\{approxTokens\} prefix="~"/);
  assert.doesNotMatch(editor, /chars •|alignItems: 'baseline'/);
  assert.match(css, /\.bb-md-editor-head__meta\s*\{[^}]*flex-wrap: wrap;[^}]*align-items: center;/);
  assert.match(css, /\.bb-md-editor-counter\s*\{[^}]*align-items: center;/);
  assert.doesNotMatch(persona, /bb-persona-sheet__token-pill/);
});

test('cards align token chips with titles and keep permanent-token counts without warnings', async () => {
  const [intro, lorebook, entry, character, groups, intros] = await Promise.all([
    read('src/ui/molecules/IntroCard/IntroCard.jsx'),
    read('src/ui/molecules/LorebookCard/LorebookCard.jsx'),
    read('src/ui/molecules/LoreEntryRow/LoreEntryRow.jsx'),
    read('src/features/characters/CharacterSheet/CharacterSheetHeader.jsx'),
    read('src/ui/molecules/SettingsCard/SettingsCard.jsx'),
    read('src/features/characters/CharacterSheet/IntrosTab.jsx'),
  ]);
  assert.ok(intro.indexOf('<TokenCountChip') < intro.indexOf('</header>'));
  assert.ok(lorebook.indexOf('<TokenCountChip') < lorebook.indexOf('className="bb-lorebook-row__meta"'));
  assert.ok(entry.indexOf('<TokenCountChip') < entry.indexOf('className="bb-lore-row__sub"'));
  assert.match(character, /tokens=\{tokenStats.permanent\} icon="pin" label="Permanent prompt tokens"/);
  assert.doesNotMatch(character, /isHighPermanent|High permanent token count|specBadge|CCv3|hasCcv3Chunk/);
  assert.match(groups, /<SectionHeading title=\{title\} icon=\{icon\}>\{badge\}<\/SectionHeading>/);
  assert.match(intros, /<TokenCountChip tokens=\{avgTokens\}/);
});

test('Prompt Manager keeps row token badges text-only and sizes raw/history columns to their contents', async () => {
  const [manager, css] = await Promise.all([
    read('src/ui/organisms/PromptManager/PromptManager.jsx'),
    read('src/ui/organisms/PromptManager/PromptManager.css'),
  ]);
  assert.match(manager, /<Badge counter size="sm" mono className="bb-pm-tokens"/);
  assert.match(manager, /<Badge counter size="sm" mono className="bb-pm-tokens-raw"/);
  assert.doesNotMatch(manager, /<Badge[^>]*icon="tokenStack"/);
  assert.match(manager, /<TokenCountChip tokens=\{totalEnabledTokens\}/);
  assert.match(manager, /triggerClassName="bb-pm-tokens-raw-slot"/);
  assert.match(css, /\.bb-pm-cols:has\(\.bb-pm-tokens-raw\)\s*\{\s*grid-template-columns: max-content max-content 36px;/);
  assert.match(css, /\.bb-pm-tokens-raw-slot\s*\{\s*grid-column: 1;/);
  assert.doesNotMatch(css, /\.bb-pm-tokens-raw\s*\{[^}]*grid-column:/);
  assert.match(css, /grid-template-columns: var\(--bb-pm-copy-width\) var\(--bb-pm-unlink-width\) max-content 36px;/);
  assert.match(css, /\.bb-pm-tokens-raw \.bb-m3-badge__label\s*\{\s*text-decoration: line-through;/);
});

test('character greetings show a count chip and keep editing without the removed footer actions', async () => {
  const [intros, card, css, showcase] = await Promise.all([
    read('src/features/characters/CharacterSheet/IntrosTab.jsx'),
    read('src/ui/molecules/IntroCard/IntroCard.jsx'),
    read('src/ui/molecules/IntroCard/IntroCard.css'),
    read('src/ui/tokens/AtomsMoleculesShowcase.jsx'),
  ]);
  assert.match(intros, /title="Character Greetings"/);
  assert.match(intros, /<Badge counter size="sm" mono title="Character greetings count">\{standardTexts.length\}<\/Badge>/);
  assert.match(intros, /<TokenCountChip tokens=\{avgTokens\}/);
  assert.doesNotMatch(intros, /#1 is default opening message|Character Greetings \(|onStartChatWithIntro|onStartChat=/);
  assert.doesNotMatch(card, /bb-intro-card__footer|bb-intro-card__actions-left|onStartChat|Start Chat|icon="edit"/);
  assert.doesNotMatch(css, /bb-intro-card__footer|bb-intro-card__actions-left/);
  assert.match(card, /id: 'edit',[\s\S]*?onClick: onEdit/);
  assert.match(card, /className=\{`bb-intro-card__preview [\s\S]*?onEdit\?\.\(\)/);
  assert.match(intros, /onOpenIntroEditor\?\.\(\{ cardId, kind: 'standard', index: idx \}\)/);
  assert.match(intros, /onOpenIntroEditor\?\.\(\{ cardId, kind: 'group', index: idx \}\)/);
  assert.doesNotMatch(showcase, /onStartChat=\{\(\) => setSelectedDemoIntroIdx/);
});

test('personality removes only the Core Persona heading while preserving both editors', async () => {
  const advanced = await read('src/features/characters/CharacterSheet/AdvancedDefinitionsPanel.jsx');
  const personality = advanced.slice(advanced.indexOf("{activeTab === 'personality'"), advanced.indexOf("{activeTab === 'examples'"));
  assert.doesNotMatch(personality, /Core Persona & Scenario/);
  assert.match(personality, /<SettingsGroup surface="plain">/);
  assert.match(personality, /label="Personality Summary"[\s\S]*?onChangeCardField\?\.\(\{ personality: val \}\)/);
  assert.match(personality, /label="Scenario & Circumstances"[\s\S]*?onChangeCardField\?\.\(\{ scenario: val \}\)/);
  assert.match(personality, /title="Group Chat Behavior" icon="users"/);
});