import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DEFAULT_USER_DIR } from '../server/utils/paths.js';
import { createChatSwipeContinuationStore } from '../server/services/chatSwipeContinuationStore.js';
import { patchChatMessage, getOrSelectMessageSwipe, deleteMessageSwipe } from '../server/services/chatMutations.js';
import { writeParsedJsonlChat, readParsedJsonlChat, invalidateChatFileCache, getChatWindow } from '../server/services/chatJsonlCodec.js';
import { BACKUPS_DIR, clearChatBackupTimestamp } from '../server/services/chatAttachmentsAndBackups.js';

it('persists user swipe creation, delta edits, paginated restoration and deletion through real JSONL mutations', async (t) => {
  const folder = `nt_swipe_test_${crypto.randomUUID()}`;
  const directory = path.join(DEFAULT_USER_DIR, 'chats', folder);
  const fileName = 'test.jsonl';
  const filePath = path.join(directory, fileName);
  const tailDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-swipe-mutations-'));
  const continuationStore = createChatSwipeContinuationStore({ directory: tailDirectory });
  t.after(async () => {
    invalidateChatFileCache(filePath);
    clearChatBackupTimestamp(filePath);
    await fs.rm(directory, { recursive: true, force: true });
    await fs.rm(tailDirectory, { recursive: true, force: true });
    const backupFiles = await fs.readdir(BACKUPS_DIR);
    for (const file of backupFiles.filter((name) => name.startsWith(`chat_${folder}_`))) {
      await fs.unlink(path.join(BACKUPS_DIR, file));
    }
  });
  await fs.mkdir(directory, { recursive: true });
  const header = { user_name: 'User', character_name: 'Character', chat_metadata: {} };
  const originalTail = Array.from({ length: 35 }, (_, index) => ({ is_user: false, mes: `Reply A ${index}` }));
  await writeParsedJsonlChat(filePath, header, [
    { is_user: false, mes: 'Intro' },
    { is_user: true, name: 'User', mes: 'Variant A', extra: { unknown: 'Preserved' } },
    ...originalTail,
  ]);

  const created = await patchChatMessage(folder, fileName, 1, { addSwipeText: 'Variant B' }, false, { continuationStore });
  assert.equal(created.continuationChanged, true);
  assert.equal(created.totalMessages, 2);
  assert.equal(created.message.swipe_count, 2);
  assert.equal(created.message.mes, 'Variant B');
  assert.equal(readParsedJsonlChat(filePath).messages[1].extra.unknown, 'Preserved');

  const edited = await patchChatMessage(folder, fileName, 1, { mes: 'Edited B' });
  assert.equal(edited.message.swipe_count, 2);
  assert.equal(edited.message.mes, 'Edited B');
  const parsedB = readParsedJsonlChat(filePath);
  await writeParsedJsonlChat(filePath, parsedB.header, [...parsedB.messages, { is_user: false, mes: 'Reply B' }]);
  const createdC = await patchChatMessage(folder, fileName, 1, { addSwipeText: 'Variant C' }, false, { continuationStore });
  assert.equal(createdC.totalMessages, 2);
  assert.equal(createdC.message.swipe_count, 3);

  continuationStore.clearCache();
  invalidateChatFileCache(filePath);
  const restoredA = await getOrSelectMessageSwipe(folder, fileName, 1, 0, { continuationStore, limit: 5 });
  assert.equal(restoredA.totalMessages, 37);
  assert.equal(restoredA.messages.length, 5);
  assert.equal(restoredA.startIndex, 1);
  assert.equal(restoredA.endIndex, 6);
  assert.equal(restoredA.messages[0].mes, 'Variant A');
  assert.equal(restoredA.hasMoreNewer, true);
  assert.equal(restoredA.hasMoreOlder, true);
  const loaded = [...restoredA.messages];
  let cursor = restoredA.endIndex;
  while (cursor < restoredA.totalMessages) {
    const next = getChatWindow(folder, { fileName, afterIndex: cursor, limit: 5 });
    assert.equal(next.startIndex, cursor);
    loaded.push(...next.messages);
    cursor = next.endIndex;
    assert.equal(next.hasMoreNewer, cursor < restoredA.totalMessages);
  }
  assert.deepEqual(loaded.map((message) => message.index), Array.from({ length: 36 }, (_, index) => index + 1));
  assert.deepEqual(readParsedJsonlChat(filePath).messages.slice(2), originalTail);
  assert.equal(JSON.stringify(restoredA).includes('continuation"'), false);

  const restoredB = await getOrSelectMessageSwipe(folder, fileName, 1, 1, { continuationStore });
  assert.equal(restoredB.messages.at(-1).mes, 'Reply B');
  assert.equal(restoredB.message.mes, 'Edited B');
  const removedInactive = await deleteMessageSwipe(folder, fileName, 1, 2, false, { continuationStore });
  assert.equal(removedInactive.message.swipe_id, 1);
  assert.equal(readParsedJsonlChat(filePath).messages.at(-1).mes, 'Reply B');
  const removedActive = await deleteMessageSwipe(folder, fileName, 1, 1, false, { continuationStore });
  assert.equal(removedActive.continuationChanged, true);
  assert.equal(removedActive.message.mes, 'Variant A');
  assert.deepEqual(readParsedJsonlChat(filePath).messages.slice(2), originalTail);
  await assert.rejects(deleteMessageSwipe(folder, fileName, 1, 0), /only swipe/);

  // Non-greeting AI message at index 2: generating a new swipe saves its tail and makes it the last message
  const aiGenerated = await patchChatMessage(folder, fileName, 2, { addSwipeText: 'AI Swipe 2' }, false, { continuationStore });
  assert.equal(aiGenerated.continuationChanged, true);
  assert.equal(aiGenerated.totalMessages, 3);
  assert.equal(aiGenerated.message.swipe_count, 2);
  assert.equal(aiGenerated.message.swipe_id, 1);
  assert.equal(aiGenerated.message.mes, 'AI Swipe 2');

  // Switching AI message at index 2 back to swipe 0 restores all 34 trailing messages
  const aiRestored0 = await getOrSelectMessageSwipe(folder, fileName, 2, 0, { continuationStore, limit: 10 });
  assert.equal(aiRestored0.continuationChanged, true);
  assert.equal(aiRestored0.totalMessages, 37);
  assert.equal(aiRestored0.message.mes, 'Reply A 0');
});