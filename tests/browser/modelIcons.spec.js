import { test, expect } from '@playwright/test';

const svg = '<svg viewBox="0 0 24 24" fill="currentColor"><defs><clipPath id="clip"><rect width="24" height="24"/></clipPath></defs><path clip-path="url(#clip)" d="M2 2h20v20H2z"/></svg>';

test('large model catalog renders only a window and preserves search, scrolling and selection', async ({ page }) => {
  await page.goto('/?fixture=model-icons&large=1');
  await page.getByRole('button', { name: 'Open models', exact: true }).click();
  const menu = page.getByRole('dialog', { name: 'Model Switcher', exact: true });
  await expect(menu).toBeVisible();
  await expect.poll(() => menu.locator('.bb-conn-picker__model-row').count()).toBeLessThan(60);
  const scroll = menu.locator('.bb-conn-picker__scroll');
  await scroll.evaluate((node) => { node.scrollTop = 50000; });
  await expect.poll(() => scroll.evaluate((node) => node.scrollTop)).toBeGreaterThan(49000);
  await expect.poll(() => menu.getByRole('button', { name: /^Catalog model/ }).first().textContent()).not.toBe('Catalog model 0');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await page.getByRole('button', { name: 'Open models', exact: true }).click();
  await expect.poll(() => scroll.evaluate((node) => node.scrollTop)).toBeGreaterThan(49000);
  await menu.getByRole('textbox').first().fill('catalog-2999');
  await menu.getByRole('button', { name: 'Catalog model 2999', exact: true }).click();
  await expect(page.getByLabel('Selected model')).toHaveText('catalog-2999');
});

for (const theme of ['light', 'dark']) {
  test(`bundled model icons survive offline startup in ${theme} theme`, async ({ page }) => {
    await page.route('**/api/system/model-icons**', (route) => route.abort());
    await page.goto('/?fixture=model-icons');
    await page.evaluate((value) => globalThis.document.documentElement.setAttribute('data-theme', value), theme);
    for (const [model, key] of [['gemini-3-pro', 'makersuite'], ['claude-sonnet-4', 'claude'], ['qwen3-235b', 'qwen'], ['kimi-k2', 'kimi'], ['unknown-model', 'generic']]) {
      const icon = page.getByLabel(model, { exact: true }).locator('.bb-model-icon');
      await expect(icon).toHaveAttribute('data-model-icon', key);
      await expect(icon.locator('svg')).toBeVisible();
      expect(await icon.locator('svg').evaluate((node) => globalThis.getComputedStyle(node).fill)).toBe(await icon.evaluate((node) => globalThis.getComputedStyle(node).color));
    }
  });
}

test('cached and updated catalogs replace icons without blanking them, scope IDs and only check once', async ({ page }) => {
  let gets = 0, posts = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/system/model-icons**', async (route) => {
    if (route.request().method() === 'POST') {
      posts += 1;
      await gate;
      await route.fulfill({ json: { ok: true, icons: { gemini: svg, newbrand: svg } } });
    } else {
      gets += 1;
      await route.fulfill({ json: { ok: true, icons: { gemini: svg.replace('M2 2', 'M3 3') } } });
    }
  });
  await page.goto('/?fixture=model-icons');
  const gemini = page.getByLabel('gemini-3-pro', { exact: true }).locator('svg');
  await expect(gemini.locator('path')).toHaveAttribute('d', 'M3 3h20v20H2z');
  await page.getByRole('button', { name: 'Start again' }).click();
  release();
  await expect(gemini.locator('path')).toHaveAttribute('d', 'M2 2h20v20H2z');
  await expect(page.getByLabel('newbrand-v1', { exact: true }).locator('.bb-model-icon')).toHaveAttribute('data-model-icon', 'newbrand');
  const ids = await page.locator('[id^="clip_"]').evaluateAll((nodes) => nodes.map((node) => node.id));
  expect(ids.length).toBe(3);
  expect(new Set(ids).size).toBe(ids.length);
  expect(gets).toBe(1);
  expect(posts).toBe(1);
});

test('failed update keeps the cached icon and malformed entries keep local fallbacks', async ({ page }) => {
  await page.route('**/api/system/model-icons**', async (route) => {
    if (route.request().method() === 'POST') return route.abort();
    await route.fulfill({ json: { icons: { gemini: svg, claude: '<script>window.__iconInjected=true</script>', qwen: '' } } });
  });
  await page.goto('/?fixture=model-icons');
  await expect(page.getByLabel('gemini-3-pro', { exact: true }).locator('path')).toHaveAttribute('d', 'M2 2h20v20H2z');
  await expect(page.getByLabel('claude-sonnet-4', { exact: true }).locator('svg path')).not.toHaveCount(0);
  await expect(page.getByLabel('qwen3-235b', { exact: true }).locator('svg')).toBeVisible();
  expect(await page.evaluate(() => globalThis.__iconInjected)).toBeUndefined();
});

for (const width of [360, 1440]) {
  test(`model menu shows a color icon or fallback on every row at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/api/system/model-icons**', (route) => route.abort());
    await page.goto('/?fixture=model-icons');
    await page.getByRole('button', { name: 'Open models', exact: true }).click();
    const menu = page.getByRole('dialog', { name: 'Model Switcher', exact: true });
    await expect(menu).toBeVisible();
    const rows = menu.locator('.bb-conn-picker__model-btn');
    await expect(rows).not.toHaveCount(0);
    for (const row of await rows.all()) {
      await expect(row.locator('.bb-model-icon')).toHaveCount(1);
      await expect(row.locator('svg')).toBeVisible();
    }
    const gemini = menu.getByRole('button', { name: 'Gemini', exact: true });
    await expect(gemini.locator('.bb-model-icon')).toHaveAttribute('data-model-icon-variant', 'color');
    await expect(gemini.locator('path').first()).toHaveAttribute('fill', '#3186FF');
    await expect(gemini.locator('linearGradient')).toHaveCount(3);
    await expect(menu.getByRole('button', { name: 'Unknown', exact: true }).locator('.bb-model-icon')).toHaveAttribute('data-model-icon-variant', 'mono');
    const search = menu.getByRole('textbox').first();
    await search.fill('gemini');
    const other = menu.getByRole('button', { name: 'Other Gemini', exact: true });
    await expect(other.locator('.bb-model-icon')).toHaveAttribute('data-model-icon-variant', 'color');
    await other.focus();
    await other.press('Enter');
    await expect(page.getByLabel('Selected model')).toHaveText('gemini-2.5-flash');
  });
}