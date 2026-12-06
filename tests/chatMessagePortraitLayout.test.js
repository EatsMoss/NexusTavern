import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCard.css', import.meta.url), 'utf8');
const jsx = readFileSync(new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx', import.meta.url), 'utf8');
const rule = (selector) => {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, selector);
  return css.slice(start, css.indexOf('}', start) + 1);
};

describe('chat message external portrait layout', () => {
  it('keeps the desktop portrait outside the content surface in normal flow', () => {
    const outer = rule('.bb-chat-msg-card');
    assert.match(outer, /display: flex/);
    assert.match(outer, /gap: 12px/);
    assert.doesNotMatch(outer, /background:|border:|backdrop-filter:|box-shadow:|padding:/);
    const content = rule('.bb-chat-msg-card__content');
    assert.match(content, /padding: 13px 24px/);
    assert.match(content, /background: var\(--bb-mes-card-bg/);
    assert.match(content, /border-radius: var\(--md-sys-shape-corner-xs/);
    assert.match(rule('.bb-chat-msg-card__avatar-rail'), /position: sticky/);
    assert.match(rule('.bb-chat-msg-card__avatar-rail'), /margin-block: 13px/);
    assert.ok(jsx.indexOf('className="bb-chat-msg-card__avatar-rail"') < jsx.indexOf('className="bb-chat-msg-card__content"'));
  });

  it('applies last-message and selection surfaces only to the content', () => {
    assert.match(rule('.bb-chat-msg-card--last .bb-chat-msg-card__content'), /background: transparent/);
    assert.match(rule('.bb-chat-msg-card--selected:hover .bb-chat-msg-card__content'), /--bb-accent-border/);
    assert.match(rule('.bb-chat-msg-card--last.bb-chat-msg-card--selected:hover .bb-chat-msg-card__content'), /background: color-mix/);
  });

  it('wraps only content in the shader surface, never the portrait rail', () => {
    const viewport = readFileSync(new URL('../src/features/chat/ChatViewport.jsx', import.meta.url), 'utf8');
    assert.match(jsx, /renderContentSurface\(<div className="bb-chat-msg-card__content">/);
    assert.match(jsx, /prev\.renderContentSurface === next\.renderContentSurface/);
    assert.match(viewport, /renderContentSurface=\{renderMessageContentSurface\}/);
    assert.doesNotMatch(viewport, /<PearlescentShader\b[^>]*>\s*\{cardElement\}/);
    assert.ok(jsx.indexOf('className="bb-chat-msg-card__avatar-rail"') < jsx.indexOf('renderContentSurface(<div'));
  });

  it('preserves the mobile header portrait and collapses hidden-portrait height', () => {
    const mobile = css.slice(css.indexOf('@media (max-width: 767px)'));
    assert.match(mobile, /\.bb-chat-msg-card__content\s*\{\s*min-height: 0;\s*padding: 11px 13px;/);
    assert.match(mobile, /\.bb-chat-msg-card__avatar-rail,\s*\.bb-chat-msg-card__avatar\s*\{\s*display: none;/);
    assert.match(mobile, /\.bb-chat-msg-card__inline-avatar\s*\{\s*display: inline-flex;/);
    assert.match(rule("[data-hide-chat-avatars='true'] .bb-chat-msg-card__content"), /min-height: 0/);
  });
});