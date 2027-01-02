import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import config from '../vite.config.js';

let server;
let TopBarChatPopover;
let PersonaChip;
let InlineEditableTitle;
let LorebookCardContent;
let LorebookRow;
let Dropdown;
let HelpTooltip;

before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../', import.meta.url)),
    resolve: config.resolve,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
    logLevel: 'error',
  });
  ({ TopBarChatPopover } = await server.ssrLoadModule('/src/features/groups/TopBarChatPopover.jsx'));
  ({ PersonaChip } = await server.ssrLoadModule('/src/ui/molecules/PersonaChip/PersonaChip.jsx'));
  ({ InlineEditableTitle } = await server.ssrLoadModule('/src/ui/molecules/InlineEditableTitle/InlineEditableTitle.jsx'));
  ({ LorebookCardContent, LorebookRow, Dropdown, HelpTooltip } = await server.ssrLoadModule('/src/ui/index.js'));
});
after(async () => { await server?.close(); });

const group = {
  id: 'fixture-group',
  name: 'Roster name',
  scenarioCard: 'scenario.png',
  members: ['alice.png'],
  disabledMembers: [],
};
const cards = [
  { id: 'scenario.png', name: 'Tavern scenario' },
  { id: 'alice.png', name: 'Alice' },
];
const render = (props) => renderToStaticMarkup(React.createElement(TopBarChatPopover, props));

function collect(tree, type) {
  const found = [];
  React.Children.forEach(tree, (node) => {
    if (!React.isValidElement(node)) return;
    if (node.type === type) found.push(node);
    found.push(...collect(node.props.children, type));
  });
  return found;
}

