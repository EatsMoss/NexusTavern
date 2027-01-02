import test from 'node:test';
import assert from 'node:assert/strict';
import {
  displayTemplate, renderTemplate as render,
} from '../src/core/templates/engine.js';
import { parseMesExampleBlocks } from '../server/services/macroResolver.js';

const names = { userName: '$& Bob', charName: 'Alice' };

test('Liquid accepts compact fields and preserves angle aliases', () => {
  const aliases = '<user> <BOT> <char> <group>';
  assert.equal(render(`{{user}} {{ char }} ${aliases}`, names),
    `$& Bob Alice ${aliases}`);
  const data = {
    charDescription: 'A', charPersonality: 'B', charScenario: 'C',
    personaDescription: 'D', lastUserMessage: 'E',
  };
  const source = '{{description}}{{personality}}{{scenario}}{{persona}}';
  assert.equal(render(source + '{{lastUserMessage}}', data), 'ABCDE');
});

test('Liquid scopes loop variables and assignments to the render', () => {
  const source = '{% assign title = char | upcase %}' +
    '{% for char in greetings %}{{title}}:{{char}};{% endfor %}{{char}}';
  assert.equal(render(source, { ...names, greetings: ['a', 'b'] }),
    'ALICE:a;ALICE:b;Alice');
  assert.throws(() => render('{{title}}'), /title/);
});

test('unknown names, obsolete calls and invalid templates report errors', () => {
  for (const source of [
    '{{USER}}', '{{user::a}}', '{{user:a}}', '{{user a}}', '{{broken',
    "{{'n' | setvar: 1}}", "{{'n' | setglobalvar: 1}}",
    "{{'n' | getvar}}", "{{'n' | getglobalvar}}",
    "{{'2d6' | roll}}", "{{'a,b' | split: ',' | pick}}",
    "{{'a,b' | split: ',' | random}}",
  ]) {
    assert.throws(() => render(source, names), undefined, source);
    assert.match(displayTemplate(source, names), /^Template error:/);
  }
});

test('comments skip expressions and raw blocks preserve their source', () => {
  const source = 'a{% comment %}{{missing}}{% endcomment %}' +
    '{% # note %}b{% raw %}{{user}}{% endraw %}';
  assert.equal(render(source), 'ab{{user}}');
});

test('template values remain literal, even when they contain writes', () => {
  const text = "{{'x' | incvar}} {{user}} $&";
  assert.equal(render('{{description}}', { charDescription: text }), text);
  assert.equal(render('{{variables.x}}', { variables: { x: text } }), text);
});

test('a successful preset commits both stores once without mutating inputs', () => {
  const data = { variables: new Map([['n', '2']]), globalVariables: { x: 'a' } };
  const changes = [];
  const source = "{{'n' | incvar}}{{'n' | addvar: 4}}{{'n' | decvar}}" +
    "{{variables.n}}{{'x' | addglobalvar: 'b'}}{{globalVariables.x}}" +
    "{{'x' | hasglobalvar}}{{'x' | deleteglobalvar}}{{'x' | hasglobalvar}}" +
    "{{'__proto__' | addglobalvar: 'safe'}}";
  assert.equal(render(source, data, { commit: (v) => changes.push(v) }),
    '366abtruefalse');
  assert.deepEqual(changes, [{
    variables: new Map([['n', '6']]),
    globalVariables: new Map([['__proto__', 'safe']]),
  }]);
  assert.equal(data.variables.get('n'), '2');
  assert.deepEqual(data.globalVariables, { x: 'a' });
});

test('read-only renders reject writes and failed presets roll back', () => {
  assert.equal(render("{{'n' | hasvar}}"), 'false');
  for (const op of ['incvar', 'addglobalvar', 'deletevar', 'decglobalvar']) {
    assert.throws(() => render(`{{'n' | ${op}}}`), /read-only/);
  }
  let commits = 0;
  assert.throws(() => render("{{'n' | incvar}}{{missing}}", {}, {
    commit: () => { commits += 1; },
  }), /missing/);
  assert.equal(commits, 0);
});


test('dates and utility filters use the supplied context', () => {
  const data = {
    now: new Date(2026, 11, 7, 14, 5), extensions: ['Regex'],
    outlets: { test: '{{user}}' },
  };
  assert.equal(render('{{isodate}} {{isotime}} {{weekday}}', data),
    '2026-12-07 14:05 Monday');
  assert.equal(render("{{'YYYY' | datetimeformat}}", data), '2026');
  assert.equal(render("{{'regex' | hasExtension}}{{'test' | outlet}}", data),
    'true{{user}}');
  assert.equal(render("{{'A😀B' | reverse_text}}{{newline}}{{2 | space}}"),
    'B😀A\n  ');
});

test('example dialogue recognizes rendered speaker names', () => {
  const text = '<START>\n{{user}}: Hello\n{{char}}: Hi';
  const blocks = parseMesExampleBlocks(render(text, names), names);
  assert.equal(blocks[1].name, 'example_user');
  assert.equal(blocks[2].name, 'example_assistant');
});

test('file tags and excessive source, output or allocation fail', () => {
  for (const tag of ['include', 'layout', 'render']) {
    assert.throws(() => render(`{% ${tag} 'file' %}`), /tag/);
  }
  assert.throws(() => render('a'.repeat(131073)), /Template limit/);
  assert.throws(() => render('{{user}}', { userName: 'x'.repeat(2097153) }),
    /Output limit/);
  assert.throws(() => render('{% for x in (1..5000000) %}x{% endfor %}'),
    /limit/i);
});
