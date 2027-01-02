import test from 'node:test';
import assert from 'node:assert/strict';
import { compileChatPrompt } from '../server/services/promptCompiler.js';
import {
  patchGlobalGenerationSettings,
} from '../server/services/generationSettingsStore.js';
import { createPromptContext } from '../src/core/templates/context.js';
import {
  displayTemplate, renderTemplate,
} from '../src/core/templates/engine.js';

const data = { charName: 'Ray', userName: 'Sam' };
const history = prompt('chatHistory');

function prompt(identifier, content = '', options = {}) {
  return { identifier, role: 'system', enabled: true, content, ...options };
}

function compile(orderedPrompts, options = {}) {
  return compileChatPrompt({
    cardOverride: { name: 'Ray' },
    messagesOverride: [],
    recapOverride: { enabled: false },
    autoTitleOverride: { enabled: false },
    presetOverride: { orderedPrompts },
    ...options,
  });
}

function content(result, source) {
  const block = result.messages.find((message) => message.source === source);
  assert.ok(block, `Expected prompt block: ${source}`);
  return block.content;
}

test.before(() => patchGlobalGenerationSettings({
  squash_system_messages: false,
  custom_prompt_post_processing: '',
  new_chat_prompt: '',
  names_behavior: 0,
  openai_max_context: 4096,
  openai_max_tokens: 512,
}));

test('compiles preset blocks, card markers, and dialogue in order', () => {
  const result = compile([
    prompt('main', '{% assign pilot = card.name %}Fly with {{ pilot | upcase }}.'),
    prompt('charDescription', '', { marker: true }),
    prompt('disabled', '{{ missing }}', { enabled: false }),
    history,
    prompt('jailbreak', 'Reply to {{ messages.last.sender }}.'),
  ], {
    cardOverride: { name: 'Ray', description: '{{ char }} is a pilot.' },
    messagesOverride: [
      { role: 'assistant', text: 'Ready.' },
      { role: 'user', text: 'Launch.' },
    ],
  });

  assert.deepEqual(result.messages.map(({ source, role, content: text }) => [
    source, role, text,
  ]), [
    ['main', 'system', 'Fly with RAY.'],
    ['charDescription', 'system', 'Ray is a pilot.'],
    ['chatHistory', 'assistant', 'Ready.'],
    ['chatHistory', 'user', 'Launch.'],
    ['jailbreak', 'system', `Reply to ${result.userName}.`],
  ]);
});

test('projects only public prompt fields onto cards and messages', () => {
  const fields = {
    name: 'Ray', description: 'A pilot', personality: 'Calm',
    scenario: 'On deck', first_mes: 'Hello', mes_example: 'Ray: Hello',
    system_prompt: 'Stay in character', post_history_instructions: 'Listen',
    alternate_greetings: ['Hi'],
  };
  const result = compile([prompt('fields', [
    '[{{ card | json }},{{ characters.first | json }},',
    '{{ messages.first | json }}]',
  ].join(''))], {
    cardOverride: {
      ...fields, avatar: 'private.png', nickname: 'R', creator: 'Lee',
      tags: ['private'], creator_notes: 'private', character_version: '1',
      extensions: { private: true },
    },
    messagesOverride: [{
      role: 'assistant', sender: 'Ray', text: 'Hello', avatar: 'private.png',
      extra: { private: true },
    }],
  });

  assert.deepEqual(JSON.parse(content(result, 'fields')), [fields, fields, {
    index: 0, number: 1, role: 'assistant', sender: 'Ray', characterIndex: 0,
    text: 'Hello',
  }]);
});

