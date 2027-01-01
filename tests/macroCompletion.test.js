import test from 'node:test';
import assert from 'node:assert/strict';
import { MACRO_CATALOG } from '../src/core/macros/macroCatalog.js';
import { findMacroCompletion, getMacroSuggestions, applyMacroCompletion } from '../src/core/macros/macroCompletion.js';

test('macro catalogue has unique supported names and excludes unsupported extension macros', () => {
  assert.equal(new Set(MACRO_CATALOG.map((entry) => entry.name.toLowerCase())).size, MACRO_CATALOG.length);
  for (const name of ['user', 'char', 'setglobalvar', 'instructUserPrefix', 'outlet']) {
    assert.ok(MACRO_CATALOG.some((entry) => entry.name === name));
  }
  for (const name of ['banned', 'hasExtension', 'charPrefix', 'charNegativePrefix']) {
    assert.ok(!MACRO_CATALOG.some((entry) => entry.name === name));
  }
});

test('completion detects names at the caret, not arguments, comments or selected text', () => {
  assert.deepEqual(findMacroCompletion('{{', 2), { from: 0, to: 2, query: '' });
  assert.deepEqual(findMacroCompletion('Hi {{ CH', 8), { from: 3, to: 8, query: 'ch' });
  for (const text of ['plain', '{{user}}', '{{getvar::name', '{{// {{ch', '{{ch\nar']) {
    assert.equal(findMacroCompletion(text, text.length), null, text);
  }
  assert.equal(findMacroCompletion('{{ch', 2, 4), null);
  assert.equal(findMacroCompletion('{{ch', -1), null);
});

test('completion supports nested names and resumes outside a closed comment', () => {
  const text = '{{getvar::{{ch';
  assert.deepEqual(findMacroCompletion(text, text.length), { from: 10, to: 14, query: 'ch' });
  const afterComment = '{{// {{ignored}} {{us';
  assert.equal(findMacroCompletion(afterComment, afterComment.length).query, 'us');
});

test('filtering is case insensitive and prefix-based', () => {
  assert.equal(getMacroSuggestions('USER')[0].name, 'user');
  assert.ok(getMacroSuggestions('ch').every((entry) => entry.name.toLowerCase().startsWith('ch')));
  assert.deepEqual(getMacroSuggestions('unknown'), []);
});

test('insertion replaces only the current expression and avoids duplicate closing braces', () => {
  const entry = getMacroSuggestions('user')[0];
  for (const text of ['Hi {{us}}!', 'Hi {{us}!', 'Hi {{us!']) {
    const result = applyMacroCompletion(text, findMacroCompletion(text, 7), entry);
    assert.equal(result.text, 'Hi {{user}}!');
    assert.equal(result.start, 11);
  }
  const text = '{{character}}';
  assert.equal(applyMacroCompletion(text, findMacroCompletion(text, 4), entry).text, '{{user}}');
});

test('argument templates place the caret inside and preserve existing arguments', () => {
  const entry = getMacroSuggestions('setvar')[0];
  const result = applyMacroCompletion('{{set', findMacroCompletion('{{set', 5), entry);
  assert.equal(result.text, '{{setvar::}}');
  assert.equal(result.start, 10);
  const existing = '{{set::mood::happy}}';
  assert.equal(applyMacroCompletion(existing, findMacroCompletion(existing, 5), entry).text, '{{setvar::mood::happy}}');
  const nested = '{{getvar::{{ch}}_mood}}';
  assert.equal(applyMacroCompletion(nested, findMacroCompletion(nested, 14), getMacroSuggestions('char')[0]).text,
    '{{getvar::{{char}}_mood}}');
});