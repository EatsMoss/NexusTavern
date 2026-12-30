import { test, expect } from './test.js';
import { randomUUID } from 'node:crypto';
import { packageManifest, packageZip } from '../pluginPackageHelpers.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => {
  observeFixture(page); const scope = randomUUID();
  await page.route('**/api/plugins/**', async (route) => {
    await route.continue({ url: route.request().url().replace('/api/plugins/', `/api/plugin-package-fixture/${scope}/`) });
  });
});
test.afterEach(async ({ page }, info) => { await attachFixtureFailure(page, info); });

async function install(page, { instruction = 'normal', stream = true, maxTokens = 100, id = 'fixture.action-probe', target } = {}) {
  await page.goto('/?fixture=plugin-packages'); await expect(page.getByLabel('Package connection')).toHaveText('true');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  const manifest = packageManifest({ id, name: 'Action probe', permissions: { required: ['messages.selected.read', 'generation.request'], optional: [] } });
  const source = `export async function activate(api) {
    await api.messageActions.register({ id: 'inspect', label: 'Inspect selected message' }, async (message, invocation) => {
      if (Object.keys(message).sort().join(',') !== 'id,revision,role,text,variantId') throw new Error('Unexpected context');
      const result = await api.generation.generate({ requestId: invocation.id, instruction: ${JSON.stringify(instruction)},
        messages: [{ role: 'user', content: message.text }], maxTokens: ${maxTokens}, stream: ${stream}
        ${target === undefined ? '' : `, target: ${JSON.stringify(target)}`} },
        { invocationId: invocation.id, signal: invocation.signal });
      return result.text;
    });
  }`;
  await page.locator('input[type=file]').setInputFiles({ name: 'probe.zip', mimeType: 'application/zip', buffer: packageZip({ manifest, source }) });
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('Extension installed');
  await page.getByRole('button', { name: 'Action probe plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Plugin lifecycle state')).toHaveText('active');
  await page.getByRole('button', { name: 'Back to extensions', exact: true }).click();
  await page.getByRole('dialog', { name: 'Manage plugins', exact: true }).getByRole('button', { name: 'Close window', exact: true }).click();
  await expect(page.getByLabel('Registered message actions')).toHaveText('Inspect selected message');
}
async function invoke(page) {
  await page.locator('.bb-chat-msg-card .bb-kebab-menu__trigger').click();
  await page.getByText('Inspect selected message · fixture.action-probe', { exact: true }).click();
  await expect(page.getByRole('dialog', { name: /Independent generation/ })).toBeVisible();
}

for (const target of ['active', { connectionId: 'synthetic', modelId: 'synthetic-model' }]) {
  test(`installed worker generation target alias ${typeof target === 'string' ? target : 'pair'} uses real RPC and consent`, async ({ page }) => {
    const reviews = []; let approvals = 0;
    page.on('request', (req) => {
      if (req.url().endsWith('/generation/review')) reviews.push(req.postDataJSON().request);
      if (req.url().endsWith('/generation/approve')) approvals += 1;
    });
    await install(page, { target }); await invoke(page);
    expect(reviews).toHaveLength(1); expect(approvals).toBe(0);
    expect(reviews[0]).not.toHaveProperty('target');
    if (typeof target === 'string') {
      expect(reviews[0]).not.toHaveProperty('connectionId'); expect(reviews[0]).not.toHaveProperty('modelId');
    } else {
      expect(reviews[0].connectionId).toBe(target.connectionId); expect(reviews[0].modelId).toBe(target.modelId);
    }
    await page.getByRole('button', { name: 'Allow and send', exact: true }).click();
    await expect(page.getByLabel('Plugin message results')).toContainText('Synthetic answer');
    expect(approvals).toBe(1);
    await expect(page.getByLabel('Original source')).toHaveText('Selected source');
  });
}

