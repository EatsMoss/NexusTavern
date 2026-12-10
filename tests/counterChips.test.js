import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { formatCompactTokens } from '../src/ui/molecules/TokenCountChip/tokenCountMath.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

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
  assert.match(chips, /<Badge size="sm" mono icon="font"/);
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

test('cards align token chips with titles and preserve permanent-token warnings', async () => {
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
  assert.match(character, /tokens=\{tokenStats.permanent\} icon=\{isHighPermanent \? 'warning' : 'pin'\}/);
  assert.match(character, /variant=\{isHighPermanent \? 'warning' : 'neutral'\}/);
  assert.match(groups, /<SectionHeading title=\{title\} icon=\{icon\}>\{badge\}<\/SectionHeading>/);
  assert.match(intros, /badge=\{<TokenCountChip tokens=\{avgTokens\}/);
});

test('Prompt Manager uses icon badges without clipping them to the old text-only token column', async () => {
  const [manager, css] = await Promise.all([
    read('src/ui/organisms/PromptManager/PromptManager.jsx'),
    read('src/ui/organisms/PromptManager/PromptManager.css'),
  ]);
  assert.match(manager, /<Badge size="sm" mono icon="tokenStack" iconSize=\{11 \* 1\.15\} className="bb-pm-tokens"/);
  assert.match(manager, /<Badge size="sm" mono icon="tokenStack" iconSize=\{11 \* 1\.15\} className="bb-pm-tokens-raw"/);
  assert.match(css, /grid-template-columns: var\(--bb-pm-copy-width\) var\(--bb-pm-unlink-width\) max-content 36px;/);
  assert.match(css, /\.bb-pm-tokens-raw \.bb-m3-badge__label\s*\{\s*text-decoration: line-through;/);
});