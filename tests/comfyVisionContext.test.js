import { patchGlobalGenerationSettings } from '../server/services/generationSettingsStore.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePromptAttachments } from '../server/services/promptAttachments.js';
import { compileChatPrompt } from '../server/services/promptCompiler.js';
import { buildOpenAiPayload, buildAnthropicPayload, buildGeminiPayload } from '../server/services/llmProviderAdapters.js';
import { resolveModelCapabilities } from '../server/services/modelCapabilities.js';

const attachment = (value) => ({ kind: 'image', name: 'synthetic.png', mimeType: 'image/png', url: `data:image/png;base64,${Buffer.from(value).toString('base64')}` });
const plugin = (value) => ({ id: 'comfyui', messageId: 'image', activeVariant: 1,
  variants: [{ attachments: [attachment('archived')] }, { attachments: [attachment(value)] }] });
const compile = async (messages, enabled) => {
  await patchGlobalGenerationSettings({ media_inlining: enabled });
  return compileChatPrompt({
  cardOverride: { name: 'Fixture', first_mes: '', description: '' },
  messagesOverride: messages,
  recapOverride: { enabled: false },
  presetOverride: { data: { media_inlining: enabled, names_behavior: 0, max_context: 8192, max_tokens: 256 },
    orderedPrompts: [{ identifier: 'chatHistory', name: 'History', marker: true, enabled: true }] },
}); };

test('prompt attachments select the active image variant of the active text reply', async () => {
  const root = plugin('root');
  const active = plugin('selected');
  const message = { extra: { nexustavern: { plugin: root } }, swipe_id: 1,
    swipe_info: [{ extra: { nexustavern: { plugin: root } } }, { extra: { nexustavern: { plugin: active } } }] };
  assert.deepEqual(resolvePromptAttachments(message), [attachment('selected')]);
  message.swipe_info[1].extra.nexustavern.plugin = null;
  assert.deepEqual(resolvePromptAttachments(message), []);
  assert.deepEqual(resolvePromptAttachments({ attachments: [attachment('ordinary')] }), [attachment('ordinary')]);
});

test('legacy system image cards use their active swipe without admitting unrelated system messages', async () => {
  const message = { name: 'ComfyUI', is_system: true, mes: '',
    extra: { media: [{ type: 'image', url: attachment('old').url }], nexustavern: { plugin: { id: 'comfyui' } } },
    swipe_id: 1, swipe_info: [{}, { extra: { media: [{ type: 'image', url: attachment('legacy-selected').url }] } }] };
  const compiled = await compile([message, { is_system: true, mes: 'UNRELATED_SYSTEM_MARKER' }, { is_user: true, mes: 'Describe it.' }], true);
  assert.equal(compiled.messages.flatMap((turn) => turn.images || [])[0].base64Data, Buffer.from('legacy-selected').toString('base64'));
  assert.doesNotMatch(JSON.stringify(compiled.messages), /UNRELATED_SYSTEM_MARKER/);
});

test('the existing media toggle exclusively controls generated images and image token estimates', async () => {
  const messages = [{ is_user: true, mes: 'Draw it.' }, { name: 'Fixture', mes: 'Here it is.', extra: { nexustavern: { plugin: plugin('selected') } } },
    { is_user: true, mes: 'Describe it.' }];
  const before = JSON.stringify(messages);
  const off = await compile(messages, false);
  const on = await compile(messages, true);
  assert.equal(off.messages.flatMap((turn) => turn.images || []).length, 0);
  assert.equal(on.messages.flatMap((turn) => turn.images || []).length, 1);
  const imageTurn = on.messages.find((turn) => turn.images?.length);
  assert.equal(imageTurn.role, 'assistant');
  assert.equal(imageTurn.images[0].base64Data, Buffer.from('selected').toString('base64'));
  assert.equal(imageTurn.tokens - off.messages.find((turn) => turn.content === imageTurn.content).tokens, 256);
  assert.equal(JSON.stringify(messages), before);
  for (const [protocol, build] of [['openai', buildOpenAiPayload], ['anthropic', buildAnthropicPayload], ['gemini', buildGeminiPayload]]) {
    const target = { protocol, upstreamModelId: 'fixture', routeId: protocol };
    const caps = resolveModelCapabilities({ protocol, modelId: 'fixture' });
    const enabled = JSON.stringify(build(target, on, caps, false));
    const disabled = JSON.stringify(build(target, off, caps, false));
    assert.ok(enabled.includes(Buffer.from('selected').toString('base64')), protocol);
    assert.ok(!disabled.includes(Buffer.from('selected').toString('base64')), protocol);
    assert.ok(!enabled.includes(Buffer.from('archived').toString('base64')), protocol);
    assert.doesNotMatch(enabled, /activeVariant|variants|snapshot|promptId/);
  }
});

test('image-only replies obey Off and cleared replies never inherit an old batch', async () => {
  const imageOnly = { mes: '', extra: { nexustavern: { plugin: plugin('image-only') } } };
  assert.equal((await compile([imageOnly], false)).messages.flatMap((turn) => turn.images || []).length, 0);
  assert.equal((await compile([imageOnly], true)).messages.flatMap((turn) => turn.images || []).length, 1);
  const cleared = { ...imageOnly, swipe_id: 1, swipe_info: [{}, { extra: { nexustavern: { plugin: null } } }] };
  assert.equal((await compile([cleared], true)).messages.flatMap((turn) => turn.images || []).length, 0);
});

test('generated images use the existing four-message vision limit and skip unavailable files', async () => {
  const messages = Array.from({ length: 6 }, (_, index) => ({ mes: `Image ${index}`,
    extra: { nexustavern: { plugin: plugin(`selected-${index}`) } } }));
  const compiled = await compile(messages, true);
  const images = compiled.messages.flatMap((turn) => turn.images || []);
  assert.equal(images.length, 4);
  assert.deepEqual(images.map((image) => Buffer.from(image.base64Data, 'base64').toString()),
    ['selected-2', 'selected-3', 'selected-4', 'selected-5']);
  const missing = plugin('missing');
  missing.variants[1].attachments = [{ kind: 'image', url: '/user/images/nonexistent-comfy-test.png' }];
  assert.equal((await compile([{ mes: 'Missing image', extra: { nexustavern: { plugin: missing } } }], true))
    .messages.flatMap((turn) => turn.images || []).length, 0);
  missing.activeVariant = 100;
  assert.deepEqual(resolvePromptAttachments({ extra: { nexustavern: { plugin: missing } } }), []);
});