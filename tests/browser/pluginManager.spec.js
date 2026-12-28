import { test, expect } from '@playwright/test';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(({ page }) => {
  observeFixture(page);
  page.on('pageerror', (error) => { throw error; });
});

test.afterEach(async ({ page }, testInfo) => {
  await attachFixtureFailure(page, testInfo);
});

async function open(page, { owner = true, safeMode = false, empty = false } = {}) {
  const state = { owner, safeMode, revision: 0, disconnected: false, writes: 0 };
  await page.route('**/api/plugins/policy', async (route) => {
    if (state.disconnected) return route.abort();
    if (route.request().method() === 'PATCH') {
      state.writes += 1;
      if (!state.owner) return route.fulfill({ status: 403, json: { ok: false, code: 'PLUGIN_MANAGER_OWNER_ONLY' } });
      const body = route.request().postDataJSON();
      if (body.revision !== state.revision) return route.fulfill({ status: 409, json: { ok: false, code: 'PLUGIN_POLICY_CONFLICT' } });
      state.safeMode = body.safeMode; state.revision += 1;
    }
    return route.fulfill({ json: { ok: true, canManage: state.owner,
      policy: state.policy ?? { version: 1, safeMode: state.safeMode, revision: state.revision } } });
  });
  await page.goto(`/?fixture=plugin-manager${empty ? '&empty=1' : ''}`);
  await expect(page.getByLabel('Manager connection')).toHaveText('connected');
  return state;
}
async function manager(page) {
  if (!await page.getByRole('dialog', { name: 'Manage plugins', exact: true }).count()) {
    await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  }
}
async function fixtureAction(page, name) {
  await page.evaluate((label) => [...globalThis.document.querySelectorAll('main > button')].find((button) => button.textContent === label)?.click(), name);
}
async function details(page, name) { await manager(page); await page.getByRole('button', { name: `${name} plugin`, exact: true }).click(); }
async function grant(page) {
  await fixtureAction(page, 'Approve fixture permissions');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  const enable = page.getByRole('button', { name: 'Enable plugin', exact: true });
  if (await enable.count()) await expect(enable).toBeEnabled();
}

