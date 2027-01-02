import { test, expect } from './test.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(({ page }) => observeFixture(page));
test.afterEach(async ({ page }, testInfo) => attachFixtureFailure(page, testInfo));

async function setup(page) {
  page.on('pageerror', (error) => { throw error; });
  let newCount = 0;
  let failReturn = false;
  let greeting = null;
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const fileName = url.searchParams.get('file') || 'first.jsonl';
    if (url.pathname === '/api/characters/Fixture.json') {
      return route.fulfill({ json: { ok: true, card: { avatar: 'Fixture.json', name: 'Fixture', first_mes: 'Fresh intro' } } });
    }
    if (url.pathname === '/api/chats/Fixture.json') {
      return route.fulfill({ json: { ok: true, chats: [{ fileName: 'first.jsonl', messageCount: 2 }], totalChats: 1 } });
    }
    if (url.pathname.endsWith('/new')) {
      greeting = route.request().postDataJSON().greetingText;
      return route.fulfill({ json: { ok: true, fileName: `new-${++newCount}.jsonl`, messages: [
        { index: 0, name: 'Fixture', is_user: false, mes: 'Fresh intro' },
      ], totalMessages: 1, startIndex: 0, endIndex: 1 } });
    }
    if (url.pathname === '/api/hub/generate') {
      if (!route.request().postDataJSON().persist) return route.fulfill({ contentType: 'text/event-stream',
        body: 'data: {"type":"done","text":"Generated temporary intro"}\n\ndata: [DONE]\n\n' });
      return route.fulfill({ contentType: 'text/event-stream', body: 'data: {"type":"done","totalMessages":2}\n\ndata: [DONE]\n\n' });
    }
    if (url.pathname.endsWith('/messages') && route.request().method() === 'POST') {
      return route.fulfill({ json: { ok: true, message: { index: 1, name: 'User', is_user: true, mes: 'Hello' }, totalMessages: 2 } });
    }
    if (url.pathname.endsWith('/messages')) {
      if (failReturn && fileName === 'first.jsonl') return route.fulfill({ json: { ok: true, found: false } });
      const old = fileName === 'first.jsonl';
      return route.fulfill({ json: { ok: true, found: true, fileName, messages: [
        { index: 0, name: 'Fixture', is_user: false, mes: old ? 'Previous conversation' : 'Fresh intro' },
        ...(old ? [{ index: 1, name: 'User', is_user: true, mes: 'Previous question' }] : []),
      ], totalMessages: old ? 2 : 1, startIndex: 0, endIndex: old ? 2 : 1,
      hasUserMessages: old, userMessageCount: old ? 1 : 0, chatMetadata: {} } });
    }
    return route.fulfill({ json: { ok: true, nodes: [], chats: [] } });
  });
  await page.goto('/?fixture=previous-chat');
  await expect(page.getByLabel('Workspace file')).toHaveText('first.jsonl');
  await expect(page.getByLabel('Workspace loading')).toHaveText('false');
  return { failReturn() { failReturn = true; }, allowReturn() { failReturn = false; }, createdCount() { return newCount; }, savedGreeting() { return greeting; } };
}

for (const width of [360, 1440]) {
  test(`new chat offers return directly below intro and preserves drafts at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await setup(page);
    const back = page.getByRole('button', { name: 'Return to previous chat' });
    await expect(back).toHaveCount(0);
    await page.getByRole('button', { name: 'New Chat', exact: true }).click();
    await expect(page.getByLabel('Workspace file')).toHaveText('');
    await expect(back).toBeVisible();
    const slot = page.locator('[data-msg-index="0"]');
    await expect(slot.getByRole('button', { name: 'Return to previous chat' })).toBeVisible();
    const card = await slot.locator('.bb-chat-msg-card').boundingBox();
    const button = await back.boundingBox();
    expect(button.y).toBeGreaterThanOrEqual(card.y + card.height);
    await page.locator('textarea').fill('Unsent draft');
    await expect(back).toBeVisible();
    await back.click();
    await expect(page.getByLabel('Workspace file')).toHaveText('first.jsonl');
    await expect(page.getByLabel('Workspace messages')).toContainText('Previous question');
    await expect(back).toHaveCount(0);
    expect(fixture.createdCount()).toBe(0);
  });
}

test('first saved user message permanently dismisses the new-chat return', async ({ page }) => {
  const fixture = await setup(page);
  await page.getByRole('button', { name: 'New Chat', exact: true }).click();
  const back = page.getByRole('button', { name: 'Return to previous chat' });
  await expect(back).toBeVisible();
  await page.locator('textarea').fill('Hello');
  await page.locator('textarea').press('Enter');
  await expect(page.getByLabel('Workspace messages')).toContainText('Hello');
  await expect(page.getByLabel('Workspace file')).toHaveText('new-1.jsonl');
  expect(fixture.createdCount()).toBe(1);
  expect(fixture.savedGreeting()).toBe('Fresh intro');
  await expect(back).toHaveCount(0);
  await page.getByRole('button', { name: 'Select first workspace chat' }).click();
  await expect(page.getByLabel('Workspace file')).toHaveText('first.jsonl');
  await expect(back).toHaveCount(0);
});

test('repeated New Chat creates no files and failed return is retryable', async ({ page }) => {
  const fixture = await setup(page);
  const create = page.getByRole('button', { name: 'New Chat', exact: true });
  const back = page.getByRole('button', { name: 'Return to previous chat' });
  await create.click();
  await expect(back).toBeEnabled();
  fixture.failReturn();
  await back.click();
  await expect(page.getByLabel('Workspace notices')).toContainText('Could not open the previous chat');
  await expect(back).toBeEnabled();
  fixture.allowReturn();
  await create.click();
  await expect(page.getByLabel('Workspace file')).toHaveText('');
  await back.click();
  await expect(page.getByLabel('Workspace file')).toHaveText('first.jsonl');
  await expect(back).toHaveCount(0);
  expect(fixture.createdCount()).toBe(0);
});

test('manual chat navigation discards the unsaved chat without creating a file', async ({ page }) => {
  const fixture = await setup(page);
  await page.getByRole('button', { name: 'New Chat', exact: true }).click();
  const back = page.getByRole('button', { name: 'Return to previous chat' });
  await expect(back).toBeVisible();
  await page.getByRole('button', { name: 'Select second workspace chat' }).click();
  await expect(page.getByLabel('Workspace file')).toHaveText('second.jsonl');
  await expect(back).toHaveCount(0);
  expect(fixture.createdCount()).toBe(0);
});

test('generating an intro stays temporary until the first user message', async ({ page }) => {
  const fixture = await setup(page);
  await page.getByRole('button', { name: 'New Chat', exact: true }).click();
  await page.getByRole('button', { name: 'Generate unsaved intro' }).click();
  await expect(page.getByLabel('Workspace messages')).toContainText('Generated temporary intro');
  await expect(page.getByLabel('Workspace generating')).toHaveText('false');
  expect(fixture.createdCount()).toBe(0);
  await expect(page.getByRole('button', { name: 'Return to previous chat' })).toBeVisible();
  await page.locator('textarea').fill('Hello');
  await page.locator('textarea').press('Enter');
  await expect(page.getByLabel('Workspace file')).toHaveText('new-1.jsonl');
  expect(fixture.savedGreeting()).toBe('Generated temporary intro');
});