import { test, expect } from '@playwright/test';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => {
  observeFixture(page);
  page.on('pageerror', (error) => { throw error; });
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});

test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

const message = (index, mes = `Line ${index}`) => ({ index, name: 'Fixture', is_user: false, mes, swipe_count: 2 });
const windowData = (fileName, messages, patch = {}) => ({ ok: true, found: true, fileName, messages,
  totalMessages: messages.length, startIndex: messages[0]?.index || 0, endIndex: (messages.at(-1)?.index || 0) + 1,
  chatMetadata: {}, hasMoreOlder: false, hasMoreNewer: false, ...patch });

async function setupChat(page, respond) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/characters/Fixture.json') return route.fulfill({ json: { ok: true, card: { avatar: 'Fixture.json', name: 'Fixture', first_mes: 'Greeting' } } });
    if (url.pathname === '/api/chats/Fixture.json') return route.fulfill({ json: { ok: true, chats: [{ fileName: 'first.jsonl', messageCount: 8 }, { fileName: 'second.jsonl', messageCount: 1 }], totalChats: 2 } });
    await respond(route, url);
  });
  await page.goto('/?fixture=chat');
}

test('workspace ignores a late first load after selecting another chat', async ({ page }) => {
  let release;
  let firstRequested = false;
  const delayed = new Promise((resolve) => { release = resolve; });
  await setupChat(page, async (route, url) => {
    if (url.pathname.endsWith('/messages') && url.searchParams.get('file') === 'first.jsonl') {
      firstRequested = true; await delayed;
      return route.fulfill({ json: windowData('first.jsonl', [message(0, 'Stale answer')]) });
    }
    return route.fulfill({ json: windowData('second.jsonl', [message(0, 'Current answer')]) });
  });
  await expect.poll(() => firstRequested).toBe(true);
  await page.getByRole('button', { name: 'Select second workspace chat' }).click();
  await expect(page.getByLabel('Workspace file')).toHaveText('second.jsonl');
  release();
  await expect(page.getByLabel('Workspace loading')).toHaveText('false');
  await expect(page.getByLabel('Workspace messages')).toContainText('Current answer');
  await expect(page.getByLabel('Workspace messages')).not.toContainText('Stale answer');
});

test('workspace edits, swipes, and checkpoints share the same committed messages', async ({ page }) => {
  await setupChat(page, async (route, url) => {
    if (route.request().method() === 'PATCH') return route.fulfill({ json: { ok: true, message: message(7, 'Edited answer') } });
    if (url.pathname.endsWith('/swipe')) return route.fulfill({ json: { ok: true, message: { ...message(7, 'Swiped answer'), swipe_id: 1 } } });
    if (url.pathname.endsWith('/checkpoints')) return route.fulfill({ json: { ok: true, checkpoint: { id: 'checkpoint-1', label: 'Saved checkpoint' }, checkpoints: [] } });
    return route.fulfill({ json: windowData('first.jsonl', [message(7, 'Original answer')]) });
  });
  await expect(page.getByLabel('Workspace messages')).toContainText('Original answer');
  await page.getByRole('button', { name: 'Edit workspace answer' }).click();
  await expect(page.getByLabel('Workspace messages')).toContainText('Edited answer');
  await page.getByRole('button', { name: 'Swipe workspace answer' }).click();
  await expect(page.getByLabel('Workspace messages')).toContainText('Swiped answer');
  await page.getByRole('button', { name: 'Save workspace checkpoint' }).click();
  await expect(page.getByLabel('Workspace messages')).toContainText('Saved checkpoint');
  await expect(page.getByLabel('Workspace loading')).toHaveText('false');
});

test('workspace pagination preserves the caller reading anchor and rejects duplicate loads', async ({ page }) => {
  let olderCalls = 0;
  await setupChat(page, async (route, url) => {
    if (url.searchParams.has('beforeIndex')) {
      olderCalls++;
      return route.fulfill({ json: windowData('first.jsonl', Array.from({ length: 5 }, (_, index) => message(index)), { totalMessages: 15, endIndex: 5 }) });
    }
    return route.fulfill({ json: windowData('first.jsonl', Array.from({ length: 10 }, (_, index) => message(index + 5)), { totalMessages: 15, hasMoreOlder: true }) });
  });
  await expect(page.getByLabel('Workspace messages')).toContainText('Line 14');
  const scroll = page.getByTestId('workspace-scroll');
  await scroll.evaluate((element) => { element.scrollTop = 80; });
  const before = await scroll.locator('[data-message-index="7"]').evaluate((element) => element.getBoundingClientRect().top);
  await page.getByRole('button', { name: 'Prepend workspace history' }).dblclick();
  await expect(page.getByLabel('Workspace messages')).toContainText('Line 0');
  await expect(page.getByLabel('Workspace events')).toHaveText('["before-prepend"]');
  await expect.poll(() => scroll.locator('[data-message-index="7"]').evaluate((element) => element.getBoundingClientRect().top)).toBe(before);
  expect(olderCalls).toBe(1);
});

