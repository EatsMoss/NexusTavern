import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { saveComfyImagePrompt } from '../server/services/comfyImagePrompts.js';
import { readComfySwipeContext, acquireComfySwipe, selectComfyImageVariant, saveComfyImageSwipe } from '../server/services/comfyImageSwipes.js';
import { readParsedJsonlChat, writeParsedJsonlChat, invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';
import { createComfyRouter } from '../server/routes/comfyui.js';
import { buildComfyGenerationSnapshot, MAX_FINAL_PROMPT_LENGTH } from '../src/core/comfyui/generation.js';
import { prepareComfySwipeConfig } from '../src/core/comfyui/swipes.js';

test('editing an image prompt persists only the selected variant and the next swipe uses exact edited text', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-image-prompt-'));
  const filePath = path.join(directory, 'chat.jsonl');
  const snapshot = { positive: { class_type: 'CLIPTextEncode', inputs: { text: 'Original' } } };
  const variant = { id: 'comfyui', messageId: 'image', variantId: 'first', jobId: 'job', promptId: 'prompt',
    prompts: { positive: 'Style\nOriginal', negative: 'Private negative' }, snapshot,
    bindings: { positive: { nodeId: 'positive', inputName: 'text' }, negative: null, seeds: [] },
    attachments: [{ kind: 'image', name: 'first.png', url: '/user/images/first.png' }] };
  const second = { ...structuredClone(variant), variantId: 'second', prompts: { positive: 'Second', negative: 'Private negative' } };
  const original = { name: 'Character', mes: 'Unchanged reply', is_user: false,
    swipes: ['Unchanged reply', 'Other reply'], swipe_id: 0, swipe_info: [{ extra: { reasoning: 'Keep reasoning' } }],
    extra: { nexustavern: { plugin: { ...variant, activeVariant: 0, variants: [variant, second] } } } };
  const dependencies = { resolve: () => ({ filePath, chatFolder: directory }), read: readParsedJsonlChat,
    write: writeParsedJsonlChat, backup: async () => {} };
  const request = { characterAvatar: 'fixture', chatFileName: 'chat.jsonl', messageId: 'image', variantId: 'first',
    positivePrompt: '  Style\nEdited mountain\n  ' };
  try {
    await writeParsedJsonlChat(filePath, { chat_metadata: {} }, [original, { is_user: true, mes: 'Next turn' }]);
    const before = structuredClone(readParsedJsonlChat(filePath).messages);
    const saved = await saveComfyImagePrompt(request, dependencies);
    assert.equal(saved.message.image.positivePrompt, request.positivePrompt);
    assert.doesNotMatch(JSON.stringify(saved.message), /snapshot|negative|jobId|promptId/);
    invalidateChatFileCache(filePath);
    const after = readParsedJsonlChat(filePath).messages;
    const expected = structuredClone(before);
    expected[0].extra.nexustavern.plugin.variants[0].prompts = { ...variant.prompts, positive: request.positivePrompt };
    expected[0].extra.nexustavern.plugin.variants[0].promptEditRevision = after[0].extra.nexustavern.plugin.variants[0].promptEditRevision;
    assert.ok(expected[0].extra.nexustavern.plugin.variants[0].promptEditRevision);
    assert.deepEqual(after, expected);
    const context = readComfySwipeContext('fixture', 'chat.jsonl', 'image', dependencies);
    const definitions = { CLIPTextEncode: { input: { required: { text: ['STRING'] } } } };
    const config = prepareComfySwipeConfig({ randomSeedOnSwipe: false, prefixes: { positive: 'Do not add' } }, context.plugin, definitions);
    const nextSnapshot = buildComfyGenerationSnapshot(config.imported, definitions, config.workflowSettings, context.plugin.prompts);
    assert.equal(nextSnapshot.positive.inputs.text, request.positivePrompt);
    assert.deepEqual(context.plugin.snapshot, snapshot);
    const selected = await selectComfyImageVariant('fixture', 'chat.jsonl', 'image', 1, dependencies);
    assert.equal(selected.message.image.positivePrompt, 'Second');
    await assert.rejects(saveComfyImagePrompt(request, dependencies), /selected image variant changed/);
    await selectComfyImageVariant('fixture', 'chat.jsonl', 'image', 0, dependencies);
    const release = acquireComfySwipe(context);
    try { assert.equal((await saveComfyImagePrompt(request, dependencies)).message.image.positivePrompt, request.positivePrompt); }
    finally { release(); }
    for (const positivePrompt of ['', '  ', null, 'x'.repeat(MAX_FINAL_PROMPT_LENGTH + 1)]) {
      await assert.rejects(saveComfyImagePrompt({ ...request, positivePrompt }, dependencies), /prompt/);
    }
    await assert.rejects(saveComfyImagePrompt({ ...request, messageId: 'deleted' }, dependencies), /no longer exists/);
    assert.equal((await saveComfyImagePrompt({ ...request, positivePrompt: 'Final' }, dependencies)).message.image.positivePrompt, 'Final');
  } finally { invalidateChatFileCache(filePath); await fs.rm(directory, { recursive: true, force: true }); }
});

