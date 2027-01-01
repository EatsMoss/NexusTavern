import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolveDisplayMacros } from '../src/core/macros/macroDisplay.js';
import { replaceDisplayMacros } from '../src/core/messages/messageDecorator.js';
import { buildMacroHistory } from '../src/core/macros/macroHistory.js';

test('display macros resolve context values and read variables without any mutation', () => {
  const variables = new Map([['count', '7']]);
  const globalVariables = { shared: 'Hello' };
  const context = { variables, globalVariables, lastMessage: 'Previous', charDescription: 'Knight',
    sourceId: 'message:4', chatId: 'test', currentSwipeId: 2 };
  const input = '{{USER}}|{{description}}|{{lastchatmessage}}|{{getvar::count}}|{{getglobalvar::shared}}|{{currentSwipeId}}';
  assert.equal(replaceDisplayMacros(input, '$& Bob', 'Alice', context), '$& Bob|Knight|Previous|7|Hello|2');
  const writes = '{{setvar::count::8}}{{incvar::count}}{{deleteglobalvar::shared}}{{getvar::count}}';
  assert.equal(resolveDisplayMacros(writes, context), '7');
  assert.equal(variables.get('count'), '7');
  assert.deepEqual(globalVariables, { shared: 'Hello' });
});

test('ignored display mutations do not execute nested variable changes', () => {
  const variables = new Map([['count', '7']]);
  assert.equal(resolveDisplayMacros('{{setvar::x::{{incvar::count}}}}', { variables }), '');
  assert.equal(variables.get('count'), '7');
  assert.equal(variables.has('x'), false);
});

test('display random, pick and roll are deterministic across rerenders', () => {
  const context = { chatId: 'chat', sourceId: 'message:1' };
  const text = '{{random::red::green::blue}} {{roll::2d6}} {{pick::a::b::c}}';
  const first = resolveDisplayMacros(text, context);
  for (let i = 0; i < 20; i += 1) assert.equal(resolveDisplayMacros(text, context), first);
  assert.match(first, /^(red|green|blue) \d+ [abc]$/);
});

test('message rendering receives macro context and preserves custom memo invalidation', () => {
  const card = fs.readFileSync(new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx', import.meta.url), 'utf8');
  const decorator = fs.readFileSync(new URL('../src/ui/molecules/MessageDecorator/MessageDecorator.jsx', import.meta.url), 'utf8');
  assert.equal((card.match(/macroContext=\{macroContext\}/g) || []).length,
    (card.match(/<MessageDecorator\b/g) || []).length);
  assert.match(card, /prev\.macroContext === next\.macroContext/);
  assert.match(decorator, /usePluginDisplayText\(text, displayTransform, isUser, depth, isStreaming\)/);
  assert.match(decorator, /replaceDisplayMacros\(displayText, userName, charName, macroContext/);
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
  assert.equal(resolveDisplayMacros('{{lastchatmessage}}', summary), 'System tail');
});
