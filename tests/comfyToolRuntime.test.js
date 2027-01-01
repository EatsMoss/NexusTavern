import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createComfyToolRuntime } from '../server/services/comfyToolRuntime.js';
import { createComfyExecution } from '../server/services/comfyExecution.js';
import { createToolExecution } from '../server/services/toolExecution.js';
import { createToolTurnTransport } from '../server/services/toolTurnTransport.js';
import { requestGenerationReview, settleGenerationReview } from '../server/services/generationReview.js';
import { createOrGetGenerationSession, cleanupGenerationSession, abortGenerationByRequestId } from '../server/services/generationSessionHub.js';
import { createComfyStore } from '../server/services/comfyStore.js';
import { createComfyRouter } from '../server/routes/comfyui.js';
import { applyApplicationToolInstructions, buildImageToolSystemInstruction } from '../src/core/tools/instructions.js';
import { buildProviderRequestPayload } from '../server/services/llmProviderAdapters.js';
import { resolveModelCapabilities } from '../server/services/modelCapabilities.js';

const config = { enabled: true, useFunctionTool: true, promptInstruction: 'Use visual tags.', prefixes: { positive: 'Style', negative: 'Blur' },
  address: 'http://comfy.test', imported: { prompt: {
    sampler: { class_type: 'KSampler', inputs: { positive: ['positive', 0], negative: ['negative', 0], seed: 1 } },
    positive: { class_type: 'CLIPTextEncode', inputs: { text: 'Imported' } },
    negative: { class_type: 'CLIPTextEncode', inputs: { text: 'Imported' } },
    save: { class_type: 'SaveImage', inputs: { images: ['sampler', 0] } },
  } } };
const definitions = { KSampler: { input: { required: { seed: ['INT'] } } },
  CLIPTextEncode: { input: { required: { text: ['STRING', { multiline: true }] } } }, SaveImage: { input: {} } };
const args = { positive_prompt: 'Forest' };
const options = (extra = {}) => ({ requestId: 'runtime', characterAvatar: 'fixture.png', chatFileName: 'chat.jsonl', mode: 'reply', persist: true,
  onEvent: () => {}, tools: { read: async () => ({ enabled: true }) }, store: { read: async () => structuredClone(config) },
  jobStore: { write: async (value) => value, remove: async () => {} },
  captureTarget: () => ({ characterAvatar: 'fixture.png', chatFileName: 'chat.jsonl', requestId: 'runtime' }),
  connect: async () => ({ definitions }), saveMessage: async () => ({ message: { plugin: { id: 'comfyui' } } }), ...extra });

test('runtime registers only with Tools, plugin, function preference, saved chat and valid generation mode and workflow', async () => {
  for (const extra of [{ tools: { read: async () => ({ enabled: false }) } }, { persist: false }, { requestId: '' },
    { mode: 'unknown' }, { mode: undefined }, { characterAvatar: '' }, { chatFileName: '' },
    { store: { read: async () => ({ ...config, enabled: false }) } }, { store: { read: async () => ({ ...config, useFunctionTool: false }) } },
    { store: { read: async () => ({ ...config, imported: null }) } }, { connect: async () => { throw new Error('Offline'); } },
    { connect: async () => ({ definitions: {} }) }]) {
    const runtime = await createComfyToolRuntime(options(extra));
    assert.deepEqual(runtime.registry.list(), []);
    assert.equal(runtime.handlers.size, 0);
  }
  const runtime = await createComfyToolRuntime(options());
  assert.doesNotMatch(runtime.registry.list()[0].description, /Use visual tags/);
  assert.equal(runtime.promptInstruction, config.promptInstruction);
  assert.equal(runtime.handlers.size, 1);
});

