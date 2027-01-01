import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { saveComfyChatMessage } from '../server/services/comfyChatMessages.js';
import { readParsedJsonlChat, writeParsedJsonlChat, toCompactClientMessage, invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';
import { buildSillyTavernAttachmentExtra } from '../server/services/chatAttachmentsAndBackups.js';
import { insertComfyChatMessage, materializeComfyReply, resolveComfyReplyOutcome } from '../src/core/comfyui/chatMessages.js';
import { createComfyToolRuntime } from '../server/services/comfyToolRuntime.js';

test('one batch persists compatible JSONL attachments and private provenance, reloads and deduplicates', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-comfy-message-'));
  const filePath = path.join(directory, 'chat.jsonl');
  const original = { name: 'User', is_user: true, mes: 'Draw a forest', extra: { custom: 'preserved' } };
  const result = { jobId: 'job', promptId: 'prompt', prompts: { positive: 'Forest', negative: '' },
    snapshot: { node: { class_type: 'CLIPTextEncode', inputs: { text: 'Forest' } } },
    attachments: [1, 2].map((index) => ({ kind: 'image', mimeType: 'image/png', name: `${index}.png`,
      stUrl: `/user/images/fixture/${index}.png`, url: `/api/user/images/fixture/${index}.png` })) };
  let appends = 0;
  const dependencies = { resolve: () => ({ filePath }), read: readParsedJsonlChat,
    append: async (_avatar, _file, payload) => {
      appends += 1;
      const parsed = readParsedJsonlChat(filePath);
      const message = { ...payload, extra: { ...buildSillyTavernAttachmentExtra(payload.attachments), ...payload.extra } };
      delete message.attachments;
      await writeParsedJsonlChat(filePath, parsed.header, [...parsed.messages, message]);
      return { totalMessages: parsed.messages.length + 1, message: toCompactClientMessage(message, parsed.messages.length) };
    } };
  try {
    await writeParsedJsonlChat(filePath, { user_name: 'User', chat_metadata: {} }, [original]);
    const input = { characterAvatar: 'fixture', chatFileName: 'chat.jsonl', requestId: 'request', result };
    const saved = await saveComfyChatMessage(input, dependencies);
    assert.equal(saved.totalMessages, 2);
    assert.equal(saved.message.is_system, false);
    assert.equal(saved.message.name, 'Character');
    assert.equal(saved.message.mes, '');
    assert.equal(saved.message.attachments.length, 2);
    assert.equal(saved.message.image.messageId.length > 0, true);
    assert.equal(saved.message.image.positivePrompt, 'Forest');
    assert.doesNotMatch(JSON.stringify(saved.message), /snapshot|negative|promptId|jobId/);
    invalidateChatFileCache(filePath);
    const reloaded = readParsedJsonlChat(filePath);
    assert.deepEqual(reloaded.messages[0], original);
    assert.equal(reloaded.messages[1].extra.media_display, 'gallery');
    assert.deepEqual(reloaded.messages[1].extra.nexustavern.plugin.snapshot, result.snapshot);
    assert.equal(reloaded.messages[1].extra.nexustavern.plugin.requestId, 'request');
    assert.deepEqual(toCompactClientMessage(reloaded.messages[1], 1), saved.message);
    assert.deepEqual((await saveComfyChatMessage(input, dependencies)).message, saved.message);
    assert.equal(appends, 1);
  } finally {
    invalidateChatFileCache(filePath);
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('missing original chat and unconfirmed batch do not create a new chat', async () => {
  let appended = false;
  const dependencies = { resolve: () => ({ filePath: 'missing' }), read: () => null,
    append: () => { appended = true; } };
  await assert.rejects(saveComfyChatMessage({ result: { attachments: [{}] } }, dependencies), /confirmed/);
  await assert.rejects(saveComfyChatMessage({ result: { jobId: 'job', promptId: 'prompt', attachments: [{}] } }, dependencies), /no longer exists/);
  assert.equal(appended, false);
});

test('client inserts each batch once before the pending reply without duplicate message indices', () => {
  const user = { id: 'user', index: 0 };
  const pending = { id: 'pending', index: 1, isStreaming: true, text: 'Reply' };
  const image = { id: 'image', index: 1, isSystem: true, plugin: { id: 'comfyui', messageId: 'batch-1' } };
  const next = insertComfyChatMessage([user, pending], image, { tempStreamId: 'pending', totalMessages: 2 });
  assert.deepEqual(next.map((message) => message.index), [0, 1, 2]);
  assert.equal(next[2].text, 'Reply');
  assert.equal(next[0], user);
  assert.equal(insertComfyChatMessage(next, image, { tempStreamId: 'pending', totalMessages: 2 }), next);
  const second = { id: 'second', index: 2, isSystem: true, plugin: { messageId: 'batch-2' } };
  assert.deepEqual(insertComfyChatMessage(next, second, { tempStreamId: 'pending', totalMessages: 3 })
    .map((message) => message.index), [0, 1, 2, 3]);
  assert.deepEqual(insertComfyChatMessage([user], image, { totalMessages: 2 }), [user, image]);
});

test('image-only generation keeps the character placeholder and its reasoning', () => {
  const user = { id: 'user', index: 0 };
  const pending = { id: 'pending', index: 1, isStreaming: true, text: '', reasoning: 'Thinking' };
  const image = { id: 'image', index: 1, plugin: { id: 'comfyui', messageId: 'batch' } };
  const next = insertComfyChatMessage([user, pending], image, { tempStreamId: 'pending', totalMessages: 2 });
  assert.equal(next.length, 2);
  assert.equal(next[1].id, 'pending');
  assert.equal(next[1].reasoning, 'Thinking');
  assert.equal(materializeComfyReply(next, { id: 'pending', text: '  ', reasoning: 'More thinking' }), next);
  const withReply = materializeComfyReply(next, { id: 'pending', text: 'Here is the forest.', isStreaming: true });
  assert.deepEqual(withReply.map((message) => message.id), ['user', 'pending']);
  assert.equal(withReply[1].index, 1);
  assert.equal(materializeComfyReply(withReply, { id: 'pending', text: 'Here is the forest.' }), withReply);
});

test('successful image-only output retains reasoning; ordinary empty output remains invalid', () => {
  const images = [{ message: { plugin: { id: 'comfyui', messageId: 'batch' } } }];
  assert.deepEqual(resolveComfyReplyOutcome('  ', 'Thinking', images), {
    imageOnly: true, text: '', reasoning: 'Thinking', imageReply: { version: 1, messageIds: ['batch'] },
  });
  assert.deepEqual(resolveComfyReplyOutcome('Forest text', 'Thinking', images), {
    imageOnly: false, text: 'Forest text', reasoning: 'Thinking', imageReply: { version: 1, messageIds: ['batch'] },
  });
  assert.equal(resolveComfyReplyOutcome('', '', []).imageOnly, false);
  assert.equal(resolveComfyReplyOutcome('Ordinary reply', '', []).imageReply, null);
});

test('stable image linkage survives JSONL compaction and does not depend on shifted array indices', () => {
  const raw = { name: 'Character', mes: 'Forest text', extra: {
    nexustavern: { imageReply: { version: 1, messageIds: ['stable-image-id'] } },
  } };
  assert.deepEqual(toCompactClientMessage(raw, 2).imageReply, toCompactClientMessage(raw, 52).imageReply);
  assert.deepEqual(toCompactClientMessage(JSON.parse(JSON.stringify(raw)), 2).imageReply,
    { version: 1, messageIds: ['stable-image-id'] });
});

test('runtime persists the local batch before emitting its client event, never returning attachments to LLM', async () => {
  const result = { jobId: 'job', promptId: 'prompt', attachments: [{ url: '/private/image.png' }] };
  const events = [];
  const config = { enabled: true, useFunctionTool: true, imported: { prompt: {
    sampler: { class_type: 'KSampler', inputs: { positive: ['positive', 0], seed: 1 } },
    positive: { class_type: 'CLIPTextEncode', inputs: { text: 'Imported' } },
  } } };
  const runtime = await createComfyToolRuntime({ requestId: 'request', characterAvatar: 'fixture', chatFileName: 'chat.jsonl',
    persist: true, mode: 'reply', tools: { read: async () => ({ enabled: true }) }, store: { read: async () => config },
    connect: async () => ({ definitions: { KSampler: { input: { required: { seed: ['INT'] } } },
      CLIPTextEncode: { input: { required: { text: ['STRING', { multiline: true }] } } } } }),
    execution: { run: async () => result }, onEvent: (event) => events.push(event),
    saveMessage: async (input) => {
      assert.equal(input.result, result);
      assert.equal(input.chatFileName, 'chat.jsonl');
      assert.equal(input.requestId, 'request');
      events.push({ type: 'persisted' });
      return { totalMessages: 2, message: { plugin: { id: 'comfyui', messageId: 'image' } } };
    } });
  const toolResult = await runtime.handlers.get('generate_image')({ positive_prompt: 'Forest' }, { signal: new AbortController().signal });
  assert.deepEqual(toolResult, { status: 'completed', image_count: 1 });
  assert.deepEqual(events.map((event) => event.type), ['persisted', 'image_message']);
  assert.equal(runtime.imageMessages.length, 1);
  assert.equal(runtime.imageMessages[0].message.plugin.messageId, 'image');
});

test('plugin presentation reuses the card, icon, badge and lightbox and disables text generation actions', async () => {
  const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');
  const [card, viewport, sandbox, stream] = await Promise.all([
    read('src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'), read('src/features/chat/ChatViewport.jsx'),
    read('src/ui/tokens/TokenSandbox.jsx'), read('src/features/chat/useChatStreaming.js'),
  ]);
  assert.match(card, /isPlugin \? <Icon name="images"/);
  assert.match(card, /isPlugin && <Badge>Plugin<\/Badge>/);
  assert.match(card, /<AttachmentLightbox/);
  for (const action of ['onContinue', 'onDeleteSwipe', 'onSaveEdit']) {
    assert.match(viewport, new RegExp(`${action}=\\{!normalizedMessage\\.plugin`));
  }
  assert.match(viewport, /onSwipe=\{normalizedMessage.plugin \? onSwipeMessage/);
  assert.match(viewport, /onGenerateSwipe=\{normalizedMessage.plugin \? onGenerateSwipe/);
  assert.match(sandbox, /plugin-example/);
  assert.match(stream, /evt.type === 'image_message'/);
  assert.doesNotMatch(stream, /Chat image messages are not available yet/);
});