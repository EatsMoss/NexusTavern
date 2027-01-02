import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Liquid } from 'liquidjs';
import { MACRO_CATALOG } from '../src/core/macros/macroCatalog.js';
import { formatMacroSuggestion } from '../src/core/macros/macroCompletion.js';
import { hasOpenMacroSuggestions } from '../src/ui/molecules/MacroAutocomplete/macroKeyboard.js';
import { findMacroCompletion, applyMacroCompletion, getMacroSuggestions } from '../src/core/macros/macroCompletion.js';
import { renderLiveMarkdownHtml } from '../src/ui/organisms/MarkdownEditor/liveMarkdownModel.js';

const read = (path) => fs.readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('shared markdown editor handles suggestions before submit callbacks and records edits in existing history', () => {
  const source = read('ui/organisms/MarkdownEditor/MarkdownEditor.jsx');
  const handler = source.slice(source.indexOf('const handleSharedKeyDown'));
  assert.ok(handler.indexOf('macros.onKeyDown(e)') < handler.indexOf('onKeyDown(e)'));
  assert.match(source, /commitEdit\(edit.text, edit.start, edit.end, \{ historyKind: 'command' \}\)/);
  assert.match(source, /anchorRef=\{liveMd \? richRef : textareaRef\}/);
  assert.match(source, /macroAutocomplete = true/);
  assert.equal((source.match(/\.\.\.macros.editorProps/g) || []).length, 2);
});

test('composer gives macro selection priority over stopping generation and sending a message', () => {
  const source = read('features/chat/ChatComposer.jsx');
  const handler = source.slice(source.indexOf('const handleTextareaKeyDown'));
  assert.ok(handler.indexOf('macroAdapter.onKeyDown(e)') < handler.indexOf("e.key === 'Escape'"));
  assert.ok(handler.indexOf('macroAdapter.onKeyDown(e)') < handler.indexOf('dispatchSubmit()'));
  assert.match(handler, /isComposing/);
});

test('prompt utilities and recap fields use reusable macro text controls, not API or CSS inputs', () => {
  assert.match(read('ui/organisms/PresetVaultInspector/PresetPromptsUtilities.jsx'), /MacroInput/);
  assert.match(read('ui/organisms/MessageRecapManager/MessageRecapSections.jsx'), /MacroTextarea/);
  assert.doesNotMatch(read('features/api-hub/ApiHubModal.jsx'), /MacroInput|MacroTextarea/);
  assert.doesNotMatch(read('features/customization/sections/TypographyAndCssSection.jsx'), /MacroInput|MacroTextarea/);
});

test('parent capture handlers recognize only an open macro list associated with the target editor', () => {
  assert.equal(hasOpenMacroSuggestions(null), false);
  const target = {
    getAttribute: () => 'macro-list',
    ownerDocument: { getElementById: () => ({ hasAttribute: (name) => name === 'data-macro-suggestions' }) },
  };
  assert.equal(hasOpenMacroSuggestions(target), true);
  target.ownerDocument.getElementById = () => null;
  assert.equal(hasOpenMacroSuggestions(target), false);
  for (const file of ['BottomSheet/BottomSheet.jsx', 'NavigationDrawer/NavigationDrawer.jsx']) {
    assert.match(read(`ui/organisms/${file}`), /if \(hasOpenMacroSuggestions\(e.target\)\) return/);
  }
});

test('autocomplete examples parse as Liquid with the requested custom filters', () => {
  const liquid = new Liquid({ strictFilters: true });
  for (const { name, requiresArgument } of MACRO_CATALOG) {
    if (requiresArgument) liquid.registerFilter(name, (input) => input);
  }
  for (const entry of MACRO_CATALOG) {
    assert.doesNotThrow(() => liquid.parse(formatMacroSuggestion(entry)), entry.name);
  }
  const names = ['greetings', 'variables', 'globalVariables'];
  const examples = names.map((name) => formatMacroSuggestion(getMacroSuggestions(name)[0]));
  const source = `{% # note %}${examples.join('/')}`;
  assert.equal(liquid.parseAndRenderSync(source, {
    greetings: ['Hello'], variables: { key: 'chat' }, globalVariables: { key: 'global' },
  }), 'Hello/chat/global');
});

test('Live Markdown highlighting preserves source macro offsets after autocomplete', () => {
  const source = '**Hello {{us';
  const edit = applyMacroCompletion(source, findMacroCompletion(source, source.length), getMacroSuggestions('user')[0]);
  assert.equal(edit.text, '**Hello {{user}}');
  const rendered = renderLiveMarkdownHtml(edit.text);
  assert.match(rendered, /bb-md-syn-macro/);
  assert.equal(rendered.replace(/<[^>]*>/g, ''), edit.text);
});