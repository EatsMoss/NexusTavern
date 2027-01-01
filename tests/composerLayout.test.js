import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

it('places plus before the connection picker and send/stop after persona in an always available footer', () => {
  const source = readFileSync(new URL('../src/features/chat/ChatComposer.jsx', import.meta.url), 'utf8');
  const top = source.slice(source.indexOf('<div className="bb-chat-viewport__composer-row">'), source.indexOf('<div className="bb-chat-viewport__composer-chips">'));
  assert.doesNotMatch(top, /icon="(?:paperclip|plus|send|stop)"/);
  const footer = source.slice(source.indexOf('<div className="bb-chat-viewport__composer-chips">'));
  assert.ok(footer.indexOf('icon="plus"') < footer.indexOf('<ConnectionModelPicker'));
  assert.ok(footer.indexOf('<PersonaPicker') < footer.indexOf('key="composer-stop"'));
  assert.ok(footer.indexOf('<PersonaPicker') < footer.indexOf('key="composer-send"'));
  assert.doesNotMatch(source, /!chipsCollapsed && \(\s*<div className="bb-chat-viewport__composer-chips"/);
  const css = readFileSync(new URL('../src/features/chat/ChatViewport.css', import.meta.url), 'utf8');
  assert.match(css, /\.bb-chat-viewport__composer\s*\{[^}]*border-radius: 20px;[^}]*border: 2px solid/);
  assert.doesNotMatch(source, /ComposerStylePreview|previewRadius|previewBorderWidth/);
  assert.match(css, /\.bb-chat-viewport__composer-chips-left \.bb-conn-picker__sep\s*\{\s*display: none;/);
});

it('reduces internal vertical spacing without shrinking controls or changing side alignment', () => {
  const css = readFileSync(new URL('../src/features/chat/ChatViewport.css', import.meta.url), 'utf8');
  assert.match(css, /\.bb-chat-viewport__composer\s*\{[^}]*padding: 4px 8px;[^}]*gap: 2px;/);
  assert.match(css, /\.bb-chat-viewport__composer-chips\s*\{[^}]*padding-top: 0;/);
  assert.match(css, /\.bb-chat-viewport__composer-row\s*\{[^}]*min-height: var\(--bb-control-height-lg\);[^}]*padding-inline-start: 10px;/);
});

it('uses theme contrast for ready Send and a faint translucent background for Stop', () => {
  const source = readFileSync(new URL('../src/features/chat/ChatComposer.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/features/chat/ChatViewport.css', import.meta.url), 'utf8');
  assert.match(source, /className=\{draftMsg\.trim\(\) \? 'bb-chat-viewport__send-btn is-ready'/);
  assert.match(source, /className="bb-chat-viewport__stop-btn"/);
  assert.match(css, /\.bb-chat-viewport__send-btn\.bb-m3-btn--b2\.is-ready\s*\{\s*background: var\(--md-sys-color-primary\);\s*color: var\(--md-sys-color-on-primary\);/);
  assert.match(css, /\.bb-chat-viewport__stop-btn\.bb-m3-btn--b2\s*\{\s*background: color-mix\(in srgb, var\(--md-sys-color-on-surface\) 5%, transparent\);/);
});