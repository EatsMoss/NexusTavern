import { test, expect } from './test.js';

test('topbar totals include lore once and tooltip distinguishes chat and lore tokens', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?fixture=composer-layout&tokens=1');
  const chip = page.getByRole('banner').locator('.bb-token-count-chip');
  await expect(chip).toHaveText('1.8k');
  await expect(chip).toHaveAttribute('aria-label', 'Total prompt tokens (estimated): 1,750\nChat history tokens: 1,200\nOther prompt tokens: 300\nLorebook tokens (latest generation): 250');
  await chip.hover();
  await expect(page.getByRole('tooltip')).toContainText('Chat history tokens: 1,200');
  await expect(page.getByRole('tooltip')).toContainText('Lorebook tokens (latest generation): 250');
  await page.getByRole('button', { name: 'Update lore token snapshot' }).click();
  await expect(chip).toHaveText('1.6k');
  await expect(chip).toHaveAttribute('aria-label', /Lorebook tokens \(latest generation\): 100$/);
  await page.getByRole('button', { name: 'Clear token chat' }).click();
  await expect(chip).toHaveText('1.5k');
  await expect(chip).toHaveAttribute('aria-label', /Lorebook tokens \(latest generation\): 0$/);
});