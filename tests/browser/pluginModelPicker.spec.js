import { test, expect } from './test.js';

test('SDK model picker keeps connection/model pairs local and handles missing and disabled targets', async ({ page }) => {
  await page.goto('/?fixture=plugin-model-picker');
  const picker = page.getByRole('combobox', { name: 'Connection / model' });
  await expect(picker).toHaveValue('');
  await expect(picker.getByRole('option', { name: 'First model (active)' })).toHaveCount(1);
  await picker.selectOption('1');
  await expect(page.getByLabel('Plugin selection')).toHaveText('{"connectionId":"two","modelId":"shared"}');
  await page.getByRole('button', { name: 'Toggle targets' }).click();
  await expect(picker).toBeDisabled(); await expect(picker).toHaveValue('');
  await page.getByRole('button', { name: 'Toggle targets' }).click();
  await expect(picker).toHaveValue('1');
  await page.getByRole('button', { name: 'Toggle disabled' }).click(); await expect(picker).toBeDisabled();
  await page.getByRole('button', { name: 'Toggle disabled' }).click();
  await picker.selectOption('0');
  await expect(page.getByLabel('Plugin selection')).toHaveText('{"connectionId":"one","modelId":"shared"}');
});