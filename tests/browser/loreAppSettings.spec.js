import { test, expect } from './test.js';

test('application settings open lore rules, preserve edits and return to Settings', async ({ page }) => {
  await page.goto('/?fixture=journal-retrieval&settings=1');
  await page.getByRole('button', { name: /Scan & Budget Rules/ }).click();
  await expect(page.getByRole('heading', { name: 'Scan & Budget Rules', exact: true })).toHaveCount(1);
  const cap = page.getByRole('textbox', { name: 'Hard Lore Cap (Optional)', exact: true });
  await cap.fill('500'); await cap.press('Enter');
  await expect(page.getByLabel('Saved scan settings')).toContainText('500');
  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  await expect(cap).toHaveCount(0);
  await page.getByRole('button', { name: /Scan & Budget Rules/ }).click();
  await expect(cap).toHaveValue('500');
  await page.getByRole('button', { name: /^Lore Inspector/ }).click();
  await page.route('**/api/hub/dry-run', (route) => route.fulfill({ json: { ok: true, loreRetrievalDiagnostics: {
    activatedEntries: [{ uid: 1, book: 'Book', title: 'Selected' }], skippedEntries: [],
  } } }));
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.locator('summary').filter({ hasText: 'Selected · Book' }).click();
  await page.getByRole('button', { name: 'Open entry Selected in Book' }).click();
  await expect(page.getByLabel('Inspector navigation')).toContainText('"book":"Book"');
});

test('application settings search locates lore rules on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/?fixture=journal-retrieval&settings=1');
  await page.getByRole('textbox', { name: /Search settings/ }).fill('lore budget');
  await page.getByRole('button', { name: /Scan & Budget Rules/ }).click();
  await expect(page.getByRole('textbox', { name: 'Lore Budget', exact: true })).toBeVisible();
  const bounds = await page.getByRole('heading', { name: 'Scan & Budget Rules', exact: true }).boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(360);
});