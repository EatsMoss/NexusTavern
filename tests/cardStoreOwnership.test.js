import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import * as store from '../server/services/cardStore.js';
import * as cache from '../server/services/cardIndexCache.js';
import * as settings from '../server/services/userSettingsStore.js';
import * as cards from '../server/services/characterCardFiles.js';
import { ensureUserDirectories } from '../server/utils/paths.js';

after(() => store.cancelScheduledPersistentIndexSave());

test('cardStore preserves its public export surface and the canonical service identities', () => {
  assert.deepEqual(Object.keys(store).sort(), [
    'CHARACTERS_DIR', 'CHATS_DIR', 'SETTINGS_FILE_PATH', 'USER_AVATARS_DIR', 'applyGalleryPortraitAsMainAvatar',
    'backupOriginalCardPortraitIfNeeded', 'cancelScheduledPersistentIndexSave', 'convertCharacterCardToPersona',
    'createCharacterCard', 'createPersona', 'deleteCharacterCards', 'deletePersona', 'duplicateCharacterCard', 'duplicatePersona',
    'exportCharacterCard', 'exportCharacterCardsZip', 'flushPersistentIndexCache', 'getCharacterChatStats', 'getFullCharacterCard',
    'hydratePersistentIndexSnapshot', 'importCharacterCards', 'importEmbeddedTagsForCard', 'invalidateCardStoreCaches',
    'invalidateChatFolderCacheByChatFile', 'listCharacterCards', 'listCharacterWorldRefsSync', 'listPersonas',
    'loadCharacterCardByFilename', 'readUserSettings', 'replaceCharacterCardAvatar', 'replaceCharacterCardFromFile',
    'saveCharacterCard', 'savePersona', 'selectActivePersona', 'serializePersistentIndexSnapshot', 'uploadPersonaAvatar',
    'withUserSettingsLock', 'writeUserSettings',
  ].sort());
  assert.equal(store.getFullCharacterCard, cards.getFullCharacterCard);
  assert.equal(store.serializePersistentIndexSnapshot, cache.serializePersistentIndexSnapshot);
  assert.equal(store.invalidateChatFolderCacheByChatFile, cache.invalidateChatFolderCacheByChatFile);
  assert.equal(store.withUserSettingsLock, settings.withUserSettingsLock);
});

test('creation and import share filename allocation, recover after failure and retain native extensions', async (t) => {
  ensureUserDirectories();
  const rename = fs.rename;
  const failure = t.mock.method(fs, 'rename', (from, to, callback) => {
    if (path.basename(to).startsWith('Failed allocation')) return callback(Object.assign(new Error('Injected allocation failure'), { code: 'ENOSPC' }));
    return rename(from, to, callback);
  });
  await assert.rejects(cards.writeNewCharacterFile('Failed allocation', '.json', '{}'), { code: 'ENOSPC' });
  failure.mock.restore();
  const name = 'H4 Shared Allocation';
  const [first, second, imported] = await Promise.all([
    store.createCharacterCard({ fields: { name, description: 'First', extensions: { custom: { kept: true } } } }),
    store.createCharacterCard({ fields: { name, description: 'Second' } }),
    store.importCharacterCards([{ fileName: 'import.json', jsonPayload: { name, description: 'Imported' } }]),
  ]);
  assert.deepEqual(new Set([first.avatar, second.avatar, imported[0].avatar]), new Set([`${name}.json`, `${name}_1.json`, `${name}_2.json`]));
  assert.equal(store.getFullCharacterCard(first.avatar).description, 'First');
  await Promise.all([store.saveCharacterCard(first.avatar, { description: 'Edited' }), store.saveCharacterCard(first.avatar, { scenario: 'Concurrent' })]);
  const final = store.getFullCharacterCard(first.avatar);
  assert.equal(final.description, 'Edited');
  assert.equal(final.scenario, 'Concurrent');
  assert.deepEqual(final.extensions.custom, { kept: true });
  assert.equal(cache.serializePersistentIndexSnapshot().cards[first.avatar].core.name, name);
  const listed = await store.listCharacterCards();
  assert.equal(listed.filter((card) => [first.avatar, second.avatar, imported[0].avatar].includes(card.avatar)).length, 3);
});

test('settings facade and direct owner serialize reentrant concurrent changes without lost fields', async () => {
  ensureUserDirectories();
  await store.writeUserSettings({ username: 'Fixture', custom: { preserved: true } });
  await Promise.all([
    store.withUserSettingsLock(async () => {
      const value = store.readUserSettings();
      await new Promise((resolve) => setTimeout(resolve, 10));
      value.a = true;
      await settings.withUserSettingsLock(() => settings.writeUserSettings(value));
    }),
    settings.withUserSettingsLock(async () => {
      const value = settings.readUserSettings(); value.b = true;
      await store.writeUserSettings(value);
    }),
  ]);
  const persisted = JSON.parse(fs.readFileSync(path.resolve(store.SETTINGS_FILE_PATH), 'utf8'));
  assert.equal(persisted.a && persisted.b, true);
  assert.deepEqual(persisted.custom, { preserved: true });
});