test('reply, swipe and continue send the system instruction and execute the image tool for every provider protocol', async () => {
  for (const mode of ['reply', 'swipe', 'continue']) {
    for (const protocol of ['openai', 'anthropic', 'gemini']) {
      let executions = 0;
      const runtime = await createComfyToolRuntime(options({ mode, execution: { run: async (input) => {
        executions += 1;
        assert.deepEqual(input.prompts, { positive: 'Style\nForest', negative: 'Blur' });
        return { attachments: [{}] };
      } } }));
      const toolDefinitions = runtime.registry.list();
      const compiled = applyApplicationToolInstructions({
        charName: 'Character', assistantPrefill: mode === 'continue' ? 'Existing response' : '',
        samplers: { max_tokens: 1000, temperature: 1, use_sysprompt: true },
        messages: [{ role: 'system', content: 'Preset', source: 'main' },
          ...Array.from({ length: 12 }, (_, index) => ({
            role: index % 2 ? 'user' : 'assistant', content: `History ${index}`, source: 'chatHistory',
          }))],
      }, toolDefinitions, runtime.promptInstruction);
      const injectionIndex = compiled.messages.findIndex((message) => message.source === 'applicationToolInstructions');
      assert.equal(injectionIndex, 1);
      assert.equal(compiled.messages[injectionIndex + 1].content, 'History 0');
      assert.equal(compiled.messages[injectionIndex].content, buildImageToolSystemInstruction(config.promptInstruction));
      const target = { protocol, upstreamModelId: 'fixture' };
      const payload = buildProviderRequestPayload(target, compiled,
        resolveModelCapabilities({ modelId: 'fixture', protocol }), mode === 'continue');
      const execution = createToolExecution({ registry: runtime.registry, handlers: runtime.handlers });
      let rounds = 0;
      await execution.run({ protocol, payload, enabled: true, requestTurn: async ({ payload: request }) => {
        const instructions = JSON.stringify(protocol === 'gemini' ? request.systemInstruction
          : protocol === 'anthropic' ? request.system : request.messages);
        assert.match(instructions, /AVAILABLE APPLICATION TOOLS/);
        assert.match(instructions, /Use visual tags/);
        assert.ok(instructions.indexOf('Preset') < instructions.indexOf('AVAILABLE APPLICATION TOOLS'));
        assert.match(JSON.stringify(request.tools), /generate_image/);
        assert.doesNotMatch(JSON.stringify(request.tools), /Use visual tags/);
        rounds += 1;
        return rounds === 1
          ? { text: '', calls: [{ id: 'image-1', name: 'generate_image', arguments: args }] }
          : { text: 'Done', calls: [] };
      } });
      assert.equal(rounds, 2);
      assert.equal(executions, 1);
      assert.equal(runtime.sideEffectsStarted, true);
    }
  }
});

test('review off applies prefixes once, runs configured executor and excludes local media from tool result', async () => {
  let received;
  const runtime = await createComfyToolRuntime(options({ execution: { run: async (input) => {
    received = input;
    return { attachments: [{ url: '/private/image.png', dataUrl: 'secret pixels' }] };
  } }, review: () => { throw new Error('Review must be off'); } }));
  const result = await runtime.handlers.get('generate_image')(args, { signal: new AbortController().signal });
  assert.deepEqual(received.prompts, { positive: 'Style\nForest', negative: 'Blur' });
  assert.equal(received.avatarOrFolder, 'fixture.png');
  assert.deepEqual(result, { status: 'completed', image_count: 1 });
  assert.equal(runtime.sideEffectsStarted, true);
  assert.doesNotMatch(JSON.stringify(result), /private|pixels/);
});

test('runtime checkpoints target before submission, persists downloaded result and cleans up only after JSONL', async () => {
  const order = [];
  const checkpoint = { jobId: 'job', promptId: null };
  const runtime = await createComfyToolRuntime(options({
    captureTarget: () => { order.push('target'); return { requestId: 'runtime' }; },
    jobStore: { write: async (value) => { order.push(value.result ? 'downloaded' : value.promptId ? 'confirmed' : 'prepared'); return value; },
      remove: async () => { order.push('removed'); } },
    execution: { run: async (input) => {
      await input.onCheckpoint(checkpoint);
      order.push('submit');
      await input.onCheckpoint({ ...checkpoint, promptId: 'prompt' });
      return { jobId: 'job', promptId: 'prompt', attachments: [{}] };
    } },
    saveMessage: async () => { order.push('jsonl'); return {}; },
  }));
  await runtime.handlers.get('generate_image')(args, { signal: new AbortController().signal });
  assert.deepEqual(order, ['target', 'prepared', 'submit', 'confirmed', 'downloaded', 'jsonl', 'removed']);
});

