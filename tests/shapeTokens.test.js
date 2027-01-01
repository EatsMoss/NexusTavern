import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { M3_SHAPES } from '../src/ui/tokens/themeTokens.js';

const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
const token = (name) => {
  const match = css.match(new RegExp(`${name}:\\s*([^;]+);`));
  assert.ok(match, `Missing shape token: ${name}`);
  return match[1];
};

it('increases the shared rounded shape scale by two pixels', () => {
  for (const [size, previous] of Object.entries({ xs: 6, sm: 11, md: 16, lg: 20, xl: 28 })) {
    assert.equal(token(`--md-sys-shape-corner-${size}`), `${previous + 2}px`);
  }
  assert.equal(token('--bb-control-radius'), '10px');
  assert.equal(token('--bb-input-radius'), 'var(--bb-control-radius)');
});

it('preserves square edges and full circular or capsule geometry', () => {
  assert.equal(token('--md-sys-shape-corner-none'), '0px');
  for (const name of ['--md-sys-shape-corner-full', '--bb-search-radius', '--bb-scrollbar-radius']) {
    assert.equal(token(name), '9999px');
  }
});

it('keeps folder cells concentric with the shared gallery card shape', () => {
  assert.equal(token('--bb-char-card-radius'), 'var(--md-sys-shape-corner-sm, 11px)');
  const outerRadius = parseFloat(token('--md-sys-shape-corner-sm'));
  const padding = parseFloat(token('--bb-char-folder-pad'));
  assert.equal(parseFloat(token('--bb-char-folder-cell-radius')), outerRadius - padding);
  assert.equal(token('--bb-workspace-panel-radius'), 'var(--md-sys-shape-corner-md)');
});

it('keeps the UI kit shape labels aligned with their actual tokens', () => {
  for (const shape of M3_SHAPES) {
    assert.equal(token(shape.token), shape.radius);
  }
});

it('provides fine-grained shared corners without rounding to a different increment', () => {
  for (const radius of [4, 5, 6, 7, 9, 12, 14, 16]) {
    assert.equal(token(`--bb-shape-radius-${radius}`), `${radius}px`);
  }
});

it('uses shared corners in controls, sheets, markdown and decorative indicators', () => {
  const cases = [
    ['src/ui/atoms/Checkbox/Checkbox.css', '--bb-shape-radius-6'],
    ['src/ui/organisms/Modal/Modal.css', '--bb-shape-radius-12'],
    ['src/ui/organisms/MultiSelectBar/MultiSelectBar.css', '--bb-shape-radius-16'],
    ['src/ui/molecules/Toast/Toast.css', '--bb-shape-radius-14'],
    ['src/ui/organisms/MarkdownEditor/MarkdownEditor.css', '--bb-shape-radius-5'],
    ['src/ui/molecules/BookmarkRibbons/BookmarkRibbons.css', '--bb-shape-radius-4'],
  ];
  for (const [path, name] of cases) {
    const source = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    assert.ok(source.includes(`var(${name})`), `${path} must reuse ${name}`);
    assert.doesNotMatch(source, /border-radius:\s*[1-9]\d?px/);
  }
});

it('preserves the straight side of blockquotes and timeline accents', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const quoteCorners = 'border-radius: 0 var(--md-sys-shape-corner-xs) var(--md-sys-shape-corner-xs) 0;';
  assert.ok(read('src/core/messages/messageDecorator.js').includes(quoteCorners));
  assert.ok(read('src/ui/molecules/MessageDecorator/MessageDecorator.css').includes(quoteCorners));
  assert.ok(read('src/ui/organisms/TimelineTree/TimelineTree.css').includes(
    'border-radius: 0 var(--bb-shape-radius-4) var(--bb-shape-radius-4) 0;',
  ));
});