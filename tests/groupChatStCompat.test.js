import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  GROUPS_DIR,
  createGroup,
  getGroupById,
  updateGroup,
  deleteGroups,
  getGroupPastChatMetadata,
} from '../server/services/groupStore.js';
import {
  GROUP_CHATS_DIR,
  extractCharacterAvatarFromMessage,
  toCompactClientMessage,
  getChatWindow,
  listGroupChatsById,
} from '../server/services/chatJsonlCodec.js';
import {
  importCharacterChats,
  exportCharacterChatsZip,
} from '../server/services/chatAttachmentsAndBackups.js';
import { branchCharacterChat } from '../server/services/chatMutations.js';
import { collectActiveWorldBooksForContext } from '../server/services/worldInfoScanner.js';
import { WORLDS_DIR } from '../server/services/worldBindingsStore.js';
import { matchesRegexBinding } from '../src/core/regex/regexBindings.js';
import { normalizeGroupPromptSettings } from '../src/core/groups/groupPromptModel.js';

test('extractCharacterAvatarFromMessage parses ST original_avatar, /thumbnail?file=..., and skips system icons', () => {
  assert.equal(
    extractCharacterAvatarFromMessage({
      is_user: false,
      is_system: false,
      original_avatar: 'Awkward Questions FM.png',
      force_avatar: '/thumbnail?type=avatar&file=Awkward%20Questions%20FM.png',
    }),
    'Awkward Questions FM.png',
  );

  assert.equal(
    extractCharacterAvatarFromMessage({
      is_user: false,
      is_system: false,
      force_avatar: '/thumbnail?type=avatar&file=Alice%20Vance.png',
    }),
    'Alice Vance.png',
  );

  assert.equal(
    extractCharacterAvatarFromMessage({
      is_user: false,
      is_system: true,
      force_avatar: 'img/five.png',
    }),
    '',
  );

  const compactSys = toCompactClientMessage(
    {
      name: 'SillyTavern System',
      force_avatar: 'img/five.png',
      is_user: false,
      is_system: true,
      is_group: true,
      mes: "Group chat created. Say 'Hi' to lovely people!",
    },
    0,
  );
  assert.equal(compactSys.is_system, true);
  assert.equal(compactSys.characterAvatar, undefined);
  assert.equal(compactSys.charAvatarUrl, undefined);
});

test('ST group chats without header line inherit past_metadata and count messages accurately', async () => {
  const id = `st_compat_${randomUUID()}`;
  const chatId = `st_chat_${randomUUID()}`;
  const groupFile = path.join(GROUPS_DIR, `${id}.json`);
  const chatFile = path.join(GROUP_CHATS_DIR, `${chatId}.jsonl`);

  await fs.mkdir(GROUPS_DIR, { recursive: true });
  await fs.mkdir(GROUP_CHATS_DIR, { recursive: true });

  try {
    await fs.writeFile(
      groupFile,
      JSON.stringify({
        id,
        name: 'Imported ST Group',
        members: ['Alice.png'],
        disabled_members: [],
        chat_id: chatId,
        chats: [chatId],
        past_metadata: {
          [chatId]: {
            note_prompt: 'Keep the tone mysterious.',
            world_info: 'MyChatLorebook',
            persona: 'Aki.png',
          },
        },
      }),
    );

    const stLines = [
      JSON.stringify({
        name: 'SillyTavern System',
        force_avatar: 'img/five.png',
        is_user: false,
        is_system: true,
        is_group: true,
        mes: "Group chat created. Say 'Hi' to lovely people!",
      }),
      JSON.stringify({
        name: 'Alice',
        is_user: false,
        is_system: false,
        original_avatar: 'Alice.png',
        force_avatar: '/thumbnail?type=avatar&file=Alice.png',
        mes: 'Hello everyone!',
      }),
    ];
    await fs.writeFile(chatFile, `${stLines.join('\n')}\n`, 'utf8');

    const group = getGroupById(id);
    assert.equal(group.latestChatMessageCount, 2);

    const past = getGroupPastChatMetadata(id, `${chatId}.jsonl`);
    assert.equal(past?.note_prompt, 'Keep the tone mysterious.');
    assert.equal(past?.world_info, 'MyChatLorebook');

    const win = getChatWindow(id, { fileName: `${chatId}.jsonl`, isGroup: true });
    assert.equal(win.found, true);
    assert.equal(win.totalMessages, 2);
    assert.equal(win.chatMetadata.note_prompt, 'Keep the tone mysterious.');
    assert.equal(win.chatMetadata.world_info, 'MyChatLorebook');
    assert.equal(win.chatPersonaAvatar, 'Aki.png');
    assert.equal(win.messages[1].characterAvatar, 'Alice.png');

    const listed = listGroupChatsById(id);
    assert.equal(listed.totalChats, 1);
    assert.equal(listed.chats[0].messageCount, 2);
  } finally {
    await fs.rm(groupFile, { force: true });
    await fs.rm(chatFile, { force: true });
  }
});

