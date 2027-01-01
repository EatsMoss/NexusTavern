import { test, expect } from './test.js';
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
async function open(page, composer = false) {
  await page.goto(`/?fixture=plugin-packages${composer ? '&composer' : ''}`); await expect(page.getByLabel('Package connection')).toHaveText('true');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Manage plugins', exact: true })).toBeVisible();
}
const upload = (page, buffer) => page.getByRole('dialog', { name: 'Manage plugins', exact: true }).locator('input[type=file]').setInputFiles({ name: 'extension.zip', mimeType: 'application/zip', buffer });
for (const width of [1100, 390]) test(`transparent overlay fills viewport, passes clicks and resets at width ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 }); await open(page, true);
  const manifest = packageManifest({ id: 'fixture.overlay', name: 'Overlay probe', runtime: 'document', handler: 'handler.js',
    surfaces: ['chat.overlay', 'chat.modal'], permissions: { required: ['ui.panel'], optional: [] } });
  const source = `export async function activate(api, root) {
    if (api.ui.surface !== 'chat.overlay') return;
    const button = document.createElement('button'); button.textContent = 'Release overlay';
    button.onclick = () => api.ui.setOverlayInteractive(false); root.append(button);
    await api.ui.registerButton({ id: 'capture', location: 'composer.toolbar', label: 'Capture overlay' },
      () => api.ui.setOverlayInteractive(true));
    await api.ui.registerButton({ id: 'modal', location: 'composer.toolbar', label: 'Overlay modal' },
      () => api.ui.openModal({ title: 'Above overlay' }));
  }`;
  await upload(page, packageZip({ manifest, source, entries: [{ fileName: 'handler.js', buffer: 'export function activate() {}' }] }));
  await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await page.getByRole('button', { name: 'Overlay probe plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Back to Plugins', exact: true }).click();
  const overlay = page.locator('.bb-plugin-document-overlay');
  const frame = page.frameLocator('iframe[title="Plugin chat overlay"]');
  await expect(frame.getByRole('button', { name: 'Release overlay' })).toBeVisible();
  await expect(overlay).toHaveCSS('pointer-events', 'none');
  const box = await overlay.boundingBox(); expect(box).toEqual({ x: 0, y: 0, width, height: 1000 });
  expect(await overlay.evaluate((element) => element.parentElement === element.ownerDocument.body)).toBe(true);
  await expect(page.locator('iframe[title="Plugin chat overlay"]')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await frame.locator('body').evaluate((element) => element.ownerDocument.defaultView.getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await frame.locator('html').evaluate((element) => element.ownerDocument.defaultView.getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  await page.getByRole('button', { name: 'Edit selected source', exact: true }).click();
  await expect(page.getByLabel('Original source')).toHaveText('Edited source');
  await page.getByRole('button', { name: 'Overlay modal', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Above overlay' }); await expect(modal).toBeVisible();
  expect(await page.locator('.bb-modal-overlay').evaluate((element) => Number(element.ownerDocument.defaultView.getComputedStyle(element).zIndex))).toBeGreaterThan(
    await overlay.evaluate((element) => Number(element.ownerDocument.defaultView.getComputedStyle(element).zIndex)));
  await page.keyboard.press('Escape'); await expect(modal).toHaveCount(0);
  await page.getByRole('button', { name: 'Capture overlay', exact: true }).click();
  await expect(overlay).toHaveCSS('pointer-events', 'auto');
  await frame.getByRole('button', { name: 'Release overlay', exact: true }).click();
  await expect(overlay).toHaveCSS('pointer-events', 'none');
  await page.getByRole('button', { name: 'Overlay probe plugin', exact: true }).click();
  await page.getByRole('switch', { name: 'Toggle Overlay probe', exact: true }).click();
  await expect(overlay).toHaveCount(0);
  await expect(page.locator('iframe[title="Plugin chat overlay"]')).toHaveCount(0);
});

for (const width of [1100, 390]) test(`native plugin buttons deliver six contexts and clean up at width ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 });
  await page.goto('/?fixture=plugin-packages&composer&buttons');
  await expect(page.getByLabel('Package connection')).toHaveText('true');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  const locations = ['composer.toolbar', 'chat.header', 'message.actions', 'character.header', 'navigation.rail', 'floating.fab'];
  const manifest = packageManifest({ id: 'fixture.buttons', name: 'Native probe', runtime: 'document', handler: 'handler.js',
    surfaces: ['settings', 'chat.modal'],
    permissions: { required: ['ui.panel', 'messages.selected.read'], optional: [] } });
  const source = `export async function activate(api) {
    for (const [index, location] of ${JSON.stringify(locations)}.entries()) {
      await api.ui.registerButton({ id: 'button_' + index, location, label: 'Probe ' + location,
        icon: index === 4 ? '🧩' : 'sparkles', badge: index, order: 1 }, async context => {
          await api.ui.notify({ id: 'clicked', label: 'Clicked button', text: JSON.stringify(context) });
        });
    }
    await api.ui.registerButton({ id: 'first', location: 'chat.header', label: 'First probe', order: -1 },
      () => api.ui.openModal({ id: 'inventory', title: 'Native inventory', size: 'sm' }));
  }`;
  await upload(page, packageZip({ manifest, source: 'export function activate() {}', entries: [{ fileName: 'handler.js', buffer: source }] }));
  await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await page.getByRole('button', { name: 'Native probe plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Package states')).toContainText('fixture.buttons:active');
  await page.getByRole('button', { name: 'Back to Plugins', exact: true }).click();
  const header = page.locator('[data-plugin-button-location="chat.header"]');
  await expect(header.getByRole('button').first()).toHaveAccessibleName('First probe');
  await page.getByRole('button', { name: 'First probe', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Native inventory', exact: true })).toBeVisible();
  await page.getByRole('dialog', { name: 'Native inventory', exact: true }).getByRole('button', { name: 'Close window', exact: true }).click();
  for (const location of locations) {
    const button = page.getByRole('button', { name: 'Probe ' + location, exact: true });
    await expect(button).toBeVisible(); await button.click();
    const notice = page.locator('.bb-plugin-ui-notices');
    if (location === 'message.actions') {
      await expect(notice).toContainText('Selected source'); await expect(notice).toContainText('variantId');
      await expect(notice).not.toContainText('ui-message');
    } else { await expect(notice).toContainText(location); await expect(notice).toContainText('Fixture.json'); }
    await page.getByRole('button', { name: 'Dismiss Clicked button', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Edit selected source', exact: true }).click();
  await page.getByRole('button', { name: 'Probe message.actions', exact: true }).click();
  await expect(page.locator('.bb-plugin-ui-notices')).toContainText('Edited source');
  await page.getByRole('button', { name: 'Dismiss Clicked button', exact: true }).click();
  await page.getByRole('button', { name: 'Toggle source streaming', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Probe message.actions', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Toggle source streaming', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Probe message.actions', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Native probe plugin', exact: true }).click();
  await page.getByRole('switch', { name: 'Toggle Native probe', exact: true }).click();
  await expect(page.locator('[data-plugin-button-location]')).toHaveCount(0);
});
async function install(page, options) {
  await upload(page, packageZip(options)); await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('Extension installed');
}

for (const width of [1100, 390]) test(`document chat surfaces render independently, resize and stop on disable at width ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 }); await open(page);
  const manifest = packageManifest({ id: 'fixture.surfaces', name: 'Surface probe', runtime: 'document', handler: 'handler.js',
    surfaces: ['settings', 'chat.sidebar', 'chat.composer.bar', 'chat.header.hud', 'chat.modal'],
    permissions: { required: ['ui.panel'], optional: [] } });
  const source = `export async function activate(api, root) {
    const output = document.createElement('output'); output.setAttribute('aria-label', 'Surface identity');
    output.textContent = api.ui.surface; root.append(output);
    const identity = document.createElement('output'); identity.setAttribute('aria-label', 'Modal identity');
    identity.textContent = api.ui.modalId || ''; root.append(identity);
    if (api.ui.surface === 'chat.modal') await api.ui.subscribeModal(() => { identity.textContent = api.ui.modalId || ''; });
    const reply = document.createElement('output'); reply.setAttribute('aria-label', 'Surface handler'); root.append(reply);
    await api.runtime.onMessage(value => { if (value === 'pong') reply.textContent = value; });
    const button = document.createElement('button'); button.textContent = 'Ping handler'; root.append(button);
    button.onclick = () => api.runtime.sendMessage('ping');
    const grow = document.createElement('button'); grow.textContent = 'Grow surface'; root.append(grow);
    grow.onclick = () => { const block = document.createElement('div'); block.style.height = '400px'; root.append(block); };
    const modal = document.createElement('button'); modal.textContent = 'Request modal'; root.append(modal);
    modal.onclick = () => api.ui.openModal({ id: 'inventory', title: 'Inventory', size: 'lg' });
    const notes = document.createElement('button'); notes.textContent = 'Request notes'; root.append(notes);
    notes.onclick = () => api.ui.openModal({ id: 'notes', title: 'Notes', size: 'sm' });
    const close = document.createElement('button'); close.textContent = 'Close plugin modal'; root.append(close);
    close.onclick = () => api.ui.closeModal();
  }`;
  const handler = `export async function activate(api) {
    await api.runtime.onMessage(value => { if (value === 'ping') return api.runtime.sendMessage('pong'); });
  }`;
  await upload(page, packageZip({ manifest, source, entries: [{ fileName: 'handler.js', buffer: handler }] }));
  await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await page.getByRole('button', { name: 'Surface probe plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Package states')).toContainText('fixture.surfaces:active');
  await page.getByRole('button', { name: 'Back to Plugins', exact: true }).click();
  const frame = (surface) => page.frameLocator(`[data-plugin-surface="${surface}"] iframe`);
  await expect(frame('chat.composer.bar').getByLabel('Surface identity')).toHaveText('chat.composer.bar');
  await expect(frame('chat.header.hud').getByLabel('Surface identity')).toHaveText('chat.header.hud');
  const compact = page.locator('[data-plugin-surface="chat.composer.bar"] iframe');
  await expect.poll(async () => (await compact.boundingBox())?.height).toBeLessThan(241);
  await frame('chat.composer.bar').getByRole('button', { name: 'Grow surface' }).click();
  await expect.poll(async () => (await compact.boundingBox())?.height).toBe(240);
  await page.getByRole('button', { name: 'Open Surface probe chat.sidebar', exact: true }).click();
  await expect(frame('chat.sidebar').getByLabel('Surface identity')).toHaveText('chat.sidebar');
  await frame('chat.sidebar').getByRole('button', { name: 'Ping handler' }).click();
  await expect(frame('chat.sidebar').getByLabel('Surface handler')).toHaveText('pong');
  await page.getByRole('button', { name: 'Close Surface probe chat.sidebar', exact: true }).click();
  await expect(page.locator('[data-plugin-surface="chat.sidebar"] iframe')).toHaveCount(0);
  await frame('chat.composer.bar').getByRole('button', { name: 'Ping handler' }).click();
  await expect(frame('chat.composer.bar').getByLabel('Surface handler')).toHaveText('pong');
  await expect(page.getByRole('button', { name: 'Open Surface probe chat.modal', exact: true })).toHaveCount(0);
  await frame('chat.header.hud').getByRole('button', { name: 'Request modal' }).click();
  await expect(frame('chat.modal').getByLabel('Surface identity')).toHaveText('chat.modal');
  await expect(frame('chat.modal').getByLabel('Modal identity')).toHaveText('inventory');
  await expect(page.getByRole('dialog', { name: 'Inventory', exact: true })).toBeVisible();
  await frame('chat.modal').getByRole('button', { name: 'Request notes' }).click();
  await expect(frame('chat.modal').getByLabel('Modal identity')).toHaveText('notes');
  await expect(page.getByRole('dialog', { name: 'Notes', exact: true })).toBeVisible();
  await frame('chat.modal').getByRole('button', { name: 'Close plugin modal' }).click();
  await expect(page.locator('[data-plugin-surface="chat.modal"] iframe')).toHaveCount(0);
  await frame('chat.header.hud').getByRole('button', { name: 'Request modal' }).click();
  await page.getByRole('dialog', { name: 'Inventory', exact: true }).getByRole('button', { name: 'Close window', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-plugin-surface="chat.modal"] iframe')).toHaveCount(0);
  await frame('chat.header.hud').getByRole('button', { name: 'Request modal' }).click();
  await expect(frame('chat.modal').getByLabel('Surface identity')).toHaveText('chat.modal');
  await page.getByRole('dialog', { name: 'Inventory', exact: true }).getByRole('button', { name: 'Close window', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-plugin-surface="chat.modal"] iframe')).toHaveCount(0);
  await frame('chat.header.hud').getByRole('button', { name: 'Request modal' }).click();
  await expect(frame('chat.modal').getByLabel('Surface identity')).toHaveText('chat.modal');
  await page.getByRole('dialog', { name: 'Inventory', exact: true }).getByRole('button', { name: 'Close window', exact: true }).focus();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Surface probe plugin', exact: true }).click();
  await page.getByRole('switch', { name: 'Toggle Surface probe', exact: true }).click();
  await expect(page.locator('[data-plugin-surface] iframe')).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth)).toBe(true);
});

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

test('unified manifest document renders a nested ZIP asset without requesting host or network files', async ({ page }) => {
  await open(page);
  const manifest = packageManifest({ id: 'fixture.unified-assets', name: 'Unified assets', runtime: 'document',
    entry: { client: 'dist/plugin.js' }, dataVersion: 1, permissions: { required: ['ui.panel'], optional: [] } });
  const source = `export function activate(api, root) {
    const img = document.createElement('img'); img.alt = 'Package icon'; img.src = './assets/icons/item.svg'; root.append(img);
  }`;
  const buffer = rawPackageZip([['manifest.json', JSON.stringify(manifest)], ['dist/plugin.js', source],
    ['dist/assets/icons/item.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><rect width="12" height="12" fill="red"/></svg>']]);
  await upload(page, buffer);
  await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('Extension installed');
  await page.getByRole('button', { name: 'Unified assets plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  const image = page.frameLocator('iframe[title="Plugin panel"]').getByAltText('Package icon');
  await expect(image).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/);
  await expect.poll(() => image.evaluate((element) => element.naturalWidth)).toBe(12);
});

test('installed document exposes authorized generation targets over real HTTP and RPC without dispatch', async ({ page }) => {
  await open(page);
  const manifest = packageManifest({ id: 'fixture.targets', name: 'Generation targets', runtime: 'document',
    permissions: { required: ['ui.panel', 'generation.request'], optional: [] } });
  const source = `export async function activate(api, root) {
    const output = document.createElement('output'); output.setAttribute('aria-label', 'Available targets'); root.append(output);
    output.textContent = JSON.stringify(await api.generation.listTargets());
  }`;
  await upload(page, packageZip({ manifest, source }));
  await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('Extension installed');
  await page.getByRole('button', { name: 'Generation targets plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  const output = page.frameLocator('iframe[title="Plugin panel"]').getByLabel('Available targets');
  await expect(output).toHaveText(JSON.stringify([{ connectionId: 'synthetic', connectionName: 'synthetic', protocol: 'openai',
    modelId: 'synthetic-model', modelName: 'synthetic-model', isCurrent: true }]));
  await expect(page.getByRole('dialog', { name: /generation/i })).toHaveCount(0);
});

test('document UI and background handler synchronize storage and messages across panel reopening', async ({ page }) => {
  await open(page);
  const manifest = packageManifest({ id: 'fixture.runtime-sync', name: 'Runtime sync', runtime: 'document',
    handler: 'dist/handler.js', permissions: { required: ['ui.panel', 'storage.read', 'storage.write'], optional: [] } });
  const source = `export async function activate(api, root) {
    const status = document.createElement('output'); status.setAttribute('aria-label', 'Handler reply'); root.append(status);
    await api.runtime.onMessage(value => { status.textContent = value; });
    const save = document.createElement('button'); save.textContent = 'Change inventory'; root.append(save);
    save.onclick = async () => { const current = await api.storage.read('inventory'); await api.storage.write('inventory', 'sword', current.revision); };
    await api.runtime.sendMessage('hello');
  }`;
  const handler = `export async function activate(api) {
    await api.runtime.onMessage(async value => { if (value === 'hello') await api.runtime.sendMessage('handler ready'); });
    await api.events.onStorageChanged(async change => {
      if (change.scope === 'global' && change.key === 'inventory') {
        const current = await api.storage.read('inventory'); await api.runtime.sendMessage('inventory: ' + current.value);
      }
    });
  }`;
  await upload(page, rawPackageZip([['manifest.json', JSON.stringify(manifest)], ['plugin.js', source], ['dist/handler.js', handler]]));
  await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('Extension installed');
  await page.getByRole('button', { name: 'Runtime sync plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  const panel = page.frameLocator('iframe[title="Plugin panel"]');
  await expect(panel.getByLabel('Handler reply')).toHaveText('handler ready');
  await panel.getByRole('button', { name: 'Change inventory', exact: true }).click();
  await expect(panel.getByLabel('Handler reply')).toHaveText('inventory: sword');
  await page.getByRole('button', { name: 'Back to Plugins', exact: true }).click();
  await expect(page.locator('iframe[title="Plugin panel"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  await page.getByRole('dialog', { name: 'Manage plugins', exact: true }).getByRole('button', { name: 'Close window', exact: true }).click();
  await page.getByRole('button', { name: 'Runtime sync plugin', exact: true }).click();
  await expect(panel.getByLabel('Handler reply')).toHaveText('handler ready');
  await panel.getByRole('button', { name: 'Change inventory', exact: true }).click();
  await expect(panel.getByLabel('Handler reply')).toHaveText('inventory: sword');
});

for (const runtime of ['worker', 'document']) test(`${runtime} before-send intercepts real composer input with panels closed`, async ({ page }) => {
  await open(page, true);
  const id = `fixture.send-${runtime}`;
  const manifest = packageManifest({ id, name: 'Send interceptor', runtime,
    ...(runtime === 'document' ? { handler: 'dist/handler.js' } : {}),
    permissions: { required: ['messages.send.intercept', 'prompt.contribute'], optional: [] } });
  const handler = `export async function activate(api) {
    await api.chat.onBeforeSend(async input => {
      if (input.text === '/keep') return { cancel: true };
      if (input.text === '/clear') return { cancel: true, clearComposer: true };
      if (input.text === '/slow') { await new Promise(resolve => setTimeout(resolve, 500)); return { text: 'stale' }; }
      if (input.text === '/inject') return { text: 'injected turn', promptInjections: [
        { content: 'One-shot inventory', role: 'system', position: 'before-history', tokenBudget: 64 }] };
      return { text: 'transformed: ' + input.text };
    });
  }`;
  const files = [['manifest.json', JSON.stringify(manifest)], ['plugin.js', runtime === 'document' ? 'export function activate() {}' : handler]];
  if (runtime === 'document') files.push(['dist/handler.js', handler]);
  await upload(page, rawPackageZip(files));
  if (runtime === 'document') await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('Extension installed');
  await page.getByRole('button', { name: 'Send interceptor plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Package states')).toContainText(`${id}:active`);
  await page.getByRole('button', { name: runtime === 'document' ? 'Back to Plugins' : 'Back to extensions', exact: true }).click();
  if (runtime === 'document') await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  await page.getByRole('dialog', { name: 'Manage plugins', exact: true }).getByRole('button', { name: 'Close window', exact: true }).click();
  await expect(page.locator('iframe[title="Plugin panel"]')).toHaveCount(0);
  const appended = [];
  await page.route('**/api/chats/Fixture.json/messages', async (route) => {
    const value = route.request().postDataJSON(); appended.push(value);
    await route.fulfill({ json: { ok: true, message: { ...value, index: appended.length, isUser: true }, totalMessages: appended.length + 1 } });
  });
  const composer = page.locator('textarea').first();
  await composer.fill('/keep'); await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(composer).toHaveValue('/keep'); expect(appended).toHaveLength(0);
  await composer.fill('/clear'); await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(composer).toHaveValue(''); await page.waitForTimeout(150); expect(appended).toHaveLength(0);
  await expect(page.getByLabel('Send generations')).toHaveText('0');
  await composer.fill('hello'); await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.getByLabel('Send generations')).toHaveText('1');
  expect(appended).toHaveLength(1); expect(appended[0].mes).toBe('transformed: hello');
  await composer.fill('/slow'); await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await page.getByRole('button', { name: 'Switch action chat', exact: true }).click();
  await expect(composer).toHaveValue('/slow'); expect(appended).toHaveLength(1);
  await expect(page.getByLabel('Send generations')).toHaveText('1');
  await composer.fill('/inject'); await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.getByLabel('Send generations')).toHaveText('2');
  await expect(page.getByLabel('Send injection permits')).toHaveText('1');
  expect(appended).toHaveLength(2); expect(appended[1].mes).toBe('injected turn');
  expect(JSON.stringify(appended[1])).not.toContain('One-shot inventory');
  await composer.fill('next turn'); await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.getByLabel('Send generations')).toHaveText('3');
  await expect(page.getByLabel('Send injection permits')).toHaveText('0');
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
