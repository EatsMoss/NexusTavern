import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { archiveComfyMessageImages, resolveComfyMessageImages } from '../src/core/comfyui/messageImages.js';
import { toCompactClientMessage, readParsedJsonlChat, writeParsedJsonlChat, invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';
import { saveComfyChatMessage } from '../server/services/comfyChatMessages.js';
import { selectComfyImageVariant } from '../server/services/comfyImageSwipes.js';
import { resolveComfyTextSwipeImages } from '../src/core/comfyui/textSwipes.js';

const batch = (id) => ({ id: 'comfyui', messageId: id, variantId: id, jobId: id, promptId: id,
  prompts: { positive: id }, variants: [{ variantId: id, prompts: { positive: id },
    attachments: [{ kind: 'image', url: `/user/images/${id}.png` }] }], activeVariant: 0 });
const read = (file) => fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8');

test('whole reply swipes have isolated image snapshots and empty replies do not inherit the root batch', () => {
  const message = { mes: 'Original', swipes: ['Original'], swipe_id: 0, extra: { nexustavern: { plugin: batch('original') } } };
  archiveComfyMessageImages(message);
  message.swipes.push('New reply');
  message.swipe_info.push({ extra: { nexustavern: { plugin: null } } });
  message.swipe_id = 1;
  assert.equal(resolveComfyMessageImages(message), null);
  assert.equal(toCompactClientMessage(message, 0).image, undefined);
  assert.deepEqual(toCompactClientMessage(message, 0).attachments, []);
  assert.deepEqual(resolveComfyTextSwipeImages([message], 0), []);
  message.swipe_id = 0;
  assert.equal(toCompactClientMessage(message, 0).image.messageId, 'original');
  message.extra.nexustavern.plugin = batch('new');
  assert.equal(toCompactClientMessage(message, 0).image.messageId, 'original');
});

test('image variants on an archived reply remain independent after JSONL reload', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-reply-reset-'));
  const filePath = path.join(directory, 'chat.jsonl');
  const old = batch('old');
  old.variants.push({ variantId: 'old-second', prompts: { positive: 'Second' }, attachments: [{ kind: 'image', url: '/user/images/second.png' }] });
  const message = { mes: 'Old', swipes: ['Old', 'New'], swipe_id: 0,
    extra: { nexustavern: { plugin: batch('new') } },
    swipe_info: [{ extra: { nexustavern: { plugin: old } } }, { extra: { nexustavern: { plugin: null } } }] };
  try {
    await writeParsedJsonlChat(filePath, { chat_metadata: {} }, [message]);
    const selected = await selectComfyImageVariant('fixture', 'chat.jsonl', 'old', 1, {
      resolve: () => ({ filePath, chatFolder: directory }), read: readParsedJsonlChat,
      write: writeParsedJsonlChat, backup: async () => {},
    });
    assert.equal(selected.message.image.variantId, 'old-second');
    invalidateChatFileCache(filePath);
    const saved = readParsedJsonlChat(filePath).messages[0];
    assert.equal(saved.extra.nexustavern.plugin.messageId, 'new');
    saved.swipe_id = 1;
    assert.equal(toCompactClientMessage(saved, 0).image, undefined);
    assert.deepEqual(toCompactClientMessage(saved, 0).attachments, []);
  } finally { invalidateChatFileCache(filePath); await fs.rm(directory, { recursive: true, force: true }); }
});

test('first image of a new complete reply creates a new text swipe, later batches update that swipe', async () => {
  for (const existing of [false, true]) {
    let patch;
    await saveComfyChatMessage({ characterAvatar: 'fixture', chatFileName: 'chat.jsonl', requestId: 'new-request',
      result: { jobId: 'job', promptId: 'prompt', attachments: [{ kind: 'image', url: '/user/images/new.png' }] },
      reply: { index: 0, newReplySwipe: true } }, {
      resolve: () => ({ filePath: 'fixture' }),
      read: () => ({ messages: [{ extra: { nexustavern: { plugin: { requestId: existing ? 'new-request' : 'old-request' } } } }] }),
      patch: async (_avatar, _file, index, payload) => { patch = payload; assert.equal(index, 0); },
    });
    assert.equal(Object.hasOwn(patch, 'addSwipeText'), !existing);
  }
});

test('startup reconnect uses the saved address once and ratio trigger has no visible suffix', async () => {
  const [workspace, ratio, streaming, mutations] = await Promise.all([
    read('src/features/comfyui/useComfyWorkspace.js'), read('src/ui/molecules/ImageAspectRatioControl/ImageAspectRatioControl.jsx'),
    read('src/features/chat/useChatStreaming.js'), read('server/services/chatMutations.js'),
  ]);
  assert.match(workspace, /await run\(\(signal\) => connectComfyServer\(result.config.address, signal\)\)/);
  assert.doesNotMatch(workspace, /setInterval/);
  assert.doesNotMatch(ratio, /triggerSuffix="Ratio"/);
  assert.match(streaming, /image: undefined,[\s\S]*attachments: m.image \? \[\] : m.attachments/);
  assert.match(mutations, /archiveComfyMessageImages\(msg\)/);
});