test('group lorebook persists in createGroup/updateGroup and scans with member lorebooks', async () => {
  const worldName = `st_group_world_${randomUUID()}`;
  const worldFile = path.join(WORLDS_DIR, `${worldName}.json`);
  await fs.mkdir(WORLDS_DIR, { recursive: true });
  await fs.writeFile(
    worldFile,
    JSON.stringify({
      entries: {
        0: { uid: 0, key: ['crystal'], content: 'A glowing crystal.', enabled: true },
      },
    }),
  );

  let createdGroup = null;
  try {
    createdGroup = await createGroup({
      name: 'Lorebook Test Group',
      members: ['Hero.png'],
      lorebook: worldName,
    });
    assert.equal(createdGroup.lorebook, worldName);
    assert.equal(normalizeGroupPromptSettings(createdGroup).lorebook, worldName);

    const updated = await updateGroup(createdGroup.id, { lorebook: '' });
    assert.equal(updated.lorebook, '');

    const { books } = collectActiveWorldBooksForContext({
      card: { name: 'Group', avatar: createdGroup.id },
      extraWorldNames: [worldName],
      extraCards: [
        {
          name: 'Hero',
          avatar: 'Hero.png',
          character_book: {
            name: 'Hero Embedded Book',
            entries: [{ uid: 1, key: ['sword'], content: 'Ancient blade.', enabled: true }],
          },
        },
      ],
      settings: {},
    });

    const bookNames = books.map((b) => b.name);
    assert.ok(bookNames.includes(worldName));
    assert.ok(bookNames.includes('Hero Embedded Book'));
  } finally {
    await fs.rm(worldFile, { force: true });
    if (createdGroup?.id) {
      await deleteGroups([createdGroup.id], { deleteChats: true });
    }
  }
});

test('matchesRegexBinding matches group member cardAvatars', () => {
  const binding = { characters: ['Carol.png'], presets: [] };
  assert.equal(matchesRegexBinding(binding, { cardAvatar: 'group_1', cardAvatars: ['Noelle.png', 'Carol.png'] }), true);
  assert.equal(matchesRegexBinding(binding, { cardAvatar: 'group_1', cardAvatars: ['Noelle.png'] }), false);
});

test('importCharacterChats, branchCharacterChat, and exportCharacterChatsZip support isGroup', async () => {
  let group = null;
  try {
    group = await createGroup({ name: 'Import Export Group', members: ['Alice.png'] });

    const stJsonl = [
      JSON.stringify({
        name: 'Alice',
        is_user: false,
        is_system: false,
        original_avatar: 'Alice.png',
        mes: 'Welcome to the imported ST group chat!',
      }),
      JSON.stringify({
        name: 'User',
        is_user: true,
        is_system: false,
        mes: 'Glad to be here.',
      }),
    ].join('\n');

    const imported = await importCharacterChats(
      group.id,
      [{ fileName: `imported_${randomUUID()}.jsonl`, contentText: stJsonl }],
      { isGroup: true },
    );
    assert.equal(imported.count, 1);
    const importedFile = imported.imported[0];

    const refreshed = getGroupById(group.id);
    assert.ok(refreshed.chats.includes(importedFile.replace(/\.jsonl$/i, '')));

    const branched = await branchCharacterChat(group.id, importedFile, {
      upToMessageIndex: 0,
      isGroup: true,
    });
    assert.equal(branched.found, true);
    assert.equal(branched.totalMessages, 1);

    const zip = exportCharacterChatsZip(group.id, { isGroup: true });
    assert.equal(zip.count, 2);
    assert.ok(zip.buffer.length > 0);
  } finally {
    if (group?.id) {
      await deleteGroups([group.id], { deleteChats: true });
    }
  }
});
