import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { packageManifest, packageZip } from '../pluginPackageHelpers.js';

test('installed ZIP requests status and explicit job consent without receiving owner authority', async ({ page }) => {
  const scope = randomUUID(); let approvals = 0;
  await page.route('**/api/plugins/**', (route) => {
    if (route.request().url().endsWith('/integrations/approve')) approvals += 1;
    return route.continue({ url: route.request().url().replace('/api/plugins/', `/api/plugin-package-fixture/${scope}/`) });
  });
  await page.goto('/?fixture=plugin-packages'); await expect(page.getByLabel('Package connection')).toHaveText('true');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  const manifest = packageManifest({ id: 'fixture.integration', name: 'Integration ZIP', permissions: { required: ['ui.panel', 'integrations.local.read', 'integrations.local.submit'] } });
  const handler = `export async function activate(api) {
    for (const operation of ['comfyui.status', 'comfyui.submit']) {
      const id = await api.integrations.start({ operation, requestId: operation === 'comfyui.status' ? 'status' : 'job' });
      let task;
      do { await new Promise(resolve => setTimeout(resolve, 100)); task = await api.integrations.poll(id); }
      while (['awaiting-consent', 'approving', 'running'].includes(task.status));
      await api.ui.notify({ id: operation.replace('.', '-'), label: operation, text: task.status });
    }
  }`;
  await page.locator('input[type=file]').setInputFiles({ name: 'integration.zip', mimeType: 'application/zip', buffer: packageZip({ manifest,
    source: 'export function activate() {}', descriptor: { packageVersion: 1, runtime: 'document', dataVersion: 1, handler: 'handler.js' },
    entries: [{ fileName: 'handler.js', buffer: handler }] }) });
  await page.getByRole('checkbox', { name: 'Accept document-mode risks' }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toHaveText('Extension installed; ready to enable.');
  await page.getByRole('button', { name: 'Integration ZIP plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Server integration · fixture.integration', exact: true });
  await expect(dialog).toContainText('comfyui.status'); expect(approvals).toBe(0);
  await dialog.getByLabel('Integration connection').selectOption('synthetic-service');
  await dialog.getByRole('button', { name: 'Allow integration read', exact: true }).click();
  await expect(page.getByLabel('Plugin notifications')).toContainText('completed');
  await expect(dialog).toContainText('comfyui.submit'); expect(approvals).toBe(1);
  await expect(dialog.getByRole('button', { name: 'Confirm job submission', exact: true })).toBeDisabled();
  await dialog.getByLabel('Integration positive prompt').fill('Owner reviewed prompt');
  await dialog.getByRole('button', { name: 'Confirm job submission', exact: true }).click();
  await expect(page.getByLabel('Plugin notifications')).toContainText('comfyui.submit'); expect(approvals).toBe(2);
});