/* global document */
import { test, expect } from './test.js';
import { packageManifest } from '../pluginPackageHelpers.js';

test('SDK synthetic rich preview uses renderer RPC and falls back after source change and disable', async ({ page }) => {
  const manifest = packageManifest({ id: 'fixture.rich-dev', runtime: 'document',
    permissions: { required: ['text.display'], optional: [] } });
  const source = `export async function activate(api) {
    await api.messages.registerRenderer({ id: 'preview' }, (message) => {
      if (message.text !== 'Synthetic message') return null;
      return { html: '<p>SDK rich preview</p><script>throw new Error()</script>', css: 'p {color:rgb(1,2,3)}' };
    });
  }`;
  await page.route('**/fixture/package', (route) => route.fulfill({ json: { manifest, source, css: '' } }));
  await page.route('**/fixture/version', (route) => route.fulfill({ body: '1' }));
  await page.goto('/');
  await page.evaluate(async () => {
    const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
    const { DevHost } = await import('/tools/plugin-sdk/dev/browser.jsx');
    const slot = document.createElement('div'); document.body.replaceChildren(slot);
    createRoot(slot).render(React.createElement(DevHost));
  });
  await page.getByRole('button', { name: 'Accept document risks and enable', exact: true }).click();
  await expect(page.getByLabel('Plugin state')).toHaveText('active');
  const preview = page.getByRole('region', { name: 'Synthetic message preview' });
  await expect(preview.locator('[data-plugin-render]')).toHaveText('SDK rich preview');
  await page.getByLabel('Synthetic message text', { exact: true }).fill('Edited synthetic');
  await expect(preview.locator('[data-plugin-render]')).toHaveCount(0);
  await expect(preview).toContainText('Edited synthetic');
  await page.getByLabel('Synthetic message text', { exact: true }).fill('Synthetic message');
  await expect(preview.locator('[data-plugin-render]')).toHaveText('SDK rich preview');
  await page.getByRole('button', { name: 'Disable plugin', exact: true }).click();
  await expect(preview.locator('[data-plugin-render]')).toHaveCount(0);
});

test('SDK dual-entry simulator runs handler, Send, prompts, tools, surfaces, modal and isolated islands', async ({ page }) => {
  const manifest = packageManifest({ id: 'fixture.full-dev', runtime: 'document', handler: 'dist/handler.js',
    surfaces: ['settings', 'chat.sidebar', 'chat.composer.bar', 'chat.modal'],
    permissions: { required: ['ui.panel', 'storage.read', 'storage.write', 'history.read', 'messages.send.intercept', 'prompt.contribute', 'tools.execute', 'text.display'], optional: [] } });
  const source = `export async function activate(api, element) {
    const button = document.createElement('button');
    button.textContent = api.ui.surface === 'message.island' ? 'Island ' + api.ui.message.text : 'Client ' + api.ui.surface;
    button.onclick = () => api.ui.openModal(); element.append(button);
  }`;
  const handlerSource = `export async function activate(api) {
    await api.chat.onBeforeSend(input => input.text === '/local' ? {cancel:true,clearComposer:true} : {text:input.text+' transformed'});
    await api.prompt.registerDynamic({id:'note'}, async () => {
      const snapshot = await api.history.sceneRead('note');
      return {content:String(snapshot.value || 'Empty note'),role:'system',position:'before-history',tokenBudget:128};
    });
    const schema={type:'object',properties:{note:{type:'string'}},required:['note'],additionalProperties:false};
    await api.tools.register({id:'save',definition:{description:'Save note',parameters:schema},resultSchema:schema}, async args => {
      const current=await api.history.sceneRead('note'); await api.history.sceneWrite('note',args.note,current.revision); return args;
    });
    await api.messages.registerRenderer({id:'card'}, message => message.text === 'Synthetic message' ? {html:'<p>Full card</p>',island:true}:null);
  }`;
  const backend = [];
  page.on('request', (request) => { if (new URL(request.url()).pathname.startsWith('/api/')) backend.push(request.url()); });
  await page.route('**/fixture/package', (route) => route.fulfill({ json: { manifest, source, handlerSource, runtime: 'document', css: '' } }));
  await page.route('**/fixture/version', (route) => route.fulfill({ body: '1' }));
  await page.goto('/');
  await page.evaluate(async () => {
    const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
    const { DevHost } = await import('/tools/plugin-sdk/dev/browser.jsx');
    const slot = document.createElement('div'); document.body.replaceChildren(slot);
    createRoot(slot).render(React.createElement(DevHost));
  });
  await page.getByRole('button', { name: 'Accept document risks and enable', exact: true }).click();
  await expect(page.getByLabel('Plugin state')).toHaveText('active');
  const island = page.frameLocator('iframe[title="Plugin message island"]');
  await expect(island.getByRole('button')).toHaveText('Island Synthetic message');
  await expect(page.locator('iframe[title="Plugin message island"]')).toHaveAttribute('sandbox', 'allow-scripts');
  await page.getByLabel('Tool arguments', { exact: true }).fill('{"note":"Harbour"}');
  await page.getByRole('button', { name: 'Invoke save', exact: true }).click();
  await expect(page.getByLabel('Tool result')).toHaveText('{"note":"Harbour"}');
  await page.getByRole('button', { name: 'Compile prompt', exact: true }).click();
  await expect(page.getByLabel('Compiled prompt')).toContainText('Harbour');
  await page.getByLabel('Composer', { exact: true }).fill('Hello');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByLabel('Composer', { exact: true })).toHaveValue('Hello transformed');
  await page.getByLabel('Composer', { exact: true }).fill('/local');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByLabel('Compiled prompt')).toHaveText('Send cancelled');
  await expect(page.getByLabel('Composer', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Plugin state')).toHaveText('active');
  await page.getByRole('button', { name: 'Open Fixture extension chat.sidebar', exact: true }).click();
  const sidebar = page.locator('[data-plugin-surface="chat.sidebar"] iframe');
  await expect(sidebar).toHaveCount(1);
  await page.locator('[data-plugin-surface="chat.composer.bar"] iframe').contentFrame().getByRole('button').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('[data-plugin-surface="chat.modal"] iframe')).toHaveCount(1);
  await page.getByRole('dialog').getByRole('button', { name: 'Close window', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('Plugin state')).toHaveText('active');
  await page.getByRole('button', { name: 'Close Fixture extension chat.sidebar', exact: true }).click();
  await expect(sidebar).toHaveCount(0);
  await expect(page.getByLabel('Plugin state')).toHaveText('active');
  await expect(page.locator('iframe[title="Plugin message island"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Revoke permissions', exact: true }).click();
  await expect(page.locator('iframe[title="Plugin message island"]')).toHaveCount(0);
  expect(backend).toEqual([]);
});