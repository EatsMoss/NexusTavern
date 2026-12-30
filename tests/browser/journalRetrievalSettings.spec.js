import { test, expect } from './test.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => {
  observeFixture(page);
  page.on('pageerror', (error) => { throw error; });
  await page.goto('/?fixture=journal-retrieval');
});
test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

const slider = (page, label) => page.getByRole('textbox', { name: label, exact: true });
const saved = (page) => page.getByLabel('Saved scan settings');

test('Auto budget and optional cap update without resetting neighboring settings or classic rules', async ({ page }) => {
  await expect(slider(page, 'Lore Budget')).toHaveValue('Auto');
  await expect(slider(page, 'Hard Lore Cap (Optional)')).toHaveValue('Off');
  await expect(page.getByLabel('Resolved lore budget limit (not usage): 1,846')).toBeVisible();
  await page.getByRole('button', { name: /^Text Delivery/ }).click();
  await slider(page, 'Top K Passages').fill('30');
  await slider(page, 'Top K Passages').press('Enter');
  await slider(page, 'Hard Lore Cap (Optional)').fill('500');
  await slider(page, 'Hard Lore Cap (Optional)').press('Enter');
  await expect(page.getByLabel('Resolved lore budget limit (not usage): 500')).toBeVisible();
  await expect(saved(page)).toContainText('"topK":30');
  await expect(slider(page, 'Scan Depth')).toHaveValue('4');
  await slider(page, 'Lore Budget').fill('20');
  await slider(page, 'Lore Budget').press('Enter');
  await expect(saved(page)).toContainText('"loreBudgetPercent":20');
  await expect(saved(page)).toContainText('"loreBudgetCapTokens":500');
  await expect(saved(page)).toContainText('"budgetCapTokens":500');
  await page.getByRole('switch', { name: 'Toggle Smart Lore Retrieval', exact: true }).click();
  await expect(slider(page, 'Context Budget (%)')).toBeVisible();
  await expect(slider(page, 'Hard Lore Cap (Optional)')).toHaveValue('500');
  await expect(slider(page, 'Hard Token Cap (Optional)')).toHaveCount(0);
  await slider(page, 'Hard Lore Cap (Optional)').fill('0');
  await slider(page, 'Hard Lore Cap (Optional)').press('Enter');
  await expect(page.getByLabel('Resolved lore budget limit (not usage): 3,846')).toBeVisible();
  await expect(saved(page)).toContainText('"loreBudgetCapTokens":0');
});

test('facet presets, keyboard edits and conflict warnings preserve other preferences', async ({ page }) => {
  await page.getByRole('button', { name: /^Advanced Tuning/ }).click();
  await page.getByRole('button', { name: /^Facet Mix/ }).click();
  await page.getByRole('radio', { name: 'Facts', exact: true }).click();
  await expect(saved(page)).toContainText('"preset":"facts"');
  await expect(saved(page)).toContainText('"facts":80');
  const detail = page.getByRole('slider', { name: 'Detail weight', exact: true });
  await detail.focus();
  await detail.press('End');
  await expect(page.getByRole('status').filter({ hasText: 'Detail preservation takes priority' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Custom', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(saved(page)).toContainText('"voice":10');
  await page.getByRole('radio', { name: 'Balanced', exact: true }).click();
  await expect(saved(page)).toContainText('"facts":0');
  await expect(page.getByText('Detail preservation takes priority;', { exact: false })).toHaveCount(0);
});

test('chunk limits and two-pass controls remain coherent through disable and re-enable', async ({ page }) => {
  await page.getByRole('button', { name: /^Advanced Tuning/ }).click();
  await slider(page, 'Target Chunk Size').fill('1200');
  await slider(page, 'Target Chunk Size').press('Enter');
  await expect(slider(page, 'Max Chunk Size')).toHaveValue('1,200');
  await page.getByRole('switch', { name: 'Toggle Two-Pass Selection', exact: true }).click();
  await expect(slider(page, 'Narrow Pass Places')).toBeVisible();
  await slider(page, 'Narrow Pass Places').fill('8');
  await slider(page, 'Narrow Pass Places').press('Enter');
  await page.getByRole('switch', { name: 'Toggle Smart Lore Retrieval', exact: true }).click();
  await expect(slider(page, 'Lore Budget')).toHaveCount(0);
  await expect(slider(page, 'Scan Depth')).toBeVisible();
  await page.getByRole('switch', { name: 'Toggle Smart Lore Retrieval', exact: true }).click();
  await page.getByRole('button', { name: /^Advanced Tuning/ }).click();
  await expect(slider(page, 'Target Chunk Size')).toHaveValue('1,200');
  await expect(slider(page, 'Narrow Pass Places')).toHaveValue('8');
  await expect(saved(page)).toContainText('"respectStructuralBreaks":true');
});

test('narrow M3 panel keeps preset choices and sliders within the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole('button', { name: /^Advanced Tuning/ }).click();
  await page.getByRole('button', { name: /^Facet Mix/ }).click();
  await expect(page.getByRole('radiogroup', { name: 'Facet preset' })).toBeVisible();
  const bounds = await page.getByRole('radiogroup', { name: 'Facet preset' }).boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(360);
  for (const label of ['Facts', 'Voice', 'Psychology', 'Detail']) {
    const box = await page.getByRole('slider', { name: `${label} weight` }).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
  }
});