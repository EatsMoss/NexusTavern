import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { withChatMutation } from '../server/services/chatMutationQueue.js';
import { DEFAULT_USER_DIR } from '../server/utils/paths.js';
import { patchChatMessage, appendChatMessage } from '../server/services/chatMutations.js';
import { writeParsedJsonlChat, readParsedJsonlChat, invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';
import { BACKUPS_DIR, clearChatBackupTimestamp } from '../server/services/chatAttachmentsAndBackups.js';
import { saveComfyImagePrompt } from '../server/services/comfyImagePrompts.js';

test('chat mutation queue serializes one chat, isolates other chats and recovers after failure', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const events = [];
  const first = withChatMutation('Chat-A', async () => { events.push('first'); await gate; });
  const second = withChatMutation('chat-a', () => { events.push('second'); });
  await withChatMutation('chat-b', () => { events.push('other'); });
  assert.deepEqual(events, ['first', 'other']);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(events, ['first', 'other', 'second']);
  await assert.rejects(withChatMutation('chat-a', () => { throw new Error('Failure'); }), /Failure/);
  assert.equal(await withChatMutation('chat-a', () => 'recovered'), 'recovered');
});

test('previous message edits and image prompt edits survive concurrent generated reply persistence', async (t) => {
  const folder = `nt_concurrent_edit_${randomUUID()}`;
  const directory = path.join(DEFAULT_USER_DIR, 'chats', folder);
  const fileName = 'test.jsonl';
  const filePath = path.join(directory, fileName);
  t.after(async () => {
    invalidateChatFileCache(filePath);
    clearChatBackupTimestamp(filePath);
    await fs.rm(directory, { recursive: true, force: true });
    for (const file of (await fs.readdir(BACKUPS_DIR)).filter((name) => name.startsWith(`chat_${folder}_`))) {
      await fs.unlink(path.join(BACKUPS_DIR, file));
    }
  });
  await fs.mkdir(directory, { recursive: true });
  const plugin = { id: 'comfyui', messageId: 'image', variantId: 'variant', prompts: { positive: 'Before', negative: 'Keep' } };
  await writeParsedJsonlChat(filePath, { user_name: 'User', character_name: 'Character', chat_metadata: {} }, [
    { is_user: false, mes: 'Intro' },
    { is_user: true, mes: 'Before', extra: { unknown: 'Keep' } },
    { is_user: false, mes: 'Image reply', extra: { nexustavern: { plugin } } },
  ]);
  await Promise.all([
    patchChatMessage(folder, fileName, 1, { mes: 'Edited', reasoning: 'Edited reasoning' }),
    saveComfyImagePrompt({ characterAvatar: folder, chatFileName: fileName, messageId: 'image', variantId: 'variant', positivePrompt: 'Edited prompt' }),
    appendChatMessage(folder, fileName, { is_user: false, mes: 'Generated reply' }),
    patchChatMessage(folder, fileName, 2, { mes: 'Completed image reply' }),
  ]);
  invalidateChatFileCache(filePath);
  const messages = readParsedJsonlChat(filePath).messages;
  assert.equal(messages.length, 4);
  assert.equal(messages[1].mes, 'Edited');
  assert.equal(messages[1].extra.reasoning, 'Edited reasoning');
  assert.equal(messages[1].extra.unknown, 'Keep');
  assert.equal(messages[2].mes, 'Completed image reply');
  assert.deepEqual(messages[2].extra.nexustavern.plugin.prompts, { positive: 'Edited prompt', negative: 'Keep' });
  assert.equal(messages[3].mes, 'Generated reply');
});

test('chat UI separates ordinary editing from generation and structural actions', async () => {
  const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');
  const [viewport, card, workspace] = await Promise.all([
    read('src/features/chat/ChatViewport.jsx'),
    read('src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'),
    read('src/features/chat/useChatMessageMutations.js'),
  ]);
  assert.match(viewport, /actionsDisabled=\{isGenerating \|\| loadingChat\}/);
  assert.match(viewport, /editingDisabled=\{loadingChat \|\| Boolean\(normalizedMessage.isStreaming \|\| normalizedMessage.imageGenerating\)\}/);
  assert.match(card, /editingDisabled = actionsDisabled/);
  assert.match(card, /prev.editingDisabled === next.editingDisabled/);
  assert.match(card, /icon=\{<Icon name="edit" size=\{16\} \/>\}\s+active=\{isEditing\}\s+disabled=\{editingDisabled \|\| isStreaming\}\s+title="Edit message"/);
  assert.match(card, /\(\(asNewSwipe \|\| isNewSwipeDraft\) && actionsDisabled\)/);
  assert.match(workspace, /current.isStreaming \|\| current.imageGenerating \|\| \(isGenerating && asNewSwipe\)/);
});