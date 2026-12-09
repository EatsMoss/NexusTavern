import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { encodePngChunks, readCardFromPngBuffer } from '../server/services/pngCardCodec.js';
import zlib from 'node:zlib';
import {
  matchesCharacterStorageName,
  matchesCharacterConnection,
  findCharacterLoreBinding,
} from '../server/services/characterIdentity.js';

test('character bindings use storage identity and prioritize explicit identifiers', () => {
  assert.equal(matchesCharacterStorageName('Люся', 'Люся_1.png'), false);
  assert.equal(matchesCharacterStorageName('Люся_1', 'Люся_1.png'), true);
  assert.equal(matchesCharacterStorageName('Люся_1.png', 'Люся_1.png'), true);
  assert.equal(matchesCharacterStorageName('', ''), false);
  assert.equal(matchesCharacterConnection({ id: 'Люся.png', name: 'Люся' }, 'Люся_1.png'), false);
  assert.equal(matchesCharacterConnection({ avatar: 'Люся.png', name: 'Люся_1' }, 'Люся_1.png'), false);
  assert.equal(matchesCharacterConnection({ id: 'Люся_1', name: 'Люся' }, 'Люся_1.png'), true);
  assert.equal(matchesCharacterConnection({ name: 'Люся_1' }, 'Люся_1.png'), true);
  const exact = { name: 'Люся_1.png', extraBooks: ['Exact'] };
  assert.equal(findCharacterLoreBinding([
    { name: 'Люся', extraBooks: ['Other Lucy'] },
    { name: 'Люся_1', extraBooks: ['Alias'] }, exact,
  ], 'Люся_1.png'), exact);
});

function portrait() {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return encodePngChunks([
    { type: 'IHDR', data: ihdr },
    { type: 'IDAT', data: zlib.deflateSync(Buffer.from([0, 255, 128, 64, 255])) },
    { type: 'IEND', data: Buffer.alloc(0) },
  ]);
}

