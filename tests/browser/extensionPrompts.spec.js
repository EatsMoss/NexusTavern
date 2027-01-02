import { test, expect } from './test.js';

for (const width of [1440, 360]) {
  test(`extension prompts toggle independently of visibility at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/?fixture=prompts-page&short=1&extensions=1');
    const row = page.locator('.bb-pm-row.is-extension-inject');
    await expect(row).toContainText('Memory: rules');
    await expect(row).toHaveCSS('border-top-style', 'dashed');
    await row.locator('.bb-pm-name').click();
    await expect(page.getByLabel('Prompt fixture selection')).toContainText('plugin:example.memory/rules');
    const enabled = row.getByRole('switch', { name: 'Enable Memory: rules' });
    await enabled.click();
    await expect(enabled).toHaveAttribute('aria-checked', 'false');
    const visibility = page.getByRole('switch', { name: 'Show extension prompts', exact: true });
    await visibility.click();
    await expect(row).toHaveCount(0);
    await expect(page.getByLabel('Prompt fixture document')).toContainText('"enabled":false');
    await page.reload();
    await expect(row).toHaveCount(0);
    await visibility.click();
    await expect(row).toBeVisible();
    await expect(row.getByRole('switch', { name: 'Enable Memory: rules' })).toHaveAttribute('aria-checked', 'true');
  });
}