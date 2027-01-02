import { test, expect } from './test.js';

for (const width of [1200, 390]) {
  test(`story start popover expands, scrolls and toggles at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    page.on('pageerror', (error) => { throw error; });
    let requests = 0;
    await page.route('**/api/chats/Fixture.json/messages?**', async (route) => {
      requests++;
      const url = new URL(route.request().url());
      expect(url.searchParams.get('beforeIndex')).toBe('1');
      expect(url.searchParams.get('limit')).toBe('1');
      expect(url.searchParams.get('file')).toBe('story.jsonl');
      await route.fulfill({ json: { ok: true, messages: [{ index: 0, mes: 'Full forest story. '.repeat(500) + 'The final sentence.' }] } });
    });
    await page.goto('/?fixture=timeline-start');
    const trigger = page.getByRole('button', { name: 'Read Start · Forest arrival' });
    await expect(trigger).toBeVisible();
    expect(requests).toBe(0);
    await expect(trigger.locator('.bb-tl-group-card__start-preview')).toHaveClass(/is-truncated/);
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'Start · Forest arrival' });
    await expect(dialog).toContainText('The final sentence.');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const viewport = dialog.locator('.bb-overlay-scroll-area__viewport');
    await expect(dialog.locator('.bb-scroll-indicator')).toHaveCount(1);
    expect(await viewport.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    expect(await dialog.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(480);
    expect(await dialog.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(width - 8);
    await viewport.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    expect(await viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await trigger.click();
    await expect(dialog).toHaveCount(0);
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await trigger.click();
    await page.getByRole('button', { name: 'Outside story' }).click();
    await expect(dialog).toHaveCount(0);
    expect(requests).toBe(1);
  });
}

test('story start loading failure is retryable', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/chats/Fixture.json/messages?**', async (route) => {
    requests++;
    if (requests === 1) return route.fulfill({ status: 500, json: { error: 'Failed' } });
    await route.fulfill({ json: { ok: true, messages: [{ index: 0, mes: 'Recovered full start' }] } });
  });
  await page.goto('/?fixture=timeline-start');
  await page.getByRole('button', { name: 'Read Start · Forest arrival' }).click();
  await expect(page.getByRole('alert')).toContainText('Unable to load');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('dialog')).toContainText('Recovered full start');
});