for (const stream of [true, false]) {
  test(`installed worker action with ${stream ? 'stream' : 'whole response'} uses separate consent and preserves original`, async ({ page }) => {
    await install(page, { stream }); await invoke(page);
    await expect(page.getByRole('dialog').locator('pre')).toContainText('Selected source');
    await expect(page.getByRole('dialog').locator('pre')).not.toContainText('Fixture.json');
    await page.getByRole('button', { name: 'Allow and send', exact: true }).click();
    await expect(page.getByLabel('Plugin message results')).toContainText('Synthetic answer');
    await expect(page.getByLabel('Original source')).toHaveText('Selected source');
    await expect(page.getByLabel('Active plugin generation tasks')).toHaveCount(0);
  });
}
test('installed worker sends a large instruction and maxTokens through real RPC and owner consent', async ({ page }) => {
  await install(page, { instruction: 'Large context '.repeat(2000), maxTokens: 128_000 });
  await invoke(page);
  await page.getByRole('button', { name: 'Allow and send', exact: true }).click();
  await expect(page.getByLabel('Plugin message results')).toContainText('Synthetic answer');
  await expect(page.getByLabel('Original source')).toHaveText('Selected source');
});
for (const action of ['Edit selected source', 'Switch selected variant', 'Switch action chat']) {
  test(`installed action discards late output after ${action}`, async ({ page }) => {
    await install(page, { instruction: 'slow' }); await invoke(page);
    await page.getByRole('button', { name: 'Allow and send', exact: true }).click();
    await page.getByRole('button', { name: action, exact: true }).click();
    await expect(page.getByLabel('Plugin message results')).toContainText('cancelled');
    await expect(page.getByLabel('Active plugin generation tasks')).toHaveCount(0);
    await page.waitForTimeout(1100);
    await expect(page.getByLabel('Plugin message results')).not.toContainText('Synthetic answer');
  });
}
test('installed action cancellation and broken stream are not successful and permit explicit retry', async ({ page }) => {
  await install(page, { instruction: 'broken' }); await invoke(page);
  await page.getByRole('button', { name: 'Allow and send', exact: true }).click();
  await expect(page.getByLabel('Plugin message results')).toContainText('failed');
  await expect(page.getByLabel('Plugin message results')).not.toContainText('Synthetic answer');
  await invoke(page);
  await page.getByRole('dialog', { name: /Independent generation/ }).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByLabel('Active plugin generation tasks')).toHaveCount(0);
  await expect(page.getByLabel('Original source')).toHaveText('Selected source');
});

test('repeated user clicks admit one generation and disabling installed worker removes actions and tasks', async ({ page }) => {
  let reviews = 0; let approvals = 0;
  page.on('request', (req) => { if (req.url().endsWith('/generation/review')) reviews += 1; if (req.url().endsWith('/generation/approve')) approvals += 1; });
  await install(page, { instruction: 'slow' }); await invoke(page);
  await page.getByRole('button', { name: 'Allow and send', exact: true }).click();
  await page.locator('.bb-chat-msg-card .bb-kebab-menu__trigger').click();
  await page.getByText('Inspect selected message · fixture.action-probe', { exact: true }).click();
  expect(reviews).toBe(1); expect(approvals).toBe(1);
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  await page.getByRole('switch', { name: 'Toggle Action probe', exact: true }).click();
  await expect(page.getByLabel('Registered message actions')).toHaveText('');
  await expect(page.getByLabel('Active plugin generation tasks')).toHaveCount(0);
  await expect(page.getByLabel('Plugin message results')).toHaveCount(0);
  await expect(page.getByLabel('Original source')).toHaveText('Selected source');
});

test('installed message action and consent fit narrow viewport and support keyboard invocation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await install(page);
  const trigger = page.locator('.bb-chat-msg-card .bb-kebab-menu__trigger');
  await trigger.focus(); await page.keyboard.press('Enter');
  await page.getByText('Inspect selected message · fixture.action-probe', { exact: true }).click();
  await expect(page.getByRole('dialog', { name: /Independent generation/ })).toBeVisible();
  await page.getByRole('button', { name: 'Allow and send', exact: true }).click();
  await expect(page.getByLabel('Plugin message results')).toContainText('Synthetic answer');
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth)).toBe(true);
});