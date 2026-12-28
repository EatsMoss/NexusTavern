import { test, expect } from '@playwright/test';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

const message = (index, mes = `Private line ${index}`) => ({ index, name: 'Fixture', is_user: false, mes, swipe_count: 2 });
const windowData = (fileName, messages = [message(7)], patch = {}) => ({ ok: true, found: true, fileName, messages,
  totalMessages: 8, startIndex: messages[0]?.index || 0, endIndex: (messages.at(-1)?.index || 0) + 1,
  chatMetadata: {}, hasMoreOlder: false, hasMoreNewer: false, ...patch });
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();

test.beforeEach(async ({ page }) => {
  observeFixture(page);
  page.on('pageerror', (error) => { throw error; });
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});

test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

async function setup(page, respond) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/characters/Fixture.json') return route.fulfill({ json: { ok: true,
      card: { avatar: 'Fixture.json', name: 'Fixture', first_mes: 'Private greeting' } } });
    if (url.pathname === '/api/chats/Fixture.json') return route.fulfill({ json: { ok: true,
      chats: [{ fileName: 'first.jsonl', messageCount: 8 }, { fileName: 'second.jsonl', messageCount: 8 }], totalChats: 2 } });
    if (respond) return respond(route, url);
    return route.fulfill({ json: windowData(url.searchParams.get('file') || 'first.jsonl') });
  });
  await page.goto('/?fixture=plugin-command');
  await expect(page.getByLabel('Workspace file')).toHaveText('first.jsonl');
  await expect(page.getByLabel('Workspace loading')).toHaveText('false');
  await click(page, 'Register command example');
  await expect(page.getByLabel('Command example state')).toHaveText('disabled');
}
async function enable(page) {
  await click(page, 'Grant command example'); await click(page, 'Enable command example');
  await expect(page.getByLabel('Command example state')).toHaveText('active');
}
async function capture(page) {
  await click(page, 'Capture command target');
  await expect(page.getByLabel('Command example snapshot')).toContainText('selectionRevision');
}

test('trusted command is default-deny and no matching generation is an explicit no-op', async ({ page }) => {
  await setup(page); await click(page, 'Enable command example');
  await expect(page.getByLabel('Command example result')).toContainText('PLUGIN_PERMISSION_DENIED');
  await enable(page); await capture(page); await click(page, 'Stop captured chat generation');
  await expect(page.getByLabel('Command example result')).toContainText('"stopRequested":false');
  await expect(page.getByLabel('Workspace messages')).toContainText('Private line 7');
  expect(await page.getByLabel('Command example result').textContent()).not.toMatch(/Private line|messages|requestId|apiKey/);
});

test('trusted command stops selected generation through the actual owner and receives saved partial answer normally', async ({ page }) => {
  let finish; let starts = 0; const stops = [];
  const wait = new Promise((resolve) => { finish = resolve; });
  await setup(page, async (route, url) => {
    if (url.pathname === '/api/hub/generate') {
      starts += 1; await wait;
      return route.fulfill({ contentType: 'text/event-stream', body:
        'data: {"type":"done","stopped":true,"message":{"index":8,"name":"Fixture","mes":"Saved partial reply"},"totalMessages":9}\n\ndata: [DONE]\n\n' });
    }
    if (url.pathname === '/api/hub/stop') {
      stops.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true, stoppedCount: 1 } });
    }
    return route.fulfill({ json: windowData(url.searchParams.get('file') || 'first.jsonl') });
  });
  try {
    await enable(page); await capture(page); await click(page, 'Generate workspace reply');
    await expect.poll(() => starts).toBe(1);
    await expect(page.getByLabel('Workspace generating')).toHaveText('true');
    await click(page, 'Stop captured chat generation');
    await expect(page.getByLabel('Command example result')).toContainText('"stopRequested":true');
    await expect.poll(() => stops.length).toBe(1);
    expect(stops[0].requestId).toMatch(/^gen_/);
    await expect(page.getByLabel('Workspace generating')).toHaveText('true');
    finish();
    await expect(page.getByLabel('Workspace generating')).toHaveText('false');
    await expect(page.getByLabel('Workspace messages')).toContainText('Saved partial reply');
    const result = JSON.parse(await page.getByLabel('Command example result').textContent());
    expect(result.origin).toEqual({ type: 'plugin', pluginId: 'example.selected-chat-stop', instanceId: expect.any(String) });
    expect(result.target).toEqual({ cardId: 'Fixture.json', chatFile: 'first.jsonl' });
  } finally { finish(); }
});

for (const action of ['Select second workspace chat', 'Reset workspace chat session', 'Clear workspace selection',
  'Select demo workspace character']) {
  test(`captured command rejects ${action} without affecting another chat`, async ({ page }) => {
    await setup(page); await enable(page); await capture(page);
    await click(page, action); await click(page, 'Stop captured chat generation');
    await expect(page.getByLabel('Command example result')).toContainText('PLUGIN_CONTEXT_STALE');
    await expect(page.getByLabel('Workspace generating')).toHaveText('false');
  });
}

