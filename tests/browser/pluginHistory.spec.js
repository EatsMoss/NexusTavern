import { test, expect } from './test.js';
import { randomUUID } from 'node:crypto';
import { packageManifest, packageZip } from '../pluginPackageHelpers.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => {
  observeFixture(page); const scope = randomUUID();
  await page.route('**/api/plugins/**', async (route) => route.continue({
    url: route.request().url().replace('/api/plugins/', `/api/plugin-package-fixture/${scope}/`),
  }));
});
test.afterEach(async ({ page }, info) => attachFixtureFailure(page, info));
test('installed document ZIP registers static and dynamic prompts and schema tool through real RPC', async ({ page }) => {
  await page.goto('/?fixture=plugin-packages'); await expect(page.getByLabel('Package connection')).toHaveText('true');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  const manifest = packageManifest({ id: 'fixture.zip-contributions', name: 'ZIP contributions', permissions: {
    required: ['ui.panel', 'history.read', 'prompt.contribute', 'tools.execute'], optional: [],
  } });
  const source = `export async function activate(api, root) {
    const snapshot = await api.history.page({ limit: 1 });
    const prompt = await api.prompt.register({ id: 'memory', strictRevision: true }, { content: 'Snapshot memory', role: 'system', position: 'before-history', tokenBudget: 20 }, snapshot.revision);
    const dynamic = await api.prompt.registerDynamic({ id: 'turn' }, async (ctx, { signal }) => {
      signal.throwIfAborted();
      return { content: 'Dynamic turn: ' + ctx.history.messages.at(-1).content, role: 'system', position: 'before-history', tokenBudget: 40 };
    });
    const schema = { type: 'object', properties: { count: { type: 'integer' } }, required: ['count'], additionalProperties: false };
    const tool = await api.tools.register({ id: 'inventory', definition: { description: 'Synthetic inventory', parameters: schema }, resultSchema: schema }, async (args) => args);
    api.onDispose(() => { void prompt(); void dynamic(); void tool(); });
    const output = document.createElement('output'); output.setAttribute('aria-label', 'ZIP registration'); output.textContent = 'prompt and tool ready'; root.append(output);
  }`;
  await page.locator('input[type=file]').setInputFiles({ name: 'contributions.zip', mimeType: 'application/zip', buffer: packageZip({ manifest, source }) });
  await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await page.getByRole('button', { name: 'ZIP contributions plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.frameLocator('iframe[title="Plugin panel"]').getByLabel('ZIP registration')).toHaveText('prompt and tool ready');
  const executed = await page.evaluate(async () => {
    const response = await fetch('/api/plugins/acceptance/run', { method: 'POST' });
    return { status: response.status, ...await response.json() };
  });
  expect(executed.status).toBe(200);
  expect(executed.messages.join('\n')).toContain('Snapshot memory');
  expect(executed.messages.join('\n')).toContain('Dynamic turn: Persisted message 14');
  expect(executed.value).toEqual({ count: 7 });
});
test('ZIP history edits require owner confirmation and expose undo without overwriting a draft', async ({ page }) => {
  await page.goto('/?fixture=plugin-packages'); await expect(page.getByLabel('Package connection')).toHaveText('true');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  const manifest = packageManifest({ id: 'fixture.history-write', name: 'History write', permissions: {
    required: ['messages.selected.read', 'history.read', 'history.write'], optional: [],
  } });
  const source = `export async function activate(api) {
    await api.messageActions.register({ id: 'edit', label: 'Propose edit' }, async () => {
      const snapshot = await api.history.page({ limit: 1 });
      const result = await api.history.propose({ messageId: snapshot.messages[0].id, revision: snapshot.revision, text: 'Confirmed replacement' });
      return result.draft ? 'draft inserted' : 'edit saved';
    });
  }`;
  await page.locator('input[type=file]').setInputFiles({ name: 'write.zip', mimeType: 'application/zip', buffer: packageZip({ manifest, source }) });
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await page.getByRole('button', { name: 'History write plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Plugin lifecycle state')).toHaveText('active');
  await page.getByRole('button', { name: 'Back to extensions', exact: true }).click();
  await page.getByRole('dialog', { name: 'Manage plugins', exact: true }).getByRole('button', { name: 'Close window', exact: true }).click();
  const propose = async () => {
    await page.locator('.bb-chat-msg-card .bb-kebab-menu__trigger').click();
    await page.getByText('Propose edit · fixture.history-write', { exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'History edit · fixture.history-write' })).toContainText('Persisted message 14');
  };
  await propose(); await page.waitForTimeout(2200);
  await page.getByRole('button', { name: 'Insert draft instead', exact: true }).click();
  await expect(page.getByLabel('Plugin draft')).toHaveText('Confirmed replacement');
  await expect(page.getByLabel('Plugin message results')).toContainText('draft inserted');
  await propose();
  await page.getByRole('checkbox', { name: 'Always allow background message edits from this plugin' }).check();
  await page.getByRole('button', { name: 'Confirm history edit', exact: true }).click();
  await expect(page.getByLabel('Plugin message results')).toContainText('edit saved');
  await page.getByRole('button', { name: 'Undo history edit', exact: true }).click();
  await expect(page.getByLabel('Plugin history undo')).toHaveCount(0);
  await page.locator('.bb-chat-msg-card .bb-kebab-menu__trigger').click();
  await page.getByText('Propose edit · fixture.history-write', { exact: true }).click();
  await expect(page.getByLabel('Plugin history undo')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'History edit · fixture.history-write' })).toHaveCount(0);
});
test('installed worker reads persisted pages and card with separate grants and storage while manager is closed', async ({ page }) => {
  await page.goto('/?fixture=plugin-packages');
  await expect(page.getByLabel('Package connection')).toHaveText('true');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  const manifest = packageManifest({ id: 'fixture.history-probe', name: 'History probe', permissions: {
    required: ['messages.selected.read', 'history.read', 'context.card.read', 'context.lore.read', 'events.chat.read', 'storage.read', 'storage.write'], optional: [],
  } });
  const source = `export async function activate(api) {
    await api.messageActions.register({ id: 'page', label: 'Read history page' }, async () => {
      const page = await api.history.page({ limit: 10 });
      const selected = await api.history.context({ last: 10, card: true, lore: true, revision: page.revision });
      if (selected.messages[0].content !== page.messages[0].text || selected.revision !== page.revision) throw new Error('Selected context');
      const older = await api.history.page({ limit: 10, before: page.before, revision: page.revision });
      const again = await api.history.page({ limit: 10, revision: page.revision });
      if (page.messages[0].id !== again.messages[0].id || older.messages.length !== 5) throw new Error('Identity/page');
      const card = await api.history.card(); const lore = await api.history.lore(); const events = await api.history.events(0);
      if (lore.entries[0].content !== 'Synthetic active lore') throw new Error('Lore');
      const old = await api.storage.read('probe');
      const inventory = Array.from({ length: 5000 }, (_, id) => ({ id, label: 'Inventory item ' + id }));
      await api.storage.write('probe', { lastId: page.messages[9].id, inventory }, old.revision);
      const saved = await api.storage.read('probe');
      if (saved.value.inventory.length !== 5000 || saved.value.inventory[4999].id !== 4999) throw new Error('Large storage RPC');
      const scene = await api.history.sceneRead('inventory');
      await api.history.sceneWrite('inventory', inventory, scene.revision);
      const exported = await api.history.sceneExport();
      await api.history.sceneRestore(exported.values, exported.revision);
      const tokens = await api.history.countTokens(page.messages[0].text);
      if (!tokens.estimated || events.events.length) throw new Error('Estimate/identity migration');
      return page.messages[0].text + ' / ' + older.messages[0].text + ' / ' + card.card.name;
    });
  }`;
  await page.locator('input[type=file]').setInputFiles({ name: 'history.zip', mimeType: 'application/zip', buffer: packageZip({ manifest, source }) });
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('Extension installed');
  await page.getByRole('button', { name: 'History probe plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Plugin lifecycle state')).toHaveText('active');
  await page.getByRole('button', { name: 'Back to extensions', exact: true }).click();
  await page.getByRole('dialog', { name: 'Manage plugins', exact: true }).getByRole('button', { name: 'Close window', exact: true }).click();
  await expect(page.getByLabel('Registered message actions')).toHaveText('Read history page');
  await page.locator('.bb-chat-msg-card .bb-kebab-menu__trigger').click();
  await page.getByText('Read history page · fixture.history-probe', { exact: true }).click();
  await expect(page.getByLabel('Plugin message results')).toContainText('Persisted message 5 / Persisted message 0 / Synthetic card');
});

