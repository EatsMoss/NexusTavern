import { test, expect } from './test.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => { observeFixture(page); });
test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

async function openMenu(page, query = '') {
  await page.goto(`/?fixture=topbar-chat-popover&lorebooks=1${query}`);
  await page.locator('[data-topbar-chat-trigger="true"]').click();
  const menu = page.locator('[data-topbar-chat-popover="true"]');
  await expect(menu).toBeVisible();
  return menu;
}

async function expectAtlasCard(card) {
  await expect(card.locator('.bb-lorebook-row__title')).toHaveText('Atlas');
  await expect(card.locator('.bb-lorebook-row__img')).toBeVisible();
  await expect(card.locator('.bb-lorebook-row__count')).toHaveText('12 entries · Persona');
  await expect(card.getByLabel('Estimated lorebook tokens: 1,750')).toHaveText('~1.8k');
  await expect(card.getByText('Global', { exact: true })).toBeVisible();
}

async function cardAppearance(card) {
  return card.evaluate((element) => {
    const cover = element.querySelector('.bb-lorebook-row__cover').getBoundingClientRect();
    const title = globalThis.getComputedStyle(element.querySelector('.bb-lorebook-row__title'));
    const meta = globalThis.getComputedStyle(element.querySelector('.bb-lorebook-row__meta'));
    return { cover: [cover.width, cover.height], title: [title.fontFamily, title.fontSize, title.fontWeight], meta: meta.fontSize };
  });
}

for (const mobile of [false, true]) {
  test(`group lorebook cards match Worlds and selecting or clearing keeps the menu open (${mobile ? 'mobile' : 'desktop'})`, async ({ page }) => {
    if (mobile) await page.setViewportSize({ width: 360, height: 800 });
    const menu = await openMenu(page);
    await expect(menu.locator('.bb-chat-pop__meta-strip')).not.toContainText('Atlas');
    await expect(menu.locator('.bb-chat-pop__lorebooks')).toHaveCount(0);
    const trigger = menu.locator('.bb-gs-lorebook-selector .bb-custom-select-trigger');
    const reference = page.getByRole('region', { name: 'Worlds reference card' });
    await expectAtlasCard(trigger);
    expect(await cardAppearance(trigger)).toEqual(await cardAppearance(reference));
    await expect(trigger.locator('button')).toHaveCount(0);
    await trigger.focus();
    await trigger.press('Enter');
    const list = page.getByRole('listbox');
    await expect(list).toBeVisible();
    const atlas = list.getByRole('option').filter({ has: page.locator('.bb-lorebook-row__title', { hasText: /^Atlas$/ }) });
    await expectAtlasCard(atlas);
    await expect(atlas).toHaveAttribute('aria-selected', 'true');
    expect(await cardAppearance(atlas)).toEqual(await cardAppearance(reference));
    await expect(atlas.locator('button')).toHaveCount(0);
    await page.getByPlaceholder('Search lorebooks…').fill('Without');
    await expect(list.getByRole('option')).toHaveCount(1);
    const withoutCover = list.getByRole('option');
    await expect(withoutCover.locator('.bb-lorebook-cover-fallback')).toBeVisible();
    await expect(withoutCover.locator('.bb-lorebook-row__count')).toHaveText('1 entry');
    await expect(withoutCover.getByLabel('Estimated lorebook tokens: 80')).toBeVisible();
    await withoutCover.click();
    await expect(list).toHaveCount(0);
    await expect(menu).toBeVisible();
    await expect(page.getByLabel('Group lorebook', { exact: true })).toHaveText('Without cover');
    await expect(trigger.locator('.bb-lorebook-row__title')).toHaveText('Without cover');
    await expect(trigger.locator('.bb-lorebook-cover-fallback')).toBeVisible();
    await trigger.click();
    await list.getByRole('option', { name: '— None —', exact: true }).click();
    await expect(list).toHaveCount(0);
    await expect(trigger).toHaveText('— None —');
    await expect(page.getByLabel('Group lorebook', { exact: true })).toHaveText('');
    await expect(menu).toBeVisible();
  });

  test(`long and empty lorebook cards stay within the selector (${mobile ? 'mobile' : 'desktop'})`, async ({ page }) => {
    if (mobile) await page.setViewportSize({ width: 320, height: 740 });
    const menu = await openMenu(page);
    const trigger = menu.locator('.bb-gs-lorebook-selector .bb-custom-select-trigger');
    await trigger.click();
    const list = page.getByRole('listbox');
    const empty = list.getByRole('option').filter({ has: page.locator('.bb-lorebook-row__title', { hasText: /^Empty book$/ }) });
    await expect(empty.locator('.bb-lorebook-row__count')).toHaveText('0 entries');
    await expect(empty.locator('.bb-token-count-chip')).toHaveCount(0);
    const long = list.getByRole('option').filter({ has: page.locator('.bb-lorebook-row__title', { hasText: /^A very long/ }) });
    await long.click();
    await expect(list).toHaveCount(0);
    await expect(trigger.locator('.bb-lorebook-row__title')).toContainText('A very long lorebook title');
    const fits = await trigger.evaluate((element) => {
      const title = element.querySelector('.bb-lorebook-row__title');
      const cover = element.querySelector('.bb-lorebook-row__cover').getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return {
        overflow: element.scrollWidth - element.clientWidth,
        clippedTitle: title.scrollWidth > title.clientWidth,
        squareCover: Math.abs(cover.width - cover.height) < 1,
        inViewport: box.x >= 0 && box.right <= globalThis.innerWidth,
      };
    });
    expect(fits.overflow).toBeLessThanOrEqual(1);
    expect(fits.clippedTitle).toBe(true);
    expect(fits.squareCover).toBe(true);
    expect(fits.inViewport).toBe(true);
  });
}

test('an unlisted bound lorebook keeps its name and can be cleared', async ({ page }) => {
  const menu = await openMenu(page, '&unlisted-lorebook=1');
  const trigger = menu.locator('.bb-gs-lorebook-selector .bb-custom-select-trigger');
  await expect(trigger.locator('.bb-lorebook-row__title')).toHaveText('Unlisted book');
  await expect(trigger.locator('.bb-lorebook-cover-fallback')).toBeVisible();
  await trigger.click();
  const list = page.getByRole('listbox');
  const selected = list.getByRole('option').filter({ has: page.locator('.bb-lorebook-row__title', { hasText: /^Unlisted book$/ }) });
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAttribute('aria-selected', 'true');
  await list.getByRole('option', { name: '— None —', exact: true }).click();
  await expect(trigger).toHaveText('— None —');
});

test('failed lorebook images fall back to the Worlds placeholder in the trigger and list', async ({ page }) => {
  const menu = await openMenu(page);
  const trigger = menu.locator('.bb-gs-lorebook-selector .bb-custom-select-trigger');
  await trigger.locator('img').evaluate((image) => image.dispatchEvent(new Event('error')));
  await expect(trigger.locator('.bb-lorebook-cover-fallback')).toBeVisible();
  await trigger.click();
  const atlas = page.getByRole('listbox').getByRole('option').filter({ has: page.locator('.bb-lorebook-row__title', { hasText: /^Atlas$/ }) });
  await atlas.locator('img').evaluate((image) => image.dispatchEvent(new Event('error')));
  await expect(atlas.locator('.bb-lorebook-cover-fallback')).toBeVisible();
  await expect(atlas.locator('.bb-lorebook-row__title')).toHaveText('Atlas');
});