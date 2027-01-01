import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMacros } from '../src/core/macros/macroEngine.js';
import { resolveMacros as resolveServerMacros, parseMesExampleBlocks } from '../server/services/macroResolver.js';

test('macro engine resolves case-insensitive names, whitespace, aliases and literal replacement values', () => {
  const ctx = { userName: '$& Player', charName: 'Alice', lastMessage: 'Latest turn' };
  assert.equal(resolveMacros('{{ USER }} / {{char}} / <BOT> / <CHAR>', ctx), '$& Player / Alice / Alice / Alice');
  assert.equal(resolveMacros('{{lastchatmessage}}|{{lastMessage}}', ctx), 'Latest turn|Latest turn');
  assert.equal(resolveServerMacros, resolveMacros);
});

test('macro engine executes nested variables in textual order and shares segment state', () => {
  const ctx = { charName: 'Alice', userName: 'Bob', variables: new Map() };
  assert.equal(resolveMacros('{{getvar::x}}{{setvar::x::Hello, {{user}}!}}{{getvar x}}', ctx), 'Hello, Bob!');
  assert.equal(resolveMacros('{{setvar::{{char}}_mood::happy}}{{getvar::{{char}}_mood}}', ctx), 'happy');
  assert.equal(resolveMacros('{{getvar::x}}', ctx), 'Hello, Bob!');
  assert.equal(resolveMacros('{{setvar::x::a::b}}{{getvar::x}}', ctx), 'a::b');
});

test('macro variable operations support local/global state, numbers, append, existence and deletion', () => {
  const ctx = { variables: new Map(), globalVariables: {} };
  assert.equal(resolveMacros('{{hasvar::n}}{{incvar::n}}{{addvar::n::4}}{{decvar::n}}{{getvar::n}}', ctx), 'false144');
  assert.equal(resolveMacros('{{setglobalvar::g::hello}}{{addglobalvar::g:: world}}{{getglobalvar::g}}', ctx), 'hello world');
  assert.equal(resolveMacros('{{hasglobalvar::g}}{{deleteglobalvar::g}}{{hasglobalvar::g}}', ctx), 'truefalse');
  assert.equal(resolveMacros('{{setglobalvar::__proto__::safe}}{{getglobalvar::__proto__}}', ctx), 'safe');
  assert.equal(Object.getPrototypeOf(ctx.globalVariables), Object.prototype);
});

test('macro comments never execute their body and trim removes newlines, not spaces', () => {
  const ctx = { variables: new Map() };
  assert.equal(resolveMacros('A{{// This comment is not prompt content.}}B', ctx), 'AB');
  assert.equal(resolveMacros('{{// {{incvar::x}}}}', ctx), '}}');
  assert.equal(ctx.variables.size, 0);
  assert.equal(resolveMacros('A\n\n{{TRIM}}\n\nB'), 'AB');
  assert.equal(resolveMacros('A {{trim}} B'), 'A  B');
});

test('macro utilities preserve Unicode, empty choices and unknown or malformed macros', () => {
  assert.equal(resolveMacros('{{reverse::A😀B}}{{newline::2}}{{space::3}}X'), 'B😀A\n\n   X');
  assert.equal(resolveMacros('{{random::a::}}', { random: () => 0.99 }), '');
  assert.equal(resolveMacros('{{random:a\\,b,c}}', { random: () => 0 }), 'a,b');
  assert.equal(resolveMacros('{{unknown::{{user}}}} {{broken', { userName: 'Bob' }), '{{unknown::{{user}}}} {{broken');
  assert.equal(resolveMacros('{{if::true}}x{{/if}}'), '{{if::true}}x{{/if}}');
});

test('macro dice support classic separators, modifiers and bounded invalid expressions', () => {
  const ctx = { random: () => 0.5 };
  for (const macro of ['{{roll:2d6+3}}', '{{roll::2d6+3}}', '{{roll 2d6+3}}']) {
    assert.equal(resolveMacros(macro, ctx), '11');
  }
  assert.equal(resolveMacros('{{roll::999999999d6}}', ctx), '{{roll::999999999d6}}');
  assert.equal(resolveMacros('{{roll::d0}}', ctx), '{{roll::d0}}');
});

test('pick remains stable across calls and random changes with the supplied entropy', () => {
  const input = '{{pick::red::green::blue}}';
  const ctx = { chatId: 'chat-1', sourceId: 'prompt-1' };
  assert.equal(resolveMacros(input, { ...ctx, random: () => 0 }), resolveMacros(input, { ...ctx, random: () => 0.99 }));
  assert.equal(resolveMacros('{{random::red::blue}}', { random: () => 0 }), 'red');
  assert.equal(resolveMacros('{{random::red::blue}}', { random: () => 0.99 }), 'blue');
});

test('recursive values terminate without duplicating variable effects', () => {
  const ctx = { charDescription: '{{description}}', variables: new Map([['x', '{{getvar::x}}']]) };
  assert.equal(resolveMacros('{{description}} {{getvar::x}}', ctx), '{{description}} {{getvar::x}}');
  assert.equal(resolveMacros('{{incvar::n}}', ctx), '1');
  assert.equal(ctx.variables.get('n'), '1');
});

test('card, history, group and runtime values consume explicit context', () => {
  const ctx = {
    charName: 'Alice', userName: 'Bob', isGroup: true, groupMembers: ['Alice', 'Eve'],
    groupNotMuted: ['Alice'], greetings: ['Hello {{user}}', 'Alternate'], lastMessageId: 9,
    currentSwipeId: 2, maxPrompt: 800, modelId: 'test-model', extensions: ['Regex'],
  };
  assert.equal(resolveMacros('{{group}}|{{groupnotmuted}}|{{charifnotgroup}}|{{notchar}}', ctx), 'Alice, Eve|Alice||Bob');
  assert.equal(resolveMacros('{{charFirstMessage}}|{{charFirstMessage::1}}', ctx), 'Hello Bob|Alternate');
  assert.equal(resolveMacros('{{allChatRange}}|{{currentSwipeId}}|{{maxPrompt}}|{{model}}|{{hasExtension::regex}}', ctx), '0-9|2|800|test-model|true');
});

test('date values use a consistent supplied local clock', () => {
  const now = new Date(2026, 11, 7, 14, 5, 9);
  assert.equal(resolveMacros('{{isodate}} {{isotime}} {{weekday}}', { now }), '2026-12-07 14:05 Monday');
});

test('existing example parser uses the shared macro engine', () => {
  const blocks = parseMesExampleBlocks('<START>\n{{user}}: Hello\n{{char}}: Hi', { userName: 'Bob', charName: 'Alice' });
  assert.equal(blocks[1].name, 'example_user');
  assert.equal(blocks[2].name, 'example_assistant');
});

test('macros for missing subsystems or unavailable runtime values remain literal', () => {
  const text = '{{banned::word}} {{charPrefix}} {{charNegativePrefix}} {{hasExtension::regex}} {{isMobile}} {{maxContextTokens}} {{outlet::key}}';
  assert.equal(resolveMacros(text), text);
  assert.equal(resolveMacros('{{hasExtension::regex}}', { extensions: [] }), 'false');
  assert.equal(resolveMacros('{{outlet::missing}}', { outlets: {} }), '');
  assert.equal(resolveMacros('{{isMobile}}', { isMobile: false }), 'false');
});