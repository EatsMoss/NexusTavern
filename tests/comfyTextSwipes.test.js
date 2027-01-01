import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveComfyTextSwipeImages, applyComfyTextSwipeResults } from '../src/core/comfyui/textSwipes.js';
import { createComfyToolRuntime } from '../server/services/comfyToolRuntime.js';
import { applyApplicationToolPolicy } from '../src/core/tools/settings.js';
import { buildProviderRequestPayload } from '../server/services/llmProviderAdapters.js';
import { resolveModelCapabilities } from '../server/services/modelCapabilities.js';
import { createToolTurnTransport } from '../server/services/toolTurnTransport.js';
import { readParsedJsonlChat, writeParsedJsonlChat, invalidateChatFileCache, toCompactClientMessage } from '../server/services/chatJsonlCodec.js';

const image = (id = 'image') => ({ is_system: true, mes: '', extra: {
  media: [{ type: 'image', url: '/private/image.png' }],
  nexustavern: { plugin: { id: 'comfyui', messageId: id, variantId: 'original', jobId: 'job', promptId: 'prompt',
    prompts: { positive: 'Private prompt' }, snapshot: { privateGraph: true } } },
} });
const reply = (ids = ['image']) => ({ mes: 'Original reply', extra: { nexustavern: { imageReply: { version: 1, messageIds: ids } } } });
const user = { is_user: true, mes: 'Generate an image.' };

test('text swipes require a stable link and confirmed image before the reply in the same user turn', () => {
  const messages = [user, image(), { is_system: true, mes: 'Other system message' }, reply()];
  assert.deepEqual(resolveComfyTextSwipeImages(messages, 3), [{ messageId: 'image', imageCount: 1 }]);
  for (const invalid of [[user, image(), user, reply()], [user, image(), reply(['missing'])],
    [user, image(), { mes: 'Unlinked reply' }], [user, reply(), image()],
    [user, { ...image(), is_system: false }, reply()]]) {
    assert.deepEqual(resolveComfyTextSwipeImages(invalid, invalid.length - 1), []);
  }
  for (const field of ['jobId', 'promptId', 'variantId']) {
    const unconfirmed = image(); delete unconfirmed.extra.nexustavern.plugin[field];
    assert.deepEqual(resolveComfyTextSwipeImages([user, unconfirmed, reply()], 2), []);
  }
  const removed = image(); removed.extra.media = [];
  assert.deepEqual(resolveComfyTextSwipeImages([user, removed, reply()], 2), []);
});

test('active image and text variants determine the replay after JSONL reload without exposing metadata', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-comfy-text-swipes-'));
  const filePath = path.join(directory, 'chat.jsonl');
  try {
    const selected = image();
    selected.swipe_id = 1; selected.swipes = ['', ''];
    selected.swipe_info = [{ extra: selected.extra }, { extra: { media: [{ type: 'image' }, { type: 'image' }],
      nexustavern: { plugin: { ...selected.extra.nexustavern.plugin, variantId: 'selected' } } } }];
    const answer = reply(['old-image']);
    answer.swipe_id = 1; answer.swipes = ['Old', 'New'];
    answer.swipe_info = [{ extra: answer.extra }, { extra: reply().extra }];
    await writeParsedJsonlChat(filePath, { chat_metadata: {} }, [user, selected, answer]);
    invalidateChatFileCache(filePath);
    const saved = readParsedJsonlChat(filePath);
    assert.deepEqual(resolveComfyTextSwipeImages(saved.messages, 2), [{ messageId: 'image', imageCount: 2 }]);
    assert.deepEqual(toCompactClientMessage(saved.messages[2], 2).imageReply.messageIds, ['image']);
  } finally { invalidateChatFileCache(filePath); await fs.rm(directory, { recursive: true, force: true }); }
});

test('linked text swipes never read settings, connect, review, execute, save or emit image events', async () => {
  const forbidden = () => { assert.fail('A text swipe must not reach the image runtime.'); };
  const images = [{ messageId: 'image', imageCount: 1 }];
  const runtime = await createComfyToolRuntime({ mode: 'swipe', textSwipeImages: images,
    tools: { read: forbidden }, store: { read: forbidden }, connect: forbidden,
    execution: { run: forbidden }, review: forbidden, saveMessage: forbidden, onEvent: forbidden });
  assert.deepEqual(runtime.registry.list(), []);
  assert.equal(runtime.handlers.size, 0);
  assert.equal(runtime.sideEffectsStarted, false);
  assert.deepEqual(runtime.textSwipeImages, images);
});

