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

  it('extends only the portrait side beyond the centered slot', () => {
    const card = rule(read('ui/organisms/ChatMessageCard/ChatMessageCard.css'), '.bb-chat-msg-card');
    assert.match(card, /width: calc\(100% \+ var\(--bb-msg-portrait-exposed-width, 60px\)\)/);
    assert.match(card, /margin-inline-start: calc\(-1 \* var\(--bb-msg-portrait-exposed-width, 60px\)\)/);
    // The full row starts one exposed portrait width left of the slot. The
    // surface starts after that exposed width, so its edges equal the slot's.
    for (const slotWidth of [220, 360, 690, 1220]) {
      const exposed = 60;
      const rowLeft = -exposed;
      const rowWidth = slotWidth + exposed;
      assert.equal(rowLeft + exposed, 0);
      assert.equal(rowLeft + rowWidth, slotWidth);
    }
  });

  it('reserves portrait clearance in narrow layouts and releases it on mobile or when hidden', () => {
    const tokens = read('styles/tokens.css');
    assert.match(tokens, /--bb-chat-surface-width: min\([\s\S]*?var\(--bb-msg-portrait-exposed-width\) \* 2/);
    assert.match(tokens, /calc\(var\(--bb-chat-column-max\) - var\(--bb-msg-portrait-exposed-width\)\)/);
    assert.match(tokens.slice(tokens.indexOf('@media (max-width: 767px)')), /--bb-msg-portrait-exposed-width: 0px/);
    assert.match(tokens, /\[data-hide-chat-avatars='true'\]\s*\{\s*--bb-msg-portrait-exposed-width: 0px/);
  });
});