test('review confirmation passes exact edits, cancellation has no ComfyUI side effects and failure is sanitized', async () => {
  for (const decision of [null, { positive: '  Edited  ', negative: 'Edited negative' }]) {
    let executions = 0;
    const runtime = await createComfyToolRuntime(options({ store: { read: async () => ({ ...config, reviewPromptBeforeGeneration: true }) },
      review: async (_id, prompts) => { assert.equal(prompts.positive, 'Style\nForest'); return decision; },
      execution: { run: async (input) => { executions += 1; assert.deepEqual(input.prompts, decision); return { attachments: [{}] }; } } }));
    const result = await runtime.handlers.get('generate_image')(args, { signal: new AbortController().signal });
    assert.equal(executions, decision ? 1 : 0);
    assert.equal(runtime.sideEffectsStarted, Boolean(decision));
    assert.equal(result.status, decision ? 'completed' : 'cancelled');
  }
  const failed = await createComfyToolRuntime(options({ execution: { run: async () => { throw new Error('secret path'); } } }));
  assert.deepEqual(await failed.handlers.get('generate_image')(args, { signal: new AbortController().signal }),
    { status: 'failed', code: 'image_generation_failed' });
});

test('session review validates identity and final values, rejects replays, and does not replace generation sessions', async () => {
  const id = 'review-validation';
  const { session } = createOrGetGenerationSession(id);
  const events = [];
  try {
    const pending = requestGenerationReview(id, { positive: 'Style\nForest', negative: 'Blur' },
      { negativeAvailable: false, signal: session.abortCtrl.signal, onEvent: (event) => events.push(event) });
    const reviewId = events[0].reviewId;
    assert.throws(() => settleGenerationReview({ requestId: 'wrong', reviewId, action: 'cancel' }), /no longer/);
    assert.throws(() => settleGenerationReview({ requestId: id, reviewId: 'wrong', action: 'cancel' }), /no longer/);
    for (const prompts of [{ positive: '', negative: '' }, { positive: 'Forest', negative: 1 }, { positive: 'Forest', negative: '', url: 'evil' }]) {
      assert.throws(() => settleGenerationReview({ requestId: id, reviewId, action: 'confirm', prompts }));
    }
    settleGenerationReview({ requestId: id, reviewId, action: 'confirm', prompts: { positive: ' Edited ', negative: 'Ignored' } });
    assert.deepEqual(await pending, { positive: ' Edited ', negative: '' });
    assert.equal(session.pendingReview, null);
    assert.equal(events[1].type, 'image_review_closed');
    assert.throws(() => settleGenerationReview({ requestId: id, reviewId, action: 'confirm', prompts: { positive: 'Replay', negative: '' } }), /no longer/);
  } finally { cleanupGenerationSession(id); }
});

test('review abort and deadline resolve cleanly without invoking execution', async () => {
  for (const abort of [true, false]) {
    const id = `review-${abort}`;
    const { session } = createOrGetGenerationSession(id);
    const events = [];
    try {
      const pending = requestGenerationReview(id, { positive: 'Forest', negative: '' },
        { signal: session.abortCtrl.signal, onEvent: (event) => events.push(event), timeoutMs: 10 });
      if (abort) { abortGenerationByRequestId(id); await assert.rejects(pending, { name: 'AbortError' }); }
      else assert.equal(await pending, null);
      assert.equal(session.pendingReview, null);
      assert.equal(events.at(-1).type, 'image_review_closed');
    } finally { cleanupGenerationSession(id); }
  }
});

