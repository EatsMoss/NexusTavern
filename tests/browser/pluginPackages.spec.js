import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { packageZip, packageManifest, rawPackageZip } from '../pluginPackageHelpers.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => {
  observeFixture(page);
  const scope = randomUUID();
  page.on('pageerror', (error) => { throw error; });
  await page.route('**/api/plugins/**', async (route) => {
    const url = route.request().url().replace('/api/plugins/', `/api/plugin-package-fixture/${scope}/`);
    await route.continue({ url });
  });
});
test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });
async function open(page) {
  await page.goto('/?fixture=plugin-packages'); await expect(page.getByLabel('Package connection')).toHaveText('true');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Manage plugins', exact: true })).toBeVisible();
}
const upload = (page, buffer) => page.locator('input[type=file]').setInputFiles({ name: 'extension.zip', mimeType: 'application/zip', buffer });
async function install(page, options) {
  await upload(page, packageZip(options)); await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('Extension installed');
}

test('real local package installs, executes only in worker, updates disabled and removes with data retention', async ({ page }) => {
  await open(page);
  const manifest = packageManifest({ id: 'fixture.browser-worker', name: 'Browser worker' });
  await install(page, { manifest, source: 'export function activate() { globalThis.__PL7_WORKER_ONLY__ = true; }' });
  await page.getByRole('button', { name: 'Browser worker plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Plugin lifecycle state')).toHaveText('active');
  expect(await page.evaluate(() => globalThis.__PL7_WORKER_ONLY__)).toBeUndefined();
  await page.getByRole('button', { name: 'Back to extensions', exact: true }).click();
  await upload(page, packageZip({ manifest: { ...manifest, version: '1.1.0' } }));
  await expect(page.getByText('1.0.0 → 1.1.0', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Install update', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Toggle Browser worker', exact: true })).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('button', { name: 'Browser worker plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('button', { name: 'Remove extension', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toHaveText('Extension removed.');
  await expect(page.getByRole('button', { name: 'Browser worker plugin', exact: true })).toHaveCount(0);
  await expect(page.getByText('Retained data', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveCount(0);
});

test('real document package requires risk approval, stores data, isolates DOM and restores after restart', async ({ page }) => {
  await open(page);
  const manifest = packageManifest({ id: 'fixture.browser-panel', name: 'Browser panel', permissions: { required: ['ui.panel', 'storage.read', 'storage.write'], optional: [] } });
  const source = `export async function activate(api, root) {
    const current = await api.storage.read('notes');
    const input = document.createElement('input'); input.setAttribute('aria-label', 'Plugin notes'); input.value = current.value || '';
    const save = document.createElement('button'); save.textContent = 'Save plugin notes';
    let revision = current.revision;
    save.onclick = async () => { const result = await api.storage.write('notes', input.value, revision); revision = result.revision; save.textContent = 'Saved'; };
    root.append(input, save); globalThis.__PL7_DOCUMENT_ONLY__ = true;
  }`;
  await upload(page, packageZip({ manifest, source }));
  await expect(page.getByRole('button', { name: 'Install extension', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Browser panel plugin', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Browser panel plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  const panel = page.frameLocator('iframe[title="Plugin panel"]');
  await panel.getByLabel('Plugin notes').fill('persistent note'); await panel.getByRole('button', { name: 'Save plugin notes' }).click();
  await expect(panel.getByRole('button', { name: 'Saved', exact: true })).toBeVisible();
  expect(await page.evaluate(() => globalThis.__PL7_DOCUMENT_ONLY__)).toBeUndefined();
  await page.getByRole('button', { name: 'Back to Plugins', exact: true }).click();
  await expect(page.getByLabel('Package states')).toContainText('fixture.browser-panel:disabled');
  await page.reload(); await expect(page.getByLabel('Package connection')).toHaveText('true');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Browser panel plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.frameLocator('iframe[title="Plugin panel"]').getByLabel('Plugin notes')).toHaveValue('persistent note');
  await page.getByRole('switch', { name: 'Toggle Browser panel', exact: true }).click();
});

test('permissions are preselected only at installation and remain user editable', async ({ page }) => {
  await open(page);
  const manifest = packageManifest({ id: 'fixture.install-permissions', name: 'Install permissions',
    permissions: { required: ['ui.panel'], optional: ['storage.read'] } });
  await upload(page, packageZip({ manifest }));
  await expect(page.getByRole('checkbox', { name: 'ui.panel permission', exact: true })).toBeChecked();
  const optional = page.getByRole('checkbox', { name: 'storage.read permission', exact: true });
  await expect(optional).toBeChecked();
  await optional.uncheck();
  await expect(optional).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Install extension', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await page.getByRole('button', { name: 'Install permissions plugin', exact: true }).click();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save permissions', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Revoke permissions', exact: true })).toHaveCount(0);
});

test('corrupt local package reports only toast; help and modal keyboard focus work on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ reducedMotion: 'reduce' }); await open(page);
  await page.evaluate(() => { globalThis.document.documentElement.dataset.theme = 'light'; });
  await upload(page, rawPackageZip([['../evil.js', 'code']]));
  await expect(page.getByLabel('Last toast')).toContainText('PLUGIN_PACKAGE_UNSAFE');
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'About extension installation', exact: true }).hover();
  await expect(page.getByRole('tooltip')).toContainText('self-contained ZIP');
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Close window', exact: true }).focus(); await page.keyboard.press('Tab');
  expect(await page.evaluate(() => Boolean(globalThis.document.activeElement.closest('.bb-modal-frame')))).toBe(true);
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Manage plugins', exact: true })).toBeFocused();
});

test('failed package refresh closes admission and recovery never automatically re-enables stale code', async ({ page }) => {
  await open(page); const manifest = packageManifest({ id: 'fixture.refresh-worker', name: 'Refresh worker' });
  await install(page, { manifest }); await page.getByRole('button', { name: 'Refresh worker plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Plugin lifecycle state')).toHaveText('active');
  await page.getByRole('button', { name: 'Back to extensions', exact: true }).click();
  let failed = true;
  await page.route('**/api/plugins/packages', (route) => failed
    ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, code: 'PLUGIN_PACKAGE_STORAGE', error: 'Invalid installed package.' }) })
    : route.fallback());
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByLabel('Package connection')).toHaveText('false');
  await expect(page.getByLabel('Package states')).toContainText('fixture.refresh-worker:disabled');
  await expect(page.getByRole('switch', { name: 'Toggle Refresh worker', exact: true })).toBeDisabled();
  failed = false; await page.getByRole('button', { name: 'Reconnect plugin manager', exact: true }).click();
  await expect(page.getByLabel('Package connection')).toHaveText('true');
  await expect(page.getByLabel('Package states')).toContainText('fixture.refresh-worker:disabled');
});

