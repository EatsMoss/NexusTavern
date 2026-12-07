import test from 'node:test';
import assert from 'node:assert/strict';
import {
  USER_MESSAGE_PROMPT_ID,
  buildUserMessagePrompt,
  readUserMessageTemplate,
  writeUserMessageTemplate,
  wrapUserMessage,
} from '../src/core/presets/userMessageTemplate.js';
import { resolvePromptEditorTarget } from '../src/ui/organisms/PromptManager/promptGroupsModel.js';
import { compileChatPrompt } from '../server/services/promptCompiler.js';

test('user message template preserves unrelated preset extensions and whitespace', () => {
  const data = { extensions: { other: { value: 1 }, nexustavern: { other: true } } };
  const saved = writeUserMessageTemplate(data, { prefix: '<user>\n', postfix: '\n</user>' });
  assert.deepEqual(saved.extensions.other, data.extensions.other);
  assert.equal(saved.extensions.nexustavern.other, true);
  assert.equal(data.extensions.nexustavern.userMessage, undefined);
  assert.deepEqual(readUserMessageTemplate(JSON.parse(JSON.stringify(saved))), { affixesEnabled: true, prefix: '<user>\n', postfix: '\n</user>' });
  assert.equal(wrapUserMessage('hello', readUserMessageTemplate(saved)), '<user>\nhello\n</user>');
  assert.deepEqual(readUserMessageTemplate({ extensions: { nexustavern: { userMessage: { prefix: 123 } } } }), { affixesEnabled: true, prefix: '', postfix: '' });
  assert.equal(wrapUserMessage('hello', readUserMessageTemplate()), 'hello');
});

test('user message editor target is synthetic and cannot enter the prompt order', () => {
  const data = writeUserMessageTemplate({}, { prefix: 'before', postfix: 'after' });
  const target = resolvePromptEditorTarget([], { mode: 'prompt', id: USER_MESSAGE_PROMPT_ID }, null, data);
  assert.deepEqual(target.target, buildUserMessagePrompt(data));
  assert.equal(target.isInherited, false);
  assert.equal(target.target.role, 'user');
});

test('affix toggle preserves text, survives storage and stays disabled when text is edited', () => {
  const original = writeUserMessageTemplate({}, { prefix: '<user>', postfix: '</user>' });
  const disabled = writeUserMessageTemplate(original, { ...readUserMessageTemplate(original), affixesEnabled: false });
  const restored = JSON.parse(JSON.stringify(disabled));
  assert.deepEqual(readUserMessageTemplate(restored), { affixesEnabled: false, prefix: '<user>', postfix: '</user>' });
  assert.equal(wrapUserMessage('hello', readUserMessageTemplate(restored), () => { throw new Error('Disabled affixes must not resolve macros'); }), 'hello');
  const edited = writeUserMessageTemplate(restored, { prefix: '<request>', postfix: '</request>' });
  assert.equal(readUserMessageTemplate(edited).affixesEnabled, false);
  assert.equal(buildUserMessagePrompt(edited).enabled, true);
  const enabled = writeUserMessageTemplate(edited, { ...readUserMessageTemplate(edited), affixesEnabled: true });
  assert.equal(wrapUserMessage('hello', readUserMessageTemplate(enabled)), '<request>hello</request>');
});

function compile(messages, template, options = {}) {
  return compileChatPrompt({
    cardOverride: { name: 'Test Character', first_mes: '' },
    messagesOverride: messages,
    recapOverride: { enabled: false },
    presetOverride: {
      data: writeUserMessageTemplate({
        squash_system_messages: false,
        names_behavior: 0,
        new_chat_prompt: '',
        openai_max_context: 8192,
        openai_max_tokens: 256,
      }, template),
      orderedPrompts: [{ identifier: 'chatHistory', marker: true, enabled: true }],
    },
    ...options,
  }).messages.filter((message) => message.source === 'chatHistory');
}

test('compiler wraps only the last user message and preserves Continue ordering and original input', () => {
  const messages = [
    { role: 'user', name: 'Player', text: 'Earlier request' },
    { role: 'assistant', name: 'Test Character', text: 'Earlier reply' },
    { role: 'user', name: 'Player', text: 'Latest request' },
    { role: 'assistant', name: 'Test Character', text: 'Latest reply' },
  ];
  const original = structuredClone(messages);
  const baseline = compile(messages, {});
  const wrapped = compile(messages, { prefix: '<request>\n', postfix: '\n</request>' }, { continueMode: true });
  assert.deepEqual(wrapped.map((message) => message.role), baseline.map((message) => message.role));
  assert.equal(wrapped.length, 4);
  assert.equal(wrapped[0].content, baseline[0].content);
  assert.equal(wrapped[2].content, `<request>\n${baseline[2].content}\n</request>`);
  assert.equal(wrapped[3].content, baseline[3].content);
  assert.ok(wrapped[2].tokens > baseline[2].tokens);
  assert.deepEqual(messages, original);
  const disabled = compile(messages, { prefix: '<request>\n', postfix: '\n</request>', affixesEnabled: false }, { continueMode: true });
  assert.deepEqual(disabled, baseline);
});

test('compiler applies macros to wrappers and targets pending input or regeneration context', () => {
  const messages = [
    { role: 'user', name: 'Player', text: 'First request' },
    { role: 'assistant', name: 'Test Character', text: 'Reply' },
    { role: 'user', name: 'Player', text: 'Later request' },
  ];
  const template = { prefix: '{{char}}: <request>\n', postfix: '\n</request>' };
  const pending = compile(messages, template, { draftUserMessage: 'Pending request' });
  const pendingBaseline = compile(messages, {}, { draftUserMessage: 'Pending request' });
  assert.equal(pending.at(-1).content, `Test Character: <request>\n${pendingBaseline.at(-1).content}\n</request>`);
  assert.doesNotMatch(pending[2].content, /<request>/);
  const regenerate = compile(messages, template, { historyEndExclusiveIndex: 2, generationType: 'swipe' });
  const regenerateBaseline = compile(messages, {}, { historyEndExclusiveIndex: 2, generationType: 'swipe' });
  assert.equal(regenerate[0].content, `Test Character: <request>\n${regenerateBaseline[0].content}\n</request>`);
  assert.equal(regenerate[1].content, 'Reply');
  const noUser = compile([{ role: 'assistant', name: 'Test Character', text: 'Greeting' }], template);
  assert.equal(noUser[0].content, 'Greeting');
});