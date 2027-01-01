/* global document, getComputedStyle */
import { test, expect } from './test.js';

for (const width of [1440, 360]) {
  test(`compact cards remove empty columns without changing Settings at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/?fixture=compact-cards');
    const compactParts = page.locator([
      '.fixture-compact-group .bb-settings-card__row',
      '.fixture-compact-group .bb-settings-card__body',
      '.fixture-compact-padded > .bb-settings-group__stack',
      '.fixture-compact-card .bb-settings-card__row',
    ].join(', '));
    await expect(compactParts).toHaveCount(5);
    await expect(page.locator('.fixture-compact-group .bb-settings-card__icon')).toHaveCount(0);
    const padding = (node) => {
      const style = getComputedStyle(node);
      return [style.paddingInlineStart, style.paddingInlineEnd];
    };
    for (const part of await compactParts.all()) {
      expect(await part.evaluate(padding)).toEqual(['14px', '14px']);
    }
    const settingsParts = page.locator('.fixture-settings-card .bb-settings-card__row, .fixture-settings-card .bb-settings-card__body');
    for (const part of await settingsParts.all()) {
      expect(await part.evaluate(padding)).toEqual(['57px', '40px']);
    }
    await page.getByRole('textbox', { name: 'Iconless field' }).fill('Editable');
    await expect(page.getByRole('textbox', { name: 'Iconless field' })).toHaveValue('Editable');
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--bb-card-compact-content-start', '18px');
      document.documentElement.style.setProperty('--bb-card-compact-content-end', '20px');
    });
    for (const part of await compactParts.all()) {
      expect(await part.evaluate(padding)).toEqual(['18px', '20px']);
    }
    for (const part of await settingsParts.all()) {
      expect(await part.evaluate(padding)).toEqual(['57px', '40px']);
    }
  });
}