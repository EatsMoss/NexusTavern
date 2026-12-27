import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
  await page.goto('/');
});

test('one editor fails locally and retry restores its text without a page reload', async ({ page }) => {
  await page.getByLabel('Editor draft').fill('Unsaved text survives');
  await page.getByRole('button', { name: 'Break editor' }).click();
  await expect(page.getByRole('alert')).toContainText('Editor could not be displayed');
  await page.getByRole('button', { name: 'Other area 0' }).click();
  await expect(page.getByRole('button', { name: 'Other area 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry Editor', exact: true }).click();
  await expect(page.getByLabel('Editor draft')).toHaveValue('Unsaved text survives');
  await expect(page.getByRole('button', { name: 'Other area 1' })).toBeVisible();
});

test('real composer restores a draft and respects Shift+Enter versus Enter', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Write a message to Fixture' });
  await editor.fill('Composer draft');
  await page.getByRole('button', { name: 'Remount composer' }).click();
  await expect(editor).toHaveValue('Composer draft');
  await editor.press('End'); await editor.press('Shift+Enter');
  await expect(editor).toHaveValue('Composer draft\n');
  await expect(page.getByLabel('Sent messages')).toHaveText('[]');
  await editor.press('Enter');
  await expect(page.getByLabel('Sent messages')).toHaveText('[{"text":"Composer draft","attachments":[]}]');
  await expect(editor).toHaveValue('');
});

test('real rich HTML keeps disclosure and CSS but strips executable markup; scroll area scrolls', async ({ page }) => {
  const message = page.getByLabel('HTML message');
  await expect(message).toContainText('Safe rich text');
  await expect(message.locator('script')).toHaveCount(0);
  await expect(message.locator('.fixture-rich')).toHaveCSS('color', 'rgb(1, 90, 120)');
  expect(await page.evaluate(() => globalThis.__injected)).toBeUndefined();
  await message.locator('summary').click();
  await expect(message.locator('details')).toHaveAttribute('open', '');
  const viewport = page.locator('.fixture-scroll');
  await viewport.hover(); await page.mouse.wheel(0, 600);
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
});

for (const clearSelection of [false, true]) {
test(`${clearSelection ? 'clearing the selection' : 'switching chats'} stops the selected generation and ignores late events from the old chat`, async ({ page }) => {
  let requestId;
  let generationRequests = 0;
  const stopped = [];
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/hub/generate', async (route) => {
    generationRequests++;
    requestId = route.request().postDataJSON().requestId;
    await wait;
    await route.fulfill({ contentType: 'text/event-stream', body:
      'data: {"type":"delta","text":"Old chat output","_seq":1}\n\ndata: {"type":"done","message":{"mes":"Old chat output"},"_seq":2}\n\ndata: [DONE]\n\n' });
  });
  await page.route('**/api/hub/stop', async (route) => {
    stopped.push(route.request().postDataJSON().requestId);
    await route.fulfill({ json: { ok: true } });
  });
  await page.getByRole('button', { name: 'Start fixture generation' }).dblclick();
  await expect.poll(() => requestId).toBeTruthy();
  await page.getByRole('button', { name: clearSelection ? 'Clear fixture selection' : 'Switch fixture chat' }).click();
  await expect.poll(() => stopped.length).toBe(1);
  expect(stopped[0]).toBe(requestId);
  expect(generationRequests).toBe(1);
  release();
  await expect(page.getByLabel('Fixture generating')).toHaveText('false');
  await expect(page.getByLabel('Fixture chat', { exact: true })).toHaveText(clearSelection ? '' : 'second.jsonl');
  await expect(page.getByLabel('Fixture messages')).toHaveText(clearSelection ? '[]' : '[{"id":"second","text":"Second chat"}]');
  await page.getByRole('button', { name: 'Retry fixture generation' }).click();
  expect(generationRequests).toBe(1);
});
}

test('a newly created chat accepts its generation without treating the committed filename as a switch', async ({ page }) => {
  let generationRequests = 0;
  const stopped = [];
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/hub/generate', async (route) => {
    generationRequests++;
    expect(route.request().postDataJSON().chatFileName).toBe('fresh.jsonl');
    await wait;
    await route.fulfill({ contentType: 'text/event-stream', body:
      'data: {"type":"delta","text":"Fresh chat output","_seq":1}\n\ndata: {"type":"done","message":{"mes":"Fresh chat output"},"_seq":2}\n\ndata: [DONE]\n\n' });
  });
  await page.route('**/api/hub/stop', async (route) => {
    stopped.push(route.request().postDataJSON().requestId);
    await route.fulfill({ json: { ok: true } });
  });
  await page.getByRole('button', { name: 'Create fixture chat and generate' }).click();
  await expect.poll(() => generationRequests).toBe(1);
  await expect(page.getByLabel('Fixture chat', { exact: true })).toHaveText('fresh.jsonl');
  release();
  await expect(page.getByLabel('Fixture generating')).toHaveText('false');
  await expect(page.getByLabel('Fixture messages')).toContainText('Fresh chat output');
  await expect(page.getByLabel('Fixture generation error')).toHaveText('');
  expect(stopped).toEqual([]);
});