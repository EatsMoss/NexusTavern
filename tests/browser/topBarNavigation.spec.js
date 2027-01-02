import { test, expect } from './test.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => { observeFixture(page); });
test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

for (const [width, drawer] of [[1920, false], [1440, false], [1000, true]]) {
  test(`group switcher aligns with the original TopBar top inset at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1080 });
    await page.goto(`/?fixture=topbar-navigation&alignment=1${drawer ? '&drawer=1' : ''}`);
    const switcher = page.getByRole('tablist', { name: 'Group participants' });
    const banner = page.getByRole('banner');
    await expect(switcher).toBeVisible();
    const [switcherBox, barBox] = await Promise.all([
      switcher.boundingBox(), banner.boundingBox(),
    ]);
    expect(Math.abs(switcherBox.y - barBox.y)).toBeLessThanOrEqual(1);
    expect(await banner.evaluate((element) => {
      const style = globalThis.getComputedStyle(element);
      const track = globalThis.getComputedStyle(element.querySelector('.bb-topbar__center'));
      return [style.marginTop, style.paddingTop, style.paddingBottom, style.minHeight, track.paddingTop, track.paddingBottom];
    })).toEqual(['10px', '4px', '4px', '46px', '4px', '4px']);
    await expect(page.locator('.bb-tome--right .bb-tome__body')).toHaveCSS('padding-top', '0px');
    await expect(switcher.getByRole('tab', { name: 'Scenario: Scenario' })).toHaveAttribute('aria-selected', 'true');
    await switcher.getByRole('button', { name: 'Next participant' }).click();
    await expect(switcher.getByRole('tab', { name: 'Alice', exact: true })).toHaveAttribute('aria-selected', 'true');
    await switcher.getByRole('tab', { name: 'Bob (muted in prompt)' }).click();
    await expect(switcher.getByRole('tab', { name: 'Bob (muted in prompt)' })).toHaveAttribute('aria-selected', 'true');
    await switcher.getByRole('button', { name: 'Next participant' }).click();
    await expect(switcher.getByRole('tab', { name: 'Scenario: Scenario' })).toHaveAttribute('aria-selected', 'true');
  });
}

test('a single group participant aligns without enabling cycle arrows', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/?fixture=topbar-navigation&alignment=1&single-participant=1');
  const switcher = page.getByRole('tablist', { name: 'Group participants' });
  await expect(switcher.getByRole('tab')).toHaveCount(1);
  await expect(switcher.getByRole('button', { name: 'Previous participant' })).toBeDisabled();
  await expect(switcher.getByRole('button', { name: 'Next participant' })).toBeDisabled();
  const [switcherBox, barBox] = await Promise.all([switcher.boundingBox(), page.getByRole('banner').boundingBox()]);
  expect(Math.abs(switcherBox.y - barBox.y)).toBeLessThanOrEqual(1);
});

for (const query of ['&solo=1', '&empty-group=1']) {
  test(`right-panel top padding is unchanged when there is no group switcher (${query})`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`/?fixture=topbar-navigation&alignment=1${query}`);
    await expect(page.getByRole('tablist', { name: 'Group participants' })).toHaveCount(0);
    await expect(page.locator('.bb-tome--right .bb-tome__body')).toHaveCSS('padding-top', '10px');
  });
}

for (const width of [1440, 800, 390]) {
  test(`Timelines precedes QR and becomes the single Back to chat action at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/?fixture=topbar-navigation');
    const banner = page.getByRole('banner');
    const left = banner.locator('.bb-topbar__left-actions');
    const timeline = left.getByRole('button', { name: 'Timelines', exact: true });
    const qr = left.getByRole('button', { name: 'Remote Access & QR Pairing', exact: true });
    const pill = banner.locator('[data-topbar-chat-trigger="true"]');
    await expect(left.getByRole('button')).toHaveCount(2);
    await expect(left.getByRole('button').first()).toHaveAccessibleName('Timelines');
    const [timelineBox, qrBox] = await Promise.all([timeline.boundingBox(), qr.boundingBox()]);
    expect(timelineBox.x + timelineBox.width).toBeLessThanOrEqual(qrBox.x);
    const timelineIcon = await timeline.locator('svg').innerHTML();
    await timeline.click();
    const back = left.getByRole('button', { name: 'Back to chat', exact: true });
    await expect(back).toBeVisible();
    await expect(back).toHaveText('Back to chat');
    await expect(banner.getByRole('button', { name: 'Back to chat', exact: true })).toHaveCount(1);
    await expect(banner.getByRole('button', { name: 'Timelines', exact: true })).toHaveCount(0);
    expect(await back.locator('svg').innerHTML()).not.toBe(timelineIcon);
    await expect(pill).toContainText('Evening adventure');
    await expect(pill.locator('.bb-token-count-chip')).toHaveText('1.8k');
    await expect(page.getByLabel('Current view')).toHaveText('Timelines');
    await qr.click();
    await expect(page.getByLabel('QR opened')).toHaveText('true');
    await expect(qr).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByLabel('Current view')).toHaveText('Timelines');
    await back.click();
    await expect(page.getByLabel('Current view')).toHaveText('Chat');
    await expect(page.getByLabel('Chat returns')).toHaveText('1');
    await expect(page.getByLabel('Timeline toggles')).toHaveText('1');
    await expect(timeline).toBeVisible();
    await timeline.click();
    await expect(back).toBeVisible();
    await back.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Chat returns')).toHaveText('2');
    await expect(page.getByLabel('Current view')).toHaveText('Chat');
  });
}

