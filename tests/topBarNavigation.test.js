import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import config from '../vite.config.js';

let server;
let TopBar;
let MobileCompactTopBar;

before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../', import.meta.url)),
    resolve: config.resolve,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
    logLevel: 'error',
  });
  ({ TopBar } = await server.ssrLoadModule('/src/ui/organisms/TopBar/TopBar.jsx'));
  ({ MobileCompactTopBar } = await server.ssrLoadModule('/src/app/AppShell/MobileCompactTopBar.jsx'));
});
after(async () => { await server?.close(); });

const noop = () => {};
const render = (props = {}) => renderToStaticMarkup(React.createElement(TopBar, {
  chatTitle: 'Evening adventure', promptTokens: 1750, onToggleChatList: noop,
  onBackToChat: noop, onToggleTimelines: noop, onClickQrButton: noop, ...props,
}));

test('Timelines comes before QR in the topbar DOM and keyboard order', () => {
  const html = render();
  assert.ok(html.indexOf('aria-label="Timelines"') < html.indexOf('aria-label="Remote Access &amp; QR Pairing"'));
  assert.match(html, /aria-label="Timelines"[^>]*aria-pressed="false"/);
  assert.doesNotMatch(html, />Back to [Cc]hat</);
});

test('open Timelines replaces its action with one back button and preserves the centered chat title and tokens', () => {
  const html = render({ timelinesOpen: true });
  assert.equal((html.match(/aria-label="Back to chat"/g) || []).length, 1);
  assert.ok(html.indexOf('aria-label="Back to chat"') < html.indexOf('aria-label="Remote Access &amp; QR Pairing"'));
  assert.doesNotMatch(html, /aria-label="Timelines"|>Back to Chat</);
  assert.match(html, /data-topbar-chat-trigger="true"/);
  assert.match(html, /Evening adventure/);
  assert.match(html, /bb-token-count-chip/);
  assert.match(html, />1\.8k</);
});

test('workspace editors retain their centered return button and demo cards hide timeline actions', () => {
  for (const props of [{ workspaceSheetOpen: true }, { sheetExpanded: true }]) {
    const html = render(props);
    assert.match(html, /aria-label="Timelines"/);
    assert.match(html, />Back to Chat</);
    assert.doesNotMatch(html, /data-topbar-chat-trigger="true"/);
  }
  const demo = render({ isDemoCard: true });
  assert.doesNotMatch(demo, /aria-label="Timelines"|aria-label="Back to chat"/);
  assert.match(demo, /aria-label="Remote Access &amp; QR Pairing"/);
});

test('compact mobile uses the timeline action as the single return button', () => {
  for (const timelinesOpen of [false, true]) {
    const html = renderToStaticMarkup(React.createElement(MobileCompactTopBar, {
      timelinesOpen,
      characterWs: { hasActiveCharacter: true, selectedCardId: 'fixture.png', activeCharacter: { name: 'Fixture' } },
      chat: { committedChatCardId: 'fixture.png', activeChatFile: 'story.jsonl', handleBackToChat: noop, handleToggleTimelines: noop },
    }));
    assert.equal((html.match(/aria-label="Back to chat"/g) || []).length, timelinesOpen ? 1 : 0);
    assert.equal((html.match(/aria-label="Timelines"/g) || []).length, timelinesOpen ? 0 : 1);
    assert.doesNotMatch(html, /aria-label="Back to Chat"/);
  }
});