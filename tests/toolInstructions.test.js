import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { applyApplicationToolInstructions, buildImageToolSystemInstruction, IMAGE_TOOL_SYSTEM_INSTRUCTION } from '../src/core/tools/instructions.js';
import { createToolRegistry } from '../src/core/tools/registry.js';
import { GENERATE_IMAGE_TOOL } from '../src/core/tools/imageTool.js';
import { createToolExecution } from '../server/services/toolExecution.js';
import { buildProviderRequestPayload } from '../server/services/llmProviderAdapters.js';
import { resolveModelCapabilities } from '../server/services/modelCapabilities.js';
import { compileChatPrompt } from '../server/services/promptCompiler.js';

const definitions = createToolRegistry([GENERATE_IMAGE_TOOL]).list();
const occurrences = (payload) => JSON.stringify(payload).split(JSON.stringify(IMAGE_TOOL_SYSTEM_INSTRUCTION).slice(1, -1)).length - 1;
const fixture = (count) => ({
  charName: 'Character', samplers: { max_tokens: 1000, temperature: 1, use_sysprompt: true },
  messages: [
    { role: 'system', content: 'Preset', source: 'main' },
    ...Array.from({ length: count }, (_, index) => ({
      role: index % 2 ? 'user' : 'assistant', content: `History ${index}`, source: 'chatHistory',
    })),
    { role: 'system', content: 'Closing reminder', source: 'closing' },
  ],
});
const toWire = (protocol, compiled) => {
  const target = { protocol, upstreamModelId: 'fixture' };
  const caps = resolveModelCapabilities({ modelId: 'fixture', protocol });
  return buildProviderRequestPayload(target, compiled, caps);
};

test('both image instructions follow all leading system prompts without mutating the original', () => {
  const compiled = fixture(24);
  compiled.messages.splice(1, 0, { role: 'system', content: 'Character instructions', source: 'charDescription' });
  compiled.messages.splice(20, 0, { role: 'system', content: 'Other depth injection', source: 'messageRecapClosing', depth: 4 });
  const original = structuredClone(compiled);
  const result = applyApplicationToolInstructions(compiled, definitions, 'Use visual tags.');
  const index = result.messages.findIndex((message) => message.source === 'applicationToolInstructions');
  assert.equal(index, 2);
  assert.equal(result.messages[index - 1].content, 'Character instructions');
  assert.equal(Object.hasOwn(result.messages[index], 'depth'), false);
  assert.equal(result.messages[index].role, 'system');
  assert.equal(result.messages[index + 1].content, 'History 0');
  assert.equal(result.messages.slice(index + 1).filter((message) => message.source === 'chatHistory').length, 24);
  assert.equal(result.messages[index].content, buildImageToolSystemInstruction('Use visual tags.'));
  assert.equal(occurrences(result), 1);
  assert.deepEqual(compiled, original);
  assert.deepEqual(applyApplicationToolInstructions(result, definitions, 'Use visual tags.'), result);
});

test('instruction placement is independent of history length and supports empty prompts', () => {
  for (const count of [1, 4, 10]) {
    const result = applyApplicationToolInstructions(fixture(count), definitions);
    assert.equal(result.messages[0].content, 'Preset');
    assert.equal(result.messages[1].source, 'applicationToolInstructions');
    assert.equal(result.messages[2].content, 'History 0');
    assert.equal(result.messages.at(-1).content, 'Closing reminder');
  }
  const result = applyApplicationToolInstructions({ messages: [] }, definitions);
  assert.equal(result.messages[0].content, IMAGE_TOOL_SYSTEM_INSTRUCTION);
  assert.throws(() => applyApplicationToolInstructions({}, definitions), /Missing compiled/);
});

test('explicit history boundary preserves preceding prompts of every role and empty history', () => {
  for (const boundary of [
    { role: 'system', content: 'New chat', source: 'newChatPrompt' },
    { role: 'system', content: 'Example', source: 'dialogueExamples' },
    { role: 'user', content: 'User prompt', source: 'promptManager' },
    { role: 'assistant', content: 'Assistant prompt', source: 'promptManager' },
  ]) {
    const compiled = { messages: [
      { role: 'system', content: 'First system prompt', source: 'main' },
      { role: 'system', content: 'Second system prompt', source: 'custom' },
      boundary,
      { role: 'system', content: 'Later system prompt', source: 'closing' },
    ] };
    const result = applyApplicationToolInstructions(compiled, definitions, '', 3);
    assert.equal(result.messages[3].source, 'applicationToolInstructions');
    assert.deepEqual(result.messages.filter((message) => message.source !== 'applicationToolInstructions'), compiled.messages);
  }
  const compiled = { messages: [{ role: 'user', content: 'Hello', source: 'chatHistory' }] };
  assert.equal(applyApplicationToolInstructions(compiled, definitions).messages[0].source, 'applicationToolInstructions');
});

test('provider conversion places image instructions after preset system instructions', () => {
  for (const protocol of ['openai', 'anthropic', 'gemini']) {
    for (const count of [0, 1, 4, 24]) {
      const payload = toWire(protocol, applyApplicationToolInstructions(fixture(count), definitions, 'Use visual tags.'));
      assert.equal(occurrences(payload), 1);
      if (protocol === 'openai') {
        assert.equal(payload.messages[0].content, 'Preset');
        assert.ok(payload.messages.find((message) => message.role === 'system' && message.content.includes(IMAGE_TOOL_SYSTEM_INSTRUCTION)));
      } else {
        const system = protocol === 'anthropic' ? payload.system : payload.systemInstruction;
        const text = JSON.stringify(system);
        assert.match(text, /AVAILABLE APPLICATION TOOLS/);
        assert.match(text, /Use visual tags/);
        assert.ok(text.indexOf('Preset') < text.indexOf('AVAILABLE APPLICATION TOOLS'));
        assert.doesNotMatch(JSON.stringify(protocol === 'gemini' ? payload.contents : payload.messages), /AVAILABLE APPLICATION TOOLS|Use visual tags/);
      }
      const joined = JSON.stringify(protocol === 'gemini' ? payload.contents : payload.messages);
      const injectedAt = joined.indexOf('AVAILABLE APPLICATION TOOLS');
      if (protocol === 'openai' && count) assert.ok(injectedAt < joined.indexOf('History 0'));
    }
  }
});

