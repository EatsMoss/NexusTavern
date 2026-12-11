import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import React, { memo } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { transformWithEsbuild } from 'vite';
import { tokenizeStreamingInline } from '../src/core/messages/messageDecorator.js';

const source = await fs.readFile(new URL('../src/ui/molecules/MessageDecorator/MessageDecorator.jsx', import.meta.url), 'utf8');
const start = source.indexOf('function buildStreamingInlineContent(');
const end = source.indexOf('function findLastVisibleTextNode(', start);
assert.ok(start >= 0 && end > start);
const { code } = await transformWithEsbuild(`${source.slice(start, end)}\nexport { buildStreamingInlineContent, renderStreamingInlineContent };`, 'streaming-inline.jsx', { loader: 'jsx', format: 'cjs', jsx: 'transform' });
const module = { exports: {} };
vm.runInNewContext(code, { module, exports: module.exports, React, memo, tokenizeStreamingInline });
const { buildStreamingInlineContent, renderStreamingInlineContent } = module.exports;

test('streaming inline memo boundary receives stable scalar props for unchanged paragraphs', () => {
  const first = renderStreamingInlineContent('An unchanged paragraph.', 'b-0', true, null, { allowOpenTail: false });
  const next = renderStreamingInlineContent('An unchanged paragraph.', 'b-0', true, null, { allowOpenTail: false });
  assert.equal(first.type, next.type);
  assert.equal(first.type.$$typeof, Symbol.for('react.memo'));
  assert.deepEqual(Object.keys(first.props), Object.keys(next.props));
  for (const key of Object.keys(first.props)) assert.ok(Object.is(first.props[key], next.props[key]), key);
  assert.notEqual(renderStreamingInlineContent('Changed.', 'b-0').props.content, first.props.content);
  assert.notEqual(renderStreamingInlineContent(first.props.content, 'b-0', false).props.animateWords, first.props.animateWords);
});

test('memoized streaming fragments preserve RP formatting, whitespace, open tails and stall markers', () => {
  const samples = [
    'Plain text\nwith a line break.',
    'She said, "**Stay** here," and *waited*.',
    "He thought, 'Maybe it is time' and used `code`.",
    'She whispered, "Never look back',
    'Текст на русском **с выделением** и словами.',
  ];
  for (const content of samples) {
    for (const animate of [true, false]) {
      const tail = React.createElement('i', { 'data-stall': true }, 'waiting');
      const options = { allowOpenTail: true, allowTrailingOpenQuote: false };
      const expected = renderToStaticMarkup(React.createElement(React.Fragment, null,
        buildStreamingInlineContent(content, 'b-0', animate, tail, options)));
      const actual = renderToStaticMarkup(renderStreamingInlineContent(content, 'b-0', animate, tail, options));
      assert.equal(actual, expected);
      assert.match(actual, /data-stall="true"/);
    }
  }
});

test('word reveal releases final animation effects instead of retaining per-word compositor hints', async () => {
  const css = await fs.readFile(new URL('../src/ui/molecules/MessageDecorator/MessageDecorator.css', import.meta.url), 'utf8');
  const rules = Array.from(css.matchAll(/(?:\[data-gpu-mode='low'\] )?\.bb-stream-word\s*\{([^}]+)\}/g), (match) => match[1]);
  assert.equal(rules.length, 2);
  for (const rule of rules) {
    assert.doesNotMatch(rule, /will-change|\bboth\b|\bforwards\b/);
    assert.match(rule, /animation: bb-stream-word-in(?:-lite)? \d+ms [^;]+ backwards;/);
  }
  assert.match(css, /filter: blur\(2\.2px\)/);
});