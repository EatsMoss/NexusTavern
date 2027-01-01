import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readNewChatPrompt } from '../src/core/presets/promptUtilities.js';
import { patchGlobalGenerationSettings } from '../server/services/generationSettingsStore.js';
import { compileChatPrompt } from '../server/services/promptCompiler.js';
import { persistGeneratedOutput } from '../server/services/llmResponsePersistence.js';
import { DEFAULT_USER_DIR } from '../server/utils/paths.js';
import { writeParsedJsonlChat, readParsedJsonlChat, invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';
import { getOrSelectMessageSwipe } from '../server/services/chatMutations.js';
import { BACKUPS_DIR, clearChatBackupTimestamp } from '../server/services/chatAttachmentsAndBackups.js';

const workspace = readFileSync(new URL('../src/features/chat/useChatComposerActions.js', import.meta.url), 'utf8');
const card = readFileSync(new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx', import.meta.url), 'utf8');

test('new chat prompt defaults only when missing and preserves saved empty or custom values', () => {
  assert.equal(readNewChatPrompt(), 'Start a new chat');
  assert.equal(readNewChatPrompt({ new_chat_prompt: '' }), '');
  assert.equal(readNewChatPrompt({ new_chat_prompt: 'Custom {{char}}' }), 'Custom {{char}}');
});

test('intro generation compiles an empty history with the global new chat marker, not the old intro', async () => {
  for (const [data, expected] of [[{ new_chat_prompt: null }, 'Start a new chat'], [{ new_chat_prompt: '' }, undefined],
    [{ new_chat_prompt: 'Start {{char}}' }, 'Start Character']]) {
    await patchGlobalGenerationSettings({ new_chat_prompt: data.new_chat_prompt ?? 'Start a new chat', squash_system_messages: false });
    const compiled = compileChatPrompt({
      cardOverride: { name: 'Character', first_mes: 'Original intro' },
      messagesOverride: [{ role: 'assistant', text: 'Original intro' }],
      historyEndExclusiveIndex: 0,
      generationType: 'swipe',
      recapOverride: { enabled: false },
      presetOverride: {
        data: { ...data, squash_system_messages: false },
        orderedPrompts: [{ identifier: 'chatHistory', marker: true, enabled: true }],
      },
    });
    assert.equal(compiled.messages.find((message) => message.source === 'newChatPrompt')?.content, expected);
    assert.equal(compiled.messages.some((message) => message.source === 'chatHistory'), false);
  }
});

test('existing swipe controls allow generating the last intro but stay hidden for a non-last greeting', () => {
  const policy = card.slice(card.indexOf('  const isGreetingMsg ='), card.indexOf('  const canAdvanceSwipe ='));
  const evaluate = new Function('message', 'isUser', 'isPlugin', 'isLast', 'onSwipe', 'onSaveEdit', 'onGenerateSwipe',
    `${policy}\nreturn { canSwipe, canGenerateNextSwipe };`);
  assert.deepEqual(evaluate({ index: 0 }, false, false, true, () => {}, null, () => {}),
    { canSwipe: true, canGenerateNextSwipe: true });
  assert.deepEqual(evaluate({ index: 0 }, false, false, false, () => {}, null, () => {}),
    { canSwipe: false, canGenerateNextSwipe: false });
  assert.equal(evaluate({ index: 0 }, false, false, true, () => {}, null, undefined).canGenerateNextSwipe, false);
  assert.match(card, /isAtLastSwipe && canGenerateNextSwipe\)\s*\{\s*onGenerateSwipe\(message\)/);
});

test('intro swipe handler generates index zero and creates a persisted chat for a card preview', async () => {
  const handler = workspace.slice(workspace.indexOf('  const handleGenerateSwipe ='), workspace.indexOf('  const handleContinueMessage ='));
  for (const activeFile of ['existing.jsonl', '']) {
    const calls = [];
    const dependencies = {
      useCallback: (callback) => callback,
      isGenerating: false, isSwitchingCharacter: false, loadingChat: false,
      selectedCardId: 'character.png', isDemoCardId: () => false,
      activeChatFile: activeFile, activeIntroIdx: 0,
      handleCreateNewChat: async (intro) => { calls.push(['create', intro]); return { fileName: 'new.jsonl' }; },
      setGenerationError: (error) => { throw new Error(error); },
      runChatGenerationStream: async (request) => { calls.push(['generate', request]); },
    };
    const generate = new Function(...Object.keys(dependencies), `${handler}\nreturn handleGenerateSwipe;`)(...Object.values(dependencies));
    await generate({ index: 0, swipeId: 1, text: 'Last intro', isUser: false });
    if (!activeFile) assert.deepEqual(calls[0], ['create', { index: 1, text: 'Last intro' }]);
    assert.equal(calls.at(-1)[0], 'generate');
    assert.equal(calls.at(-1)[1].mode, 'swipe');
    assert.equal(calls.at(-1)[1].targetMessageIndex, 0);
    assert.equal(calls.at(-1)[1].targetFile, activeFile || 'new.jsonl');
  }
});

test('generated intros append as swipes of the first message and survive JSONL reload and selection', async (t) => {
  const folder = `nt_intro_test_${crypto.randomUUID()}`;
  const directory = path.join(DEFAULT_USER_DIR, 'chats', folder);
  const fileName = 'test.jsonl';
  const filePath = path.join(directory, fileName);
  t.after(async () => {
    invalidateChatFileCache(filePath);
    clearChatBackupTimestamp(filePath);
    await fs.rm(directory, { recursive: true, force: true });
    for (const name of (await fs.readdir(BACKUPS_DIR)).filter((name) => name.startsWith(`chat_${folder}_`))) {
      await fs.unlink(path.join(BACKUPS_DIR, name));
    }
  });
  await fs.mkdir(directory, { recursive: true });
  await writeParsedJsonlChat(filePath, { user_name: 'User', character_name: 'Character', chat_metadata: {} }, [
    { name: 'Character', is_user: false, mes: 'Last intro', swipes: ['First intro', 'Last intro'], swipe_id: 1 },
  ]);
  for (const text of ['Generated intro', 'Another generated intro']) {
    await persistGeneratedOutput({ persist: true, characterAvatar: folder, chatFileName: fileName,
      normalizedMode: 'swipe', resolvedIdx: 0, charName: 'Character', finalCleanText: text,
      finalCleanReasoning: '', target: { connectionName: 'Test', modelName: 'Test model' } });
  }
  invalidateChatFileCache(filePath);
  const messages = readParsedJsonlChat(filePath).messages;
  assert.equal(messages.length, 1);
  assert.deepEqual(messages[0].swipes, ['First intro', 'Last intro', 'Generated intro', 'Another generated intro']);
  assert.equal(messages[0].swipe_id, 3);
  for (const id of [0, 2, 1, 3]) {
    const selected = await getOrSelectMessageSwipe(folder, fileName, 0, id);
    assert.equal(selected.message.mes, messages[0].swipes[id]);
    assert.equal(readParsedJsonlChat(filePath).messages.length, 1);
  }
});