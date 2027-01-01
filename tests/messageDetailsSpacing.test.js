import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { markMessageDetailsEdges } from '../src/core/messages/messageDecorator.js';

const text = (data) => ({ nodeType: 3, data });
const element = (tagName, ...childNodes) => {
  const classes = new Set();
  return { nodeType: 1, tagName, childNodes, classes, classList: { add: (name) => classes.add(name) } };
};
const details = () => element('DETAILS', element('SUMMARY', text('Inventory')), text('Silver key'));
const hasStart = (node) => node.classes.has('bb-decorator-details--first');
const hasEnd = (node) => node.classes.has('bb-decorator-details--last');

test('leading details lose only the outside top margin', () => {
  const block = details();
  markMessageDetailsEdges(element('DIV', block, element('P', text('Story after the inventory.'))));
  assert.equal(hasStart(block), true);
  assert.equal(hasEnd(block), false);
});

test('trailing details lose only the outside bottom margin', () => {
  const block = details();
  markMessageDetailsEdges(element('DIV', element('P', text('Story before the inventory.')), block));
  assert.equal(hasStart(block), false);
  assert.equal(hasEnd(block), true);
});

test('a details-only message loses both outside margins', () => {
  const block = details();
  markMessageDetailsEdges(element('DIV', text('\n\n'), block, text('\n')));
  assert.equal(hasStart(block), true);
  assert.equal(hasEnd(block), true);
});

test('unwrapped prose prevents middle details from being mistaken for a message edge', () => {
  const block = details();
  markMessageDetailsEdges(element('DIV', text('Before.\n\n'), block, text('\n\nAfter.')));
  assert.equal(hasStart(block), false);
  assert.equal(hasEnd(block), false);
});

test('message edges are found through nested HTML wrappers', () => {
  const first = details();
  const last = details();
  markMessageDetailsEdges(element('DIV', element('SECTION', text('\n'), element('DIV', first)),
    element('P', text('Story.')), element('ARTICLE', element('DIV', last), text('\n'))));
  assert.equal(hasStart(first), true);
  assert.equal(hasEnd(first), false);
  assert.equal(hasStart(last), false);
  assert.equal(hasEnd(last), true);
});

test('text inside a wrapper still protects the adjacent details margin', () => {
  const block = details();
  markMessageDetailsEdges(element('DIV', element('SECTION', text('Before.'), block, text('After.'))));
  assert.equal(hasStart(block), false);
  assert.equal(hasEnd(block), false);
});

test('consecutive details retain internal spacing and only trim the outer edges', () => {
  const first = details();
  const middle = details();
  const last = details();
  markMessageDetailsEdges(element('DIV', first, middle, last));
  assert.equal(hasStart(first), true);
  assert.equal(hasEnd(first), false);
  assert.equal(hasStart(middle), false);
  assert.equal(hasEnd(middle), false);
  assert.equal(hasStart(last), false);
  assert.equal(hasEnd(last), true);
});

test('styles, comments and whitespace do not add message-edge spacing', () => {
  const block = details();
  markMessageDetailsEdges(element('DIV', element('STYLE', text('.inventory { color: red; }')),
    { nodeType: 8, data: 'Inventory' }, text(' \n\t'), block, element('STYLE', text(''))));
  assert.equal(hasStart(block), true);
  assert.equal(hasEnd(block), true);
});

test('images and line breaks remain meaningful message boundaries', () => {
  const block = details();
  markMessageDetailsEdges(element('DIV', element('IMG'), block, element('BR')));
  assert.equal(hasStart(block), false);
  assert.equal(hasEnd(block), false);
});

test('details content and nested disclosures keep their original padding and spacing', () => {
  const nested = details();
  const outer = element('DETAILS', element('SUMMARY', text('Status')), nested);
  markMessageDetailsEdges(element('DIV', outer));
  assert.equal(hasStart(outer), true);
  assert.equal(hasEnd(outer), true);
  assert.equal(hasStart(nested), false);
  assert.equal(hasEnd(nested), false);
  const css = readFileSync(new URL('../src/ui/molecules/MessageDecorator/MessageDecorator.css', import.meta.url), 'utf8');
  assert.match(css, /\.bb-decorator-body details\s*\{[^}]*margin: 18px 0;[^}]*padding: 10px 12px;/);
  assert.match(css, /\.bb-decorator-body details \+ details\s*\{\s*margin-top: 10px;/);
  assert.match(css, /\.bb-decorator-body details\.bb-decorator-details--first\s*\{\s*margin-top: 0;\s*\}/);
  assert.match(css, /\.bb-decorator-body details\.bb-decorator-details--last\s*\{\s*margin-bottom: 0;\s*\}/);
});

test('completed and streaming HTML both normalize details message edges', () => {
  const completed = readFileSync(new URL('../src/core/messages/messageDecorator.js', import.meta.url), 'utf8');
  const streaming = readFileSync(new URL('../src/ui/molecules/MessageDecorator/MessageDecorator.jsx', import.meta.url), 'utf8');
  assert.match(completed, /markMessageDetailsEdges\(root\);\s*return root\.innerHTML;/);
  assert.match(streaming, /root\.innerHTML = sanitizedHtml;\s*markMessageDetailsEdges\(root\);/);
});