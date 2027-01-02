import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGroupCharacterCards,
  buildGroupSystemInstruction,
  formatGroupName,
  formatGroupChatTitle,
  normalizeGroupPromptSettings,
  DEFAULT_GROUP_SYSTEM_PROMPT,
} from '../src/core/groups/groupPromptModel.js';
import {
  extractGroupCharacterMentions,
  stripGroupCharacterTags,
} from '../src/core/groups/groupReplyParser.js';
import {
  buildExtensionInjectedPrompts,
  buildExtensionPromptConfigPatch,
  GROUP_CHAT_SYSTEM_PROMPT_ID,
} from '../src/core/presets/promptGroupsModel.js';
import {
  DEFAULT_GROUP_LIQUID_TEMPLATES,
  hasLiquidSyntax,
  renderLiquidTemplateSafe,
  validateLiquidTemplate,
  normalizeLiquidTemplateSettings,
} from '../src/core/macros/liquidEngine.js';

const SAMPLE_CARDS = [
  {
    avatar: 'noelle.png',
    name: 'Noelle',
    description: 'Tall elf ranger with silver hair.',
    personality: 'Calm, observant.',
    scenario: 'Meeting in the forest.',
    mes_example: '<START>\n{{user}}: Hi\nNoelle: Good day.',
  },
  {
    avatar: 'carol.png',
    name: 'Carol Vance',
    description: 'Hot-headed alchemist carrying vials.',
    personality: 'Impulsive, sarcastic.',
    scenario: 'Searching for herbs.',
    mes_example: '<START>\n{{user}}: Hi\nCarol: What do you want?',
  },
];

test('formatGroupName and formatGroupChatTitle follow canonical scenario + member conventions', () => {
  assert.equal(
    formatGroupName({ scenarioName: 'Tavern', memberNames: ['Noelle', 'Carol'] }),
    'Tavern group: Noelle, Carol',
  );
  assert.equal(
    formatGroupName({ scenarioName: '', memberNames: ['Noelle', 'Carol'] }),
    'group: Noelle, Carol',
  );
  assert.equal(
    formatGroupChatTitle({ scenarioName: 'Tavern', chatNumber: 1 }),
    'Tavern group #1',
  );
  assert.equal(
    formatGroupChatTitle({ scenarioName: '', chatNumber: 2 }),
    'group #2',
  );
});

test('group chat titles use positive sequential numbers and trim the scenario name', () => {
  assert.equal(formatGroupChatTitle(), 'group #1');
  assert.equal(formatGroupChatTitle({ scenarioName: '  Таверна  ', chatNumber: 12 }), 'Таверна group #12');
  assert.equal(formatGroupChatTitle({ chatNumber: '3' }), 'group #3');
  for (const chatNumber of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, null, 'invalid']) {
    assert.equal(formatGroupChatTitle({ chatNumber }), 'group #1');
  }
});