test('already-open Timelines can return to chat without a dedicated back callback or QR button', async ({ page }) => {
  await page.goto('/?fixture=topbar-navigation&open=1&fallback=1&no-qr=1');
  const left = page.getByRole('banner').locator('.bb-topbar__left-actions');
  await expect(left.getByRole('button')).toHaveCount(1);
  await left.getByRole('button', { name: 'Back to chat', exact: true }).click();
  await expect(page.getByLabel('Current view')).toHaveText('Chat');
  await expect(page.getByLabel('Timeline toggles')).toHaveText('1');
  await expect(left.getByRole('button', { name: 'Timelines', exact: true })).toBeVisible();
});

test('editor return action stays centered and demo cards still hide Timelines', async ({ page }) => {
  await page.goto('/?fixture=topbar-navigation&editor=1&demo=1');
  const banner = page.getByRole('banner');
  await expect(banner.locator('.bb-topbar__left-actions').getByRole('button')).toHaveCount(1);
  await expect(banner.getByRole('button', { name: 'Timelines', exact: true })).toHaveCount(0);
  await banner.locator('.bb-topbar__back-slot').getByRole('button', { name: 'Back to Chat', exact: true }).click();
  await expect(page.getByLabel('Current view')).toHaveText('Chat');
  await expect(banner.locator('[data-topbar-chat-trigger="true"]')).toContainText('Evening adventure');
});

for (const fallback of [false, true]) {
  test(`compact mobile Timelines becomes Back to chat without a duplicate leading action${fallback ? ' (fallback)' : ''}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(`/?fixture=topbar-navigation&compact=1${fallback ? '&fallback=1' : ''}`);
    const timeline = page.getByRole('button', { name: 'Timelines', exact: true });
    const icon = await timeline.locator('svg').innerHTML();
    await timeline.click();
    const back = page.getByRole('button', { name: 'Back to chat', exact: true });
    await expect(back).toHaveCount(1);
    await expect(back).toBeVisible();
    expect(await back.locator('svg').innerHTML()).not.toBe(icon);
    await expect(page.getByRole('button', { name: 'Timelines', exact: true })).toHaveCount(0);
    await back.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Current view')).toHaveText('Chat');
    await expect(page.getByLabel('Chat returns')).toHaveText(fallback ? '0' : '1');
    await expect(page.getByLabel('Timeline toggles')).toHaveText(fallback ? '2' : '1');
    await expect(timeline).toBeVisible();
  });
}