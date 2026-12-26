import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { prepareComfySwipeConfig, forceComfyImageCall, createSavedImageToolTurn } from '../src/core/comfyui/swipes.js';
import { buildComfyGenerationSnapshot } from '../src/core/comfyui/generation.js';
import { createToolExecution } from '../server/services/toolExecution.js';
import { createToolRegistry } from '../src/core/tools/registry.js';
import { GENERATE_IMAGE_TOOL } from '../src/core/tools/imageTool.js';
import { createComfyStore } from '../server/services/comfyStore.js';
import { createComfyRouter } from '../server/routes/comfyui.js';
import { toCompactClientMessage, readParsedJsonlChat, writeParsedJsonlChat, invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';
import { buildSillyTavernAttachmentExtra } from '../server/services/chatAttachmentsAndBackups.js';
import { acquireComfySwipe, readComfySwipeContext, saveComfyImageSwipe } from '../server/services/comfyImageSwipes.js';
import { streamComfyImageSwipe } from '../server/services/comfySwipeGeneration.js';

const snapshot = {
  sampler: { class_type: 'KSampler', inputs: { seed: 17, positive: ['positive', 0], negative: ['negative', 0] } },
  positive: { class_type: 'CLIPTextEncode', inputs: { text: 'Saved forest' } },
  negative: { class_type: 'CLIPTextEncode', inputs: { text: 'Saved blur' } },
};
const definitions = { KSampler: { input: { required: { seed: ['INT', { min: 0, max: 100 }] } } },
  CLIPTextEncode: { input: { required: { text: ['STRING', { multiline: true }] } } } };
const plugin = { snapshot, prompts: { positive: 'Saved forest', negative: 'Saved blur' } };

test('all four swipe combinations preserve the original graph and randomize only bound seeds', () => {
  for (const randomSeedOnSwipe of [false, true]) for (const regeneratePromptOnSwipe of [false, true]) {
    const config = prepareComfySwipeConfig({ randomSeedOnSwipe, regeneratePromptOnSwipe }, plugin, definitions,
      (min, max) => { assert.equal(min, 0); assert.equal(max, 101); return 42; });
    const prompts = regeneratePromptOnSwipe ? { positive: 'New forest', negative: 'New blur' } : plugin.prompts;
    const result = buildComfyGenerationSnapshot(config.imported, definitions, config.workflowSettings, prompts);
    assert.equal(result.sampler.inputs.seed, randomSeedOnSwipe ? 42 : 17);
    assert.equal(result.positive.inputs.text, regeneratePromptOnSwipe ? 'New forest' : 'Saved forest');
    assert.deepEqual(result.sampler.inputs.positive, ['positive', 0]);
  }
  assert.equal(snapshot.sampler.inputs.seed, 17);
  assert.equal(snapshot.positive.inputs.text, 'Saved forest');
});

test('existing replies stop every provider tool cycle before another LLM request; missing replies continue', async () => {
  for (const protocol of ['openai', 'anthropic', 'gemini']) for (const hasReply of [false, true]) {
    let requests = 0;
    let runs = 0;
    const execution = createToolExecution({ registry: createToolRegistry([GENERATE_IMAGE_TOOL]),
      handlers: new Map([['generate_image', async () => { runs += 1; return { status: 'completed', image_count: 1 }; }]]) });
    const result = await execution.run({ protocol, enabled: true,
      payload: { [protocol === 'gemini' ? 'contents' : 'messages']: [] }, stopAfterTools: () => hasReply,
      requestTurn: async () => { requests += 1; return requests === 1
        ? createSavedImageToolTurn(protocol, plugin.prompts) : { text: 'New reply', calls: [] }; } });
    assert.equal(runs, 1);
    assert.equal(requests, hasReply ? 1 : 2);
    assert.equal(result.turn.text, hasReply ? '' : 'New reply');
  }
});

test('explicit image swipes force the declared function through each provider protocol', () => {
  for (const protocol of ['openai', 'anthropic', 'gemini']) {
    const payload = {};
    forceComfyImageCall(payload, protocol);
    assert.match(JSON.stringify(payload), /generate_image/);
    assert.deepEqual(createSavedImageToolTurn(protocol, plugin.prompts).calls[0].arguments,
      { positive_prompt: 'Saved forest', negative_prompt: 'Saved blur' });
  }
});

test('image swipe orchestration uses the original history boundary and never requests or saves new text for an existing reply', async () => {
  for (const protocol of ['openai', 'anthropic', 'gemini']) for (const hasReply of [false, true]) {
    const context = { index: 4, messageId: 'image', plugin, hasReply };
    let calls = 0;
    let released = false;
    const events = [];
    const runtime = { registry: createToolRegistry([GENERATE_IMAGE_TOOL]), imageMessages: [], regeneratePrompt: true,
      handlers: new Map([['generate_image', async () => {
        runtime.imageMessages.push({ totalMessages: 6, message: { plugin: { messageId: 'image' } } });
        return { status: 'completed', image_count: 1 };
      }]]) };
    await streamComfyImageSwipe({ requestId: 'request', characterAvatar: 'fixture', chatFileName: 'chat.jsonl',
      imageMessageId: 'image', onEvent: (event) => events.push(event), signal: new AbortController().signal }, {
      readContext: () => context, acquire: () => () => { released = true; }, createRuntime: async () => runtime,
      resolveTarget: () => ({ protocol, upstreamModelId: 'fixture' }),
      compile: (input) => { assert.equal(input.historyEndExclusiveIndex, 4); return { samplers: {} }; },
      buildPayload: () => ({ [protocol === 'gemini' ? 'contents' : 'messages']: [] }),
      createTransport: ({ pushText }) => async ({ payload }) => {
        calls += 1;
        if (calls === 1) {
          assert.match(JSON.stringify(payload), /generate_image/);
          pushText('Preparing image.');
          return createSavedImageToolTurn(protocol, plugin.prompts);
        }
        pushText(' New character response.');
        return { text: 'New character response.', calls: [] };
      },
      finalize: async ({ attemptResult }) => {
        assert.equal(attemptResult.generatedText, hasReply ? '' : 'Preparing image. New character response.');
        assert.equal(attemptResult.imageMessages.length, 1);
        return { type: 'done', imageOnly: hasReply };
      },
    });
    assert.equal(calls, hasReply ? 1 : 2);
    assert.equal(released, true);
    assert.equal(events.at(-1).imageSwipe, true);
  }
});

test('each active image swipe restores only its own batch and stable variant identity', () => {
  const batch = (number) => buildSillyTavernAttachmentExtra([{ kind: 'image', name: `${number}.png`, url: `/user/images/${number}.png` }]);
  const base = { ...batch(1), nexustavern: { plugin: { id: 'comfyui', messageId: 'image', variantId: 'first' } } };
  const second = { ...batch(2), nexustavern: { plugin: { id: 'comfyui', messageId: 'image', variantId: 'second' } } };
  const message = { name: 'ComfyUI', is_system: true, mes: '', swipes: ['', ''], extra: base,
    swipe_info: [{ extra: base }, { extra: second }] };
  const compact = toCompactClientMessage({ ...message, swipe_id: 1 }, 3);
  assert.equal(compact.attachments.length, 1);
  assert.equal(compact.attachments[0].name, '2.png');
  assert.equal(compact.plugin.variantId, 'second');
  assert.equal(toCompactClientMessage({ ...message, swipe_id: 0 }, 3).attachments[0].name, '1.png');
  assert.equal(toCompactClientMessage({ ...message, swipe_id: 1,
    swipe_info: [{ extra: base }, { extra: { ...second, media: [], image: undefined } }] }, 3).attachments.length, 0);
});

test('concurrent variants of the same message are rejected and the lock is reusable', () => {
  const context = { filePath: 'C:/fixture/chat.jsonl', messageId: 'image' };
  const release = acquireComfySwipe(context);
  assert.throws(() => acquireComfySwipe(context), /already generating/);
  const releaseOther = acquireComfySwipe({ ...context, messageId: 'other' });
  releaseOther(); release();
  acquireComfySwipe(context)();
});

test('real temporary JSONL saves image variants without modifying the linked character reply and reloads old batches', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-image-variants-'));
  const filePath = path.join(directory, 'chat.jsonl');
  const dependencies = { resolve: () => ({ filePath, chatFolder: 'fixture' }), read: readParsedJsonlChat,
    write: writeParsedJsonlChat, backup: async () => {} };
  const originalPlugin = { ...plugin, id: 'comfyui', messageId: 'image', variantId: 'original' };
  const originalExtra = { ...buildSillyTavernAttachmentExtra([{ kind: 'image', name: 'old.png', url: '/user/images/old.png' }]),
    nexustavern: { plugin: originalPlugin } };
  const reply = { name: 'Character', mes: 'The existing reply must stay.', swipes: ['The existing reply must stay.'],
    extra: { nexustavern: { imageReply: { version: 1, messageIds: ['image'] } } } };
  try {
    await writeParsedJsonlChat(filePath, { chat_metadata: {} }, [
      { is_user: true, mes: 'Draw forest' },
      { is_system: true, name: 'ComfyUI', mes: '', extra: originalExtra, swipes: [''], swipe_id: 0 }, reply,
    ]);
    const context = readComfySwipeContext('fixture', 'chat.jsonl', 'image', dependencies);
    assert.equal(context.hasReply, true);
    const result = { ...plugin, jobId: 'new-job', promptId: 'new-prompt',
      attachments: [{ kind: 'image', name: 'new.png', url: '/user/images/new.png' }] };
    const saved = await saveComfyImageSwipe({ characterAvatar: 'fixture', chatFileName: 'chat.jsonl',
      context, requestId: 'request', result }, dependencies);
    assert.equal(saved.totalMessages, 3);
    assert.equal(saved.message.swipe_count, 2);
    assert.equal(saved.message.swipe_id, 1);
    assert.equal(saved.message.attachments[0].name, 'new.png');
    invalidateChatFileCache(filePath);
    const parsed = readParsedJsonlChat(filePath);
    assert.deepEqual(parsed.messages[2], reply);
    assert.equal(toCompactClientMessage({ ...parsed.messages[1], swipe_id: 0 }, 1).attachments[0].name, 'old.png');
    assert.equal(readComfySwipeContext('fixture', 'chat.jsonl', 'image', dependencies).plugin.jobId, 'new-job');
    const duplicate = await saveComfyImageSwipe({ characterAvatar: 'fixture', chatFileName: 'chat.jsonl',
      context, requestId: 'stale', result }, dependencies);
    assert.equal(duplicate.message.swipe_count, 2);
    await assert.rejects(saveComfyImageSwipe({ characterAvatar: 'fixture', chatFileName: 'chat.jsonl',
      context, requestId: 'stale', result: { ...result, jobId: 'another-job' } }, dependencies), /changed during generation/);
    await writeParsedJsonlChat(filePath, parsed.header, [parsed.messages[0], parsed.messages[1],
      { is_user: true, mes: 'Another scene' }, reply]);
    assert.equal(readComfySwipeContext('fixture', 'chat.jsonl', 'image', dependencies).hasReply, false);
  } finally { invalidateChatFileCache(filePath); await fs.rm(directory, { recursive: true, force: true }); }
});