test('legacy image prompt edits preserve saved swipes without migration', async () => {
  const plugin = { id: 'comfyui', messageId: 'legacy', variantId: 'selected', prompts: { positive: 'Before', negative: 'Keep' } };
  const original = { is_system: true, mes: '', swipe_id: 1, swipes: ['', ''], extra: { nexustavern: { plugin: { ...plugin, variantId: 'original' } } },
    swipe_info: [{ extra: { nexustavern: { plugin: { ...plugin, variantId: 'original' } } } }, { extra: { nexustavern: { plugin } } }] };
  let parsed = { header: {}, messages: [structuredClone(original)] };
  const dependencies = { resolve: () => ({ filePath: 'fixture', chatFolder: 'fixture' }), read: () => parsed,
    write: async (_file, header, messages) => { parsed = { header, messages }; }, backup: async () => {} };
  const result = await saveComfyImagePrompt({ messageId: 'legacy', variantId: 'selected', positivePrompt: 'Edited' }, dependencies);
  assert.equal(result.message.plugin.positivePrompt, 'Edited');
  const expected = structuredClone(original);
  expected.swipe_info[1].extra.nexustavern.plugin.prompts = { ...plugin.prompts, positive: 'Edited' };
  expected.swipe_info[1].extra.nexustavern.plugin.promptEditRevision = parsed.messages[0].swipe_info[1].extra.nexustavern.plugin.promptEditRevision;
  assert.deepEqual(parsed.messages[0], expected);
});

test('prompt edits during image generation carry to the new variant without changing its generation snapshot', async () => {
  const original = { id: 'comfyui', messageId: 'image', variantId: 'first',
    prompts: { positive: 'Original', negative: 'Keep' }, attachments: [{ url: '/first.png' }] };
  let parsed = { header: {}, messages: [{ is_user: false, mes: 'Keep text',
    extra: { reasoning: 'Keep reasoning', nexustavern: { plugin: { ...original, variants: [structuredClone(original)], activeVariant: 0 } } } }] };
  const dependencies = { resolve: () => ({ filePath: 'generation-fixture', chatFolder: 'fixture' }), read: () => parsed,
    write: async (_file, header, messages) => { parsed = { header, messages }; }, backup: async () => {} };
  const context = readComfySwipeContext('fixture', 'chat.jsonl', 'image', dependencies);
  const release = acquireComfySwipe(context);
  const request = { messageId: 'image', variantId: 'first', positivePrompt: '  Edited while generating\n' };
  const snapshot = { positive: { inputs: { text: 'Original' } } };
  try {
    await saveComfyImagePrompt(request, dependencies);
    const generated = await saveComfyImageSwipe({ characterAvatar: 'fixture', chatFileName: 'chat.jsonl', context,
      requestId: 'request', result: { jobId: 'job', promptId: 'prompt', prompts: { positive: 'Original', negative: 'Keep' },
        snapshot, attachments: [{ url: '/new.png' }] } }, dependencies);
    assert.equal(generated.message.image.positivePrompt, request.positivePrompt);
    assert.equal(context.plugin.prompts.positive, 'Original');
    const root = parsed.messages[0].extra.nexustavern.plugin;
    assert.deepEqual(root.variants[1].snapshot, snapshot);
    assert.equal(root.variants[1].generatedFromVariantId, 'first');
    // A debounced edit for the old editor can arrive after the generated batch was saved.
    const late = await saveComfyImagePrompt({ ...request, positivePrompt: 'Latest pending edit' }, dependencies);
    assert.equal(late.message.image.positivePrompt, 'Latest pending edit');
    assert.equal(root.variants[0].prompts.positive, request.positivePrompt);
    assert.equal(parsed.messages[0].extra.nexustavern.plugin.variants[0].prompts.positive, 'Latest pending edit');
    assert.equal(parsed.messages[0].mes, 'Keep text');
    assert.equal(parsed.messages[0].extra.reasoning, 'Keep reasoning');
  } finally { release(); }
});

test('image prompt API forwards only explicit edit fields and returns save failures', async () => {
  const app = express(); app.use(express.json());
  const request = { characterAvatar: 'fixture', chatFileName: 'chat.jsonl', messageId: 'image', variantId: 'first', positivePrompt: 'Edited' };
  app.use(createComfyRouter({ saveImagePrompt: async (body) => {
    if (body.positivePrompt === '') throw new Error('Empty prompt');
    assert.deepEqual(body, request);
    return { message: { image: { positivePrompt: body.positivePrompt } } };
  } }));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const save = (body) => fetch(`http://127.0.0.1:${server.address().port}/image-prompt`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const result = await save({ ...request, snapshot: 'ignored' });
    assert.equal(result.status, 200);
    assert.equal((await result.json()).message.image.positivePrompt, 'Edited');
    assert.equal((await save({ ...request, positivePrompt: '' })).status, 400);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('image prompt editing is wired separately from text editing and uses stable message and variant identifiers', async () => {
  const read = (file) => fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8');
  const [workspace, center, viewport, card] = await Promise.all([
    read('src/features/chat/useChatAttachments.js'), read('src/app/AppShell/CenterWorkspaceSheets.jsx'),
    read('src/features/chat/ChatViewport.jsx'), read('src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'),
  ]);
  assert.match(workspace, /messageId: image.messageId, variantId: image.variantId, positivePrompt/);
  assert.match(workspace, /selectedCardIdRef.current === selectedCardId && chatWindowSeqRef.current === reqSeq/);
  assert.match(await read('src/features/chat/useChatStableCommands.js'), /stableHandleSaveImagePrompt/);
  assert.match(center, /onSaveImagePrompt=\{chat.stableHandleSaveImagePrompt\}/);
  assert.match(viewport, /onSaveImagePrompt=\{hasActions \? onSaveImagePrompt : undefined\}/);
  assert.match(card, /onSavePrompt=\{onSaveImagePrompt \? \(prompt\) => onSaveImagePrompt\(message, prompt\) : undefined\}/);
  assert.match(card, /prev.onSaveImagePrompt === next.onSaveImagePrompt/);
});