test('buildGroupCharacterCards formats active members in order, skips muted, and includes scenarioCard', () => {
  const result = buildGroupCharacterCards(SAMPLE_CARDS, {
    scenarioCard: { avatar: 'tavern.png', name: 'Tavern', description: 'Warm hearth in a blizzard.' },
    disabledMembers: ['carol.png'],
    subprompts: true,
    excludeExamples: false,
  });

  assert.deepEqual(result.activeMemberNames, ['Noelle']);
  assert.match(result.description, /<Characters_descriptions>/);
  assert.match(result.description, /#Noelle\n<Noelle>\nTall elf ranger/);
  assert.doesNotMatch(result.description, /Carol/);
  assert.equal(result.scenario, 'Warm hearth in a blizzard.');
  assert.match(result.examples, /^<START>\n<Characters_MessagesExamples>/);
});

test('extractGroupCharacterMentions tracks first appearance and additional speaker stack in order', () => {
  const members = [
    { name: 'Noelle', avatar: 'noelle.png', thumbnailUrl: '/thumb/noelle.png' },
    { name: 'Carol Vance', avatar: 'carol.png', thumbnailUrl: '/thumb/carol.png' },
    { name: 'Alistair', avatar: 'alistair.png', thumbnailUrl: '/thumb/alistair.png' },
  ];

  const none = extractGroupCharacterMentions('The fire crackled softly in the tavern.', members);
  assert.equal(none.firstMention, null);
  assert.deepEqual(none.additionalMentions, []);

  const text =
    'Noelle lowered her bow and glanced at Carol while Alistair laughed.\n<replied_chars>Noelle, Carol, Alistair, Noelle</replied_chars>';
  const mentions = extractGroupCharacterMentions(text, members);
  assert.equal(mentions.firstMention?.name, 'Noelle');
  assert.equal(mentions.firstMention?.avatarUrl, '/thumb/noelle.png');
  assert.deepEqual(
    mentions.additionalMentions.map((m) => m.name),
    ['Carol Vance', 'Alistair'],
  );

  assert.equal(
    stripGroupCharacterTags(text),
    'Noelle lowered her bow and glanced at Carol while Alistair laughed.',
  );
  assert.equal(
    stripGroupCharacterTags('The tavern grew quiet.\n<replied_chars>Noel', { isStreaming: true }),
    'The tavern grew quiet.',
  );
});

test('Prompt Manager extension injects include Group Chat rules and build patch cleanly', () => {
  const settings = normalizeGroupPromptSettings({});
  assert.equal(settings.subprompts, true);
  assert.equal(settings.excludeExamples, false);
  assert.equal(settings.systemPromptEnabled, true);
  assert.equal(settings.systemPrompt, DEFAULT_GROUP_SYSTEM_PROMPT);

  const instruction = buildGroupSystemInstruction({
    groupName: 'Forest group: Noelle, Carol Vance',
    activeMemberNames: ['Noelle', 'Carol Vance'],
  });
  assert.match(instruction, /<replied_chars>First Character, Second Character<\/replied_chars>/);
  assert.match(
    instruction,
    /Active characters in "Forest group: Noelle, Carol Vance" \(use these exact names in <replied_chars>\): Noelle, Carol Vance\./,
  );

  const entries = buildExtensionInjectedPrompts({
    activeGroup: {
      id: '12345',
      name: 'Forest group: Noelle, Carol Vance',
      systemPromptEnabled: true,
      systemPrompt: 'Custom rules',
    },
  });
  const groupEntry = entries.find((e) => e.id === GROUP_CHAT_SYSTEM_PROMPT_ID);
  assert.ok(groupEntry);
  assert.equal(groupEntry.slotAnchor, 'before_chat_history');
  assert.equal(groupEntry.prompt.content, 'Custom rules');

  const togglePatch = buildExtensionPromptConfigPatch({
    identifier: GROUP_CHAT_SYSTEM_PROMPT_ID,
    enabled: false,
    extensionToggleOnly: true,
  });
  assert.deepEqual(togglePatch, {
    extensionId: 'group-chat',
    patch: { systemPromptEnabled: false },
  });
});

test('LiquidJS engine evaluates loops/conditionals while preserving ST macros and handling syntax errors safely', () => {
  assert.equal(hasLiquidSyntax('Hello {{user}}'), false);
  assert.equal(hasLiquidSyntax('{% for c in characters %}{{ c.name }}{% endfor %}'), true);
  assert.equal(hasLiquidSyntax('{{ c.name | upcase }}'), true);

  const rendered = renderLiquidTemplateSafe(
    'Members: {% for c in characters %}{{ c.name }}{% unless forloop.last %}, {% endunless %}{% endfor %} | {{random::a::b}} | {{// comment}}',
    { characters: [{ name: 'Noelle' }, { name: 'Carol' }] },
  );
  assert.equal(rendered.ok, true);
  assert.equal(rendered.output, 'Members: Noelle, Carol | {{random::a::b}} | {{// comment}}');

  const broken = renderLiquidTemplateSafe('{% if unclosed', {});
  assert.equal(broken.ok, false);
  assert.equal(broken.output, '{% if unclosed');
  assert.equal(validateLiquidTemplate('{% if unclosed').ok, false);
  assert.equal(validateLiquidTemplate(DEFAULT_GROUP_LIQUID_TEMPLATES.description).ok, true);
});

test('buildGroupCharacterCards renders custom LiquidJS templates when enabled and falls back on syntax error', () => {
  const custom = buildGroupCharacterCards(SAMPLE_CARDS, {
    subprompts: true,
    excludeExamples: false,
    liquidTemplates: normalizeLiquidTemplateSettings({
      enabled: true,
      groupTemplates: {
        description: '{% for c in characters %}[{{ c.name }}]: {{ c.description }}\n{% endfor %}',
      },
    }),
  });
  assert.equal(
    custom.description,
    '[Noelle]: Tall elf ranger with silver hair.\n[Carol Vance]: Hot-headed alchemist carrying vials.',
  );

  const brokenFallback = buildGroupCharacterCards(SAMPLE_CARDS, {
    subprompts: false,
    liquidTemplates: normalizeLiquidTemplateSettings({
      enabled: true,
      groupTemplates: {
        description: '{% for c in characters %}{{ c.name }}',
      },
    }),
  });
  assert.match(brokenFallback.description, /<Characters_descriptions>/);
  assert.match(brokenFallback.description, /#Noelle/);
});
