/* global document, window, getComputedStyle, Node */
import { test, expect } from './test.js';
import { randomUUID } from 'node:crypto';
import { packageManifest, packageZip } from '../pluginPackageHelpers.js';

test('rich HTML strips active markup and resources, preserves safe SVG and validated action data', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { sanitizePluginRichMessage } = await import('/src/app/plugins/richMessageHtml.js');
    const clean = sanitizePluginRichMessage({ html: `
      <script>window.richExecuted=true</script><style>body{display:none}</style>
      <iframe src="https://evil.test"></iframe><img src="https://evil.test/image" onerror="alert(1)">
      <a href="javascript:alert(1)">text</a><form><input autofocus></form>
      <div id="root" name="location" style="position:fixed" data-plugin-scope="other" onclick="alert(1)">
        <button data-plugin-action="inspect" data-plugin-payload='{"count":3}'>Inspect</button>
        <button data-plugin-action="other:inspect" data-plugin-payload='{}'>Bad</button>
        <button data-plugin-action="inspect" data-plugin-payload='{"__proto__":{}}'>Bad payload</button>
        <svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="url(https://evil.test/paint)"/>
          <path d="M0 0 L10 10" stroke="currentColor"/><foreignObject><iframe/></foreignObject>
          <animate attributeName="href" values="javascript:alert(1)"/></svg>
      </div>`, css: '.card { color: red; }' }, 'fixture.rich');
    const root = document.createElement('div'); root.innerHTML = clean.html;
    document.body.append(root);
    return { html: clean.html, css: clean.css, actions: root.querySelectorAll('[data-plugin-action]').length,
      payload: root.querySelector('[data-plugin-action]')?.getAttribute('data-plugin-payload'),
      buttonType: root.querySelector('button')?.type,
      svg: root.querySelector('svg')?.getAttribute('viewBox'),
      circlePaint: root.querySelector('circle')?.getAttribute('fill'), executed: Boolean(window.richExecuted) };
  });
  expect(result.actions).toBe(1); expect(result.payload).toBe('{"count":3}');
  expect(result.buttonType).toBe('button'); expect(result.svg).toBe('0 0 10 10');
  expect(result.circlePaint).toBeNull(); expect(result.executed).toBe(false);
  expect(result.html).not.toMatch(/<(?:script|style|iframe|img|form|input|foreignObject|animate)\b|onclick=|data-plugin-scope=|href=|id=/i);
  expect(result.css).toBe('[data-plugin-scope="fixture.rich"] .card{color:red}');
});

test('rich CSS cannot affect neighboring owners and refuses resource/global CSS', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { sanitizePluginRichMessage } = await import('/src/app/plugins/richMessageHtml.js');
    const clean = sanitizePluginRichMessage({ html: '<p class="card">Rich</p>', css: '.card { color:rgb(1,2,3); }' }, 'fixture.rich');
    const rich = document.createElement('div'); rich.dataset.pluginScope = 'fixture.rich'; rich.innerHTML = clean.html;
    const neighbor = document.createElement('div'); neighbor.dataset.pluginScope = 'fixture.other'; neighbor.innerHTML = '<p class="card">Neighbor</p>';
    const style = document.createElement('style'); style.textContent = clean.css;
    document.body.append(rich, neighbor, style);
    const denied = [];
    for (const css of ['@font-face {font-family:evil;src:url(/api/secret)}', '.card {position:fixed}',
      '.card {color:url(/api/secret)}', ':root {color:red}']) {
      try { sanitizePluginRichMessage({ html: '', css }, 'fixture.rich'); }
      catch (error) { denied.push(error.code); }
    }
    return { own: getComputedStyle(rich.firstChild).color, neighbor: getComputedStyle(neighbor.firstChild).color, denied };
  });
  expect(result.own).toBe('rgb(1, 2, 3)'); expect(result.neighbor).not.toBe(result.own);
  expect(result.denied).toEqual(Array(4).fill('PLUGIN_MESSAGE_RENDER_INVALID'));
});

