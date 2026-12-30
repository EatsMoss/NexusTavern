/* global document */
import { test, expect } from './test.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => {
  observeFixture(page);
  page.on('pageerror', (error) => { throw error; });
  await page.goto('/?fixture=journal-retrieval');
});
test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

const saved = (page) => page.getByLabel('Saved scan settings');
const input = (page, label) => page.getByRole('textbox', { name: label, exact: true });

test('similarity threshold saves fractional and zero values without indexing requests', async ({ page }) => {
  const mutations = [];
  page.on('request', (request) => { if (request.url().includes('/api/worlds/') && request.method() !== 'GET') mutations.push(request.url()); });
  await page.getByRole('switch', { name: 'Toggle Embeddings', exact: true }).click();
  await expect(input(page, 'Min Similarity')).toHaveValue('0.35');
  await input(page, 'Min Similarity').fill('0.42');
  await input(page, 'Min Similarity').press('Enter');
  await expect(saved(page)).toContainText('"minScore":0.42');
  await input(page, 'Min Similarity').fill('0');
  await input(page, 'Min Similarity').press('Enter');
  await expect(saved(page)).toContainText('"minScore":0');
  expect(mutations).toEqual([]);
});

test('Router main target, dedicated picker and weights preserve neighboring settings', async ({ page }) => {
  await page.getByRole('button', { name: /^Retrieval Mix/ }).click();
  await expect(input(page, 'Router Weight')).toBeDisabled();
  await page.getByRole('switch', { name: 'Toggle LLM Router', exact: true }).click();
  await expect(page.getByText('Main API / Main chat model', { exact: true })).toBeVisible();
  await input(page, 'Router Weight').fill('2.5');
  await input(page, 'Router Weight').press('Enter');
  await expect(saved(page)).toContainText('"routerWeight":2.5');
  await page.getByRole('switch', { name: 'Use Main Model', exact: true }).click();
  const router = page.locator('.bb-settings-expander').filter({ has: page.getByText('Router Model', { exact: true }) }).last();
  await router.getByRole('button', { name: 'Switch provider or manage keys', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Connections & Keychains' });
  await expect(dialog).toBeVisible();
  await dialog.getByText('Main API', { exact: true }).first().click();
  await expect(saved(page)).toContainText('"connectionId":"main"');
  await expect(saved(page)).toContainText('"useMainModel":false');
  await expect(saved(page)).toContainText('"dimensions":768');
  await expect(saved(page)).toContainText('"topK":12');
});

test('status polls only GET, handles progress, degradation and zero-weight pause', async ({ page }) => {
  let calls = 0;
  let state = 'indexing';
  await page.route('**/api/worlds/retrieval-status', (route) => {
    calls += 1;
    expect(route.request().method()).toBe('GET');
    return route.fulfill({ json: { ok: true, state, indexedChunks: 4, totalChunks: 10,
      lastError: 'private-error-canary', books: [{ name: 'Synthetic book', state, indexedChunks: 4, totalChunks: 10 }] } });
  });
  expect(calls).toBe(0);
  await page.getByRole('switch', { name: 'Toggle Embeddings', exact: true }).click();
  const status = page.getByRole('status', { name: 'Embedding index status' });
  await expect(status).toContainText('4 / 10 passages indexed');
  await expect(status).toContainText('Synthetic book');
  await expect(status).not.toContainText('private-error-canary');
  state = 'degraded';
  await expect(status).toContainText('Degraded', { timeout: 6000 });
  state = 'ready';
  await expect(status).toContainText('Ready', { timeout: 6000 });
  await page.getByRole('button', { name: /^Retrieval Mix/ }).click();
  await input(page, 'Embedding Weight').fill('0');
  await input(page, 'Embedding Weight').press('Enter');
  await expect(status).toHaveCount(0);
  await expect(page.getByText('Embeddings paused by weight', { exact: true })).toBeVisible();
  const stopped = calls;
  await page.waitForTimeout(3200);
  // The settings status is paused, but the app-owned notification observer
  // still watches manually indexed books independently of retrieval weight.
  expect(calls).toBeGreaterThan(stopped);
  await expect(status).toHaveCount(0);
});

for (const theme of ['dark', 'light']) test(`${theme}: embedding manual model, dimensions and mobile layout`, async ({ page }) => {
  await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route('**/api/worlds/retrieval-status', (route) => route.fulfill({ status: 503, json: { error: 'private-error' } }));
  await page.getByRole('switch', { name: 'Toggle Embeddings', exact: true }).click();
  await expect(page.getByText('Connection required', { exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Embedding index status' })).toContainText('Status unavailable');
  await page.getByRole('button', { name: 'Switch provider or manage keys', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Connections & Keychains' });
  await expect(dialog).toBeVisible();
  await dialog.getByText('Embedding API', { exact: true }).first().click();
  await expect(saved(page)).toContainText('"connectionId":"embed"');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Check API Hub credentials', { exact: true })).toBeVisible();
  await input(page, 'Embedding Model ID').fill('text-embedding-3-small');
  await input(page, 'Embedding Model ID').press('Enter');
  await expect(input(page, 'Embedding Dimensions')).toHaveCount(0);
  await expect(input(page, 'Min Similarity')).toBeVisible();
  await page.getByRole('button', { name: /^Transport & Proxy Limits/ }).click();
  await input(page, 'Embedding Dimensions').fill('1024');
  await input(page, 'Embedding Dimensions').press('Enter');
  await expect(saved(page)).toContainText('"modelId":"text-embedding-3-small"');
  await expect(saved(page)).toContainText('"dimensions":1024');
  await expect(input(page, 'Embedding Max Inputs per Batch')).toHaveValue('100');
  await expect(input(page, 'Embedding Max Tokens per Batch')).toHaveValue('24,000');
  await input(page, 'Embedding Max Inputs per Batch').fill('64');
  await input(page, 'Embedding Max Inputs per Batch').press('Enter');
  await input(page, 'Embedding Max Tokens per Batch').fill('12000');
  await input(page, 'Embedding Max Tokens per Batch').press('Enter');
  await expect(saved(page)).toContainText('"maxItemsPerBatch":64');
  await expect(saved(page)).toContainText('"maxTokensPerBatch":12000');
  await expect(input(page, 'Embedding Requests per Minute')).toHaveValue('30');
  await expect(saved(page)).toContainText('"rateLimitMode":"rpm"');
  await input(page, 'Embedding Requests per Minute').fill('45');
  await input(page, 'Embedding Requests per Minute').press('Enter');
  await expect(saved(page)).toContainText('"requestsPerMinute":45');
  await page.getByRole('tab', { name: 'Fixed delay', exact: true }).click();
  await expect(input(page, 'Embedding Request Interval (seconds)')).toHaveValue('2');
  await expect(saved(page)).toContainText('"rateLimitMode":"interval"');
  await input(page, 'Embedding Request Interval (seconds)').fill('12');
  await input(page, 'Embedding Request Interval (seconds)').press('Enter');
  await expect(saved(page)).toContainText('"requestIntervalMs":12000');
  await page.getByRole('tab', { name: 'Requests per minute', exact: true }).click();
  await expect(input(page, 'Embedding Requests per Minute')).toHaveValue('45');
  await expect(saved(page)).toContainText('"rateLimitMode":"rpm"');
  await expect(saved(page)).toContainText('"useMainModel":true');
  for (const label of ['Embedding Model ID', 'Embedding Dimensions']) {
    const box = await input(page, label).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
  }
  await expect(page.getByText('Embedding Privacy & Cost', { exact: true })).toHaveCount(0);
  await page.getByRole('switch', { name: 'Toggle Smart Lore Retrieval', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Embedding index status' })).toHaveCount(0);
  await expect(input(page, 'Scan Depth')).toBeVisible();
});