test('solo and group menus display one chat title without a filename subtitle, group chip or portrait stack', () => {
  for (const isGroup of [false, true]) {
    const html = render({
      isGroup,
      group: isGroup ? group : null,
      cards,
      chatTitle: 'Evening adventure',
      chatFile: 'original-branch.jsonl',
      canRenameChat: true,
      onRenameChat() {},
    });
    assert.equal((html.match(/Evening adventure<\//g) || []).length, 1);
    assert.doesNotMatch(html, /original-branch|Roster name|bb-chat-pop__sub|bb-avatar-stack/);
    assert.doesNotMatch(html, />Group<|1 \/ 1|0 \/ 1/);
    assert.match(html, /bb-inline-title__trigger/);
    assert.match(html, /bb-inline-title__icon/);
  }
});

test('chat titles reuse the character sheet inline editor and save without closing or renaming the group', () => {
  const calls = [];
  const tree = TopBarChatPopover({
    isGroup: true,
    group,
    chatTitle: 'Evening adventure',
    canRenameChat: true,
    onClose: () => calls.push('close'),
    onRenameChat: (title) => calls.push(['rename', title]),
    onUpdateGroup: () => calls.push('update-group'),
  });
  const titles = collect(tree, InlineEditableTitle);
  assert.equal(titles.length, 1);
  assert.equal(titles[0].props.value, 'Evening adventure');
  assert.equal(titles[0].props.size, 'lg');
  assert.equal(titles[0].props.editTooltip, 'Rename current chat');
  assert.equal(titles[0].props.disabled, false);
  titles[0].props.onChange('Renamed adventure');
  assert.deepEqual(calls, [['rename', 'Renamed adventure']]);
});

test('read-only, unavailable and saving titles disable editing and filenames provide a single fallback title', () => {
  const html = render({ chatFile: 'Fallback branch.jsonl', canRenameChat: false, onRenameChat() {} });
  assert.match(html, />Fallback branch<\/span>/);
  assert.match(html, /bb-inline-title__trigger[^>]*disabled=""/);
  assert.doesNotMatch(html, /bb-inline-title__icon|Rename current chat|\.jsonl/);
  const missingHandler = render({ chatTitle: 'Unavailable', canRenameChat: true });
  assert.match(missingHandler, /bb-inline-title__trigger[^>]*disabled=""/);
  const saving = render({ canRenameChat: true, savingChatRename: true, onRenameChat() {} });
  assert.match(saving, /bb-inline-title__trigger[^>]*disabled=""/);
});

test('the first metadata item reuses the composer persona chip and opens persona management after closing', () => {
  const calls = [];
  const tree = TopBarChatPopover({
    personaName: 'Morgan',
    personaAvatarUrl: '/fixture-persona.svg',
    onClose: () => calls.push('close'),
    onOpenPersona: () => calls.push('persona'),
  });
  const strip = collect(tree, 'div').find((node) => node.props.className === 'bb-chat-pop__meta-strip');
  const first = React.Children.toArray(strip.props.children)[0];
  assert.equal(first.type, PersonaChip);
  assert.equal(first.props.name, 'Morgan');
  assert.equal(first.props.avatarUrl, '/fixture-persona.svg');
  assert.equal(first.props.disabled, false);
  first.props.onClick();
  assert.deepEqual(calls, ['close', 'persona']);
  const html = render({ personaName: 'Morgan', personaAvatarUrl: '/fixture-persona.svg' });
  assert.match(html, /bb-persona-chip__label/);
  assert.match(html, /src="\/fixture-persona.svg"/);
});

test('scenario rows retain neutral card borders and drag-target feedback without a capacity counter', () => {
  const source = readFileSync(new URL('../src/features/groups/GroupSheet.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/features/groups/GroupSheet.css', import.meta.url), 'utf8');
  assert.match(source, /<SectionHeading title="Scenario" icon="bookOpen" \/>/);
  assert.doesNotMatch(source, /1 \/ 1|0 \/ 1|bb-gs-member-row--scenario/);
  assert.doesNotMatch(css, /\.bb-gs-member-row--scenario/);
  assert.match(css, /\.bb-gs-member-row\s*\{[^}]*border: 1px solid var\(--bb-page-border-subtle/);
  assert.match(css, /\.bb-gs-scenario-block\.is-drop-target\s*\{[^}]*border-color: var\(--md-sys-color-primary\)/);
});

test('selected group lorebooks reuse the Worlds cover and metadata without nested buttons', () => {
  const book = { name: 'Atlas', coverImage: '/atlas.png', entriesCount: 12, totalTokens: 1750, isGlobal: true, isPersonaBound: true };
  const content = renderToStaticMarkup(React.createElement(LorebookCardContent, { book }));
  const libraryRow = renderToStaticMarkup(React.createElement(LorebookRow, { book }));
  const html = render({ isGroup: true, group: { ...group, lorebook: 'Atlas' }, worlds: [book] });
  assert.ok(libraryRow.includes(content));
  assert.ok(html.includes(content));
  assert.match(content, /src="\/atlas.png"/);
  assert.match(content, /12 entries · Persona/);
  assert.match(content, /Estimated lorebook tokens: 1,750/);
  assert.match(content, />Global<\/span>/);
  assert.doesNotMatch(content, /<button/);
});

test('group lorebook cover sources use the same priority as Worlds', () => {
  for (const [book, expected] of [
    [{ coverImage: '/cover.png', thumbnailUrl: '/thumb.png', avatarUrl: '/avatar.png' }, '/cover.png'],
    [{ thumbnailUrl: '/thumb.png', avatarUrl: '/avatar.png' }, '/thumb.png'],
    [{ avatarUrl: '/avatar.png' }, '/avatar.png'],
  ]) {
    const html = render({ isGroup: true, group: { ...group, lorebook: 'Atlas' }, worlds: [{ name: 'Atlas', ...book }] });
    assert.ok(html.includes(`src="${expected}"`));
  }
});

test('missing covers, empty books, string summaries and unlisted selections retain usable cards', () => {
  for (const worlds of [[{ name: 'Atlas', entriesCount: 0, totalTokens: 0 }], [' Atlas '], []]) {
    const html = render({ isGroup: true, group: { ...group, lorebook: 'Atlas' }, worlds });
    assert.match(html, /bb-lorebook-cover-fallback/);
    assert.match(html, /bb-lorebook-row__title" title="Atlas">Atlas<\/span>/);
    assert.match(html, />0 entries<\/span>/);
    assert.doesNotMatch(html, /Estimated lorebook tokens|NaN|<img/);
  }
  const html = render({ isGroup: true, group, worlds: [{ name: 'Atlas', entriesCount: 1 }] });
  assert.match(html, /bb-custom-select-trigger-label">— None —<\/span>/);
  assert.doesNotMatch(html, /bb-lorebook-row__content/);
});

test('shared Worlds content preserves active roles and singular entry metadata', () => {
  const html = renderToStaticMarkup(React.createElement(LorebookCardContent, {
    book: { name: 'Atlas', entriesCount: 1 }, activeRoles: ['Group'],
  }));
  assert.match(html, />1 entry<\/span>/);
  assert.match(html, /bb-lorebook-row__active-badge/);
  assert.match(html, />Active<\/span>/);
});

test('custom dropdown content is opt-in and receives the selected option', () => {
  const option = { value: 'Atlas', label: 'Atlas', book: { name: 'Atlas', entriesCount: 5 } };
  const plain = renderToStaticMarkup(React.createElement(Dropdown, { value: 'Atlas', options: [option], allowStars: false }));
  assert.match(plain, /bb-custom-select-trigger-label">Atlas<\/span>/);
  let selected;
  const custom = renderToStaticMarkup(React.createElement(Dropdown, {
    value: 'Atlas', options: [option], allowStars: false,
    renderTriggerContent: (current) => {
      selected = current;
      return React.createElement(LorebookCardContent, { book: current.book });
    },
  }));
  assert.equal(selected, option);
  assert.match(custom, /bb-lorebook-row__content/);
  assert.match(custom, />5 entries<\/span>/);
});

test('topbar menu uses the full Worlds overview before the abbreviated character-world list', () => {
  const source = readFileSync(new URL('../src/app/AppShell/AppShell.jsx', import.meta.url), 'utf8');
  assert.match(source, /worlds=\{worldsWs\.worlds\.length \? worldsWs\.worlds : characterWs\.worlds \|\| \[\]\}/);
});

test('solo and group metadata strips never include lorebook names or cards', () => {
  for (const isGroup of [false, true]) {
    const tree = TopBarChatPopover({ isGroup, group: { ...group, lorebook: 'Atlas' }, activeChatWorld: 'Atlas', characterLorebook: 'Atlas' });
    const strip = collect(tree, 'div').find((node) => node.props.className === 'bb-chat-pop__meta-strip');
    const html = renderToStaticMarkup(strip);
    assert.doesNotMatch(html, /Atlas|bb-lorebook|bb-chat-pop__meta-pill/);
    assert.match(html, /bb-persona-chip/);
  }
});

test('character-bound lorebooks display full Worlds content in a read-only solo section', () => {
  const book = { name: 'Atlas', coverImage: '/atlas.png', entriesCount: 12, totalTokens: 1750, isGlobal: true, isPersonaBound: true };
  const tree = TopBarChatPopover({ characterLorebook: ' Atlas ', worlds: [book] });
  const section = collect(tree, 'section').find((node) => node.props.className === 'bb-chat-pop__lorebooks');
  const html = renderToStaticMarkup(section);
  assert.ok(html.includes(renderToStaticMarkup(React.createElement(LorebookCardContent, { book }))));
  assert.equal((html.match(/<button/g) || []).length, 1);
  assert.match(html, /aria-label="About chat lorebooks"/);
  assert.doesNotMatch(html, /bb-custom-select|aria-haspopup|unlink|combobox|listbox/);
  const help = collect(section, HelpTooltip)[0];
  assert.match(help.props.content, /changed on the character description page/);
});

test('solo lorebooks deduplicate bindings and retain distinct current-chat books', () => {
  const same = render({ characterLorebook: ' Atlas ', activeChatWorld: 'Atlas', worlds: ['Atlas'] });
  assert.equal((same.match(/bb-chat-pop__lorebook-card/g) || []).length, 1);
  const distinct = render({ characterLorebook: 'Atlas', activeChatWorld: 'Other book' });
  assert.equal((distinct.match(/bb-chat-pop__lorebook-card/g) || []).length, 2);
  assert.match(distinct, /title="Atlas"/);
  assert.match(distinct, /title="Other book"/);
});

test('solo lorebooks use placeholders for unlisted books and omit the section when unbound', () => {
  for (const worlds of [[], ['Atlas'], [{ name: 'Atlas', entriesCount: 0, totalTokens: 0 }]]) {
    const html = render({ characterLorebook: 'Atlas', worlds });
    assert.match(html, /bb-lorebook-cover-fallback/);
    assert.match(html, />0 entries<\/span>/);
    assert.doesNotMatch(html, /Estimated lorebook tokens/);
  }
  assert.doesNotMatch(render({ characterLorebook: ' ', activeChatWorld: '' }), /bb-chat-pop__lorebooks/);
  assert.doesNotMatch(render({ isGroup: true, group, characterLorebook: 'Atlas', activeChatWorld: 'Atlas' }), /bb-chat-pop__lorebooks/);
});

test('topbar resolves character lorebook from the matching full card or its library summary', () => {
  const source = readFileSync(new URL('../src/app/AppShell/AppShell.jsx', import.meta.url), 'utf8');
  assert.match(source, /topBarChatCardId = chat\.committedChatCardId \|\| characterWs\.selectedCardId/);
  assert.match(source, /characterWs\.activeCardFull\?\.avatar === topBarChatCardId/);
  assert.match(source, /characterLorebook=\{topBarChatCharacter\?\.extensions\?\.world \?\? topBarChatCharacter\?\.primaryWorld \?\? ''\}/);
});