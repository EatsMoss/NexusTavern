import { test, expect } from './test.js';

test('message opacity setting changes backgrounds and borders without dimming content', async ({ page }) => {
  page.on('pageerror', (error) => { throw error; });
  await page.goto('/?fixture=message-opacity');
  const input = page.getByRole('textbox', { name: 'Message Card & Border Opacity', exact: true });
  const history = page.getByRole('region', { name: 'History card' }).locator('.bb-chat-msg-card');
  const selected = page.getByRole('region', { name: 'Selected card' }).locator('.bb-chat-msg-card');
  const latest = page.getByRole('region', { name: 'Latest reply' });
  const alpha = (color) => Number(color.match(/\/\s*([\d.]+)\)/)?.[1]
    ?? color.match(/rgba\([^)]*,\s*([\d.]+)\)/)?.[1] ?? 1);
  const styles = (locator) => locator.evaluate((el) => {
    const css = globalThis.getComputedStyle(el);
    return { background: css.backgroundColor, border: css.borderTopColor, opacity: css.opacity };
  });
  for (const value of [100, 50, 0]) {
    await input.fill(String(value));
    await input.press('Tab');
    await expect(page.getByLabel('Opacity config')).toHaveText(String(value));
    await expect.poll(async () => alpha((await styles(history)).border)).toBeCloseTo(0.4 * value / 100, 3);
    expect(alpha((await styles(history)).background)).toBeCloseTo(value / 100, 3);
    await expect.poll(async () => alpha((await styles(selected)).background)).toBeCloseTo(value / 100, 3);
    await expect.poll(async () => alpha((await styles(selected)).border)).toBeCloseTo(value / 100, 3);
    expect(alpha((await styles(latest)).background)).toBeCloseTo(value / 100, 3);
    expect(alpha((await styles(latest)).border)).toBeCloseTo(0.25 * value / 100, 3);
    expect((await styles(history)).opacity).toBe('1');
    await expect(history.getByText('Readable message text')).toBeVisible();
    await history.hover();
    await expect.poll(async () => alpha((await styles(history)).border)).toBeCloseTo(0.8 * value / 100, 3);
    await input.hover();
  }
  await page.getByRole('button', { name: 'Low GPU mode' }).click();
  expect(alpha((await styles(history)).border)).toBe(0);
  await page.getByRole('button', { name: 'Reset to default (100 %)' }).click();
  await expect(page.getByLabel('Opacity config')).toHaveText('100');
  await expect.poll(async () => alpha((await styles(history)).border)).toBeCloseTo(0.4, 3);
});

for (const width of [1200, 390]) {
  test(`last message opacity exception can be toggled at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    page.on('pageerror', (error) => { throw error; });
    await page.goto('/?fixture=message-opacity');
    const input = page.getByRole('textbox', { name: 'Message Card & Border Opacity', exact: true });
    const toggle = page.getByRole('switch', { name: 'Keep Last Message Opaque' });
    const history = page.getByRole('region', { name: 'History card' }).locator('.bb-chat-msg-card');
    const latest = page.getByRole('region', { name: 'Latest reply' });
    const standalone = page.getByRole('region', { name: 'Standalone last card' }).locator('.bb-chat-msg-card');
    const effect = page.getByRole('region', { name: 'Latest effect' }).locator('.bb-pearl-shader__fallback');
    const alpha = (color) => Number(color.match(/\/\s*([\d.]+)\)/)?.[1]
      ?? color.match(/rgba\([^)]*,\s*([\d.]+)\)/)?.[1] ?? 1);
    const borderAlpha = async (locator) => alpha(await locator.evaluate((el) => globalThis.getComputedStyle(el).borderTopColor));
    const backgroundAlpha = async (locator) => alpha(await locator.evaluate((el) => globalThis.getComputedStyle(el).backgroundColor));
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(toggle).toBeChecked();
    for (const value of [50, 0]) {
      await input.fill(String(value));
      await input.press('Tab');
      await expect.poll(() => backgroundAlpha(history)).toBeCloseTo(value / 100, 3);
      await expect.poll(() => backgroundAlpha(latest)).toBe(1);
      await expect.poll(() => borderAlpha(latest)).toBeCloseTo(0.25, 3);
      await expect.poll(() => backgroundAlpha(standalone)).toBe(1);
      await expect.poll(() => borderAlpha(standalone)).toBeCloseTo(0.4, 3);
      await expect(effect).toHaveCSS('opacity', '1');
    }
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect.poll(() => backgroundAlpha(latest)).toBe(0);
    await expect.poll(() => borderAlpha(latest)).toBe(0);
    await expect.poll(() => backgroundAlpha(standalone)).toBe(0);
    await expect(effect).toHaveCSS('opacity', '0');
    await page.getByRole('button', { name: 'Low GPU mode' }).click();
    await toggle.click();
    await expect.poll(() => backgroundAlpha(latest)).toBe(1);
    await expect.poll(() => backgroundAlpha(history)).toBe(0);
  });
}