test('swipe options default On, persist offline and reject non-boolean API updates', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-comfy-swipes-'));
  const store = createComfyStore(directory);
  const app = express(); app.use(express.json()); app.use(createComfyRouter({ store }));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await store.read()).randomSeedOnSwipe, true);
    assert.equal((await store.read()).limitGeneratedImageHeight, true);
    assert.equal((await store.read()).regeneratePromptOnSwipe, undefined);
    const update = (body) => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await update({ randomSeedOnSwipe: false })).status, 200);
    assert.equal((await createComfyStore(directory).read()).randomSeedOnSwipe, false);
    assert.equal((await update({ limitGeneratedImageHeight: false })).status, 200);
    assert.equal((await createComfyStore(directory).read()).limitGeneratedImageHeight, false);
    assert.equal((await update({ limitGeneratedImageHeight: 'false' })).status, 400);
    assert.equal((await createComfyStore(directory).read()).limitGeneratedImageHeight, false);
    assert.equal((await update({ regeneratePromptOnSwipe: 'true' })).status, 400);
  } finally { await new Promise((resolve) => server.close(resolve)); await fs.rm(directory, { recursive: true, force: true }); }
});

test('message toggles use the existing M3 icon toggle in the combined controls group with shell wiring', async () => {
  const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');
  const [card, shell, center, icons] = await Promise.all([
    read('src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'), read('src/app/AppShell/AppShell.jsx'),
    read('src/app/AppShell/CenterWorkspaceSheets.jsx'), read('src/ui/atoms/Icon/Icon.jsx'),
  ]);
  assert.match(card, /<IconToggleButton icon="seedRotation" variant="ghost"/);
  assert.doesNotMatch(card, /label="Regenerate Prompt on Swipe"/);
  const controls = card.slice(card.indexOf('className="bb-chat-msg-card__controls"'), card.indexOf('</footer>'));
  assert.match(controls, /icon="seedRotation"/);
  const controlsCss = await read('src/ui/organisms/ChatMessageCard/ChatMessageCardControls.css');
  assert.match(controlsCss, /\.bb-chat-msg-card__controls\s*\{\s*display: contents/);
  assert.match(controlsCss, /\.bb-chat-msg-card__variants\s*\{[^}]*order: 1/);
  assert.match(shell, /toolsWorkspace,\s*comfyWorkspace,/);
  assert.match(center, /onToggleImageSwipeOption={comfyWorkspace\?\.toggleSwipeOption}/);
  assert.match(icons, /seedRotation:/); assert.match(icons, /textRotation:/);
});