import { patchGlobalGenerationSettings } from '../server/services/generationSettingsStore.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMacroTemplateContext } from '../src/core/macros/macroTemplates.js';
import { renderTemplate as resolveMacros } from '../src/core/templates/engine.js';
import { scanWorldInfoForPrompt } from '../server/services/worldInfoScanner.js';
import { compileChatPrompt } from '../server/services/promptCompiler.js';

test('template context maps ST instruct fields without enabling a different backend', () => {
  const context = buildMacroTemplateContext({ instruct: {
    input_sequence: 'User:', output_sequence: 'Assistant:', first_output_sequence: 'First:',
    last_input_sequence: 'Last:', story_string_prefix: '<story>', stop_sequence: '</s>',
  }, context: { example_separator: '<START>', chat_start: '[Chat]' },
  sysprompt: { content: 'System' }, reasoning: { prefix: '<think>', suffix: '</think>' } });
  assert.equal(resolveMacros('{{instructUserPrefix}}|{{instructAssistantPrefix}}|{{instructFirstAssistantPrefix}}|{{instructLastUserPrefix}}', context), 'User:|Assistant:|First:|Last:');
  assert.equal(resolveMacros('{{chatSeparator}}|{{chatStart}}|{{defaultSystemPrompt}}|{{reasoningPrefix}}', context), '<START>|[Chat]|System|<think>');
});

test('outlet entries are collected by key instead of being injected as ordinary world info', () => {
  const result = scanWorldInfoForPrompt({ card: { name: 'Test', character_book: { entries: [
    { id: 0, keys: [], content: 'Hello {{user}}', constant: true, position: 7, outletName: 'greeting' },
    { id: 1, keys: [], content: 'Second', constant: true, position: 7, outletName: 'greeting' },
  ] } }, settings: {}, macroCtx: { userName: 'Bob' } });
  assert.equal(result.beforeText, '');
  assert.equal(result.afterText, '');
  assert.match(resolveMacros("{{'greeting' | outlet}}", { outlets: result.outlets }), /Hello Bob/);
  assert.match(result.outlets.greeting, /Second/);
  assert.equal(resolveMacros("{{'__proto__' | outlet}}", { outlets: {} }), '');
});

test('firstIncludedMessageId resolves after history budgeting, including in pre-history prompts', async () => {
  await patchGlobalGenerationSettings({ openai_max_context: 512, openai_max_tokens: 100, new_chat_prompt: '', squash_system_messages: false });
  const compiled = compileChatPrompt({ cardOverride: { name: 'Test' },
    messagesOverride: Array.from({ length: 12 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', text: `${index}: ${'x'.repeat(500)}` })),
    presetOverride: { data: { openai_max_context: 512, openai_max_tokens: 100, new_chat_prompt: '', squash_system_messages: false },
      orderedPrompts: [{ identifier: 'main', role: 'system', enabled: true, content: 'First: {{firstIncludedMessageId}}' },
        { identifier: 'chatHistory', marker: true, enabled: true }] } });
  const firstHistory = compiled.messages.find((message) => message.source === 'chatHistory');
  const expected = Number(firstHistory.label.match(/#(\d+)/)[1]) - 1;
  assert.ok(expected > 0);
  assert.equal(compiled.messages.find((message) => message.source === 'main').content, `First: ${expected}`);
  assert.equal(compiled.messages.some((message) => message.content.includes('{{firstIncludedMessageId}}')), false);
});