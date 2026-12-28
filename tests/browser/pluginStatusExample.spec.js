import { test, expect } from '@playwright/test';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.afterEach(async ({ page }, testInfo) => {
  await attachFixtureFailure(page, testInfo);
});

const message = (index, mes = `Private line ${index}`) => ({ index, name: 'Fixture', is_user: false, mes, swipe_count: 2 });
const windowData = (fileName) => ({ ok: true, found: true, fileName, messages: [message(0)], totalMessages: 1,
  startIndex: 0, endIndex: 1, chatMetadata: {}, hasMoreOlder: false, hasMoreNewer: false });

test.beforeEach(async ({ page }) => {
  observeFixture(page);
  page.on('pageerror', (error) => { throw error; });
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});

async function setup(page, respond) {
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/characters/Fixture.json') return route.fulfill({ json: { ok: true,
      card: { avatar: 'Fixture.json', name: 'Fixture', first_mes: 'Private greeting' } } });
    if (url.pathname === '/api/chats/Fixture.json') return route.fulfill({ json: { ok: true,
      chats: [{ fileName: 'first.jsonl', messageCount: 1 }, { fileName: 'second.jsonl', messageCount: 1 }], totalChats: 2 } });
    if (respond) return respond(route, url);
    return route.fulfill({ json: windowData(url.searchParams.get('file') || 'first.jsonl') });
  });
  await page.goto('/?fixture=plugin-status');
  await expect(page.getByLabel('Workspace file')).toHaveText('first.jsonl');
  await expect(page.getByLabel('Workspace loading')).toHaveText('false');
  await page.getByRole('button', { name: 'Register status example', exact: true }).click();
  await expect(page.getByLabel('Status example lifecycle')).toHaveText('disabled');
}
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
const update = async (page) => JSON.parse(await page.getByLabel('Status example update', { exact: true }).textContent());
const updates = async (page) => Number(await page.getByLabel('Status example updates').textContent());
async function enable(page) {
  await click(page, 'Grant status example'); await click(page, 'Enable status example');
  await expect(page.getByLabel('Status example lifecycle')).toHaveText('active');
}

test('standalone reference is default-deny then reads initial and switched chat status without private messages', async ({ page }) => {
  await setup(page);
  await click(page, 'Enable status example');
  await expect(page.getByLabel('Status example error')).toContainText('PLUGIN_PERMISSION_DENIED');
  expect(await updates(page)).toBe(0);
  await enable(page);
  expect((await update(page)).snapshot.chat.chatFile).toBe('first.jsonl');
  expect(await updates(page)).toBe(1);
  await click(page, 'Select second workspace chat');
  await expect(page.getByLabel('Workspace file')).toHaveText('second.jsonl');
  await expect.poll(async () => (await update(page)).snapshot.chat.chatFile).toBe('second.jsonl');
  await expect.poll(async () => (await update(page)).snapshot.chat.loading).toBe(false);
  expect(await page.getByLabel('Status example update', { exact: true }).textContent()).not.toMatch(/Private line|Private greeting|messages|apiKey/);
  await click(page, 'Clear workspace selection');
  await expect.poll(async () => (await update(page)).snapshot.chat).toBeNull();
});

test('reference revoke and disable stop updates, while explicit reactivation creates only one live subscription', async ({ page }) => {
  await setup(page); await enable(page);
  await click(page, 'Revoke status example');
  const before = await updates(page);
  await click(page, 'Select second workspace chat');
  await expect(page.getByLabel('Workspace file')).toHaveText('second.jsonl');
  await expect(page.getByLabel('Workspace loading')).toHaveText('false');
  expect(await updates(page)).toBe(before);
  await click(page, 'Grant status example');
  await click(page, 'Select first workspace chat');
  await expect(page.getByLabel('Workspace file')).toHaveText('first.jsonl');
  await expect(page.getByLabel('Workspace loading')).toHaveText('false');
  expect(await updates(page)).toBe(before);
  await click(page, 'Disable status example'); await click(page, 'Enable status example');
  await expect(page.getByLabel('Status example lifecycle')).toHaveText('active');
  expect(await updates(page)).toBe(before + 1);
  await click(page, 'Disable status example');
  await expect(page.getByLabel('Status example lifecycle')).toHaveText('disabled');
  await click(page, 'Select second workspace chat');
  await expect(page.getByLabel('Workspace file')).toHaveText('second.jsonl');
  await expect(page.getByLabel('Workspace loading')).toHaveText('false');
  expect(await updates(page)).toBe(before + 1);
  await click(page, 'Enable status example');
  await expect(page.getByLabel('Status example lifecycle')).toHaveText('active');
  expect(await updates(page)).toBe(before + 2);
  expect((await update(page)).snapshot.chat.chatFile).toBe('second.jsonl');
});

