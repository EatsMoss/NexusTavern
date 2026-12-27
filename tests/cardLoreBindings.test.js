import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { mergeCardLoreBindings } from '../src/core/cards/cardLoreBindings.js';
import { buildCharacterSheetSharedProps } from '../src/app/AppShell/buildCharacterSheetSharedProps.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('persisted lore bindings clear primary world without overwriting local card edits', () => {
  const local = { avatar: 'Alice.png', description: 'Unsaved description',
    extensions: { world: 'Old World', custom: { pending: true } }, auxWorlds: ['Old Aux'] };
  const saved = { avatar: 'Alice.png', description: 'Old description', extensions: { custom: 'Old' }, auxWorlds: ['New Aux'] };
  const merged = mergeCardLoreBindings(local, saved);
  assert.equal(merged.description, local.description);
  assert.deepEqual(merged.extensions.custom, { pending: true });
  assert.equal(merged.extensions.world, '');
  assert.deepEqual(merged.auxWorlds, ['New Aux']);
  assert.equal(local.extensions.world, 'Old World');
  assert.equal(mergeCardLoreBindings(local, { ...saved, avatar: 'Bob.png' }), local);
  assert.equal(mergeCardLoreBindings(null, saved), null);
});

test('server clears primary world with an explicit extension override rather than a deleted merge key', () => {
  const route = read('server/routes/characters.js');
  const section = route.slice(route.indexOf("charactersRouter.put('/:avatar/lore-bindings'"), route.indexOf("charactersRouter.post('/:avatar/import-embedded-lore'"));
  assert.match(section, /extensions: \{ world: cleanPrimary \}/);
  assert.doesNotMatch(section, /delete nextExtensions.world/);
  const store = read('server/services/characterCardFiles.js');
  assert.match(store, /extensions: \{\s*\.\.\.\(current.extensions \|\| \{\}\),\s*\.\.\.\(cardUpdates.extensions \|\| \{\}\)/);
  const current = { world: 'Old World', custom: 42 };
  assert.deepEqual({ ...current, world: '' }, { world: '', custom: 42 });
});

test('auxiliary updates remove only the current card storage aliases', () => {
  const server = read('server/services/worldBindingsStore.js');
  assert.match(server, /!matchesCharacterStorageName\(item.name, safeAvatar\)/);
  assert.doesNotMatch(server, /item.name !== card.name/);
  assert.match(server, /if \(!card\) throw new Error/);
});

test('links has explicit primary/chat unlink controls and prevents overlapping auxiliary edits', () => {
  const page = read('src/features/characters/CharacterSheet/LinksBindingsTab.jsx');
  assert.match(page, /title="Unlink primary lorebook"[\s\S]*onChangePrimaryWorld\?\.\(''\)/);
  assert.match(page, /title="Unlink chat lorebook"[\s\S]*onChangeChatWorld\?\.\(''\)/);
  assert.match(page, /onRemove=\{busyAction \? undefined : \(\) => onRemoveAuxWorld/);
  const workspace = read('src/features/characters/useCharacterBindings.js');
  assert.match(workspace, /setCleanCardSnapshot\(serializeCardEditableSnapshot\(clean\)\)/);
  assert.match(workspace, /selectedCardIdRef.current !== savedCard.avatar/);
  const extraction = workspace.slice(workspace.indexOf('const handleImportEmbeddedLoreOnActiveCard'), workspace.indexOf('return {', workspace.indexOf('const handleImportEmbeddedLoreOnActiveCard')));
  assert.match(extraction, /applySavedLoreBindings\(res.card\)/);
  assert.doesNotMatch(extraction, /commitLoadedActiveCard\(res.card\)/);
});

test('links callbacks refresh world binding displays after each mutation', async () => {
  const calls = [];
  const props = buildCharacterSheetSharedProps({
    characterWs: {
      selectedCardId: 'Alice.png', hasActiveCharacter: true,
      activeCardFull: { avatar: 'Alice.png', auxWorlds: ['Aux'] },
      handleChangePrimaryWorld: async (name) => calls.push(['primary', name]),
      handleUpdateAuxWorlds: async (books) => calls.push(['aux', books]),
      handleImportEmbeddedLoreOnActiveCard: async () => ({ worldName: 'Extracted' }),
    },
    personasWs: { personas: [] }, presets: { presetCategoryMeta: { openai: {} } }, chat: {},
    onRefreshWorlds: async () => calls.push(['refresh']),
  }).linksProps;
  await props.onChangePrimaryWorld('');
  await props.onAddAuxWorld('Another');
  await props.onRemoveAuxWorld('Aux');
  await props.onImportEmbeddedLore();
  assert.deepEqual(calls, [
    ['primary', ''], ['refresh'], ['aux', ['Aux', 'Another']], ['refresh'],
    ['aux', []], ['refresh'], ['refresh'],
  ]);
});

test('chat lore display changes only after successful metadata persistence', () => {
  const workspace = read('src/features/chat/useChatTimelines.js');
  const handler = workspace.slice(workspace.indexOf('const handleChangeActiveChatWorld'), workspace.indexOf('const handleSelectTimelineMessage'));
  assert.ok(handler.indexOf('await updateChatMetadata') < handler.indexOf('setActiveChatWorld(clean)'));
  assert.match(handler, /world_info: clean \|\| null/);
});

test('lorebook heading shows the shared token chip immediately after entry count', () => {
  const page = read('src/features/worlds/JournalBookView.jsx');
  assert.match(page, /entry.disable \? 0 : estimateLoreTokens\(entry.content\)/);
  assert.match(page, /filteredEntries.length\} \/ \$\{entries.length\}[\s\S]*<\/Badge>\s*<TokenCountChip tokens=\{enabledTokens\} variant="tonal"/);
});