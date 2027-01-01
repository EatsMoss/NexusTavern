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
});