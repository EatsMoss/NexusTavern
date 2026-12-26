import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const rule = (css, selector) => {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, selector);
  return css.slice(start, css.indexOf('}', start) + 1);
};

describe('centered chat surface alignment', () => {
  it('shares the exact width between message slots, composer and top bar', () => {
    const viewport = read('features/chat/ChatViewport.css');
    for (const selector of ['.bb-chat-viewport__slot', '.bb-chat-viewport__slot--last', '.bb-chat-viewport__composer']) {
      assert.match(rule(viewport, selector), /width: var\(--bb-chat-surface-width\)/);
    }
    assert.match(rule(viewport, '.bb-chat-viewport__composer'), /box-sizing: border-box/);
    const topbar = read('ui/organisms/TopBar/TopBar.css');
    assert.match(rule(topbar, '.bb-topbar__center'), /width: var\(--bb-chat-surface-width\)/);
    const narrow = topbar.slice(topbar.indexOf('@container (max-width: 887px)'));
    assert.match(rule(narrow, '.bb-topbar__center'), /width: var\(--bb-chat-surface-width\)/);
    assert.match(rule(narrow, '.bb-topbar__center'), /margin: 0 auto/);
  });

  it('increases only the composer corner radius by four pixels at every viewport', () => {
    const viewport = read('features/chat/ChatViewport.css');
    assert.match(rule(viewport, '.bb-chat-viewport__composer'), /border-radius: calc\(var\(--md-sys-shape-corner-sm, 11px\) \+ 4px\);/);
    assert.equal((viewport.match(/border-radius: calc\(var\(--md-sys-shape-corner-sm, 11px\) \+ 4px\);/g) || []).length, 1);
    const mobile = viewport.slice(viewport.lastIndexOf('@media (max-width: 767px)'));
    assert.doesNotMatch(rule(mobile, '.bb-chat-viewport__composer'), /border-radius:/);
  });

  it('keeps the entire Classic card inside the centered slot', () => {
    const card = rule(read('ui/organisms/ChatMessageCard/ChatMessageCard.css'), '.bb-chat-msg-card');
    assert.match(card, /width: 100%/);
    assert.doesNotMatch(card, /portrait-exposed-width|margin-inline-start:/);
    const classic = read('ui/organisms/ChatMessageCard/ChatMessageCardClassic.css');
    assert.match(rule(classic, '.bb-chat-msg-card--classic .bb-chat-msg-card__surface'), /margin-inline-start: 0/);
  });

  it('uses compact gaps consistently for all message slots and day separators', () => {
    const viewport = read('features/chat/ChatViewport.css');
    const stream = rule(viewport, '.bb-chat-viewport__stream');
    assert.match(stream, /--bb-chat-feed-gap: var\(--bb-space-3\)/);
    assert.match(stream, /gap: var\(--bb-chat-feed-gap\)/);
    assert.match(rule(viewport, '.bb-chat-viewport__track'), /gap: var\(--bb-chat-feed-gap\)/);
    const mobile = viewport.slice(viewport.indexOf('@media (max-width: 767px)'));
    assert.match(rule(mobile, '.bb-chat-viewport__stream'), /--bb-chat-feed-gap: var\(--bb-space-2\)/);
    assert.match(rule(viewport, '.bb-chat-viewport__day-separator'), /margin-block-end: var\(--bb-chat-feed-gap/);
    for (const selector of ['.bb-chat-viewport__slot', '.bb-chat-viewport__slot--last']) {
      assert.doesNotMatch(rule(viewport, selector), /\b(?:margin|padding|gap)(?:-[\w-]+)?:/);
    }
    const tokens = read('styles/tokens.css');
    assert.match(tokens, /--bb-space-3: 12px/);
    assert.match(tokens, /--bb-space-2: 8px/);
  });

  it('uses the same centered width at every viewport without an exposed portrait gutter', () => {
    const tokens = read('styles/tokens.css');
    assert.match(tokens, /--bb-chat-surface-width: min\(var\(--bb-chat-column-width\), var\(--bb-chat-column-max\)\)/);
    assert.doesNotMatch(tokens, /--bb-msg-portrait-exposed-width|data-chat-layout/);
  });
});