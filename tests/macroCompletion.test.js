import test from 'node:test';
import assert from 'node:assert/strict';
import { MACRO_CATALOG } from '../src/core/macros/macroCatalog.js';
import {
  applyMacroCompletion, findMacroCompletion, formatMacroSuggestion, getMacroSuggestions,
} from '../src/core/macros/macroCompletion.js';

const entryFor = (name) => MACRO_CATALOG.find((entry) => entry.name === name);

function complete(source, name) {
  const caret = source.indexOf('^');
  const text = source.replace('^', '');
  return applyMacroCompletion(text, findMacroCompletion(text, caret), entryFor(name));
}

test('catalog distinguishes Liquid filters from variables and omits legacy names', () => {
  const filters = [
    'time', 'datetimeformat', 'timeDiff', 'space', 'newline',
    'reverse_text', 'hasExtension', 'outlet', 'addvar', 'incvar', 'decvar', 'deletevar',
    'hasvar', 'addglobalvar', 'incglobalvar', 'decglobalvar', 'deleteglobalvar', 'hasglobalvar',
  ];
  assert.equal(new Set(MACRO_CATALOG.map(({ name }) => name)).size, MACRO_CATALOG.length);
  assert.deepEqual(new Set(getMacroSuggestions('', true).map(({ name }) => name)), new Set(filters));
  for (const name of ['time', 'space', 'newline']) {
    assert.equal(complete('{{^}}', name).text, `{{${name}}}`);
    assert.equal(complete('{{2 | ^}}', name).text, `{{2 | ${name}}}`);
  }
  for (const name of ['description', 'char', 'lastUserMessage', 'charFirstMessage', 'noop']) {
    assert.equal(entryFor(name).requiresArgument, false);
    assert.equal(formatMacroSuggestion(entryFor(name)), `{{${name}}}`);
  }
  for (const name of [
    '//', 'trim', 'reverse', 'roll', 'pick', 'random',
    'setvar', 'getvar', 'setglobalvar', 'getglobalvar',
  ]) {
    assert.equal(entryFor(name), undefined);
  }
});

test('completion matches case-sensitive names and supports underscores', () => {
  assert.deepEqual(findMacroCompletion('{{', 2), { from: 0, to: 2, query: '' });
  assert.equal(getMacroSuggestions('lastU')[0].name, 'lastUserMessage');
  assert.equal(getMacroSuggestions('reverse_')[0].name, 'reverse_text');
  for (const wrongCase of ['USER', 'lastu', 'timediff', 'hasextension']) {
    assert.deepEqual(getMacroSuggestions(wrongCase), []);
  }
});

test('completion stays outside Liquid comments, raw blocks, strings and arguments', () => {
  for (const text of [
    'plain', '{{user}}', '<char', '{{getvar::name', '{{// {{ch', '{{ch\nar',
    '{% # {{ch', '{% comment %}{{ch', '{% raw %}{{ch',
    "{{'x | up", "{{x | append: 'x",
  ]) {
    assert.equal(findMacroCompletion(text, text.length), null, text);
  }
  assert.equal(findMacroCompletion('{{ch', 2, 4), null);
  assert.equal(findMacroCompletion('{{ch', -1), null);
  for (const tag of ['{% # {{ignored}} %}', '{% comment %}{{ignored{% endcomment %}']) {
    const text = `${tag} {{us`;
    assert.equal(findMacroCompletion(text, text.length).query, 'us');
  }
});

test('output insertion replaces the whole name and preserves adjacent source', () => {
  for (const source of ['Hi {{us^}}!', 'Hi {{us^}!', 'Hi {{us^!', 'Hi {{ us^ }}!']) {
    assert.deepEqual(complete(source, 'user'), { text: 'Hi {{user}}!', start: 11, end: 11 });
  }
  assert.equal(complete('{{ch^aracter}}', 'char').text, '{{char}}');
  assert.equal(complete('{{cha^ | upcase}}', 'char').text, '{{char | upcase}}');
});

test('standalone suggestions insert Liquid examples and native index syntax', () => {
  for (const [name, expected] of [

    ['addvar', "{{'key' | addvar: 2}}"], ['greetings', '{{greetings[0]}}'],
    ['variables', "{{variables['key']}}"], ['globalVariables', "{{globalVariables['key']}}"],
  ]) {
    assert.deepEqual(complete(`{{${name[0]}^}}`, name), {
      text: expected, start: expected.length, end: expected.length,
    });
  }
  assert.equal(complete('{{greet^[2]}}', 'greetings').text, '{{greetings[2]}}');
});

test('filter completion preserves the input, existing arguments and later filters', () => {
  assert.equal(complete("{{'x|}}' | reverse_^text}}", 'reverse_text').text,
    "{{'x|}}' | reverse_text}}");
  assert.equal(complete("{{'key' | add^: 4 | escape}}", 'addvar').text,
    "{{'key' | addvar: 4 | escape}}");
  for (const source of ["{{'key' | add^}}", "{{'key' | add^ }", "{{'key' | add^"]) {
    assert.equal(complete(source, 'addvar').text, "{{'key' | addvar: 2}}");
  }
});