test('workspace stop uses the selected stream and ignores late output after clearing selection', async ({ page }) => {
  let release;
  let requestId;
  const stopped = [];
  const wait = new Promise((resolve) => { release = resolve; });
  await setupChat(page, async (route, url) => {
    if (url.pathname === '/api/hub/generate') {
      requestId = route.request().postDataJSON().requestId; await wait;
      return route.fulfill({ contentType: 'text/event-stream', body: 'data: {"type":"done","message":{"mes":"Late output"}}\n\ndata: [DONE]\n\n' });
    }
    if (url.pathname === '/api/hub/stop') { stopped.push(route.request().postDataJSON().requestId); return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: windowData('first.jsonl', [message(0, 'Saved answer')]) });
  });
  await expect(page.getByLabel('Workspace messages')).toContainText('Saved answer');
  await page.getByRole('button', { name: 'Generate workspace reply' }).click();
  await expect.poll(() => requestId).toBeTruthy();
  await page.getByRole('button', { name: 'Stop workspace generation' }).click();
  await expect.poll(() => stopped.length).toBe(1);
  expect(stopped[0]).toBe(requestId);
  await page.getByRole('button', { name: 'Clear workspace selection' }).click();
  release();
  await expect(page.getByLabel('Workspace messages')).toHaveText('[]');
  await expect(page.getByLabel('Workspace generating')).toHaveText('false');
});

test('character binding preserves unsaved draft and updates only the clean lore baseline', async ({ page }) => {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname.endsWith('/lore-bindings')) return route.fulfill({ json: { ok: true, card: { avatar: 'Fixture.json', name: 'Fixture', description: 'Saved description', extensions: { world: 'New World' } } } });
    if (url.pathname === '/api/characters') return route.fulfill({ json: { ok: true, characters: [{ avatar: 'Fixture.json', name: 'Fixture' }] } });
    return route.fulfill({ json: { ok: true, tags: [], groups: [], personas: [] } });
  });
  await page.goto('/?fixture=character');
  await page.getByRole('button', { name: 'Load workspace card' }).click();
  await expect(page.getByLabel('Character dirty')).toHaveText('false');
  await page.getByRole('button', { name: 'Dirty workspace card' }).click();
  await expect(page.getByLabel('Character dirty')).toHaveText('true');
  await page.getByRole('button', { name: 'Bind workspace lore' }).click();
  await expect(page.getByLabel('Character draft')).toContainText('New World');
  await expect(page.getByLabel('Character draft')).toContainText('Unsaved description');
  await expect(page.getByLabel('Character dirty')).toHaveText('true');
  await page.getByRole('button', { name: 'Navigate workspace card' }).click();
  await expect(page.getByLabel('Character guard calls')).toHaveText('1');
  await page.getByRole('button', { name: 'Discard workspace draft' }).click();
  await expect(page.getByLabel('Character draft')).toContainText('Saved description');
  await expect(page.getByLabel('Character draft')).toContainText('New World');
  await expect(page.getByLabel('Character dirty')).toHaveText('false');
});

test('workspace retry recovers the failed stream but cannot generate into another chat', async ({ page }) => {
  let requests = 0;
  await setupChat(page, async (route, url) => {
    if (url.pathname === '/api/hub/generate') {
      requests++;
      if (requests === 1) return route.fulfill({ contentType: 'text/event-stream', body: 'data: {"type":"error","error":"Synthetic provider error"}\n\ndata: [DONE]\n\n' });
      return route.fulfill({ contentType: 'text/event-stream', body: 'data: {"type":"done","message":{"index":1,"name":"Fixture","mes":"Retried answer"}}\n\ndata: [DONE]\n\n' });
    }
    return route.fulfill({ json: windowData(url.searchParams.get('file') || 'first.jsonl', [message(0, 'Saved answer')]) });
  });
  await expect(page.getByLabel('Workspace messages')).toContainText('Saved answer');
  await page.getByRole('button', { name: 'Generate workspace reply' }).click();
  await expect(page.getByLabel('Workspace notices')).toContainText('Synthetic provider error');
  await page.getByRole('button', { name: 'Retry workspace generation' }).click();
  await expect.poll(() => requests).toBe(2);
  await expect(page.getByLabel('Workspace messages')).toContainText('Retried answer');
  await expect(page.getByLabel('Workspace generating')).toHaveText('false');
  await page.getByRole('button', { name: 'Select second workspace chat' }).click();
  await expect(page.getByLabel('Workspace file')).toHaveText('second.jsonl');
  await page.getByRole('button', { name: 'Retry workspace generation' }).click();
  await expect(page.getByLabel('Workspace generating')).toHaveText('false');
  expect(requests).toBe(2);
});
