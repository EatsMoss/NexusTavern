import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readParsedJsonlChat, writeParsedJsonlChat, toCompactClientMessage, invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';
import { saveComfyImageSwipe, selectComfyImageVariant } from '../server/services/comfyImageSwipes.js';
import { resolveComfyTextSwipeImages } from '../src/core/comfyui/textSwipes.js';
import { insertComfyChatMessage } from '../src/core/comfyui/chatMessages.js';
import { streamComfyImageSwipe } from '../server/services/comfySwipeGeneration.js';
import { saveComfyChatMessage } from '../server/services/comfyChatMessages.js';
import { persistGeneratedOutput } from '../server/services/llmResponsePersistence.js';

test('inline image variants reload independently of text swipes and preserve reasoning and trailing messages', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-inline-images-'));
  const filePath = path.join(directory, 'chat.jsonl');
  const variant = { id: 'comfyui', messageId: 'image', variantId: 'first', jobId: 'job', promptId: 'prompt',
    prompts: { positive: 'Reviewed forest', negative: 'Private' }, snapshot: { private: true },
    attachments: [{ kind: 'image', name: 'first.png', url: '/user/images/first.png' }] };
  const message = { name: 'Character', mes: 'After image', is_user: false, is_system: false,
    swipes: ['After image', 'Other reply'], swipe_id: 1,
    swipe_info: [{ extra: { reasoning: 'First reasoning' } }, { extra: { reasoning: 'Second reasoning' } }],
    extra: { nexustavern: { plugin: { ...variant, variants: [variant], activeVariant: 0 } } } };
  const dependencies = { resolve: () => ({ filePath, chatFolder: directory }), read: readParsedJsonlChat,
    write: writeParsedJsonlChat, backup: async () => {} };
  try {
    await writeParsedJsonlChat(filePath, { chat_metadata: {} }, [{ is_user: true, mes: 'Draw' }, message, { is_user: true, mes: 'Next' }]);
    const saved = await saveComfyImageSwipe({ characterAvatar: 'fixture', chatFileName: 'chat.jsonl',
      context: { messageId: 'image', plugin: variant }, requestId: 'swipe', result: {
        jobId: 'new-job', promptId: 'new-prompt', prompts: variant.prompts, snapshot: variant.snapshot,
        attachments: [{ kind: 'image', name: 'second.png', url: '/user/images/second.png' }],
      } }, dependencies);
    assert.equal(saved.totalMessages, 3);
    assert.equal(saved.message.mes, 'Other reply');
    assert.equal(saved.message.reasoning, 'Second reasoning');
    assert.equal(saved.message.swipe_count, 2);
    assert.equal(saved.message.image.swipeCount, 2);
    assert.equal(saved.message.attachments[0].name, 'second.png');
    assert.doesNotMatch(JSON.stringify(saved.message), /snapshot|negative|jobId|promptId/);
    const selected = await selectComfyImageVariant('fixture', 'chat.jsonl', 'image', 0, dependencies);
    assert.equal(selected.message.attachments[0].name, 'first.png');
    assert.equal(selected.message.mes, 'Other reply');
    invalidateChatFileCache(filePath);
    const parsed = readParsedJsonlChat(filePath);
    assert.equal(parsed.messages[2].mes, 'Next');
    assert.equal(toCompactClientMessage(parsed.messages[1], 1).image.swipeId, 0);
    assert.deepEqual(resolveComfyTextSwipeImages(parsed.messages, 1), []);
    await assert.rejects(selectComfyImageVariant('fixture', 'chat.jsonl', 'image', 12, dependencies), /Invalid image variant/);
  } finally { invalidateChatFileCache(filePath); await fs.rm(directory, { recursive: true, force: true }); }
});

test('inline batch updates the same pending character card without losing reasoning', () => {
  const pending = { id: 'pending', index: 1, text: '', reasoning: 'Thinking', sender: 'Character' };
  const image = { id: 'msg-1', index: 1, text: '', isSystem: false, image: { messageId: 'image' }, attachments: [{ name: 'image.png' }] };
  const next = insertComfyChatMessage([{ id: 'user', index: 0 }, pending], image, { tempStreamId: 'pending' });
  assert.equal(next.length, 2);
  assert.equal(next[1].id, 'pending');
  assert.equal(next[1].reasoning, 'Thinking');
  assert.equal(next[1].image.messageId, 'image');
});

