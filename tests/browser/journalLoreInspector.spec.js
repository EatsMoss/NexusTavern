import { test, expect } from './test.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => {
  observeFixture(page);
  page.on('pageerror', (error) => { throw error; });
  await page.goto('/?fixture=journal-retrieval');
  await page.getByRole('button', { name: /^Lore Inspector/ }).click();
});
test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

const snapshot = { activatedEntries: [{ uid: 1, title: 'Selected', book: 'Book', mechanism: 'bm25', score: 1.2,
  tokens: 20, admittedBy: 'narrow', passages: [{ passageId: 'p1', text: 'Actual passage', facets: { facts: 0.8 } }] }],
  skippedEntries: [{ uid: 2, title: 'Rejected', book: 'Book', tokens: 80, reason: 'budget' }],
  totalTokens: 20, budgetTokens: 50, constantTokens: 0, mode: 'retrieval' };

test('selected and budget-rejected entries expose navigation with book ownership', async ({ page }) => {
  await page.route('**/api/hub/dry-run', (route) => route.fulfill({ json: { ok: true, loreRetrievalDiagnostics: snapshot } }));
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.locator('summary').filter({ hasText: 'Selected · Book · BM25' }).click();
  await page.getByRole('button', { name: 'Open entry Selected in Book' }).click();
  await expect(page.getByLabel('Inspector navigation')).toContainText('"uid":1');
  await page.getByText('Skipped by budget (1)', { exact: true }).click();
  await page.getByRole('button', { name: 'Open entry Rejected in Book' }).click();
  await expect(page.getByLabel('Inspector navigation')).toContainText('"uid":2');
  await expect(page.getByLabel('Inspector navigation')).toContainText('"book":"Book"');
});

test('message tooltip shows saved mechanism and tokens while preserving legacy entries', async ({ page }) => {
  await page.getByLabel('Lorebook entries injected: 2').hover();
  await expect(page.getByRole('tooltip')).toContainText('Modern lore · BM25 · ~20 tok');
  await expect(page.getByRole('tooltip')).toContainText('Legacy lore (Always)');
});

test('manual preview, keyboard disclosure and mobile layout use server diagnostics only', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/hub/dry-run', (route) => {
    calls += 1;
    expect(route.request().postDataJSON().chatFileName).toBe('first.jsonl');
    return route.fulfill({ json: { ok: true, loreRetrievalDiagnostics: snapshot } });
  });
  expect(calls).toBe(0);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByLabel('Estimated scanner lore usage: 20')).toBeVisible();
  await expect(page.getByLabel('Scanner lore budget limit: 50')).toBeVisible();
  const summary = page.locator('summary').filter({ hasText: 'Selected · Book · BM25' });
  await summary.focus(); await summary.press('Enter');
  await expect(page.getByText('Actual passage')).toBeVisible();
  await page.getByText('Skipped by budget (1)', { exact: true }).click();
  await expect(page.getByText('Rejected · Book · budget · ~80 tok')).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 });
  const bounds = await page.getByLabel('Lore retrieval preview').boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(360);
  expect(calls).toBe(1);
  await page.getByRole('button', { name: /^Text Delivery/ }).click();
  await page.getByRole('textbox', { name: 'Top K Passages', exact: true }).fill('15');
  await page.getByRole('textbox', { name: 'Top K Passages', exact: true }).press('Enter');
  await expect(page.getByLabel('Lore retrieval preview')).toHaveCount(0);
  expect(calls).toBe(1);
});

for (const change of ['Cancel', 'Switch inspector chat']) test(`${change} prevents stale lore publication`, async ({ page }) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const started = new Promise((resolve) => {
    page.route('**/api/hub/dry-run', async (route) => {
      resolve(); await held;
      await route.fulfill({ json: { ok: true, loreRetrievalDiagnostics: snapshot } }).catch(() => {});
    });
  });
  await page.getByRole('button', { name: 'Preview', exact: true }).click(); await started;
  await page.getByRole('button', { name: change, exact: true }).click(); release();
  await expect(page.getByLabel('Estimated scanner lore usage: 20')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Preview', exact: true })).toBeEnabled();
});

test('zero activation keeps budget rejections visible while retrieval is disabled', async ({ page }) => {
  await page.getByRole('switch', { name: 'Toggle Smart Lore Retrieval', exact: true }).click();
  await page.route('**/api/hub/dry-run', (route) => route.fulfill({ json: { ok: true,
    loreRetrievalDiagnostics: { ...snapshot, activatedEntries: [], totalTokens: 0, mode: 'classic' } } }));
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByLabel('Estimated scanner lore usage: 0')).toBeVisible();
  await expect(page.getByText('No lore entries selected.')).toBeVisible();
  await page.getByText('Skipped by budget (1)', { exact: true }).click();
  await expect(page.getByText('Rejected · Book · budget · ~80 tok')).toBeVisible();
});

test('full context modal expands entries without collapsing siblings and scrolls modal body', async ({ page }) => {
  const manyEntries = Array.from({ length: 10 }, (_, idx) => ({
    uid: idx + 1,
    title: `Lore Entry #${idx + 1}`,
    book: 'Atlas',
    mechanism: 'keyword',
    matchedKey: `key-${idx + 1}`,
    tokens: 45,
    content: Array.from({ length: 8 }, (__, line) => `Entry ${idx + 1} line ${line + 1} lore details.`).join('\n'),
  }));
  await page.route('**/api/hub/dry-run', (route) => route.fulfill({
    json: {
      ok: true,
      loreRetrievalDiagnostics: {
        activatedEntries: manyEntries,
        skippedEntries: [],
        totalTokens: 450,
        budgetTokens: 1000,
        constantTokens: 0,
        mode: 'classic',
      },
    },
  }));
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.getByRole('button', { name: 'View Full Context', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Current Lorebook Context' });
  await expect(dialog).toBeVisible();

  const entries = dialog.locator('.bb-lore-modal__entry');
  await expect(entries).toHaveCount(10);
  const firstBefore = await entries.nth(0).boundingBox();
  const secondBefore = await entries.nth(1).boundingBox();
  expect(firstBefore.height).toBeGreaterThan(28);
  expect(secondBefore.height).toBeGreaterThan(28);

  await entries.nth(0).locator('summary').click();
  await expect(entries.nth(0)).toHaveAttribute('open', '');

  const firstAfter = await entries.nth(0).boundingBox();
  const secondAfter = await entries.nth(1).boundingBox();
  expect(firstAfter.height).toBeGreaterThan(firstBefore.height + 40);
  expect(secondAfter.height).toBeGreaterThanOrEqual(secondBefore.height - 2);

  const viewport = dialog.locator('.bb-overlay-scroll-area__viewport.bb-modal-body');
  const scrollInfo = await viewport.evaluate((el) => {
    el.scrollTop = 120;
    return { scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, scrollTop: el.scrollTop };
  });
  expect(scrollInfo.scrollHeight).toBeGreaterThan(scrollInfo.clientHeight);
  expect(scrollInfo.scrollTop).toBeGreaterThan(0);
});