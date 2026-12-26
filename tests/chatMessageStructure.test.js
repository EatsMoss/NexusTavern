import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { duplicateMessageVariant, duplicateChatMessage, moveChatMessage } from '../server/services/chatMessageStructure.js';
import { reconcileMovedMessages } from '../src/core/chats/messageStructure.js';
import { DEFAULT_USER_DIR } from '../server/utils/paths.js';
import { readParsedJsonlChat, writeParsedJsonlChat, invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';
import { BACKUPS_DIR, clearChatBackupTimestamp } from '../server/services/chatAttachmentsAndBackups.js';

test('duplicate copies only the displayed variant without sharing branch or checkpoint identities', () => {
  const source = { name: 'User', is_user: true, mes: 'Second', send_date: 'Original',
    extra: { unknown: { retained: true } }, swipes: ['First', 'Second'], swipe_id: 1,
    swipe_info: [{ extra: {} }, { send_date: 'Selected', extra: { reasoning: 'Thinking',
      nexustavern: { checkpoint: { id: 'checkpoint' }, continuation: 'reference', other: true } } }] };
  const before = structuredClone(source);
  const copy = duplicateMessageVariant(source);
  assert.deepEqual(source, before);
  assert.deepEqual(copy.swipes, ['Second']);
  assert.equal(copy.swipe_id, 0);
  assert.equal(copy.send_date, 'Selected');
  assert.equal(copy.extra.reasoning, 'Thinking');
  assert.deepEqual(copy.extra.nexustavern, { other: true });
  copy.extra.unknown.retained = false;
  assert.equal(source.extra.unknown.retained, true);
});

test('duplicate preserves displayed image attachments without sharing image job identities', () => {
  const source = { mes: 'Image', extra: { nexustavern: { plugin: {
    id: 'comfyui', messageId: 'image', activeVariant: 1,
    variants: [{ attachments: [{ url: '/old.png', type: 'image' }] },
      { attachments: [{ url: '/selected.png', type: 'image' }] }],
  } } } };
  const copy = duplicateMessageVariant(source);
  assert.equal(copy.extra.nexustavern, undefined);
  assert.equal(copy.extra.media[0].url, '/selected.png');
  assert.equal(copy.extra.media.length, 1);
});

test('duplicate inserts directly below the original and survives a cold JSONL read', async (t) => {
  const folder = `nt_structure_${randomUUID()}`;
  const directory = path.join(DEFAULT_USER_DIR, 'chats', folder);
  const file = 'test.jsonl';
  const filePath = path.join(directory, file);
  t.after(async () => {
    invalidateChatFileCache(filePath);
    clearChatBackupTimestamp(filePath);
    await fs.rm(directory, { recursive: true, force: true });
    for (const backup of (await fs.readdir(BACKUPS_DIR)).filter((name) => name.startsWith(`chat_${folder}_`))) {
      await fs.unlink(path.join(BACKUPS_DIR, backup));
    }
  });
  await fs.mkdir(directory, { recursive: true });
  await writeParsedJsonlChat(filePath, { user_name: 'User', character_name: 'Character', chat_metadata: {} },
    [{ mes: 'Intro' }, { mes: 'User', is_user: true }, { mes: 'Reply' }]);
  const result = await duplicateChatMessage(folder, file, 1);
  assert.equal(result.totalMessages, 4);
  assert.equal(result.targetMessageIndex, 2);
  assert.deepEqual(result.messages.map((message) => message.mes), ['Intro', 'User', 'User', 'Reply']);
  invalidateChatFileCache(filePath);
  assert.deepEqual(readParsedJsonlChat(filePath).messages.map((message) => message.mes), ['Intro', 'User', 'User', 'Reply']);
  await assert.rejects(duplicateChatMessage(folder, file, -1), /out of range/);
  await assert.rejects(duplicateChatMessage(folder, file, 4), /out of range/);
  const moved = await moveChatMessage(folder, file, 3, 'up');
  assert.equal(moved.targetMessageIndex, 2);
  assert.deepEqual(moved.messages.map((message) => message.mes), ['Intro', 'User', 'Reply', 'User']);
  await moveChatMessage(folder, file, 2, 'down');
  invalidateChatFileCache(filePath);
  assert.deepEqual(readParsedJsonlChat(filePath).messages.map((message) => message.mes), ['Intro', 'User', 'User', 'Reply']);
  await assert.rejects(moveChatMessage(folder, file, 0, 'down'), /Cannot move/);
  await assert.rejects(moveChatMessage(folder, file, 1, 'up'), /Cannot move/);
  await assert.rejects(moveChatMessage(folder, file, 3, 'down'), /Cannot move/);
  await assert.rejects(moveChatMessage(folder, file, 2, 'left'), /Invalid move/);
  await assert.rejects(moveChatMessage(folder, file, -1, 'up'), /out of range/);
  const checkpoint = { id: 'move-checkpoint', label: 'Keep with reply', kind: 'manual', createdAt: 1 };
  const longHistory = Array.from({ length: 120 }, (_, index) => ({ mes: `Message ${index}`, is_user: index % 2 === 1 }));
  longHistory[60].swipes = ['Message 60', 'Alternative'];
  longHistory[60].swipe_id = 0;
  longHistory[60].swipe_info = [{ extra: { nexustavern: { checkpoint } } }, { extra: {} }];
  await writeParsedJsonlChat(filePath, { chat_metadata: {} }, longHistory);
  const anchored = await moveChatMessage(folder, file, 60, 'up', { limit: 10 });
  assert.equal(anchored.messages.length, 10);
  assert.equal(anchored.messages.find((message) => message.index === 59).mes, 'Message 60');
  assert.equal(anchored.messages.find((message) => message.index === 60).mes, 'Message 59');
  assert.equal(anchored.checkpoints.find((item) => item.id === checkpoint.id).messageIndex, 59);
  invalidateChatFileCache(filePath);
  const persisted = readParsedJsonlChat(filePath).messages;
  assert.deepEqual(persisted[59].swipes, ['Message 60', 'Alternative']);
  assert.equal(persisted.length, 120);
});

test('moving preserves React identities including a neighbor outside the loaded window', () => {
  const previous = [{ index: 2, id: 'msg-2', text: 'Editing' }, { index: 3, id: 'msg-3', text: 'Other' }];
  const moved = reconcileMovedMessages(previous, [
    { index: 2, id: 'msg-2', text: 'Other' }, { index: 3, id: 'msg-3', text: 'Editing' },
  ], 2, 3);
  assert.equal(moved[1].id, previous[0].id);
  assert.equal(moved[0].id, previous[1].id);
  const atBoundary = reconcileMovedMessages(previous, [
    { index: 1, id: 'msg-1', text: 'Editing' }, { index: 2, id: 'msg-2', text: 'Older' },
    { index: 3, id: 'msg-3', text: 'Other' },
  ], 2, 1);
  assert.equal(atBoundary[0].id, previous[0].id);
  assert.equal(new Set(atBoundary.map((message) => message.id)).size, atBoundary.length);
  assert.deepEqual(previous.map((message) => message.index), [2, 3]);
});

test('editing replaces header metadata and kebab with shared M3 move buttons', async () => {
  const card = await fs.readFile(new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx', import.meta.url), 'utf8');
  assert.match(card, /isEditing \? \([\s\S]*?icon="arrowUp"[\s\S]*?icon="arrowDown"[\s\S]*?\) : \([\s\S]*?Select message/);
  assert.match(card, /!isEditing && \(\s*<footer/);
  assert.match(card, /prev.onMove === next.onMove/);
  assert.match(card, /prev.canMoveUp === next.canMoveUp/);
  assert.match(card, /movingMessageRef.current \|\| editingDisabled/);
});