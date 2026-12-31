import { test, expect } from './test.js';

for (const width of [1440, 360]) {
  test(`plugins modal categories and embedded management at ${width}px`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 1000 });
    await page.route('**/api/plugins/policy', (route) => route.fulfill({ json: {
      ok: true, canManage: true, policy: { version: 1, safeMode: false, revision: 0 },
    } }));
    await page.goto('/?fixture=plugin-manager&modal=1');
    const dialog = page.getByRole('dialog', { name: 'Plugins', exact: true });
    await expect(dialog).toBeVisible();
    const nav = dialog.getByRole('navigation', { name: 'Plugin categories' });
    await expect(nav.getByRole('button')).toHaveText(['Built-in', 'Third-party', 'Manage plugins']);
    await expect(nav.getByRole('button').last()).toHaveAccessibleName('Manage plugins');
    if (width === 1440) {
      const bottomGap = await nav.getByRole('button').last().evaluate((node) =>
        node.closest('nav').getBoundingClientRect().bottom - node.getBoundingClientRect().bottom);
      expect(bottomGap).toBeCloseTo(12, 1);
      await dialog.evaluate((node) => node.style.setProperty('--bb-category-sidebar-width', '260px'));
      await expect.poll(() => nav.evaluate((node) => node.getBoundingClientRect().width)).toBeCloseTo(260, 1);
      await dialog.evaluate((node) => node.style.removeProperty('--bb-category-sidebar-width'));
    }
    await expect(dialog.getByText('Regex Studio', { exact: true })).toBeVisible();
    await expect(dialog.getByText('ComfyUI', { exact: true })).toBeVisible();
    await expect(dialog.getByText('SillyTavern Importer', { exact: true })).toBeVisible();
    const path = dialog.locator('.bb-plugins-workspace__path');
    const back = dialog.getByRole('button', { name: 'Back to Plugins', exact: true });
    await expect(back).toHaveCount(0);
    await dialog.getByRole('button', { name: /^Message Recap/ }).click();
    await expect(back).toHaveCount(1);
    await expect(path.getByRole('button', { name: 'Back to Plugins', exact: true })).toBeVisible();
    expect(await back.evaluate((node) => node.parentElement.firstElementChild === node)).toBe(true);
    await back.click();
    await expect(dialog.getByText('Regex Studio', { exact: true })).toBeVisible();
    await expect(back).toHaveCount(0);
    await nav.getByRole('button', { name: 'Third-party', exact: true }).click();
    await expect(dialog.getByText('Regex Studio', { exact: true })).toHaveCount(0);
    await expect(dialog.getByText('ComfyUI', { exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Managed worker plugin', exact: true }).click();
    await expect(dialog.getByLabel('Managed worker details')).toBeVisible();
    await expect(back).toHaveCount(1);
    await expect(path.getByRole('button', { name: 'Back to Plugins', exact: true })).toBeVisible();
    await back.click();
    await expect(dialog.getByRole('button', { name: 'Managed worker plugin', exact: true })).toBeVisible();
    await expect(back).toHaveCount(0);
    const manage = nav.getByRole('button', { name: 'Manage plugins', exact: true });
    await manage.click();
    await expect(manage).toHaveAttribute('aria-current', 'page');
    await expect(dialog.getByRole('region', { name: 'Manage plugins', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Local ZIP', exact: true })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await nav.getByRole('button', { name: 'Built-in', exact: true }).click();
    await expect(dialog.getByText('Regex Studio', { exact: true })).toBeVisible();
    expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await dialog.getByRole('button', { name: 'Close Plugins', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}