import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  displayTemplate, templateResult,
} from '../src/core/templates/engine.js';
import { replaceDisplayMacros } from '../src/core/messages/messageDecorator.js';
import { buildMacroHistory } from '../src/core/macros/macroHistory.js';
import { createDisplayContext } from '../src/core/templates/context.js';
import {
  resolveCharacterRowSnippet,
} from '../src/ui/molecules/CharacterCardRow/characterCardRowUtils.js';

test('display macros resolve context values and read variables without any mutation', () => {
  const variables = new Map([['count', '7']]);
  const globalVariables = { shared: 'Hello' };
  const context = { variables, globalVariables, charDescription: 'Knight' };
  const input = '{{user}}|{{description}}|{{variables.count}}|{{globalVariables.shared}}';
  assert.equal(replaceDisplayMacros(input, '$& Bob', 'Alice', context), '$& Bob|Knight|7|Hello');
  assert.match(displayTemplate("{{'count' | incvar}}", context), /read-only/);
  assert.equal(variables.get('count'), '7');
  assert.deepEqual(globalVariables, { shared: 'Hello' });
});

test('display handles native tags, literal values, and template errors', () => {
  const context = { userName: 'Ada', charDescription: '{{user}}' };
  const source = '{% if user %}{{description}}{% endif %}{% comment %}hidden{% endcomment %}';
  assert.equal(displayTemplate(source, context), '{{user}}');
  const aliases = '<user>/<bot>/<char>/<group>';
  assert.equal(displayTemplate(aliases, context), aliases);
  assert.match(displayTemplate('{% if user %}', context), /^Template error:/);
});

test('display exposes public fields and keeps visible history literal', () => {
  const context = createDisplayContext({
    card: { name: 'Ray', scenario: 'Orbit', private: 'hidden' },
    userName: 'Ada', persona: { description: 'Pilot' },
    messages: [{ isUser: true, text: '{{user}}' }],
    metadata: { variables: { n: 3 } },
  });
  const source = '{{profile.name}}|{{characters[0].name}}|{{scenario}}|' +
    '{{messages.last.text}}|{{variables.n}}';
  assert.equal(displayTemplate(source, context), 'Ada|Ray|Orbit|{{user}}|3');
  assert.match(templateResult('{{card.private}}', context).error, /private/);
});

test('character previews render Liquid before snippet formatting', () => {
  const item = {
    name: 'Knight', descriptionPreview: '**A knight**',
    first_mes: '{% if user %}{{user}}: {{description}}{% endif %}',
  };
  assert.deepEqual(resolveCharacterRowSnippet(item, { userName: 'Ada' }), {
    text: 'Ada: A knight', isIntro: true,
  });
  const invalid = resolveCharacterRowSnippet({ ...item, first_mes: '{% if user %}' });
  assert.match(invalid.text, /^Template error:/);
});


test('message rendering receives macro context and preserves custom memo invalidation', () => {
  const card = fs.readFileSync(new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx', import.meta.url), 'utf8');
  const decorator = fs.readFileSync(new URL('../src/ui/molecules/MessageDecorator/MessageDecorator.jsx', import.meta.url), 'utf8');
  assert.equal((card.match(/macroContext=\{macroContext\}/g) || []).length,
    (card.match(/<MessageDecorator\b/g) || []).length);
  assert.match(card, /prev\.macroContext === next\.macroContext/);
  const text = 'Template error: {{user}}';
  assert.deepEqual(templateResult(text, { userName: 'Ada' }), {
    text: 'Template error: Ada', error: '',
  });
  assert.match(decorator, /usePluginDisplayText\(\s*renderedText,/);
});

test('history summary includes the full chat tail and selected swipe but no message array', () => {
  const messages = [
    { is_user: true, mes: 'User turn', send_date: '2026-12-07T12:00:00Z' },
    { mes: 'stale', swipes: ['First', 'Selected'], swipe_id: 1 },
    { is_system: true, mes: 'System tail' },
  ];
  const summary = buildMacroHistory(messages);
  assert.equal(summary.lastMessage, 'System tail');
  assert.equal(summary.lastCharMessage, 'Selected');
  assert.equal(summary.lastUserMessage, 'User turn');
  assert.equal(summary.lastMessageId, 2);
  assert.equal(summary.messages, undefined);

});
