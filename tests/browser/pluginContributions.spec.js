/* global window */
import { test, expect } from '@playwright/test';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => {
  observeFixture(page);
  page.on('pageerror', (error) => { throw error; });
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto('/?fixture=plugin-contributions');
});

test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

test('display-only projection never changes source; late replies and unmount abort; HTML remains sanitized', async ({ page }) => {
  await page.waitForFunction(() => window.__pl5Pending?.some((entry) => entry.text === 'Source' && !entry.signal.aborted));
  await page.getByRole('button', { name: 'Change source', exact: true }).click();
  await page.waitForFunction(() => window.__pl5Pending?.some((entry) => entry.text === 'New source' && !entry.signal.aborted));
  await page.evaluate(() => window.__pl5Pending.filter((entry) => entry.text === 'Source').forEach((entry) => entry.resolve()));
  await expect(page.getByLabel('Transformed display')).toHaveText('New source');
  await page.evaluate(() => window.__pl5Pending.filter((entry) => entry.text === 'New source').forEach((entry) => entry.resolve()));
  await expect(page.getByLabel('Transformed display')).toContainText('New source DISPLAY');
  await expect(page.getByLabel('Native source')).toHaveText('New source');
  expect(await page.evaluate(() => window.__pl5Injected)).toBeUndefined();
  await page.getByRole('button', { name: 'Unmount display', exact: true }).click();
  expect(await page.evaluate(() => window.__pl5Pending.every((entry) => entry.signal.aborted))).toBe(true);
});

test('app-owned contribution transforms the real chat card and revoke restores native text', async ({ page }) => {
  await expect(page.getByLabel('Native chat display')).toContainText('Source HOST DISPLAY');
  await page.getByRole('button', { name: 'Change source', exact: true }).click();
  await expect(page.getByLabel('Native chat display')).toContainText('New source HOST DISPLAY');
  await expect(page.getByLabel('Native source')).toHaveText('New source');
  await page.getByRole('button', { name: 'Revoke display', exact: true }).click();
  await expect(page.getByLabel('Native chat display')).not.toContainText('HOST DISPLAY');
  await expect(page.getByLabel('Native chat display')).toContainText('New source');
});

test('preview keeps real card avatars and omits only canonical demo card identities', async ({ page }) => {
  const avatars = [];
  await page.route('**/api/hub/dry-run', (route) => {
    avatars.push(route.request().postDataJSON().characterAvatar);
    return route.fulfill({ json: { ok: true, messages: [], stats: {} } });
  });
  await page.getByRole('button', { name: 'Select real prefixed card', exact: true }).click();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByLabel('Prompt preview')).toContainText('0 estimated tokens');
  await page.getByRole('button', { name: 'Select demo card', exact: true }).click();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByLabel('Prompt preview')).toContainText('0 estimated tokens');
  expect(avatars).toEqual(['c_real.png', '']);
});

test('preview renders canonical blocks and conflict trace as text without provider requests', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/hub/dry-run', async (route) => {
    requests += 1;
    expect(route.request().postDataJSON().chatFileName).toBe('first.jsonl');
    await route.fulfill({ json: { ok: true, stats: { totalTokens: 10 },
      pluginTrace: [{ pluginId: 'example.memory', id: 'memory', stage: 'prompt', status: 'applied' },
        { pluginId: 'example.other', id: 'memory', stage: 'prompt', status: 'conflict' }],
      messages: [{ role: 'system', content: 'MEMORY <script>window.__pl5Injected=true</script>', source: 'plugin:example.memory/memory', tokens: 10 }] } });
  });
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByLabel('Prompt preview')).toContainText('10 estimated tokens');
  await page.getByText('Plugin trace (2)', { exact: true }).click();
  await expect(page.getByLabel('Prompt preview')).toContainText('example.other/memory · prompt · conflict');
  await page.getByText('1. system · plugin:example.memory/memory · 10 tokens', { exact: true }).click();
  await expect(page.getByLabel('Prompt preview').locator('pre')).toContainText('<script>');
  expect(await page.evaluate(() => window.__pl5Injected)).toBeUndefined(); expect(requests).toBe(1);
});

for (const change of ['Switch preview chat', 'Replace same chat', 'Cancel']) test(`${change}: pending preview cannot publish stale blocks`, async ({ page }) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const started = new Promise((resolve) => {
    page.route('**/api/hub/dry-run', async (route) => {
      resolve(); await held;
      await route.fulfill({ json: { ok: true, messages: [{ role: 'system', content: 'STALE PREVIEW', tokens: 1 }], stats: {} } }).catch(() => {});
    });
  });
  await page.getByRole('button', { name: 'Preview', exact: true }).click(); await started;
  await page.getByRole('button', { name: change, exact: true }).click(); release();
  if (change === 'Replace same chat') await expect(page.getByRole('alert')).toContainText('chat changed');
  await expect(page.getByLabel('Prompt preview')).not.toContainText('STALE PREVIEW');
});

test('browser lifecycle/grants bind Memory Contribution and synthetic tool without ambient authority', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createPluginContributionHost } = await import('/src/core/plugins/contributions.js');
    const { createPluginHost } = await import('/src/core/plugins/host.js');
    const { manifest, createMemoryContribution } = await import('/tools/plugin-examples/memory-contribution/index.js');
    const contributions = createPluginContributionHost();
    const host = createPluginHost({ contributions, chatContext: {
      getSelection: () => ({ revision: 1, cardId: 'fixture', chatFile: 'first.jsonl' }), readStatus: () => ({ loading: false, isGenerating: false }),
    } });
    try {
      host.register(manifest, createMemoryContribution()); host.setGrants(manifest.id, manifest.permissions.required); await host.enable(manifest.id);
      const prompt = await contributions.preparePrompt({ model: { modelId: 'synthetic' }, contextTokens: 100, mode: 'normal' },
        { estimateTokens: (text) => Math.ceil(text.length / 4) });
      const runtime = contributions.createToolRuntime({ enabled: true }); const name = runtime.registry.list()[0].name;
      const call = runtime.registry.validateCall({ id: 'one', name, arguments: { topic: 'sunset' } });
      const output = await runtime.handlers.get(name)(call.arguments, { signal: new AbortController().signal });
      host.revoke(manifest.id);
      let denied; try { runtime.authorize(name); } catch (error) { denied = error.code; }
      return { content: prompt.contributions[0].content, output, denied,
        remaining: (await contributions.preparePrompt({}, { estimateTokens: () => 1 })).contributions.length };
    } finally { await host.shutdown(); }
  });
  expect(result).toEqual({ content: 'The library closes at sunset.', output: { status: 'completed', fact: 'Synthetic memory: sunset' },
    denied: 'PLUGIN_TOOL_UNAVAILABLE', remaining: 0 });
});