test('disabled or unavailable image tool leaves ordinary compiled prompts unchanged', () => {
  for (const tools of [[], [{ name: 'other_tool' }]]) {
    const compiled = fixture(24);
    const original = structuredClone(compiled);
    assert.equal(applyApplicationToolInstructions(compiled, tools), compiled);
    assert.deepEqual(compiled, original);
  }
});

test('system instruction survives tool continuation at its original position without duplication', async () => {
  const payload = toWire('openai', applyApplicationToolInstructions(fixture(24), definitions, 'Use visual tags.'));
  const original = structuredClone(payload);
  const index = payload.messages.findIndex((message) => message.content.includes(IMAGE_TOOL_SYSTEM_INSTRUCTION));
  let rounds = 0;
  const execution = createToolExecution({ registry: createToolRegistry([GENERATE_IMAGE_TOOL]),
    handlers: new Map([['generate_image', async () => ({ status: 'completed' })]]) });
  await execution.run({ protocol: 'openai', payload, enabled: true, requestTurn: async ({ payload: request }) => {
    assert.equal(occurrences(request), 1);
    assert.equal(request.messages[index].content, buildImageToolSystemInstruction('Use visual tags.'));
    rounds += 1;
    return rounds === 1 ? { text: '', calls: [{ id: 'image-1', name: 'generate_image', arguments: { positive_prompt: 'Forest' } }] }
      : { text: 'Done', calls: [] };
  } });
  assert.equal(rounds, 2);
  assert.deepEqual(payload, original);
});

test('chat passes tool instructions to primary and fallback compilation before provider conversion', async () => {
  const source = await fs.readFile(new URL('../server/services/llmStreamer.js', import.meta.url), 'utf8');
  assert.equal(source.split('applicationToolDefinitions: toolRuntime.registry.list()').length - 1, 2);
  assert.equal(source.split('imagePromptInstruction: toolRuntime.promptInstruction').length - 1, 2);
  assert.ok(source.indexOf('const toolRuntime = await createComfyToolRuntime') < source.indexOf('let compiled = await prepareChatPrompt'));
  assert.match(source, /const fallbackCompiled = await prepareChatPrompt/);
});

test('compiler inserts before Chat History for user prompts, empty history and all post-processing modes', () => {
  for (const role of ['system', 'user']) {
    for (const mode of ['', 'merge', 'semi', 'strict', 'single']) {
      for (const withHistory of [false, true]) {
        const compiled = compileChatPrompt({
          cardOverride: { name: 'Fixture', first_mes: '' },
          messagesOverride: withHistory ? [{ role: 'user', text: 'HISTORY_BOUNDARY_TEST' }] : [],
          recapOverride: { enabled: false },
          applicationToolDefinitions: definitions, imagePromptInstruction: 'Use visual tags.',
          presetOverride: {
            data: { squash_system_messages: true, custom_prompt_post_processing: mode, new_chat_prompt: '' },
            orderedPrompts: [
              { identifier: 'before', role, content: 'BEFORE_HISTORY_TEST', enabled: true },
              { identifier: 'chatHistory', marker: true, enabled: true },
              { identifier: 'after', role, content: 'AFTER_HISTORY_TEST', enabled: true },
            ],
          },
        });
        const text = compiled.messages.map((message) => message.content).join('\n');
        assert.equal(occurrences(compiled), 1);
        assert.ok(text.indexOf('BEFORE_HISTORY_TEST') < text.indexOf('AVAILABLE APPLICATION TOOLS'));
        assert.ok(text.indexOf('AVAILABLE APPLICATION TOOLS') < text.indexOf('AFTER_HISTORY_TEST'));
        if (withHistory) assert.ok(text.indexOf('AVAILABLE APPLICATION TOOLS') < text.indexOf('HISTORY_BOUNDARY_TEST'));
        assert.ok(compiled.stats.totalTokens > 0);
      }
    }
  }
});

test('user instructions follow the declaration in XML with escaped delimiters and no empty tags', () => {
  const instruction = 'Use visual tags.\nFocus on lighting.';
  assert.equal(buildImageToolSystemInstruction(instruction), `${IMAGE_TOOL_SYSTEM_INSTRUCTION}\n\n<image_prompt_instructions>\n${instruction}\n</image_prompt_instructions>`);
  for (const value of ['', '  \n\t']) assert.equal(buildImageToolSystemInstruction(value), IMAGE_TOOL_SYSTEM_INSTRUCTION);
  const text = buildImageToolSystemInstruction(' A & B <scene> </image_prompt_instructions> ');
  assert.ok(text.endsWith('<image_prompt_instructions>\n A &amp; B &lt;scene&gt; &lt;/image_prompt_instructions&gt; \n</image_prompt_instructions>'));
  assert.equal(text.split('</image_prompt_instructions>').length - 1, 1);
  assert.throws(() => buildImageToolSystemInstruction(1), /must be text/);
});