test('inline UI connects the shared frame and image controls without prompt regeneration or mixed swipe motion', async () => {
  const read = (file) => fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8');
  const [card, controls, kit, sandbox, viewport, streamer] = await Promise.all([
    read('src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'),
    read('src/ui/molecules/ImageVariantControls/ImageVariantControls.jsx'), read('src/ui/index.js'),
    read('src/ui/tokens/TokenSandbox.jsx'), read('src/features/chat/ChatViewport.jsx'),
    read('server/services/llmStreamer.js'),
  ]);
  assert.match(card, /<ImageGenerationFrame generating\s+aspectRatio=\{message.imageAspectRatio\}/);
  assert.match(card, /<ImageVariantControls/);
  assert.doesNotMatch(card, /!message.imageGenerating && Array.isArray\(message.attachments\)/);
  assert.match(card, /generating=\{Boolean\(message.imageGenerating\)\}/);
  assert.match(controls, /className="bb-chat-msg-card__ctrl-btn"/);
  assert.match(controls, /className="bb-chat-msg-card__swipe-count"/);
  assert.match(controls, /hasNext \? onSelect\?\.\(index \+ 1\) : onGenerate\?\.\(\)/);
  assert.doesNotMatch(card, /Regenerate Prompt on Swipe/);
  assert.match(kit, /export \{ ImageVariantControls \}/);
  assert.match(sandbox, /image: \{ messageId: 'plugin-example'/);
  assert.match(viewport, /if \(message.imageSwipe \|\| message.plugin\?\.id === 'comfyui'\) \{\s+preserveImageReadingRef.current = true;\s+captureSwipeReadingAnchor\(message.index\);\s+return onSwipeMessage/);
  assert.match(viewport, /if \(message.imageSwipe \|\| message.plugin\?\.id === 'comfyui'\) \{\s+preserveImageReadingRef.current = true;\s+captureSwipeReadingAnchor\(message.index\);\s+return onGenerateSwipe/);
  assert.match(streamer, /generatedText = '';\s*modelGeneratedText = '';\s*bufferedStreamDelta = '';/);
});

test('inline image swipe invokes only the saved prompt handler without LLM transport or text persistence', async () => {
  let released = false;
  const events = [];
  const saved = { totalMessages: 2, message: { index: 1, mes: 'Unchanged', image: { messageId: 'image' } } };
  const runtime = { registry: { list: () => [{ name: 'generate_image' }] }, imageMessages: [], handlers: new Map() };
  runtime.handlers.set('generate_image', async () => { runtime.imageMessages.push(saved); return { status: 'completed' }; });
  const forbidden = () => { throw new Error('Unexpected LLM or text persistence call'); };
  await streamComfyImageSwipe({ persist: true, signal: new AbortController().signal, onEvent: (event) => events.push(event) }, {
    readContext: () => ({ inline: true }), acquire: () => () => { released = true; },
    createRuntime: async () => runtime, resolveTarget: forbidden, compile: forbidden,
    buildPayload: forbidden, createTransport: forbidden, finalize: forbidden,
  });
  assert.equal(released, true);
  assert.equal(events.at(-1).message.mes, 'Unchanged');
});

test('image-only output is persisted even without text or reasoning', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-inline-output-'));
  const filePath = path.join(directory, 'chat.jsonl');
  let received;
  try {
    await writeParsedJsonlChat(filePath, { character_name: 'Elowen', chat_metadata: {} }, [{ is_user: true, mes: 'Draw' }]);
    const result = { jobId: 'job', promptId: 'prompt', attachments: [{ kind: 'image', url: '/user/images/forest.png' }],
      prompts: { positive: 'Forest' }, snapshot: {} };
    const saved = await saveComfyChatMessage({ characterAvatar: 'fixture', chatFileName: 'chat.jsonl', requestId: 'request', result,
      reply: { reasoning: 'Keep reasoning' } }, {
      resolve: () => ({ filePath }), read: readParsedJsonlChat,
      append: async (_avatar, _file, payload) => { received = payload; return { message: toCompactClientMessage(payload, 1) }; },
    });
    assert.equal(received.name, 'Elowen');
    assert.equal(received.is_system, false);
    assert.equal(received.reasoning, 'Keep reasoning');
    assert.equal(saved.message.image.positivePrompt, 'Forest');
    // The guard must not reject image-only output before it reaches chat persistence.
    await assert.rejects(persistGeneratedOutput({ persist: true, characterAvatar: 'fixture', chatFileName: 'nonexistent.jsonl',
      normalizedMode: 'reply', finalCleanText: '', finalCleanReasoning: '',
      imageMessage: { is_system: false, index: 1 }, target: { connectionName: 'Fixture', modelName: 'Fixture' } }), /Chat file not found/);
  } finally { invalidateChatFileCache(filePath); await fs.rm(directory, { recursive: true, force: true }); }
});