test('mock LLM tool cycle invokes mock ComfyUI once, stores PNG and resumes without exposing images', async () => {
  const id = 'mock-tool-image-cycle';
  const promptId = '00000000-0000-4000-8000-000000000001';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-tool-image-'));
  let posted;
  let runs = 0;
  let requests = 0;
    const execution = createComfyExecution({ observeProgress: async () => () => {}, fetchImpl: async (url, options) => {
    if (url.endsWith('/prompt')) { runs += 1; posted = JSON.parse(options.body); return Response.json({ prompt_id: promptId }); }
    if (url.includes('/history/')) return Response.json({ [promptId]: { prompt: [0, promptId], status: { completed: true, status_str: 'success' },
      outputs: { save: { images: [{ filename: 'result.png', subfolder: '', type: 'output' }] } } } });
    if (url.includes('/view?')) return new Response(png);
    throw new Error('Unexpected ComfyUI request');
  }, saveAttachments: async (_avatar, attachments) => {
    await fs.writeFile(path.join(directory, 'image.png'), Buffer.from(attachments[0].dataUrl.split(',')[1], 'base64'));
    return [{ url: '/private/image.png' }];
  } });
  const { session } = createOrGetGenerationSession(id);
  const events = [];
  try {
    const runtime = await createComfyToolRuntime(options({ requestId: id, execution,
      store: { read: async () => ({ ...config, reviewPromptBeforeGeneration: true }) },
      onEvent: (event) => {
        events.push(event);
        if (event.type === 'image_review') settleGenerationReview({ requestId: id, reviewId: event.reviewId,
          action: 'confirm', prompts: { positive: 'Reviewed Forest', negative: 'Reviewed Blur' } });
      } }));
    const transport = createToolTurnTransport({ target: { protocol: 'openai' }, openStream: async (_target, payload) => {
      requests += 1;
      if (requests > 1) {
        assert.doesNotMatch(JSON.stringify(payload), /private|data:image|pixels/);
        assert.deepEqual(JSON.parse(payload.messages.at(-1).content), { status: 'completed', image_count: 1 });
      }
      return { res: Response.json({ choices: [{ message: requests === 1 ? { content: '', tool_calls: [{ id: 'image-1', type: 'function',
        function: { name: 'generate_image', arguments: JSON.stringify(args) } }] } : { content: 'Done.' },
      finish_reason: requests === 1 ? 'tool_calls' : 'stop' }] }) };
    } });
    const result = await createToolExecution({ registry: runtime.registry, handlers: runtime.handlers }).run({ protocol: 'openai',
      payload: { messages: [{ role: 'user', content: 'Draw a forest' }] }, enabled: true, signal: session.abortCtrl.signal, requestTurn: transport });
    assert.equal(result.turn.text, 'Done.');
    assert.equal(runs, 1);
    assert.equal(requests, 2);
    assert.equal(posted.prompt.positive.inputs.text, 'Reviewed Forest');
    assert.deepEqual(await fs.readFile(path.join(directory, 'image.png')), png);
    assert.ok(events.some((event) => event.status === 'completed'));
  } finally { cleanupGenerationSession(id); await fs.rm(directory, { recursive: true, force: true }); }
});

test('review setting defaults off and persists offline with boolean validation', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-review-setting-'));
  const store = createComfyStore(directory);
  const app = express(); app.use(express.json()); app.use(createComfyRouter({ store }));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const put = (value) => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reviewPromptBeforeGeneration: value }) });
  try {
    assert.equal((await store.read()).reviewPromptBeforeGeneration, false);
    assert.equal((await put(true)).status, 200);
    assert.equal((await createComfyStore(directory).read()).reviewPromptBeforeGeneration, true);
    for (const value of [null, 'true', 1]) assert.equal((await put(value)).status, 400);
    assert.equal((await store.read()).reviewPromptBeforeGeneration, true);
  } finally { await new Promise((resolve) => server.close(resolve)); await fs.rm(directory, { recursive: true, force: true }); }
});

test('review UI is exported, showcased, shell-wired and uses canonical controls and tokens', async () => {
  const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');
  const [modal, css, kit, sandbox, shell, workspace, stream, streamer] = await Promise.all([
    read('src/ui/organisms/PromptReviewModal/PromptReviewModal.jsx'), read('src/ui/organisms/PromptReviewModal/PromptReviewModal.css'),
    read('src/ui/index.js'), read('src/ui/tokens/TokenSandbox.jsx'), read('src/app/AppShell/AppShell.jsx'),
    read('src/features/chat/useChatWorkspace.js'), read('src/features/chat/useChatStreaming.js'), read('server/services/llmStreamer.js'),
  ]);
  assert.match(modal, /<Modal/); assert.match(modal, /<Textarea/); assert.match(modal, /<Button/);
  assert.match(css, /var\(--bb-space-4\)/);
  assert.match(kit, /export \{ PromptReviewModal \}/); assert.match(sandbox, /<PromptReviewModal/);
  assert.match(shell, /key=\{chat.imageReview.reviewId\}/);
  const returned = workspace.slice(workspace.lastIndexOf('return {'));
  assert.match(returned, /imageReview: generation.imageReview,/); assert.match(returned, /respondImageReview: generation.respondImageReview,/);
  assert.match(stream, /pending.cardId !== selectedCardId \|\| pending.chatFile !== activeChatFile/);
  assert.match(streamer, /!toolRuntime.sideEffectsStarted/);
});