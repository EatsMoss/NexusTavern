import test from 'node:test';
import assert from 'node:assert/strict';
import { renderPrompt } from '../server/services/promptTemplate.js';
import { createPromptContext } from '../server/services/templates/context.js';
import {
  resolveTemplateMacros as resolveMacros,
} from '../server/services/macroResolver.js';
import { compileChatPrompt } from '../server/services/promptCompiler.js';
import {
  patchGlobalGenerationSettings,
} from '../server/services/generationSettingsStore.js';
import { replaceDisplayMacros } from '../src/core/messages/messageDecorator.js';
import { runWorldInfoEngine } from '../src/core/worlds/worldInfoEngine.js';

const context = { charName: 'Ray', userName: 'Sam' };
const scope = { char: 'Ray', user: 'Sam' };

test.before(() => patchGlobalGenerationSettings({
  squash_system_messages: false,
  openai_max_context: 4096,
  openai_max_tokens: 512,
}));

test('combines Liquid filters and global variables in a preset', () => {
  const compiled = compileChatPrompt({
    cardOverride: { name: 'Ray' },
    messagesOverride: [],
    presetOverride: {
      orderedPrompts: [{
        identifier: 'main', role: 'system', enabled: true,
        content: '{{setglobalvar::flag::ok}}' +
          '{{ card.name | upcase }}:{{getglobalvar::flag}}',
      }],
    },
  });
  const main = compiled.messages.find((m) => m.source === 'main');
  assert.equal(main.content, 'RAY:ok');
  assert.equal(compiled.macroVariableChanges.global.set.flag, 'ok');
});

test('uses native Liquid scope for simple variables', () => {
  const text = [
    "{% assign user = 'local' %}{{user}}:{{ user | upcase }}",
    '{% for char in (1..2) %}{{char}}{% endfor %}:{{char}}',
    '{{description | upcase}}:{{lastChatMessage}}',
  ].join('|');
  assert.equal(renderPrompt(text, scope, {
    ...context, charDescription: 'Pilot', lastMessage: 'Hi',
  }), 'local:LOCAL|12:Ray|PILOT:Hi');
  assert.throws(() => renderPrompt('{{USER}}', scope, context), /undefined/);
  assert.equal(resolveMacros('{{USER}}:{{ChAr}}', context), 'Sam:Ray');
});

test('preserves angle aliases, raw text, and macro arguments', () => {
  const text = [
    '<bot>/<CHAR>/<user>/{{ char }}',
    '{% raw %}<bot> {{char}}{% endraw %}',
    "{{ 'literal {{user}}' }}",
    '{% comment %}{{setvar::v::hidden}}{% endcomment %}{{getvar::v}}',
    "{{// don't print}}{{reverse:y's}}",
    'A {{trim}} B',
  ].join('|');
  assert.equal(renderPrompt(text, scope, context),
    "Ray/Ray/Sam/Ray|<bot> {{char}}|literal {{user}}||s'y|AB");
});

test('filters duplicate names by roster index and native negative slice', () => {
  const characters = [{ name: 'Ray' }, { name: 'Ray' }];
  const messages = [0, 1, 0, 1, 0, -1].map((characterIndex, index) => ({
    characterIndex, index, text: `message ${index}`,
  }));
  const text = [
    '{% for c in characters %}',
    "{% assign own = messages | where: 'characterIndex', forloop.index0 %}",
    "{% assign tail = own | where_exp: 'm', 'm.index > 0' | slice: -1, 1 %}",
    '{% for m in tail %}{{ c.name }}:{{ m.text }};{% endfor %}',
    '{% endfor %}',
  ].join('');
  assert.equal(renderPrompt(text, { characters, messages }, context),
    'Ray:message 4;Ray:message 3;');
  assert.equal(renderPrompt(text, { characters, messages: [] }, context), '');
});

test('exposes only V2 prompt fields for active and listed cards', () => {
  const fields = {
    name: 'Ray', description: 'A pilot', personality: 'Calm',
    scenario: 'On deck', first_mes: 'Hello', mes_example: 'Ray: Hello',
    system_prompt: 'Stay in character', post_history_instructions: 'Listen',
    alternate_greetings: ['Hi'],
  };
  const compiled = compileChatPrompt({
    cardOverride: {
      ...fields, avatar: 'private.png', nickname: 'R', creator: 'Lee',
      tags: ['test'], creator_notes: 'private', character_version: '1',
      extensions: { private: true },
    },
    messagesOverride: [{ role: 'assistant', text: 'Hello' }],
    presetOverride: {
      data: { squash_system_messages: false },
      orderedPrompts: [{
        identifier: 'fields', role: 'system', enabled: true,
        content: '[{{ card | json }},{{ characters.first | json }},' +
          '{{ messages.first.characterIndex }}]',
      }],
    },
  });
  const entry = compiled.messages.find((m) => m.source === 'fields');
  assert.deepEqual(JSON.parse(entry.content), [fields, fields, 0]);
});