test('reference follows generation and Stop acknowledgement through the app-owned host', async ({ page }) => {
  let finish; let started = false; let stopped = false;
  const wait = new Promise((resolve) => { finish = resolve; });
  await setup(page, async (route, url) => {
    if (url.pathname === '/api/hub/generate') {
      started = true; await wait;
      return route.fulfill({ contentType: 'text/event-stream', body:
        'data: {"type":"done","stopped":true,"message":{"index":1,"name":"Fixture","mes":"Saved partial reply"}}\n\ndata: [DONE]\n\n' });
    }
    if (url.pathname === '/api/hub/stop') { stopped = true; return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: windowData('first.jsonl') });
  });
  await enable(page);
  try {
    await click(page, 'Generate workspace reply'); await expect.poll(() => started).toBe(true);
    await expect.poll(async () => (await update(page)).snapshot.chat.isGenerating).toBe(true);
    await click(page, 'Stop workspace generation'); await expect.poll(() => stopped).toBe(true);
    expect((await update(page)).snapshot.chat.isGenerating).toBe(true);
    finish();
    await expect(page.getByLabel('Workspace generating')).toHaveText('false');
    await expect.poll(async () => (await update(page)).snapshot.chat.isGenerating).toBe(false);
    await expect(page.getByLabel('Workspace messages')).toContainText('Saved partial reply');
    expect(await page.getByLabel('Status example update', { exact: true }).textContent()).not.toContain('Saved partial reply');
  } finally { finish(); }
});

test('reference unmount does not stop the chat workspace or leave a plugin view', async ({ page }) => {
  await setup(page); await enable(page);
  await click(page, 'Unmount status example');
  await expect(page.getByRole('region', { name: 'Selected chat status example' })).toHaveCount(0);
  await expect(page.getByLabel('Status example update', { exact: true })).toHaveCount(0);
  await click(page, 'Select second workspace chat');
  await expect(page.getByLabel('Workspace file')).toHaveText('second.jsonl');
  await expect(page.getByLabel('Workspace loading')).toHaveText('false');
  await expect(page.getByLabel('Workspace messages')).toContainText('Private line 0');
});

test('standalone reference uses the StrictMode app host and drains its async observer on unmount', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
    const { usePluginHost } = await import('/src/app/AppShell/usePluginHost.js');
    const { createSelectedChatStatusPlugin } = await import('/tools/plugin-examples/selected-chat-status/index.js');
    const { default: manifest } = await import('/tools/plugin-examples/selected-chat-status/manifest.json');
    let owner; let listener; let subscriptions = 0; let updates = 0; let release;
    const wait = new Promise((resolve) => { release = resolve; });
    const port = { getSelection: () => ({ revision: 1, cardId: null, chatFile: null }), readStatus() {},
      subscribe(value) { listener = value; subscriptions += 1; return () => { subscriptions -= 1; }; } };
    const element = globalThis.document.createElement('div'); globalThis.document.body.append(element);
    const root = createRoot(element);
    const waitFor = async (predicate) => {
      for (let count = 0; count < 200; count += 1) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      throw new Error('Reference did not settle.');
    };
    function Owner() { owner = usePluginHost(port); return null; }
    root.render(React.createElement(React.StrictMode, null, React.createElement(Owner)));
    try {
      await waitFor(() => owner?.getHost());
      const host = owner.getHost();
      host.register(manifest, createSelectedChatStatusPlugin({ onUpdate() { updates += 1; if (updates === 2) return wait; } }));
      host.setGrants(manifest.id, ['context.chat.read']); await host.enable(manifest.id);
      listener(); await waitFor(() => updates === 2);
      root.unmount();
      const immediate = { closed: host.closed, absent: owner.getHost() === null, subscriptions, state: owner.getStatus().state };
      release(); const shutdown = await host.shutdown(); await waitFor(() => owner.getStatus().state === 'idle');
      return { immediate, updates, graceful: shutdown.graceful };
    } finally { release(); root.unmount(); element.remove(); }
  });
  expect(result).toEqual({ immediate: { closed: true, absent: true, subscriptions: 0, state: 'stopping' }, updates: 2, graceful: true });
});