test('package activation failure reports a fixed toast without inline exception text', async ({ page }) => {
  await open(page); const manifest = packageManifest({ id: 'fixture.failing-package', name: 'Failing package' });
  await install(page, { manifest, source: 'export function activate() { throw new Error("private-package-canary"); }' });
  await page.getByRole('button', { name: 'Failing package plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('PLUGIN_SANDBOX_FAILED');
  await expect(page.getByRole('button', { name: 'Enable plugin', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('private-package-canary');
  await page.getByRole('button', { name: 'About this extension', exact: true }).hover();
  await expect(page.getByRole('tooltip')).toContainText('PLUGIN_SANDBOX_FAILED');
});

test('an active package runtime fault stops only that instance and emits a diagnostic toast', async ({ page }) => {
  await open(page); const manifest = packageManifest({ id: 'fixture.runtime-fault', name: 'Runtime fault' });
  await install(page, { manifest, source: 'export function activate() { setTimeout(() => { throw new Error("private-runtime-canary"); }, 800); }' });
  await page.getByRole('button', { name: 'Runtime fault plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Plugin lifecycle state')).toHaveText('active');
  await expect(page.getByLabel('Last toast')).toContainText('PLUGIN_SANDBOX_FAILED');
  await expect(page.getByLabel('Plugin lifecycle state')).toHaveText('disabled');
  await expect(page.locator('body')).not.toContainText('private-runtime-canary');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('cancel and close abort pending review without publishing a late candidate or success toast', async ({ page }) => {
  await open(page); let pending; let started = 0;
  await page.route('**/api/plugins/packages/resolve-github', async (route) => {
    started += 1; await new Promise((resolve) => { pending = resolve; });
    await route.fulfill({ json: { ok: true, resolution: { token: 'cancelled', assets: [] } } }).catch(() => {});
  });
  await page.getByRole('textbox', { name: 'GitHub extension link', exact: true }).fill('https://github.com/owner/plugin');
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect.poll(() => started).toBe(1);
  await page.getByRole('button', { name: 'Cancel operation', exact: true }).click(); pending();
  await expect(page.getByRole('button', { name: 'Review', exact: true })).toBeEnabled();
  await expect(page.getByText('Choose release asset', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Last toast')).toHaveText('');
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect.poll(() => started).toBe(2);
  await page.getByRole('button', { name: 'Close window', exact: true }).click(); pending();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Manage plugins', exact: true })).toBeFocused();
  await expect(page.getByLabel('Last toast')).toHaveText('');
});

test('Scene Notes ZIP starts disabled and restores a saved note after reopening', async ({ page, request }) => {
  await open(page);
  if (process.env.PLUGIN_STARTER_ZIP) {
    await page.locator('input[type=file]').setInputFiles(process.env.PLUGIN_STARTER_ZIP);
  } else {
    const { manifest, source, css } = await (await request.get('/fixture/package')).json();
    await upload(page, rawPackageZip([['manifest.json', JSON.stringify(manifest)],
      [manifest.entry.client, source], ['dist/plugin.css', css]]));
  }
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await page.getByRole('checkbox', { name: 'Accept document-mode risks' }).check();
  await click('Install extension');
  await expect(page.getByLabel('Last toast')).toHaveText('Extension installed; ready to enable.');
  await click('Close window');
  await page.getByRole('switch', { name: 'Toggle Scene Notes', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('Scene Notes details')).toBeVisible();
  await expect(page.locator('.bb-panel-screen-header__badge')).toHaveText('v1.0.1');
  await expect(page.getByRole('button', { name: /^(Enable|Disable) plugin$/ })).toHaveCount(0);
  await expect(page.getByText('State', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Plugin lifecycle state')).toHaveCount(0);
  await page.getByRole('button', { name: 'About this extension', exact: true }).hover();
  await expect(page.getByRole('tooltip')).toContainText('example.scene-notes');
  await page.getByRole('heading', { name: 'Scene Notes', exact: true }).first().hover();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  const panel = page.frameLocator('iframe[title="Plugin panel"]');
  const note = panel.getByLabel('Scene note', { exact: true });
  await expect(panel.getByRole('region', { name: 'Scene Notes settings' })).toBeVisible();
  await note.fill('Test note');
  await panel.getByRole('button', { name: 'Save note' }).click();
  await expect(panel.getByRole('status')).toHaveText('Saved');
  await panel.getByRole('switch', { name: 'Compact layout' }).click();
  await expect(panel.getByRole('status')).toHaveText('Saved');
  await click('Back to Plugins');
  await click('Scene Notes plugin');
  await expect(page.getByRole('switch', { name: 'Toggle Scene Notes', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(note).toHaveValue('Test note');
  await expect(panel.getByRole('switch', { name: 'Compact layout' })).toHaveAttribute('aria-checked', 'true');
});
