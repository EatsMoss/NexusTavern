/* global document, getComputedStyle */
import { test, expect } from './test.js';

for (const width of [1440, 360]) {
  test(`iconless prompt menus use separate compact insets at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/?fixture=prompts-page&short=1');
    const binding = page.locator('.bb-char-bind-bar');
    const samplers = page.locator('.bb-samplers-context');
    for (const menu of [binding, samplers]) {
      const header = menu.locator(':scope > .bb-settings-expander__header');
      await expect(header.locator('.bb-settings-card__icon')).toHaveCount(0);
      expect(await header.evaluate((node) => getComputedStyle(node).paddingInlineStart)).toBe('14px');
      expect(await header.evaluate((node) => getComputedStyle(node).paddingInlineEnd)).toBe('14px');
      await header.press('Enter');
      await expect(header).toHaveAttribute('aria-expanded', 'true');
      expect(await header.evaluate((node) => getComputedStyle(node).paddingInlineStart)).toBe('14px');
      await header.press('Space');
      await expect(header).toHaveAttribute('aria-expanded', 'false');
    }
    await binding.locator(':scope > .bb-settings-expander__header').click();
    expect(await binding.locator('.bb-settings-expander__content').evaluate((node) => getComputedStyle(node).paddingInlineStart)).toBe('14px');
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--bb-bound-characters-header-start', '20px');
      document.documentElement.style.setProperty('--bb-bound-characters-content-start', '22px');
      document.documentElement.style.setProperty('--bb-samplers-context-header-start', '18px');
    });
    expect(await binding.locator(':scope > .bb-settings-expander__header').evaluate((node) => getComputedStyle(node).paddingInlineStart)).toBe('20px');
    expect(await binding.locator('.bb-settings-expander__content').evaluate((node) => getComputedStyle(node).paddingInlineStart)).toBe('22px');
    expect(await samplers.locator(':scope > .bb-settings-expander__header').evaluate((node) => getComputedStyle(node).paddingInlineStart)).toBe('18px');
    await page.getByRole('button', { name: 'Open application settings' }).click();
    const modal = page.getByRole('dialog', { name: 'Application settings' });
    await modal.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: /^Prompts/ }).click();
    const settingsHeader = modal.locator('.bb-settings-expander__header').filter({ hasText: 'Context Wrapping Templates' });
    expect(await settingsHeader.evaluate((node) => getComputedStyle(node).paddingInlineStart)).toBe('57px');
    await expect(modal.getByText('Samplers & Context', { exact: true })).toHaveCount(0);
  });
}