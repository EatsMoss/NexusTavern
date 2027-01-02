import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DEFAULT_USER_DIR } from '../server/utils/paths.js';
import { GROUPS_DIR, createGroup, getGroupById, updateGroup } from '../server/services/groupStore.js';
import { createNewGroupChat, patchChatMetadata } from '../server/services/chatMutations.js';
import {
  GROUP_CHATS_DIR,
  invalidateChatFileCache,
  listGroupChatsById,
  readParsedJsonlChat,
  writeParsedJsonlChat,
} from '../server/services/chatJsonlCodec.js';

async function createFixture({ scenarioName = '', chats = [], chatId = '' } = {}) {
  const id = `group_creation_${randomUUID()}`;
  const scenarioCard = scenarioName ? `${id}.json` : '';
  await fs.mkdir(GROUPS_DIR, { recursive: true });
  await fs.mkdir(GROUP_CHATS_DIR, { recursive: true });
  if (scenarioCard) {
    const charactersDir = path.join(DEFAULT_USER_DIR, 'characters');
    await fs.mkdir(charactersDir, { recursive: true });
    await fs.writeFile(path.join(charactersDir, scenarioCard), JSON.stringify({
      name: scenarioName, first_mes: 'Welcome to the scene.',
    }));
  }
  await fs.writeFile(path.join(GROUPS_DIR, `${id}.json`), JSON.stringify({
    id, name: 'Fixture roster', members: [], scenario_card: scenarioCard, chats, chat_id: chatId,
  }));
  return id;
}

function assertTitle(chat, expected) {
  assert.equal(chat.found, true);
  assert.equal(chat.chatMetadata.chat_title, expected);
  assert.equal(chat.chatMetadata.timeline_title, expected);
  const header = readParsedJsonlChat(path.join(GROUP_CHATS_DIR, chat.fileName)).header;
  assert.equal(header.chat_metadata.chat_title, expected);
  assert.equal(header.chat_metadata.timeline_title, expected);
}

test('new group chats persist sequential scenario titles and register each history', async () => {
  const id = await createFixture({ scenarioName: 'Таверна' });
  for (const number of [1, 2, 3]) {
    const chat = await createNewGroupChat(id);
    const expected = `Таверна group #${number}`;
    assertTitle(chat, expected);
    assert.equal(chat.fileName, `${expected}.jsonl`);
    assert.equal(chat.messages[0].mes, 'Welcome to the scene.');
  }
  const group = getGroupById(id);
  assert.equal(group.chatId, 'Таверна group #3');
  assert.equal(group.chats.length, 3);
  assert.equal(group.name, 'Fixture roster');
  const catalog = listGroupChatsById(id);
  assert.equal(catalog.totalChats, 3);
  assert.deepEqual(catalog.chats.map((chat) => chat.chatTitle).sort(), [
    'Таверна group #1', 'Таверна group #2', 'Таверна group #3',
  ]);
});

test('the first history of a newly created group starts at #1 despite its reserved chat ID', async () => {
  const group = await createGroup({ members: ['member.png'] });
  assert.equal(group.chatId, group.id);
  assertTitle(await createNewGroupChat(group.id), 'group #1');
  assertTitle(await createNewGroupChat(group.id), 'group #2');
});

test('groups without scenarios start at #1 independently and never overwrite shared filenames', async () => {
  const firstId = await createFixture();
  const secondId = await createFixture();
  const first = await createNewGroupChat(firstId);
  const firstPath = path.join(GROUP_CHATS_DIR, first.fileName);
  const original = await fs.readFile(firstPath, 'utf8');
  const second = await createNewGroupChat(secondId);
  assertTitle(first, 'group #1');
  assertTitle(second, 'group #1');
  assert.notEqual(second.fileName, first.fileName);
  assert.equal(await fs.readFile(firstPath, 'utf8'), original);
  assertTitle(await createNewGroupChat(firstId), 'group #2');
  assertTitle(await createNewGroupChat(secondId), 'group #2');
});

