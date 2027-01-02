import { test, expect } from './test.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => { observeFixture(page); });
test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

async function openMenu(page, query = '') {
  await page.goto(`/?fixture=topbar-chat-popover&solo=1&lorebooks=1${query}`);
  await page.locator('[data-topbar-chat-trigger="true"]').click();
  const menu = page.locator('[data-topbar-chat-popover="true"]');
  await expect(menu).toBeVisible();
  return menu;
}

for (const mobile of [false, true]) {
  test.describe(mobile ? 'touchscreen lorebook info' : 'desktop lorebook info', () => {
    test.use({ hasTouch: mobile });
    test(`character-bound lorebook matches Worlds but cannot be changed in the menu (${mobile ? 'mobile' : 'desktop'})`, async ({ page }) => {
      if (mobile) await page.setViewportSize({ width: 360, height: 800 });
      const menu = await openMenu(page, '&bound-lorebook=1&no-chat-lorebook=1');
      const section = menu.getByRole('region', { name: 'Chat lorebooks' });
      const card = section.locator('.bb-chat-pop__lorebook-card');
      const reference = page.getByRole('region', { name: 'Worlds reference card' });
      await expect(card).toHaveCount(1);
      await expect(card.locator('.bb-lorebook-row__title')).toHaveText('Atlas');
      await expect(card.locator('.bb-lorebook-row__img')).toBeVisible();
      await expect(card.locator('.bb-lorebook-row__count')).toHaveText('12 entries · Persona');
      await expect(card.getByLabel('Estimated lorebook tokens: 1,750')).toHaveText('~1.8k');
      await expect(card.getByText('Global', { exact: true })).toBeVisible();
      const appearance = (element) => {
        const cover = element.querySelector('.bb-lorebook-row__cover').getBoundingClientRect();
        const title = globalThis.getComputedStyle(element.querySelector('.bb-lorebook-row__title'));
        return [cover.width, cover.height, title.fontSize, title.fontWeight];
      };
      expect(await card.evaluate(appearance)).toEqual(await reference.evaluate(appearance));
      await expect(menu.locator('.bb-chat-pop__meta-strip')).not.toContainText('Atlas');
      await expect(card.locator('button, [role="combobox"], [aria-haspopup]')).toHaveCount(0);
      await card.click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await expect(menu).toBeVisible();
      const help = section.getByRole('button', { name: 'About chat lorebooks' });
      if (mobile) {
        await help.tap();
      } else {
        await help.hover();
      }
      await expect(page.getByRole('tooltip')).toHaveText('Lorebooks can be changed on the character description page. This menu is for information only.');
      await expect(menu).toBeVisible();
    });
  });
}

test('the same character and chat lorebook appears once, and an unbound solo chat has no lorebook section', async ({ page }) => {
  let menu = await openMenu(page, '&bound-lorebook=1');
  await expect(menu.locator('.bb-chat-pop__lorebook-card')).toHaveCount(1);
  menu = await openMenu(page, '&no-chat-lorebook=1');
  await expect(menu.getByRole('region', { name: 'Chat lorebooks' })).toHaveCount(0);
  await expect(menu.locator('.bb-chat-pop__meta-strip')).not.toContainText('Atlas');
});

test('distinct character and current-chat lorebooks remain visible outside the metadata strip', async ({ page }) => {
  const menu = await openMenu(page, '&bound-lorebook=1&unlisted-lorebook=1');
  const section = menu.getByRole('region', { name: 'Chat lorebooks' });
  await expect(section.locator('.bb-chat-pop__lorebook-card')).toHaveCount(2);
  await expect(section.locator('.bb-lorebook-row__title')).toHaveText(['Unlisted book', 'Atlas']);
  await expect(menu.locator('.bb-chat-pop__meta-strip')).not.toContainText('Unlisted book');
});

test('unlisted character lorebooks keep the Worlds placeholder without a selector', async ({ page }) => {
  const menu = await openMenu(page, '&bound-lorebook=1&unlisted-lorebook=1&no-chat-lorebook=1');
  const card = menu.locator('.bb-chat-pop__lorebook-card');
  await expect(card.locator('.bb-lorebook-row__title')).toHaveText('Unlisted book');
  await expect(card.locator('.bb-lorebook-cover-fallback')).toBeVisible();
  await expect(card.locator('.bb-lorebook-row__count')).toHaveText('0 entries');
  await expect(card.locator('.bb-token-count-chip')).toHaveCount(0);
  await expect(menu.locator('.bb-custom-select')).toHaveCount(0);
});

test('failed solo lorebook covers use the shared placeholder', async ({ page }) => {
  const menu = await openMenu(page, '&bound-lorebook=1&no-chat-lorebook=1');
  const card = menu.locator('.bb-chat-pop__lorebook-card');
  await card.locator('img').evaluate((image) => image.dispatchEvent(new Event('error')));
  await expect(card.locator('.bb-lorebook-cover-fallback')).toBeVisible();
  await expect(card.locator('.bb-lorebook-row__title')).toHaveText('Atlas');
});

test('long read-only lorebook titles stay within the mobile menu', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const menu = await openMenu(page, '&bound-lorebook=1&long-lorebook=1&no-chat-lorebook=1');
  const card = menu.locator('.bb-chat-pop__lorebook-card');
  const fits = await card.evaluate((element) => {
    const title = element.querySelector('.bb-lorebook-row__title');
    const box = element.getBoundingClientRect();
    return { overflow: element.scrollWidth - element.clientWidth, clipped: title.scrollWidth > title.clientWidth, inViewport: box.x >= 0 && box.right <= globalThis.innerWidth };
  });
  expect(fits.overflow).toBeLessThanOrEqual(1);
  expect(fits.clipped).toBe(true);
  expect(fits.inViewport).toBe(true);
});