test('filters group members and selects dialogue by stable roster index', () => {
  const card = { name: 'Ray', avatar: 'a', description: 'First' };
  const other = { name: 'Ray', avatar: 'b', description: 'Second' };
  const members = ['muted', 'b', 'missing', 'a'];
  const loaded = [];
  const { macroCtx, scope } = createPromptContext({
    card,
    group: { members, disabledMembers: ['muted'] },
    persona: { userName: 'Sam', description: '{{ user }} meets {{ char }}' },
    history: ['muted', 'a', 'missing', 'b', 'a', 'b'].map((avatar, index) => ({
      avatar, role: 'assistant', speakerName: 'Ray', rawContent: `line ${index}`,
    })).concat({ avatar: 'a', role: 'user', rawContent: 'user line' }),
    loadCard: (avatar) => {
      loaded.push(avatar);
      return avatar === 'b' ? other : null;
    },
  });
  const source = [
    '{{ profile.description }}|',
    '{% for c in characters %}',
    "{% assign own = messages | where: 'characterIndex', forloop.index0 %}",
    "{% assign tail = own | where_exp: 'm', 'm.number > 1' | slice: -1, 1 %}",
    '{% for m in tail %}{{ c.name }}/{{ c.description }}:{{ m.text }};',
    '{% endfor %}{% endfor %}',
  ].join('');

  assert.deepEqual(loaded, ['b', 'missing']);
  assert.deepEqual(scope.messages.map((message) => message.characterIndex), [
    -1, 1, -1, 0, 1, 0, -1,
  ]);
  assert.equal(renderTemplate(source, macroCtx),
    'Sam meets Ray|Ray/Second:line 5;Ray/First:line 4;');
});

test('exposes cutoff history before selecting the budgeted suffix', () => {
  const result = compile([
    prompt('limits', [
      '{{ messages.size }}', '{{ lastMessageId }}', '{{ lastChatMessage }}',
      '{{ firstIncludedMessageId }}', '{{ maxContextTokens }}',
      '{{ maxResponseTokens }}', '{{ maxPrompt }}',
    ].join('|')),
    history,
  ], {
    historyEndExclusiveIndex: 4,
    messagesOverride: [
      { role: 'system', text: 'Internal' },
      { role: 'user', text: 'Old' },
      { role: 'assistant', text: 'Long '.repeat(4000) },
      { role: 'user', text: 'Keep this' },
      { role: 'assistant', text: '{{ missing_outside_cutoff }}' },
    ],
  });

  assert.equal(content(result, 'limits'), '3|2|Keep this|2|4096|512|3584');
  assert.deepEqual(result.messages.filter((m) => m.source === 'chatHistory')
    .map((m) => m.content), ['Keep this']);
  assert.equal(result.stats.historyIncluded, 1);
  assert.equal(result.stats.historyTotal, 3);
  assert.ok(result.stats.totalTokens <= result.stats.tokenBudget);
});

test('composes original through Liquid conditions and filters once', () => {
  const result = compile([
    prompt('main', "{{ 'nt_template_count' | incvar }}. {{ card.name }}"),
    prompt('jailbreak', '{{ missing_in_replaced_preset }}'),
    prompt('count', '{{ variables.nt_template_count }}'),
  ], {
    cardOverride: {
      name: 'Ray',
      system_prompt: '{% if original == "1. Ray" %}' +
        '{{ original | upcase }} / {{ original }}{% endif %}',
      post_history_instructions: '{% if false %}{{ original }}{% endif %}After',
    },
  });

  assert.equal(content(result, 'main'), '1. RAY / 1. Ray');
  assert.equal(content(result, 'jailbreak'), 'After');
  assert.equal(content(result, 'count'), '1');
  assert.deepEqual(result.macroVariableChanges.local, {
    set: { nt_template_count: '1' }, remove: [],
  });
});

test('shares preset writes within one compilation and reports both diffs', () => {
  const read = prompt('read', [
    '{{ variables.nt_template_local }}', '{{ globalVariables.nt_template_global }}',
  ].join(':'));
  const result = compile([
    prompt('write', "{{ 'nt_template_local' | addvar: 2 }}" +
      "{{ 'nt_template_global' | addglobalvar: 'ok' }}"),
    prompt('increment', "{{ 'nt_template_local' | incvar }}"),
    read,
    history,
  ], {
    messagesOverride: [{ role: 'user', text: '{{ variables.nt_template_local }}' }],
  });

  assert.equal(content(result, 'read'), '3:ok');
  assert.equal(content(result, 'chatHistory'), '3');
  assert.deepEqual(result.macroVariableChanges, {
    local: { set: { nt_template_local: '3' }, remove: [] },
    global: { set: { nt_template_global: 'ok' }, remove: [] },
  });
  const next = compile([prompt('check',
    "{{ 'nt_template_local' | hasvar }}:{{ 'nt_template_global' | hasglobalvar }}",
  )]);
  assert.equal(content(next, 'check'), 'false:false');
});