test('character storage identity is independent of display names', async (t) => {
  // Run the real store against a disposable workspace, never against user data.
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-character-identity-'));
  const workspace = fileURLToPath(new URL('../', import.meta.url));
  let store;
  t.after(async () => {
    store?.cancelScheduledPersistentIndexSave();
    await fs.rm(root, { recursive: true, force: true });
  });
  await Promise.all([
    fs.cp(path.join(workspace, 'server'), path.join(root, 'server'), { recursive: true }),
    fs.cp(path.join(workspace, 'src', 'core'), path.join(root, 'src', 'core'), { recursive: true }),
    fs.writeFile(path.join(root, 'package.json'), '{"type":"module"}'),
    fs.symlink(path.join(workspace, 'node_modules'), path.join(root, 'node_modules'), 'junction'),
  ]);
  const paths = await import(pathToFileURL(path.join(root, 'server', 'utils', 'paths.js')));
  paths.ensureUserDirectories();
  store = await import(pathToFileURL(path.join(root, 'server', 'services', 'cardStore.js')));
  const { resolveCharacterChatDir } = await import(
    pathToFileURL(path.join(root, 'server', 'services', 'chatJsonlCodec.js'))
  );
  const { resolveCharacterAuxWorlds, updateCharacterAuxWorlds } = await import(
    pathToFileURL(path.join(root, 'server', 'services', 'worldBindingsStore.js'))
  );
  const name = 'Люся';
  const first = await store.createCharacterCard({ fields: { name, description: 'First Lucy' } });
  const second = await store.createCharacterCard({
    avatarBase64: portrait().toString('base64'), fields: { name, description: 'Second Lucy' },
  });
  assert.equal(first.avatar, 'Люся.json');
  assert.equal(second.avatar, 'Люся_1.png');
  assert.equal(first.name, name);
  assert.equal(second.name, name);

  await t.test('same-name cards retain separate fields and chat histories', async () => {
    const firstDir = resolveCharacterChatDir(first.avatar);
    await fs.writeFile(path.join(firstDir.dirPath, 'first.jsonl'), [
      JSON.stringify({ character_name: name, chat_metadata: {} }),
      JSON.stringify({ name, is_user: false, mes: 'Private first chat' }),
    ].join('\n'));
    assert.equal(store.getFullCharacterCard(first.avatar).chatStats.chatsCount, 1);
    assert.equal(store.getFullCharacterCard(second.avatar).chatStats.chatsCount, 0);
    assert.equal(resolveCharacterChatDir(second.avatar).chatFolder, 'Люся_1');
    await store.saveCharacterCard(second.avatar, { description: 'Edited second Lucy' });
    assert.equal(store.getFullCharacterCard(first.avatar).description, 'First Lucy');
    assert.equal(store.getFullCharacterCard(second.avatar).description, 'Edited second Lucy');
    const summaries = await store.listCharacterCards();
    assert.equal(summaries.find((card) => card.avatar === first.avatar).chatsCount, 1);
    assert.equal(summaries.find((card) => card.avatar === second.avatar).chatsCount, 0);
  });

  await t.test('single export uses display names; ZIP uses storage names without changing payload names', () => {
    assert.equal(store.exportCharacterCard(first.avatar, 'json').fileName, 'Люся.json');
    const png = store.exportCharacterCard(second.avatar);
    assert.equal(png.fileName, 'Люся.png');
    assert.equal(readCardFromPngBuffer(png.buffer, png.fileName).name, name);
    const json = store.exportCharacterCard(second.avatar, 'json');
    assert.equal(json.fileName, 'Люся.json');
    assert.equal(JSON.parse(json.buffer.toString()).data.name, name);
    const zip = store.exportCharacterCardsZip([first.avatar, second.avatar], 'json');
    assert.equal(zip.count, 2);
    assert.ok(zip.buffer.includes(Buffer.from('Люся.json')));
    assert.ok(zip.buffer.includes(Buffer.from('Люся_1.json')));
  });

  await t.test('concurrent creation and import never overwrite same-name cards', async () => {
    const created = await Promise.all(Array.from({ length: 4 }, (_, index) =>
      store.createCharacterCard({ fields: { name, description: `Concurrent ${index}` } })
    ));
    assert.equal(new Set(created.map((card) => card.avatar)).size, 4);
    created.forEach((card, index) => {
      assert.equal(card.description, `Concurrent ${index}`);
      assert.equal(card.name, name);
    });
    const imported = await store.importCharacterCards([
      { fileName: 'Люся.json', jsonPayload: { name, description: 'Imported Lucy' } },
    ]);
    assert.equal(imported.length, 1);
    assert.equal(imported[0].name, name);
    assert.equal(imported[0].description, 'Imported Lucy');
    assert.ok(!created.some((card) => card.avatar === imported[0].avatar));
  });

  await t.test('auxiliary lorebooks remain isolated when an imported binding uses the first storage stem', async () => {
    const settings = store.readUserSettings();
    settings.world_info = { charLore: [{ name, extraBooks: ['First lorebook'] }] };
    await store.writeUserSettings(settings);
    assert.deepEqual(store.getFullCharacterCard(first.avatar).auxWorlds, ['First lorebook']);
    assert.deepEqual(store.getFullCharacterCard(second.avatar).auxWorlds, []);
    assert.deepEqual(resolveCharacterAuxWorlds(second.avatar), []);
    await updateCharacterAuxWorlds(second.avatar, ['Second lorebook']);
    assert.deepEqual(store.getFullCharacterCard(first.avatar).auxWorlds, ['First lorebook']);
    assert.deepEqual(resolveCharacterAuxWorlds(second.avatar), ['Second lorebook']);
    await updateCharacterAuxWorlds(second.avatar, []);
    assert.deepEqual(resolveCharacterAuxWorlds(first.avatar), ['First lorebook']);
    assert.deepEqual(store.getFullCharacterCard(second.avatar).auxWorlds, []);
  });

  await t.test('duplicating a card copies fields but not its chat directory', async () => {
    const duplicate = await store.duplicateCharacterCard(first.avatar);
    assert.notEqual(duplicate.avatar, first.avatar);
    assert.equal(duplicate.name, name);
    assert.equal(duplicate.description, 'First Lucy');
    assert.equal(duplicate.chatStats.chatsCount, 0);
    await store.deleteCharacterCards([duplicate.avatar]);
    assert.equal(store.getFullCharacterCard(first.avatar).chatStats.chatsCount, 1);
  });

  await t.test('deleting one card cannot remove another or reattach its history by display name', async () => {
    await store.deleteCharacterCards([first.avatar], { deleteChats: false });
    assert.equal(store.getFullCharacterCard(first.avatar), null);
    assert.equal(store.getFullCharacterCard(second.avatar).chatStats.chatsCount, 0);
    assert.equal(resolveCharacterChatDir(second.avatar).chatFolder, 'Люся_1');
    const summaries = await store.listCharacterCards();
    assert.equal(summaries.find((card) => card.avatar === second.avatar).chatsCount, 0);
    const replacement = await store.createCharacterCard({ fields: { name } });
    assert.notEqual(replacement.avatar, first.avatar);
    assert.equal(replacement.chatStats.chatsCount, 0);
    await store.deleteCharacterCards([second.avatar]);
    assert.equal(await fs.readFile(path.join(store.CHATS_DIR, 'Люся', 'first.jsonl'), 'utf8')
      .then((text) => text.includes('Private first chat')), true);
    assert.ok(store.getFullCharacterCard(replacement.avatar));
  });
});