test('keeps card, persona and message data separate from template source', () => {
  const literal = "{{char}} {% include 'file' %} {{setvar::v::bad}}";
  const content = [
    '{{ card.name }}:{{char}}:{{ card.personality }}:{{ card.scenario }}',
    '{{ characters.first.description }}',
    '{% if profile.name == user %}true{% endif %}',
    '{{ messages.size }}:{{ messages.first.number }}',
    '{{ messages.first.characterIndex }}',
    '{{ messages.first.text }}{{getvar::v}}',
  ];
  const compiled = compileChatPrompt({
    cardOverride: {
      name: 'Ray', personality: 'Calm', scenario: 'Bridge',
      description: '{{char}} {% if false %}',
    },
    historyEndExclusiveIndex: 2,
    messagesOverride: [
      { role: 'system', text: 'internal' },
      { role: 'user', text: literal },
      { role: 'assistant', text: 'outside cutoff' },
    ],
    presetOverride: {
      data: { squash_system_messages: false },
      orderedPrompts: [{
        identifier: 'main', role: 'system', enabled: true,
        content: content.join('|'),
      }],
    },
  });
  const main = compiled.messages.find((m) => m.source === 'main');
  assert.equal(main.content,
    `Ray:Ray:Calm:Bridge|Ray {% if false %}|true|1:1|-1|${literal}`);
});

test('inserts rendered presets into both card overrides as literal data', () => {
  const ids = ['main', 'jailbreak'];
  const literal = '{{user}} {% if false %}';
  const compiled = compileChatPrompt({
    cardOverride: {
      name: 'Ray', first_mes: '<bot> says hello',
      system_prompt: 'Before {{ Original }}',
      post_history_instructions: '{{original}} after',
    },
    messagesOverride: [{ role: 'user', text: literal }],
    presetOverride: {
      data: { squash_system_messages: false },
      orderedPrompts: ids.map((identifier) => ({
        identifier, role: 'system', enabled: true,
        content: '{{ card.first_mes }}: {{ messages.first.text }}',
      })),
    },
  });
  const base = `Ray says hello: ${literal}`;
  const entries = compiled.messages.filter((m) => ids.includes(m.source));
  assert.deepEqual(entries.map((m) => m.content), [
    `Before ${base}`, `${base} after`,
  ]);
});

test('preserves inserted data and expands legacy variable macros in order', () => {
  const text = '{{setvar::a::2}}{{addvar::a::3}}{{getvar::a}}';
  for (const render of [resolveMacros, (s, c) => renderPrompt(s, scope, c)]) {
    assert.equal(render(text, context), '5');
    assert.equal(render('<bot> <user> <char>', context), 'Ray Sam Ray');
    assert.equal(render('{{original}}', { original: '{{user}}$&' }), '{{user}}$&');
    assert.equal(render('{{random:a\\,b}} {{roll:D1}} {{roll:1}}', context),
      'a,b 1 1');
    assert.equal(render('{{dice:d1}} {{dice:2d1+3}}', context), '1 5');
    assert.equal(render('{{reverse:a🙂}}', context), '🙂a');
    const repeated = render('{{pick:a,b}}'.repeat(32), context);
    assert.match(repeated, /^(a{32}|b{32})$/);
  }
});

for (const render of [resolveMacros, renderPrompt]) {
  const run = (text, chatId = 'demo') => render === resolveMacros
    ? render(text, { ...context, chatId })
    : render(text, scope, { ...context, chatId });

  test(`${render.name}: accepts SillyTavern delimiters`, (t) => {
    let draw = 0;
    t.mock.method(Math, 'random', () => [0, 0.5, 0.99][draw++ % 3]);
    assert.equal(run('{{random::a::b::c}}'.repeat(3)), 'abc');
    assert.equal(run('{{roll::1d20}} '.repeat(3)), '1 11 20 ');
    assert.equal(run('{{random::a, b}}'), 'a, b');
    assert.equal(run('{{ RoLL :: 2d1+3 }} {{roll 2d1+3}}'), '5 5');
    assert.equal(run('{{reverse::word}} {{reverse hello}}'), 'drow olleh');
    assert.equal(run('a{{space::2}}b{{newline::2}}c'), 'a  b\n\nc');
    assert.equal(run('{{setvar :: x :: 4}}{{incvar x}}:{{decvar::x}}' +
      '{{hasvar::x}}{{deletevar::x}}{{hasvar x}}'), '5:4truefalse');
  });

  test(`${render.name}: shares picks across positions and syntaxes`, () => {
    const picks = new Set();
    for (let i = 0; i < 24; i++) {
      const id = `chat-${i}`;
      const value = run('{{pick::a::b::c}}', id);
      assert.match(value, /^[abc]$/);
      assert.equal(run('x{{pick:a,b,c}} {{ PICK :: a :: b :: c }}', id),
        `x${value} ${value}`);
      picks.add(value);
    }
    assert.ok(picks.size > 1);
  });
}

