/* global document, innerWidth */
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { packageManifest, packageZip } from '../pluginPackageHelpers.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => {
  observeFixture(page); const scope = randomUUID();
  await page.route('**/api/plugins/**', (route) => route.continue({
    url: route.request().url().replace('/api/plugins/', `/api/plugin-package-fixture/${scope}/`),
  }));
});
test.afterEach(async ({ page }, info) => attachFixtureFailure(page, info));

async function install(page, name, order, interactive = false) {
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  const manifest = packageManifest({ id: `fixture.ui-${name.toLowerCase()}`, name, permissions: { required: ['ui.panel'], optional: [] } });
  const handler = `export async function activate(api) {
    for (const slot of ['panel', 'message', 'composer', 'settings']) await api.ui.attach({ id: slot, slot, label: '${name} ' + slot, text: '<b>${name} body</b>', order: ${order} });
    await api.ui.notify({ id: 'notice', label: '${name} notice', text: 'Ready' });
    ${interactive ? `await api.ui.attach({ id: 'inventory', slot: 'composer', presentation: 'inline', label: 'Inventory', text: '<b>Potion × 2</b>',
      fields: [{ id: 'item', label: 'Inventory item', value: 'Potion' }],
      actions: [{ id: 'use', label: 'Use inventory item' }, { id: 'draft', label: 'Prepare inventory draft', draftText: 'I use a potion.' }] },
      async (event, { signal }) => { if (!signal.aborted) await api.ui.notify({ id: 'used', label: 'Inventory event', text: event.actionId + ': ' + event.values.item }); });` : ''}
  }`;
  await page.locator('input[type=file]').setInputFiles({ name: 'ui.zip', mimeType: 'application/zip', buffer: packageZip({ manifest,
    source: 'export function activate() {}', descriptor: { packageVersion: 1, runtime: 'document', dataVersion: 1, handler: 'handler.js' },
    entries: [{ fileName: 'handler.js', buffer: handler }] }) });
  await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('Extension installed');
  await page.getByRole('button', { name: `${name} plugin`, exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Package states')).toContainText(`${manifest.id}:active`);
  await page.getByRole('button', { name: 'Back to Plugins', exact: true }).click();
}

test('two installed ZIP handlers attach outside manager with ordered slots and isolated cleanup', async ({ page }) => {
  await page.goto('/?fixture=plugin-packages'); await expect(page.getByLabel('Package connection')).toHaveText('true');
  await install(page, 'Alpha', 10); await install(page, 'Beta', -10);
  for (const slot of ['panel', 'message', 'composer', 'settings']) {
    const actions = page.getByLabel(`Plugin ${slot} actions`, { exact: true });
    await expect(actions.getByRole('button')).toHaveCount(2);
    await expect(actions.getByRole('button').first()).toContainText(`Beta ${slot}`);
  }
  await page.getByLabel('Plugin composer actions').getByRole('button').last().focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Alpha composer · fixture.ui-alpha' });
  await expect(dialog).toContainText('<b>Alpha body</b>'); await expect(dialog.locator('b')).toHaveCount(0);
  await page.keyboard.press('Escape'); await expect(dialog).not.toBeVisible();
  await expect(page.getByLabel('Plugin composer actions').getByRole('button').last()).toBeFocused();
  await page.getByRole('button', { name: 'Dismiss Alpha notice', exact: true }).click();
  await expect(page.getByLabel('Plugin notifications')).not.toContainText('Alpha notice');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  await page.getByRole('switch', { name: 'Toggle Alpha', exact: true }).click();
  await page.getByRole('dialog', { name: 'Manage plugins', exact: true }).getByRole('button', { name: 'Close window', exact: true }).click();
  await expect(page.getByLabel('Plugin panel actions').getByRole('button')).toHaveCount(1);
  await expect(page.getByLabel('Plugin panel actions')).toContainText('Beta panel');
});

test('installed interactive ZIP submits panel fields and confirms composer append without disclosing draft', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?fixture=plugin-packages'); await expect(page.getByLabel('Package connection')).toHaveText('true');
  await install(page, 'Alpha', 0, true);
  const inventory = page.getByRole('region', { name: 'Inventory · fixture.ui-alpha' });
  await expect(inventory).toBeVisible(); await expect(inventory.locator('b')).toHaveCount(0);
  await inventory.getByLabel('Inventory item').fill('Sword');
  await expect(page.getByLabel('Plugin notifications')).not.toContainText('Inventory event');
  await inventory.getByRole('button', { name: 'Use inventory item', exact: true }).focus(); await page.keyboard.press('Enter');
  await expect(page.getByLabel('Plugin notifications')).toContainText('use: Sword');
  await inventory.getByRole('button', { name: 'Prepare inventory draft', exact: true }).click();
  const review = page.getByRole('dialog', { name: 'Insert draft · fixture.ui-alpha' });
  await expect(review).toContainText('I use a potion.'); await expect(page.getByLabel('Plugin draft')).toHaveText('');
  await review.getByRole('button', { name: 'Cancel draft insertion', exact: true }).click();
  await expect(page.getByLabel('Plugin draft')).toHaveText('');
  await inventory.getByRole('button', { name: 'Prepare inventory draft', exact: true }).click();
  await review.getByRole('button', { name: 'Confirm draft insertion', exact: true }).click();
  await expect(page.getByLabel('Plugin draft')).toHaveText('I use a potion.');
  await expect(page.getByLabel('Plugin notifications')).not.toContainText('draft:');
  await inventory.getByRole('button', { name: 'Prepare inventory draft', exact: true }).click();
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent === 'Switch action chat').click());
  await review.getByRole('button', { name: 'Confirm draft insertion', exact: true }).click();
  await expect(inventory.getByRole('alert')).toBeVisible(); await expect(page.getByLabel('Plugin draft')).toHaveText('I use a potion.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  await page.getByRole('switch', { name: 'Toggle Alpha', exact: true }).click();
  await page.getByRole('dialog', { name: 'Manage plugins', exact: true }).getByRole('button', { name: 'Close window', exact: true }).click();
  await expect(inventory).not.toBeVisible();
});

test('installed UI fits narrow viewport in light/dark themes and closed panel keeps handler', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?fixture=plugin-packages'); await expect(page.getByLabel('Package connection')).toHaveText('true');
  await install(page, 'Alpha', 0);
  for (const theme of ['light', 'dark']) {
    await page.evaluate((mode) => { document.documentElement.dataset.theme = mode; }, theme);
    await page.getByLabel('Plugin panel actions').getByRole('button').click();
    const dialog = page.getByRole('dialog', { name: 'Alpha panel · fixture.ui-alpha' });
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await dialog.getByRole('button', { name: 'Close window', exact: true }).click();
    await expect(page.getByLabel('Package states')).toContainText('fixture.ui-alpha:active');
  }
});