test('management precedes built-ins and third-party cards open their details directly', async ({ page }) => {
  await open(page);
  const stack = page.locator('.bb-tome-plugins-stack');
  await expect(stack.locator(':scope > :first-child')).toHaveAccessibleName('Manage plugins');
  await expect(page.locator('.bb-tome-plugins-stack > .bb-settings-group .bb-settings-group__head')).toHaveText([
    'AI & Prompt Pipeline', 'Image Generation', 'Data & Migration', 'Third-party plugins',
  ]);
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await expect(page.getByRole('switch', { name: /safe mode/i })).toHaveCount(0);
  await expect(stack.locator(':scope > .bb-settings-group:not(:last-child) .bb-module-nav-card__title')).toHaveText([
    'Regex Studio', 'Message Recap', 'Refusal Catcher', 'ComfyUI', 'SillyTavern Importer',
  ]);
  const card = stack.locator(':scope > :last-child').getByRole('button', { name: 'Managed worker plugin', exact: true });
  await card.click();
  await expect(page.getByLabel('Managed worker details')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to Plugins', exact: true }).click();
  await card.focus();
  await expect(card).toBeFocused();
  expect((await page.locator('.bb-tome-plugins-stack > .bb-settings-group .bb-module-nav-card').allTextContents()).join(' '))
    .not.toContain('0.6.0-beta');
  await expect(page.getByRole('switch', { name: 'Toggle Regex Studio', exact: true })).toHaveCount(1);
  await page.getByRole('switch', { name: 'Toggle Regex Studio', exact: true }).click();
  await expect(page.getByLabel('Regex enabled')).toHaveText('true');
  await page.getByRole('switch', { name: 'Toggle Message Recap', exact: true }).click();
  await expect(page.getByLabel('Recap enabled')).toHaveText('true');
  await expect(page.locator('.bb-module-nav-card').filter({ has: page.getByText('Message Recap', { exact: true }) }))
    .toContainText('Recap prompts active (history stripping off)');
  await page.locator('.bb-module-nav-card').filter({ has: page.getByText('Message Recap', { exact: true }) }).click();
  await expect(page.getByRole('button', { name: /Back/ }).first()).toBeVisible();
});

test('empty external registry keeps the original groups and makes installation discoverable', async ({ page }) => {
  await open(page, { empty: true });
  await expect(page.locator('.bb-tome-plugins-stack > .bb-settings-group')).toHaveCount(4);
  await expect(page.locator('.bb-tome-plugins-stack > :last-child')).toContainText('No third-party plugins installed');
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('safe mode');
  await manager(page);
  await expect(page.getByRole('dialog', { name: 'Manage plugins', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Local ZIP', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveCount(0);
});

test('every plugin card exposes its complete description on hover', async ({ page }) => {
  await open(page);
  const cards = page.locator('.bb-tome-plugins-stack > .bb-settings-group .bb-module-nav-card');
  await expect(cards).toHaveCount(8);
  for (const card of await cards.all()) {
    const description = await card.locator('.bb-module-nav-card__subtitle').textContent();
    await card.hover();
    await expect(page.getByRole('tooltip')).toHaveText(description);
    await page.getByRole('button', { name: 'Manage plugins', exact: true }).hover();
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  }
  await manager(page);
  const installed = page.getByRole('dialog').getByRole('button', { name: 'Managed worker plugin', exact: true });
  await installed.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Synthetic isolated worker for manager verification');
});
test('real isolated worker needs grants, enables once, survives screen changes and explicit disable stops it', async ({ page }) => {
  await open(page); await details(page, 'Managed worker');
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('PLUGIN_PERMISSION_DENIED');
  await grant(page); await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Managed state')).toHaveText('active');
  const instance = await page.getByLabel('Managed instance').textContent();
  await fixtureAction(page, 'Toggle manager screen');
  await fixtureAction(page, 'Toggle manager screen');
  await expect(page.getByLabel('Managed instance')).toHaveText(instance);
  await details(page, 'Managed worker'); await page.getByRole('button', { name: 'Disable plugin', exact: true }).click();
  await expect(page.getByLabel('Managed state')).toHaveText('disabled');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
});
test('card switches disable only their own plugin without navigating or changing global policy', async ({ page }) => {
  const state = await open(page); await details(page, 'Retry worker'); await grant(page);
  await fixtureAction(page, 'Repair synthetic worker');
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Retry state')).toHaveText('active');
  const neighbor = await page.getByLabel('Retry instance').textContent();
  await page.getByRole('button', { name: 'Back to extensions', exact: true }).click();
  await details(page, 'Managed worker'); await grant(page);
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click(); await expect(page.getByLabel('Managed state')).toHaveText('active');
  await page.getByRole('button', { name: 'Back to extensions', exact: true }).click();
  const toggle = page.getByRole('switch', { name: 'Toggle Managed worker', exact: true });
  await expect(toggle).toHaveAttribute('aria-checked', 'true'); await toggle.click();
  await expect(page.getByLabel('Managed state')).toHaveText('disabled');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByLabel('Retry state')).toHaveText('active');
  await expect(page.getByLabel('Retry instance')).toHaveText(neighbor);
  await expect(page.getByLabel('Managed worker details')).toHaveCount(0);
  await toggle.focus(); await page.keyboard.press('Space');
  await expect(page.getByLabel('Managed state')).toHaveText('active');
  await expect(page.getByLabel('Managed worker details')).toHaveCount(0);
  await expect(page.getByLabel('Retry instance')).toHaveText(neighbor);
  expect(state.writes).toBe(0);
});
test('partial activation failure is local and diagnostics omit plugin exception text', async ({ page }) => {
  await open(page); await details(page, 'Managed worker'); await grant(page);
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click(); await expect(page.getByLabel('Managed state')).toHaveText('active');
  await page.getByRole('button', { name: 'Back to extensions', exact: true }).click(); await details(page, 'Failing worker'); await grant(page);
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('PLUGIN_SANDBOX_FAILED');
  await expect(page.getByLabel('Managed state')).toHaveText('active'); await expect(page.locator('body')).not.toContainText('private-manager-canary');
  await page.getByRole('button', { name: 'Close window', exact: true }).click();
  await page.getByRole('button', { name: 'Neighbor 0' }).click(); await expect(page.getByRole('button', { name: 'Neighbor 1' })).toBeVisible();
});
test('local retry is explicit and recovers a repaired registration without page reload', async ({ page }) => {
  await open(page); await page.getByRole('button', { name: 'Retry worker plugin', exact: true }).click(); await grant(page);
  await page.getByRole('switch', { name: 'Toggle Retry worker', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('PLUGIN_SANDBOX_FAILED');
  await fixtureAction(page, 'Repair synthetic worker');
  await page.getByRole('button', { name: 'Retry plugin locally', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Toggle Retry worker', exact: true })).toHaveAttribute('aria-checked', 'true');
});
test('read-only paired projection keeps built-ins usable and cannot grant/enable external code', async ({ page }) => {
  await open(page, { owner: false });
  await manager(page);
  await expect(page.getByRole('switch', { name: 'Toggle Managed worker', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Close window', exact: true }).click();
  await page.getByRole('switch', { name: 'Toggle Regex Studio', exact: true }).click(); await expect(page.getByLabel('Regex enabled')).toHaveText('true');
  await details(page, 'Managed worker'); await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Enable plugin', exact: true })).toBeDisabled();
});
test('disconnect fails closed, reconnect preserves disabled state', async ({ page }) => {
  const state = await open(page); await details(page, 'Managed worker'); await grant(page);
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click(); await expect(page.getByLabel('Managed state')).toHaveText('active');
  state.disconnected = true; await fixtureAction(page, 'Refresh policy');
  await expect(page.getByLabel('Manager connection')).toHaveText('disconnected'); await expect(page.getByLabel('Managed state')).toHaveText('disabled');
  state.disconnected = false; await fixtureAction(page, 'Refresh policy');
  await expect(page.getByLabel('Manager connection')).toHaveText('connected'); await expect(page.getByLabel('Managed state')).toHaveText('disabled');
});
test('mobile/light/reduced-motion grouped cards fit viewport and support keyboard navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ reducedMotion: 'reduce' }); await open(page);
  await page.evaluate(() => { globalThis.document.documentElement.dataset.theme = 'light'; });
  await manager(page);
  await expect(page.getByRole('dialog').getByLabel('Managed worker plugin', { exact: true })).toBeVisible();
  const search = page.getByLabel('Search plugins', { exact: true });
  await search.fill('no-such-plugin');
  await expect(page.getByText('No matching plugins')).toBeVisible();
  await search.clear();
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Managed worker plugin', exact: true }).focus(); await page.keyboard.press('Enter');
  await expect(page.getByLabel('Plugin lifecycle state')).toBeVisible();
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth)).toBe(true);
});

test('invalid host policy closes execution, exposes diagnostics and requires reconnect', async ({ page }) => {
  const state = await open(page); await details(page, 'Managed worker'); await grant(page);
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click(); await expect(page.getByLabel('Managed state')).toHaveText('active');
  await page.getByRole('button', { name: 'Back to extensions', exact: true }).click();
  state.policy = { version: 1, revision: 'invalid', safeMode: false };
  await fixtureAction(page, 'Refresh policy');
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveCount(0);
  await expect(page.getByLabel('Managed state')).toHaveText('disabled'); await expect(page.getByLabel('Manager connection')).toHaveText('disconnected');
  state.policy = null; await page.getByRole('button', { name: 'Reconnect plugin manager' }).click();
  await expect(page.getByLabel('Manager connection')).toHaveText('connected');
  await expect(page.getByRole('switch', { name: 'Toggle Managed worker', exact: true })).toBeEnabled();
  await expect(page.getByLabel('Managed state')).toHaveText('disabled');
});

test('another client policy is observed on refresh and cannot auto-reactivate local code', async ({ page }) => {
  const state = await open(page); await details(page, 'Managed worker'); await grant(page);
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click(); await expect(page.getByLabel('Managed state')).toHaveText('active');
  state.safeMode = true; state.revision += 1;
  await fixtureAction(page, 'Refresh policy'); await expect(page.getByLabel('Managed state')).toHaveText('disabled');
  state.safeMode = false; state.revision += 1;
  await fixtureAction(page, 'Refresh policy');
  await expect(page.getByRole('button', { name: 'Enable plugin', exact: true })).toBeEnabled();
  await expect(page.getByLabel('Managed state')).toHaveText('disabled');
});

test('offline invalidates a pending policy reply before it can reopen local admission', async ({ page }) => {
  await open(page);
  await manager(page);
  let held; let release;
  const admitted = new Promise((resolve) => { held = resolve; });
  const wait = new Promise((resolve) => { release = resolve; });
  let completed;
  const responded = new Promise((resolve) => { completed = resolve; });
  await page.route('**/api/plugins/policy', async (route) => {
    held(); await wait;
    await route.fulfill({ json: { ok: true, canManage: true, policy: { version: 1, revision: 0, safeMode: false } } });
    completed();
  });
  await fixtureAction(page, 'Refresh policy'); await admitted;
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event('offline')));
  await expect(page.getByLabel('Manager connection')).toHaveText('disconnected'); release(); await responded;
  await expect(page.getByRole('switch', { name: 'Toggle Managed worker', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Manager connection')).toHaveText('disconnected');
});
