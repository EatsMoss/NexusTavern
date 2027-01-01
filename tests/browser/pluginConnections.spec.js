import { test, expect } from './test.js';
import { randomUUID } from 'node:crypto';
import { packageManifest, packageZip } from '../pluginPackageHelpers.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => {
  observeFixture(page); const scope = randomUUID();
  await page.route('**/api/plugins/**', (route) => route.continue({ url: route.request().url().replace('/api/plugins/', `/api/plugin-package-fixture/${scope}/`) }));
});
test.afterEach(async ({ page }, info) => attachFixtureFailure(page, info));

async function install(page, kind, responseType, path = '/rerank') {
  await page.goto('/?fixture=plugin-packages'); await expect(page.getByLabel('Package connection')).toHaveText('true');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  const manifest = packageManifest({ id: 'fixture.endpoint', name: 'Endpoint plugin', runtime: 'document', handler: 'handler.js',
    permissions: { required: ['ui.panel', 'connections.endpoint.invoke', 'network.configured'], optional: [] },
    connections: [{ id: 'voice', label: 'Voice engine', defaultUrl: 'http://localhost:9999', localAllowed: true, requiresSecret: true }] });
  const handler = `export function activate(api) { void (async () => {
    const targets = await api.${kind}.listTargets();
    for (let index = 0; index < 2; index += 1) {
    const result = await api.${kind}.request({ requestId: 'request-' + index, ${kind === 'connections' ? "connectionId: targets[0].connectionId" : "connectorId: targets[0].connectorId"},
      method: 'POST', path: '${path}', query: { q: 'hello & world' }, body: { model: 'new-api', text: 'selected input' }, responseType: '${responseType}' },
      { onChunk: async text => { if ('${responseType}' === 'sse') await api.ui.notify({ id: 'fragment', label: 'SSE fragment', text }); } });
    await api.ui.notify({ id: 'result', label: 'Endpoint result', text: JSON.stringify(result.data) });
    }
    await api.ui.notify({ id: 'background-done', label: 'Background done', text: 'Two requests completed' });
  })().catch(error => api.ui.notify({ id: 'endpoint-error', label: 'Endpoint error', text: error.code || 'Unknown endpoint failure' })); }`;
  await page.locator('input[type=file]').setInputFiles({ name: 'endpoint.zip', mimeType: 'application/zip', buffer: packageZip({ manifest,
    source: 'export function activate() {}', entries: [{ fileName: 'handler.js', buffer: handler }] }) });
  await page.getByRole('checkbox', { name: 'Accept document-mode risks' }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('Extension installed');
  await page.getByRole('button', { name: 'Endpoint plugin plugin', exact: true }).click();
  if (kind === 'http') {
    await expect(page.getByLabel('Plugin connector settings')).toBeVisible();
    await page.getByLabel('Voice engine API key').fill('synthetic-key-never-returned');
    await page.getByText('Allow this exact local/LAN destination', { exact: true }).click();
    await page.getByRole('button', { name: 'Save Voice engine connector', exact: true }).click();
    await expect(page.getByLabel('Plugin connector settings')).toContainText('Configured.');
    await expect(page.getByLabel('Voice engine API key')).toHaveValue('');
  }
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  return page.getByRole('dialog', { name: 'Endpoint request · fixture.endpoint', exact: true });
}

for (const width of [1100, 390]) for (const [kind, responseType, expected] of [['connections', 'json', 'reranked'], ['connections', 'sse', 'complete'], ['http', 'bytes', 'AP8C']]) {
  test(`installed plugin ${kind} ${responseType} uses real RPC, consent and bounded result at width ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    let approvals = 0;
    page.on('request', (req) => { if (req.url().endsWith(`/${kind}/approve`)) approvals += 1; });
    const dialog = await install(page, kind, responseType);
    await expect(dialog).toBeVisible(); expect(approvals).toBe(0);
    await expect(dialog).toContainText(kind === 'http' ? 'http://localhost:9999/rerank' : 'https://synthetic.test/v1/rerank');
    await dialog.getByText('Review query, headers and complete request body', { exact: true }).click();
    await expect(dialog).toContainText('selected input'); await expect(dialog).toContainText('hello & world');
    await expect(dialog).not.toContainText('synthetic-key-never-returned');
    await dialog.getByRole('button', { name: 'Approve exact endpoint request', exact: true }).click();
    await expect(page.getByLabel('Plugin notifications')).toContainText(expected);
    await expect(page.getByLabel('Plugin notifications')).toContainText('Two requests completed'); expect(approvals).toBe(1);
    await expect(page.getByLabel('Plugin endpoint tasks')).toHaveCount(0);
  });
}

test('denying exact endpoint consent never dispatches approval and cancels the plugin task', async ({ page }) => {
  let approvals = 0; page.on('request', (req) => { if (req.url().endsWith('/connections/approve')) approvals += 1; });
  const dialog = await install(page, 'connections', 'json');
  await expect(dialog).toBeVisible(); await dialog.getByRole('button', { name: 'Deny endpoint request', exact: true }).click();
  await expect(dialog).toHaveCount(0); expect(approvals).toBe(0);
});

test('disabling installed plugin during an endpoint request prevents late result publication', async ({ page }) => {
  const dialog = await install(page, 'connections', 'json', '/slow');
  await expect(dialog).toBeVisible(); await dialog.getByRole('button', { name: 'Approve exact endpoint request', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('switch', { name: 'Toggle Endpoint plugin', exact: true }).uncheck();
  await expect(page.getByLabel('Package states')).toContainText('fixture.endpoint:disabled');
  await page.waitForTimeout(1200);
  await expect(page.getByLabel('Plugin endpoint tasks')).toHaveCount(0);
  await expect(page.getByLabel('Plugin notifications')).toHaveCount(0);
});