test('host per-view CSS token isolates messages even from the same plugin', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { sanitizePluginRichMessage } = await import('/src/app/plugins/richMessageHtml.js');
    const first = '11111111-1111-1111-1111-111111111111';
    const second = '22222222-2222-2222-2222-222222222222';
    const clean = sanitizePluginRichMessage({ html: '<p class="local">Own</p>', css: '.local{color:rgb(1,2,3)}' }, 'fixture.rich', first);
    const own = document.createElement('div'); own.dataset.pluginScope = 'fixture.rich'; own.dataset.pluginRender = first; own.innerHTML = clean.html;
    const neighbor = document.createElement('div'); neighbor.dataset.pluginScope = 'fixture.rich'; neighbor.dataset.pluginRender = second;
    neighbor.innerHTML = '<p class="local">Neighbor</p>';
    const style = document.createElement('style'); style.textContent = clean.css; document.body.append(own, neighbor, style);
    return { own: getComputedStyle(own.firstChild).color, neighbor: getComputedStyle(neighbor.firstChild).color };
  });
  expect(result.own).toBe('rgb(1, 2, 3)'); expect(result.neighbor).not.toBe(result.own);
});

async function installRenderer(page, { css = '.probe { color:rgb(1,2,3); }', delay = 0, island = false,
  clientDelay = 0, clientFault = false, mode, alias = false, markdown = false, html: customHtml } = {}) {
  const scope = randomUUID();
  await page.route('**/api/plugins/**', async (route) => {
    await route.continue({ url: route.request().url().replace('/api/plugins/', `/api/plugin-package-fixture/${scope}/`) });
  });
  await page.goto(`/?fixture=plugin-packages${markdown ? '&markdown' : ''}`);
  await expect(page.getByLabel('Package connection')).toHaveText('true');
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  const manifest = packageManifest({ id: 'fixture.rich-probe', name: 'Rich probe',
    runtime: 'document', handler: 'handler.js',
    permissions: { required: ['text.display', 'ui.panel', 'storage.write'], optional: [] } });
  const html = customHtml ?? '<p class="probe">Rich selected source</p><button data-plugin-action="inspect" data-plugin-payload=\'{"count":3}\'>Inspect rich</button><script>window.richExecuted=true</script>';
  const output = { [alias ? mode === 'append' ? 'appendHtml' : 'prependHtml' : 'html']: html, css, island,
    ...(!alias && mode ? { mode } : {}) };
  const source = `export async function activate(api) {
    await api.messages.registerRenderer({ id:'probe' }, async (message, invocation) => {
      if (${delay}) await new Promise(resolve => setTimeout(resolve, ${delay}));
      invocation.signal.throwIfAborted();
      if (message.text !== ${JSON.stringify(markdown ? '**Selected source**\n\n- Native list item' : 'Selected source')}) return null;
      return ${JSON.stringify(output)};
    });
    api.messages.onMessageActionClick(async (event) => {
      if (typeof event.messageId === 'string' && event.action === 'inspect' && event.payload.count === 3) {
        await api.storage.write('action', event, 0);
        await api.ui.notify({ id:'clicked', label:'Rich action', text:'Owned action received' });
      }
    });
  }`;
  await page.locator('input[type=file]').setInputFiles({ name: 'rich.zip', mimeType: 'application/zip',
    buffer: packageZip({ manifest, source: `export async function activate(api, root) {
      if (api.ui.surface !== 'message.island') return;
      if (${clientDelay}) await new Promise(resolve => setTimeout(resolve, ${clientDelay}));
      api.signal.throwIfAborted();
      if (${clientFault}) throw new Error('Private client failure');
      const button = document.createElement('button'); button.textContent = 'Island inspect';
      button.onclick = () => { button.textContent = api.ui.message.text + ':' + api.ui.message.rendererId; };
      root.append(button);
    }`, entries: [{ fileName: 'handler.js', buffer: source }] }) });
  await page.getByRole('checkbox', { name: 'Accept document-mode risks', exact: true }).check();
  await page.getByRole('button', { name: 'Install extension', exact: true }).click();
  await expect(page.getByLabel('Last toast')).toContainText('Extension installed');
  await page.getByRole('button', { name: 'Rich probe plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  await expect(page.getByLabel('Package states')).toContainText('fixture.rich-probe:active');
  await page.getByRole('button', { name: 'Back to Plugins', exact: true }).click();
}

test('installed ZIP renderer replaces only presentation, routes actions and clears on disable', async ({ page }) => {
  await installRenderer(page);
  const rich = page.locator('.bb-chat-msg-card [data-plugin-render]');
  await expect(rich).toContainText('Rich selected source');
  await expect(page.getByLabel('Original source')).toHaveText('Selected source');
  expect(await rich.locator('.probe').evaluate((node) => getComputedStyle(node).color)).toBe('rgb(1, 2, 3)');
  await page.getByRole('button', { name: 'Inspect rich', exact: true }).click();
  await expect(page.getByText('Owned action received', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => Boolean(window.richExecuted))).toBe(false);
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  await page.getByRole('switch', { name: 'Toggle Rich probe', exact: true }).click();
  await expect(rich).toHaveCount(0);
  await expect(page.locator('.bb-chat-msg-card')).toContainText('Selected source');
});

test('invalid installed rich CSS falls back to the existing native message decorator', async ({ page }) => {
  await installRenderer(page, { css: '.probe { position:fixed; }' });
  await expect(page.locator('.bb-chat-msg-card')).toContainText('Selected source');
  await expect(page.locator('.bb-chat-msg-card [data-plugin-render]')).toHaveCount(0);
  await expect(page.getByLabel('Package states')).toContainText('fixture.rich-probe:active');
});

for (const width of [1100, 390]) for (const mode of ['append', 'prepend']) {
  test(`installed ${mode} widget preserves native Markdown and scoped CSS at width ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await installRenderer(page, { mode, alias: mode === 'prepend', markdown: true,
      css: '.probe{background:linear-gradient(90deg, red, blue);position:relative;box-shadow:0 2px 4px rgba(0,0,0,.2);transform:translateX(0px);transition:transform 200ms ease;color:rgb(1,2,3)} p{color:rgb(4,5,6)} button:active{transform:scale(.95)}' });
    const card = page.locator('.bb-chat-msg-card'); const rich = card.locator('[data-plugin-render]');
    await expect(rich).toContainText('Rich selected source');
    await expect(card.locator('strong')).toHaveText('Selected source');
    await expect(card.getByText('- Native list item', { exact: true })).toBeVisible();
    const before = await rich.evaluate((element) => Boolean(element.compareDocumentPosition(
      element.closest('.bb-chat-msg-card').querySelector('strong')) & Node.DOCUMENT_POSITION_FOLLOWING));
    expect(before).toBe(mode === 'prepend');
    await expect(rich.locator('.probe')).toHaveCSS('position', 'relative');
    await expect(rich.locator('.probe')).toHaveCSS('color', 'rgb(1, 2, 3)');
    expect(await rich.locator('.probe').evaluate((element) => getComputedStyle(element).backgroundImage)).toContain('linear-gradient');
    expect(await card.locator('strong').evaluate((element) => getComputedStyle(element).color)).not.toBe('rgb(4, 5, 6)');
    await expect(page.getByLabel('Original source')).toHaveText(/\*\*Selected source\*\*\s+- Native list item/);
    await page.getByRole('button', { name: 'Inspect rich', exact: true }).click();
    await expect(page.getByText('Owned action received', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Edit selected source', exact: true }).click();
    await expect(rich).toHaveCount(0); await expect(card).toContainText('Edited source');
  });
}

test('installed renderer carries more than 64 KiB of HTML over private RPC', async ({ page }) => {
  await installRenderer(page, { mode: 'append', html: '<p class="probe">Large widget ' + 'x'.repeat(80 * 1024) + '</p>' });
  const rich = page.locator('.bb-chat-msg-card [data-plugin-render]');
  await expect(rich.locator('.probe')).toBeVisible();
  expect(await rich.locator('.probe').evaluate((element) => element.textContent.length)).toBeGreaterThan(80 * 1024);
  await expect(page.getByLabel('Original source')).toHaveText('Selected source');
});

test('editing a message during installed rendering cancels late rich output', async ({ page }) => {
  await installRenderer(page, { delay: 500 });
  await page.getByRole('button', { name: 'Edit selected source', exact: true }).click();
  await expect(page.getByLabel('Original source')).toHaveText('Edited source');
  await expect(page.locator('.bb-chat-msg-card')).toContainText('Edited source');
  await expect(page.locator('.bb-chat-msg-card [data-plugin-render]')).toHaveCount(0);
});

test('installed Message Island has opaque isolation, interactive state and source-bound cleanup', async ({ page }) => {
  await installRenderer(page, { island: true });
  const frame = page.locator('iframe[title="Plugin message island"]');
  await expect(frame).toHaveCount(1);
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
  const button = page.frameLocator('iframe[title="Plugin message island"]').getByRole('button', { name: 'Island inspect' });
  await button.click();
  await expect(page.frameLocator('iframe[title="Plugin message island"]').getByRole('button')).toHaveText('Selected source:probe');
  expect(await frame.evaluate((node) => { try { return node.contentWindow.document !== null; } catch { return false; } })).toBe(false);
  await expect(page.getByLabel('Original source')).toHaveText('Selected source');
  await page.getByRole('button', { name: 'Edit selected source', exact: true }).click();
  await expect(frame).toHaveCount(0);
  await expect(page.locator('.bb-chat-msg-card')).toContainText('Edited source');
});

test('installed Message Island closes together with rich view on disable', async ({ page }) => {
  await installRenderer(page, { island: true });
  const frame = page.locator('iframe[title="Plugin message island"]');
  await expect(page.frameLocator('iframe[title="Plugin message island"]').getByRole('button')).toBeVisible();
  await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
  await page.getByRole('switch', { name: 'Toggle Rich probe', exact: true }).click();
  await expect(frame).toHaveCount(0);
  await expect(page.locator('.bb-chat-msg-card')).toContainText('Selected source');
});

test('installed island client failure preserves HTML fallback and the independent action handler', async ({ page }) => {
  await installRenderer(page, { island: true, clientFault: true });
  const rich = page.locator('.bb-chat-msg-card [data-plugin-render]');
  await expect(rich).toContainText('Rich selected source');
  await expect(page.locator('iframe[title="Plugin message island"]')).toHaveCount(0);
  await expect(page.getByLabel('Package states')).toContainText('fixture.rich-probe:active');
  await page.getByRole('button', { name: 'Inspect rich', exact: true }).click();
  await expect(page.getByText('Owned action received', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Original source')).toHaveText('Selected source');
});

test('unmount during installed island startup closes the old frame and remount creates a fresh view', async ({ page }) => {
  await installRenderer(page, { island: true, clientDelay: 500 });
  const frame = page.locator('iframe[title="Plugin message island"]');
  await expect(frame).toHaveCount(1);
  const token = await page.locator('.bb-chat-msg-card [data-plugin-render]').getAttribute('data-plugin-render');
  await page.getByRole('button', { name: 'Toggle selected message', exact: true }).click();
  await expect(frame).toHaveCount(0);
  await expect(page.getByLabel('Package states')).toContainText('fixture.rich-probe:active');
  await page.getByRole('button', { name: 'Toggle selected message', exact: true }).click();
  await expect(page.frameLocator('iframe[title="Plugin message island"]').getByRole('button')).toHaveText('Island inspect');
  expect(await page.locator('.bb-chat-msg-card [data-plugin-render]').getAttribute('data-plugin-render')).not.toBe(token);
});

test('settings session cannot consume the handler renderer or close an active island', async ({ page }) => {
  await installRenderer(page, { island: true });
  const frame = page.locator('iframe[title="Plugin message island"]');
  await expect(page.frameLocator('iframe[title="Plugin message island"]').getByRole('button')).toHaveText('Island inspect');
  const token = await page.locator('.bb-chat-msg-card [data-plugin-render]').getAttribute('data-plugin-render');
  await page.getByRole('button', { name: 'Rich probe plugin', exact: true }).click();
  await expect(page.locator('iframe[title="Plugin panel"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Back to Plugins', exact: true }).click();
  await expect(frame).toHaveCount(1);
  expect(await page.locator('.bb-chat-msg-card [data-plugin-render]').getAttribute('data-plugin-render')).toBe(token);
});