test('A to B to A rejects an old command even after the same native chat returns', async ({ page }) => {
  await setup(page); await enable(page); await capture(page);
  await click(page, 'Select second workspace chat');
  await expect(page.getByLabel('Workspace file')).toHaveText('second.jsonl');
  await click(page, 'Select first workspace chat');
  await expect(page.getByLabel('Workspace file')).toHaveText('first.jsonl');
  await expect(page.getByLabel('Workspace loading')).toHaveText('false');
  await click(page, 'Stop captured chat generation');
  await expect(page.getByLabel('Command example result')).toContainText('PLUGIN_CONTEXT_STALE');
});

for (const action of ['Swipe workspace answer', 'Delete workspace answer']) {
  test(`structural owner admission invalidates command after ${action}`, async ({ page }) => {
    await setup(page, (route, url) => {
      if (url.pathname.endsWith('/swipe')) return route.fulfill({ json: { ok: true,
        message: { ...message(7, 'Swiped answer'), swipe_id: 1 }, totalMessages: 8 } });
      if (route.request().method() === 'DELETE') return route.fulfill({ json: { ok: true, totalMessages: 7, checkpoints: [] } });
      return route.fulfill({ json: windowData(url.searchParams.get('file') || 'first.jsonl') });
    });
    await enable(page); await capture(page); await click(page, action);
    await click(page, 'Stop captured chat generation');
    await expect(page.getByLabel('Command example result')).toContainText('PLUGIN_CONTEXT_STALE');
  });
}

test('pagination does not invalidate selected-target command or expose message content', async ({ page }) => {
  await setup(page, (route, url) => route.fulfill({ json: url.searchParams.has('beforeIndex')
    ? windowData('first.jsonl', [message(0)], { endIndex: 1 })
    : windowData('first.jsonl', [message(7)], { hasMoreOlder: true }) }));
  await enable(page); await capture(page); await click(page, 'Prepend workspace history');
  await expect(page.getByLabel('Workspace messages')).toContainText('Private line 0');
  await click(page, 'Stop captured chat generation');
  await expect(page.getByLabel('Command example result')).toContainText('"stopRequested":false');
});

test('revoke and disable invalidate retained facade; explicit reactivation creates a usable current instance', async ({ page }) => {
  await setup(page); await enable(page); await capture(page); await click(page, 'Revoke command example');
  await click(page, 'Stop captured chat generation');
  await expect(page.getByLabel('Command example result')).toContainText('PLUGIN_PERMISSION_DENIED');
  await click(page, 'Grant command example'); await click(page, 'Disable command example');
  await click(page, 'Stop captured chat generation');
  await expect(page.getByLabel('Command example result')).toContainText('PLUGIN_ACCESS_INSTANCE_INVALID');
  await click(page, 'Enable command example'); await capture(page); await click(page, 'Stop captured chat generation');
  await expect(page.getByLabel('Command example result')).toContainText('"stopRequested":false');
  await click(page, 'Select second workspace chat');
  await expect(page.getByLabel('Workspace messages')).toContainText('Private line 7');
});

test('StrictMode owner unmount cancels pending command and rejects retained binding without dispatch', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
    const { usePluginHost } = await import('/src/app/AppShell/usePluginHost.js');
    const { createSelectedChatStopPlugin } = await import('/tools/plugin-examples/selected-chat-stop/index.js');
    const { default: manifest } = await import('/tools/plugin-examples/selected-chat-stop/manifest.json');
    let owner; let facade; let dispatched = 0;
    const port = { getSelection: () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }),
      readStatus: () => ({ loading: false, isGenerating: true }), stopGeneration() { dispatched += 1; return true; } };
    function Owner() { owner = usePluginHost(port); return null; }
    const element = globalThis.document.createElement('div'); globalThis.document.body.append(element);
    const root = createRoot(element); root.render(React.createElement(React.StrictMode, null, React.createElement(Owner)));
    try {
      for (let count = 0; count < 200 && !owner?.getHost(); count += 1) await new Promise((resolve) => setTimeout(resolve, 5));
      const host = owner.getHost();
      host.register(manifest, createSelectedChatStopPlugin({ onReady(value) { facade = value; } }));
      host.setGrants(manifest.id, manifest.permissions.required); await host.enable(manifest.id);
      const retained = facade; const snapshot = await facade.read();
      const pending = facade.stop(snapshot).then(() => 'unexpected', (error) => error.code);
      root.unmount();
      const code = await pending;
      const old = await retained.stop(snapshot).then(() => 'unexpected', (error) => error.code);
      const shutdown = await host.shutdown();
      return { code, old, dispatched, graceful: shutdown.graceful, facadeCleared: facade === null, closed: host.closed };
    } finally { root.unmount(); element.remove(); }
  });
  expect(result).toEqual({ code: 'PLUGIN_ACCESS_CLOSED', old: 'PLUGIN_ACCESS_CLOSED', dispatched: 0,
    graceful: true, facadeCleared: true, closed: true });
});