test('concurrent new chats for the same group receive distinct sequential numbers', async () => {
  const id = await createFixture({ scenarioName: 'Concurrent scene' });
  const chats = await Promise.all(Array.from({ length: 4 }, () => createNewGroupChat(id)));
  assert.equal(new Set(chats.map((chat) => chat.fileName)).size, 4);
  assert.deepEqual(chats.map((chat) => chat.chatMetadata.chat_title).sort(), [
    'Concurrent scene group #1', 'Concurrent scene group #2',
    'Concurrent scene group #3', 'Concurrent scene group #4',
  ]);
  assert.equal(getGroupById(id).chats.length, 4);
});

test('numbering continues after manual renames, deleted histories and a scenario change', async () => {
  const id = await createFixture({ scenarioName: 'Original scene' });
  const first = await createNewGroupChat(id);
  await patchChatMetadata(id, first.fileName, { chat_title: 'Manual title', chat_title_source: 'manual' }, true);
  assertTitle(await createNewGroupChat(id), 'Original scene group #2');
  const third = await createNewGroupChat(id);
  const thirdPath = path.join(GROUP_CHATS_DIR, third.fileName);
  await fs.unlink(thirdPath);
  invalidateChatFileCache(thirdPath);
  await updateGroup(id, { scenarioCard: '' });
  assertTitle(await createNewGroupChat(id), 'group #4');
  assert.equal(readParsedJsonlChat(path.join(GROUP_CHATS_DIR, first.fileName)).header.chat_metadata.chat_title, 'Manual title');
});

test('legacy chat IDs count once and an existing larger number is not reused', async () => {
  const legacy = 'Legacy group (2027-01-02)';
  const id = await createFixture({
    chats: [legacy, legacy, 'Renamed history', 'Previous scene group #8'], chatId: 'Previous scene group #8',
  });
  assertTitle(await createNewGroupChat(id), 'group #9');
  const legacyId = await createFixture({ chats: [legacy, legacy, 'Renamed history'], chatId: legacy });
  assertTitle(await createNewGroupChat(legacyId), 'group #3');
});

test('storage collisions are resolved without adding a date to the title or overwriting histories', async () => {
  const id = await createFixture({ scenarioName: 'Shared scene' });
  const existingNames = ['Shared scene group #1.jsonl', `Shared scene group #1 - ${id}.jsonl`];
  for (const fileName of existingNames) {
    await writeParsedJsonlChat(path.join(GROUP_CHATS_DIR, fileName), { chat_metadata: { group_id: 'other-group' } }, []);
  }
  const originals = await Promise.all(existingNames.map((fileName) => fs.readFile(path.join(GROUP_CHATS_DIR, fileName), 'utf8')));
  const chat = await createNewGroupChat(id);
  assertTitle(chat, 'Shared scene group #1');
  assert.equal(chat.fileName, `Shared scene group #1 - ${id} (2).jsonl`);
  for (const [index, fileName] of existingNames.entries()) {
    assert.equal(await fs.readFile(path.join(GROUP_CHATS_DIR, fileName), 'utf8'), originals[index]);
  }
  assertTitle(await createNewGroupChat(id), 'Shared scene group #2');
});

test('explicit titles and filenames are preserved and duplicate custom filenames remain rejected', async () => {
  const id = await createFixture({ scenarioName: 'Custom scene' });
  const fileName = `custom_${id}.jsonl`;
  const chat = await createNewGroupChat(id, {
    introTitle: '  Custom opening  ', customFileName: fileName, greetingText: 'Custom greeting',
  });
  assertTitle(chat, 'Custom opening');
  assert.equal(chat.chatMetadata.intro_title, 'Custom opening');
  assert.equal(chat.fileName, fileName);
  assert.equal(chat.messages[0].mes, 'Custom greeting');
  await assert.rejects(createNewGroupChat(id, { customFileName: fileName }), /already exists/);
  assertTitle(await createNewGroupChat(id), 'Custom scene group #2');
});