import { test, expect } from './test.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => {
  observeFixture(page);
  page.on('pageerror', (error) => { throw error; });
  await page.goto('/?fixture=slider');
});
test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

for (const variant of ['card', 'row', 'flat']) {
  test(`${variant} zero label switches to numeric editing and back without emitting a label`, async ({ page }) => {
    const section = page.getByRole('region', { name: `${variant} budget`, exact: true });
    const input = section.getByRole('textbox');
    const range = section.getByRole('slider');
    const unit = section.locator('.bb-m3-slider__unit');
    await expect(input).toHaveValue('Auto');
    await expect(unit).toHaveCount(0);
    await expect(range).toHaveAttribute('aria-valuetext', 'Auto');
    await input.focus();
    await expect(input).toHaveValue('0');
    await expect(unit).toHaveText('%');
    await page.getByRole('button', { name: 'Leave input' }).click();
    await expect(input).toHaveValue('Auto');
    await expect(unit).toHaveCount(0);
    await input.fill('25');
    await input.press('Enter');
    await expect(input).toHaveValue('25');
    await expect(range).toHaveAttribute('aria-valuetext', '25%');
    await expect(section.getByRole('status')).toHaveText('25');
    await section.getByRole('button').click();
    await expect(input).toHaveValue('Auto');
    await input.focus();
    await input.press('ArrowUp');
    await expect(input).toHaveValue('1');
    await input.press('ArrowDown');
    await input.press('Tab');
    await expect(input).toHaveValue('Auto');
    await input.fill('250');
    await input.press('Enter');
    await expect(input).toHaveValue('200');
    await expect(range).toHaveValue('100');
    await section.getByRole('button').click();
    await range.focus();
    await range.press('ArrowRight');
    await expect(input).toHaveValue('1');
    await range.press('ArrowLeft');
    await expect(input).toHaveValue('Auto');
  });
}

test('inline keyboard and default reset preserve the zero label contract', async ({ page }) => {
  const section = page.getByRole('region', { name: 'inline budget', exact: true });
  const range = section.getByRole('slider');
  const readout = section.locator('.bb-m3-slider__inline-readout');
  await expect(readout).toHaveText('Auto');
  await expect(range).toHaveAttribute('aria-valuetext', 'Auto');
  await range.focus();
  await range.press('ArrowRight');
  await expect(readout).toHaveText('1%');
  await section.locator('.bb-m3-slider').dblclick();
  await expect(readout).toHaveText('Auto');
  await expect(range).toHaveValue('0');
});

test('sliders without zeroLabel retain numeric zero and its unit through focus and blur', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Legacy slider', exact: true });
  const input = section.getByRole('textbox');
  await expect(input).toHaveValue('0');
  await expect(section.locator('.bb-m3-slider__unit')).toHaveText('%');
  await expect(section.getByRole('slider')).toHaveAttribute('aria-valuetext', '0%');
  await input.focus();
  await page.getByRole('button', { name: 'Leave input' }).click();
  await expect(input).toHaveValue('0');
  await expect(section.locator('.bb-m3-slider__unit')).toHaveText('%');
});