import { test, expect } from './test.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => {
  observeFixture(page);
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto('/?fixture=stale-tab');
  await expect(page.getByRole('button', { name: 'Break old module', exact: true })).toBeVisible();
});

test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

for (const trigger of ['Break old module', 'Break preloaded module']) {
  test(`${trigger} refreshes automatically once, then keeps manual recovery instead of looping`, async ({ page }) => {
    let navigations = 0;
    page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations++; });
    await Promise.all([page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame()),
      page.getByRole('button', { name: trigger, exact: true }).click()]);
    await expect(page.getByLabel('Recovery draft')).toBeVisible();
    expect(navigations).toBe(1);
    await page.getByRole('button', { name: trigger, exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Application could not be displayed');
    expect(navigations).toBe(1);
    await page.getByRole('button', { name: 'Retry Application', exact: true }).click();
    await expect(page.getByLabel('Recovery draft')).toBeVisible();
    expect(navigations).toBe(1);
  });
}

test('ordinary render failure keeps its text and retries without navigating', async ({ page }) => {
  let navigations = 0;
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations++; });
  await page.getByLabel('Recovery draft').fill('Unsaved synthetic draft');
  await page.getByRole('button', { name: 'Break render', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Application could not be displayed');
  await page.getByRole('button', { name: 'Retry Application', exact: true }).click();
  await expect(page.getByLabel('Recovery draft')).toHaveValue('Unsaved synthetic draft');
  expect(navigations).toBe(0);
});

test('a real failed lazy import refreshes once and does not loop if the asset remains missing', async ({ page }) => {
  let navigations = 0;
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations++; });
  await page.route('**/tests/browser/staleTabLazyFixture.jsx', (route) => route.abort('failed'));
  await Promise.all([page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame()),
    page.getByRole('button', { name: 'Load old lazy module', exact: true }).click()]);
  await expect(page.getByLabel('Recovery draft')).toBeVisible();
  await page.getByRole('button', { name: 'Load old lazy module', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Application could not be displayed');
  expect(navigations).toBe(1);
});

test('waking a tab with a changed module entry refreshes, while same-version wake does not', async ({ page }) => {
  let navigations = 0;
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations++; });
  let checks = 0;
  await page.route('http://127.0.0.1:4317/', async (route) => {
    checks++;
    const response = await route.fetch();
    const html = await response.text();
    await route.fulfill({ response, body: checks === 1 ? html : html.replace('/tests/browser/harness.jsx', '/assets/app-new.js') });
  });
  await page.getByRole('button', { name: 'Wake old tab', exact: true }).click();
  await expect.poll(() => checks).toBe(1);
  expect(navigations).toBe(0);
  await Promise.all([page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame()),
    page.getByRole('button', { name: 'Wake old tab', exact: true }).click()]);
  await expect(page.getByLabel('Recovery draft')).toBeVisible();
  expect(navigations).toBe(1);
});

test('authorization rejection refreshes once and successful authorization rearms the guard', async ({ page }) => {
  let navigations = 0;
  let requests = 0;
  let authorized = false;
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations++; });
  await page.route('**/api/system/status', (route) => {
    requests++;
    return route.fulfill({ status: authorized ? 200 : 401,
      json: authorized ? { ok: true } : { ok: false, code: 'UNAUTHORIZED', error: 'Scan active QR code.' } });
  });
  await Promise.all([page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame()),
    page.getByRole('button', { name: 'Check session', exact: true }).click()]);
  await expect(page.getByLabel('Recovery draft')).toBeVisible();
  await page.getByRole('button', { name: 'Check session', exact: true }).click();
  await expect.poll(() => requests).toBe(2);
  expect(navigations).toBe(1);
  authorized = true;
  await page.getByRole('button', { name: 'Check session', exact: true }).click();
  await expect.poll(() => requests).toBe(3);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('bb_stale_tab_session_reload_v1'))).toBe(null);
  authorized = false;
  await Promise.all([page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame()),
    page.getByRole('button', { name: 'Check session', exact: true }).click()]);
  await expect(page.getByLabel('Recovery draft')).toBeVisible();
  expect(navigations).toBe(2);
});

test('disabled tab storage does not cause a reload loop', async ({ page }) => {
  let navigations = 0;
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations++; });
  await page.evaluate(() => Object.defineProperty(globalThis, 'sessionStorage', { get() { throw new Error('Disabled synthetic storage'); } }));
  await page.getByRole('button', { name: 'Break preloaded module', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Application could not be displayed');
  expect(navigations).toBe(0);
});