test('rejects writes from card fields, overrides, and dialogue', () => {
  const write = "{{ 'nt_template_blocked' | addglobalvar: 'bad' }}";
  for (const options of [
    { cardOverride: { name: 'Ray', description: write } },
    { cardOverride: { name: 'Ray', system_prompt: write } },
    { messagesOverride: [{ role: 'user', text: write }] },
  ]) {
    assert.throws(() => compile([prompt('main', 'Fly'), history], options),
      /read-only/);
  }
});

test('does not commit writes from a failed preset render', () => {
  const commits = [];
  assert.throws(() => renderTemplate(
    "{{ 'flag' | addvar: 'ok' }}{{ missing }}", data,
    { commit: (changes) => commits.push(changes) },
  ), /undefined variable/i);
  assert.deepEqual(commits, []);
});

test('inserts message and original values without evaluating them again', () => {
  const literal = "{{ char }} {% include 'file' %}";
  const message = `{% raw %}${literal}{% endraw %}`;
  const result = compile([
    prompt('main', '{{ messages.first.text }}'),
    history,
  ], {
    cardOverride: { name: 'Ray', system_prompt: '[{{ original }}]' },
    messagesOverride: [{ role: 'user', text: message }],
  });

  assert.equal(content(result, 'main'), `[${message}]`);
  assert.equal(content(result, 'chatHistory'), literal);
});

test('renders primary and alternate greetings in the active card context', () => {
  const result = compile([
    prompt('greetingFields', [
      '{{ charFirstMessage }}', '{{ greetings[1] }}',
      '{{ card.alternate_greetings.first }}', '{{ mesExamplesRaw }}',
    ].join('|')),
    history,
  ], {
    cardOverride: {
      name: 'Ray', first_mes: 'Hello from {{ char }}',
      alternate_greetings: ['Hi from {{ char | upcase }}'],
      mes_example: '{{ char }}: Welcome',
    },
  });

  assert.equal(content(result, 'greetingFields'),
    'Hello from Ray|Hi from RAY|Hi from RAY|Ray: Welcome');
  assert.equal(content(result, 'chatHistory'), 'Hello from Ray');
});

test('omits Liquid comments without evaluating their contents', () => {
  const result = compile([prompt('main', [
    'A{% # inline comment %}',
    "{% comment %}{{ 'hidden' | incvar }}{{ missing }}{% endcomment %}B",
  ].join(''))]);

  assert.equal(content(result, 'main'), 'AB');
  assert.deepEqual(result.macroVariableChanges.local, { set: {}, remove: [] });
});

test('reports strict Liquid errors and enforces template limits', () => {
  for (const tag of ['include', 'render', 'layout']) {
    assert.throws(() => renderTemplate(`{% ${tag} 'file' %}`, data),
      /not found/i);
  }
  assert.throws(() => renderTemplate('{{ missing }}', data), /undefined/i);
  assert.throws(() => renderTemplate('{{ user | missing }}', data), /filter/i);
  assert.throws(() => renderTemplate('{% if %}', data));
  assert.throws(() => renderTemplate('x'.repeat(150000), data), /limit/i);
  assert.throws(() => renderTemplate('{{ text }}', {
    scope: { text: 'x'.repeat(2200000) },
  }), /limit/i);
  assert.throws(() => compile([prompt('main', '{{ missing }}')]), /undefined/i);
  assert.match(displayTemplate('{{ missing }}', data), /^Template error:/);
});