test('every provider receives successful image results before a single text request with no image tool enabled', async () => {
  for (const protocol of ['openai', 'anthropic', 'gemini']) {
    const target = { protocol, upstreamModelId: 'fixture' };
    const compiled = { samplers: { max_tokens: 1000, temperature: 1, use_sysprompt: true },
      messages: [{ role: 'system', content: 'Continue the character reply.' }, { role: 'user', content: user.mes }] };
    const payload = buildProviderRequestPayload(target, compiled, resolveModelCapabilities({ modelId: 'fixture', protocol }), false);
    payload.tools = [{ type: 'function', function: { name: 'generate_image' } }];
    applyApplicationToolPolicy(payload, protocol, [], false);
    const images = resolveComfyTextSwipeImages([user, image(), image('second'), reply(['image', 'second'])], 3);
    applyComfyTextSwipeResults(payload, protocol, images);
    assert.equal(payload.tools, undefined);
    assert.equal(payload.tool_choice, undefined);
    assert.equal(payload.toolConfig, undefined);
    const wire = JSON.stringify(payload);
    assert.doesNotMatch(wire, /Private prompt|privateGraph|private\/image|job|promptId|variantId|Original reply/);
    const conversation = payload[protocol === 'gemini' ? 'contents' : 'messages'];
    if (protocol === 'openai') {
      assert.equal(conversation.at(-3).tool_calls.length, 2);
      assert.deepEqual(JSON.parse(conversation.at(-1).content), { status: 'completed', image_count: 1 });
    } else if (protocol === 'anthropic') {
      assert.equal(conversation.at(-2).content.length, 2);
      assert.equal(conversation.at(-1).content[0].type, 'tool_result');
    } else {
      assert.equal(conversation.at(-2).parts.length, 2);
      assert.deepEqual(conversation.at(-1).parts[0].functionResponse.response, { status: 'completed', image_count: 1 });
    }
    let requests = 0;
    let text = '';
    const transport = createToolTurnTransport({ target, pushText: (delta) => { text += delta; }, emitReasoning: () => {},
      openStream: async (_target, request) => {
        requests += 1; assert.deepEqual(request, payload);
        const body = protocol === 'openai' ? { choices: [{ message: { content: 'New character reply.' }, finish_reason: 'stop' }] }
          : protocol === 'anthropic' ? { content: [{ type: 'text', text: 'New character reply.' }], stop_reason: 'end_turn' }
            : { candidates: [{ content: { parts: [{ text: 'New character reply.' }] }, finishReason: 'STOP' }] };
        return { res: new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }), onExternalAbort: () => {} };
      } });
    await transport({ protocol, payload, signal: new AbortController().signal });
    assert.equal(requests, 1);
    assert.equal(text, 'New character reply.');
  }
});

test('Anthropic prefill remains last and unrelated swipes leave the payload unchanged', () => {
  const payload = { messages: [{ role: 'user', content: 'Request' }, { role: 'assistant', content: 'Prefill' }] };
  applyComfyTextSwipeResults(payload, 'anthropic', [{ messageId: 'image', imageCount: 1 }]);
  assert.equal(payload.messages.at(-1).content, 'Prefill');
  assert.equal(payload.messages.at(-2).content[0].type, 'tool_result');
  const original = structuredClone(payload);
  applyComfyTextSwipeResults(payload, 'anthropic', []);
  assert.deepEqual(payload, original);
});

test('streaming and persistence wire the replay into primary/fallback attempts and save the reply link', async () => {
  const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');
  const [stream, persistence, mutations] = await Promise.all([
    read('server/services/llmStreamer.js'), read('server/services/llmResponsePersistence.js'), read('server/services/chatMutations.js'),
  ]);
  assert.ok(stream.indexOf('applyComfyTextSwipeResults(payload') < stream.indexOf('const wireMessages'));
  assert.match(stream, /resolveComfyTextSwipeImages\(parsed.messages, resolvedIdx\)/);
  assert.match(stream, /mode: normalizedMode, persist, onEvent, textSwipeImages/);
  assert.match(stream, /imageReply: toolRuntime.textSwipeImages/);
  assert.match(persistence, /imageReply: imageOutcome.imageReply \|\| attemptResult.imageReply/);
  assert.match(mutations, /sInfo.extra.nexustavern =/);
});