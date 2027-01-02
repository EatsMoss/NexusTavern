import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { isolateServer } from './serverFixture.js';
import {
  advancePromptTurn, injectPrompts, promptRows,
} from '../src/core/chats/ephemeralPrompts.js';

function pending(content, options = {}) {
  return Object.freeze({ role: 'system', depth: -1, content, ...options });
}

function withId(prompt) {
  return { id: randomUUID(), ttl: 2, ...prompt };
}

test('place only active prompts and live previews in chat gaps', () => {
  const at = (depth) => withId(pending(String(depth), { depth }));
  const rows = promptRows({
    prompts: [-9, 0, 1, -2, 3, 9].map(at),
    preview: { prompts: [at(-1)] },
    expiredPrompts: [at(-1), at(-2), at(9)],
  }, 3);
  const depths = (gap) => rows.get(gap).map(({ depth }) => depth);
  assert.deepEqual(depths(0), [-9, 0]);
  assert.deepEqual(depths(1), [1]);
  assert.deepEqual(depths(2), [-2]);
  assert.deepEqual(depths(3), [3, 9, -1]);
});

test('exclude expired prompts from chat in every generation mode', () => {
  const active = withId(pending('Active'));
  const expired = withId(pending('Expired', { ttl: 1 }));
  const state = { prompts: [active], expiredPrompts: [expired] };
  for (const [mode, gap] of [['reply', 19], ['swipe', 19], ['continue', 20]]) {
    assert.deepEqual(promptRows(state, 20, mode), new Map([[gap, [active]]]));
  }
});

test('retain expired prompts until the next saved message', () => {
  const first = withId(pending('First', { ttl: 1 }));
  const second = withId(pending('Second'));
  const active = { ...second, ttl: 1 };
  const injection = withId(pending('Decision', { ttl: 1 }));
  const turn = advancePromptTurn({ prompts: [first, second] }, [injection]);
  assert.deepEqual(turn, {
    prompts: [active], expiredPrompts: [first, injection],
  });
  const next = advancePromptTurn(turn);
  assert.deepEqual(next, { prompts: [], expiredPrompts: [active] });
  assert.deepEqual(advancePromptTurn(next), { prompts: [], expiredPrompts: [] });
  assert.deepEqual(advancePromptTurn(turn), next);
  assert.equal(second.ttl, 2);
});

test('Compile temporary prompts literally at their chat depth', async (t) => {
  const server = await isolateServer(t);
  const [{ compileChatPrompt }] = await server.load('services/promptCompiler.js');
  const history = [
    { name: 'User', is_user: true, mes: 'First message' },
    { name: 'User', is_user: true, mes: 'Middle message' },
    { name: 'Guide', is_user: false, mes: 'Last message' },
  ];
  const { key, baseline, read } = await server.chat('compile.jsonl', {
    note_prompt: 'Author note for {{char}}',
    note_interval: 1, note_depth: 1, note_position: 1,
  }, history);
  const preset = {
    data: { squash_system_messages: false, custom_prompt_post_processing: '',
      new_chat_prompt: '', names_behavior: -1 },
    orderedPrompts: [{ identifier: 'chatHistory', enabled: true, marker: true }],
  };
  const presetOverride = injectPrompts(preset, [
    pending('At the top {{char}}', { depth: -99 }),
    pending('Beyond history', { depth: 99 }),
    pending('Depth one', { depth: 1 }),
    pending('Depth zero', { depth: 0 }),
    pending('Before last', { depth: -2, role: 'user' }),
    pending('At the bottom', { role: 'assistant' }),
    pending('\nSame depth for {{char}}\n', { depth: -2 }),
    pending('After first', { depth: 1 }), pending('End of history'),
  ]);
  const compiled = compileChatPrompt({
    ...key, cardOverride: { name: 'Guide' }, presetOverride,
    recapOverride: { enabled: false }, autoTitleOverride: { enabled: false },
  });
  assert.deepEqual(compiled.messages.map(({ role, content }) => [role, content]), [
    ['system', 'At the top {{char}}'], ['system', 'Depth zero'],
    ['user', history[0].mes], ['system', 'Depth one'], ['system', 'After first'],
    ['user', history[1].mes], ['system', 'Author note for Guide'],
    ['user', 'Before last'], ['system', '\nSame depth for {{char}}\n'],
    ['assistant', history[2].mes], ['system', 'Beyond history'],
    ['assistant', 'At the bottom'], ['system', 'End of history'],
  ]);
  assert.deepEqual(await read(), baseline);
});