test('installed document ZIP exposes history and scene APIs and closing its slot releases the runtime', async ({ page }) => {
  await page.goto('/?fixture=plugin-packages'); await expect(page.getByLabel('Package connection')).toHaveText('true');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  const manifest = packageManifest({ id: 'fixture.history-document', name: 'History document', permissions: {
    required: ['ui.panel', 'history.read', 'storage.read', 'storage.write'], optional: [],
  } });
  const source = `export async function activate(api, root) {
    const page = await api.history.page({ limit: 10 });
    const old = await api.history.sceneRead('inventory');
    const next = await api.history.sceneWrite('inventory', [{ id: 'potion', count: 2 }], old.revision);
    const exported = await api.history.sceneExport();
    await api.history.sceneRestore(exported.values, exported.revision);
    const output = document.createElement('output'); output.setAttribute('aria-label', 'History document result');
    output.textContent = page.messages[0].text + ' / ' + next.value[0].count;
    root.append(output);
    api.onDispose(() => { output.textContent = 'closed'; });
  }`;
  await page.locator('input[type=file]').setInputFiles({ name: 'document.zip', mimeType: 'application/zip', buffer: packageZip({ manifest, source }) });
  await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await page.getByRole('button', { name: 'History document plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.frameLocator('iframe[title="Plugin panel"]').getByLabel('History document result')).toHaveText('Persisted message 5 / 2');
  await page.getByRole('button', { name: 'Back to Plugins', exact: true }).click();
  await expect(page.getByLabel('Package states')).toContainText('fixture.history-document:disabled');
  await expect(page.locator('iframe[title="Plugin panel"]')).toHaveCount(0);
});
test('installed document worker handles actions with its panel closed and shares package storage on reopening', async ({ page }) => {
  await page.goto('/?fixture=plugin-packages'); await expect(page.getByLabel('Package connection')).toHaveText('true');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  const manifest = packageManifest({ id: 'fixture.history-background', name: 'Background history', permissions: {
    required: ['ui.panel', 'messages.selected.read', 'storage.read', 'storage.write'], optional: [],
  } });
  const source = `export async function activate(api, root) {
    const saved = await api.storage.read('background');
    const output = document.createElement('output'); output.setAttribute('aria-label', 'Background result');
    output.textContent = saved.value || 'empty'; root.append(output);
  }`;
  const handler = `export async function activate(api) {
    await api.messageActions.register({ id: 'save', label: 'Save in background' }, async () => {
      const saved = await api.storage.read('background');
      await api.storage.write('background', 'saved with panel closed', saved.revision);
      return 'background complete';
    });
  }`;
  const descriptor = { packageVersion: 1, runtime: 'document', dataVersion: 1, handler: 'handler.js' };
  await page.locator('input[type=file]').setInputFiles({ name: 'background.zip', mimeType: 'application/zip',
    buffer: packageZip({ manifest, source, descriptor, entries: [{ fileName: 'handler.js', buffer: handler }] }) });
  await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await page.getByRole('button', { name: 'Background history plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.frameLocator('iframe[title="Plugin panel"]').getByLabel('Background result')).toHaveText('empty');
  await page.getByRole('button', { name: 'Back to Plugins', exact: true }).click();
  await expect(page.getByLabel('Package states')).toContainText('fixture.history-background:active');
  await expect(page.locator('iframe[title="Plugin panel"]')).toHaveCount(0);
  await page.locator('.bb-chat-msg-card .bb-kebab-menu__trigger').click();
  await page.getByText('Save in background · fixture.history-background', { exact: true }).click();
  await expect(page.getByLabel('Plugin message results')).toContainText('background complete');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  await page.getByRole('dialog', { name: 'Manage plugins', exact: true }).getByRole('button', { name: 'Close window', exact: true }).click();
  await page.getByRole('button', { name: 'Background history plugin', exact: true }).click();
  await expect(page.frameLocator('iframe[title="Plugin panel"]').getByLabel('Background result')).toHaveText('saved with panel closed');
});