test('uses active greetings, history and limits in prompt macros', () => {
  const compiled = compileChatPrompt({
    cardOverride: {
      name: 'Ray', first_mes: 'Hello', alternate_greetings: ['Hi {{char}}'],
      mes_example: 'Ray: Welcome',
    },
    messagesOverride: [
      { role: 'user', text: 'Question' },
      { role: 'assistant', text: 'Answer' },
      { role: 'user', text: 'Outside the cutoff' },
    ],
    historyEndExclusiveIndex: 2,
    presetOverride: {
      data: {
        squash_system_messages: false,
        openai_max_context: 4096, openai_max_tokens: 512,
      },
      orderedPrompts: [{
        identifier: 'limits', role: 'system', enabled: true,
        content: [
          '{{charFirstMessage}}', '{{charFirstMessage::1}}',
          '{{mesExamplesRaw}}', '{{lastMessageId}}', '{{allChatRange}}',
          '{{maxContextTokens}}', '{{maxResponseTokens}}', '{{maxPrompt}}',
        ].join('|'),
      }],
    },
  });
  const entry = compiled.messages.find((m) => m.source === 'limits');
  assert.equal(entry.content, 'Hello|Hi Ray|Ray: Welcome|1|0-1|4096|512|3584');
});

test('hides both comment forms from prompts and lore matching', () => {
  const text = 'A{{//never}}{{comment:visible}}B';
  assert.equal(resolveMacros(text), 'AB');
  assert.equal(renderPrompt(text, scope), 'AB');
  assert.equal(replaceDisplayMacros(text), 'AvisibleB');
  const entries = [
    { uid: 1, key: ['start'], content: text },
    { uid: 2, key: ['visible', 'never'], content: 'wrong' },
  ];
  const result = runWorldInfoEngine({
    books: [{ name: 'book', entries }],
    scanSettings: { recursive: true, scanDepth: 3, maxRecursionSteps: 3 },
    messages: [`start ${text}`],
  });
  assert.deepEqual(result.activated.map((e) => e.entry.uid), [1]);
});

test('indexes only present characters in the shared template context', () => {
  const card = { name: 'Ray', avatar: 'a', description: 'First' };
  const other = { name: 'Ray', avatar: 'b', description: 'Second' };
  const members = ['muted', 'b', 'missing', 'a'];
  const { scope: data } = createPromptContext({
    card,
    group: { members, disabledMembers: ['muted'] },
    persona: { userName: 'Sam', description: '{{user}} meets {{char}}' },
    history: members.map((avatar) => ({ avatar, role: 'assistant' })),
    loadCard: (avatar) => avatar === 'b' ? other : null,
  });
  assert.equal(data.profile.description, 'Sam meets Ray');
  assert.deepEqual(data.characters.map((c) => c.description), ['Second', 'First']);
  assert.deepEqual(data.messages.map((m) => m.characterIndex), [-1, 0, -1, 1]);
});

test('shares card macros with a plain-text renderer', () => {
  const basic = ({ source, macros }) => macros.expandText(source);
  const text = '<bot> {{user}} {{roll::2d1+3}} {{reverse:abc}} {{other}}';
  assert.equal(renderPrompt(text, scope, context, basic),
    'Ray Sam 5 cba {{other}}');
});

test('swaps engines per compilation without parsing the result again', () => {
  const options = {
    cardOverride: { name: 'Ray', description: 'Pilot {{char}}' },
    messagesOverride: [{ role: 'user', text: '{{char}}' }],
    presetOverride: {
      data: { squash_system_messages: false },
      orderedPrompts: [{
        identifier: 'sample', role: 'system', enabled: true,
        content: '[[description]] [[char]] [[message]]',
      }],
    },
  };
  const alternate = ({ source, scope, macros }) => source
    .replace('[[description]]', () => scope.card.description)
    .replace('[[char]]', () => macros.expand('char'))
    .replace('[[message]]', () => scope.messages[0].text);
  const sample = (result) => result.messages.find((m) => m.source === 'sample');
  assert.equal(sample(compileChatPrompt(options, alternate)).content,
    'Pilot Ray Ray {{char}}');
  assert.equal(sample(compileChatPrompt({ ...options, engine: alternate })).content,
    '[[description]] [[char]] [[message]]');
});

test('applies shared limits and return types to replacement engines', () => {
  const run = (engine, text = 'sample') => renderPrompt(text, scope, context, engine);
  assert.throws(() => run(() => 'ok', 'x'.repeat(150000)), /limit/);
  assert.throws(() => run(({ limits }) => 'x'.repeat(limits.outputChars + 1)),
    /limit/);
  assert.throws(() => run(async () => 'async'), /synchronously/);
  assert.throws(() => run(() => null), /string/);
});

test('rejects file tags, invalid expressions, and oversized templates', () => {
  for (const tag of ['include', 'render', 'layout']) {
    assert.throws(() => renderPrompt(`{% ${tag} 'file' %}`, scope), /not found/);
  }
  assert.throws(() => renderPrompt('{{ missing }}', scope), /undefined/);
  assert.throws(() => renderPrompt('{{ user | missing }}', scope), /filter/);
  assert.throws(() => renderPrompt('{% for x in (1..9999999) %}{% endfor %}',
    scope), /memory/i);
  assert.throws(() => renderPrompt('x'.repeat(150000), scope), /limit/);
  assert.throws(() => renderPrompt('{{text}}', { text: 'x'.repeat(2200000) }),
    /limit/);
});
