import { test, expect } from '@playwright/test';

async function open(page) {
  await page.goto('/?fixture=plugin-document');
  await page.getByRole('button', { name: 'Accept document risks and enable' }).click();
  await expect(page.getByLabel('Plugin state')).toHaveText('active');
  const frame = page.frameLocator('iframe[title="Plugin panel"]');
  await expect(frame.getByLabel('Scene note', { exact: true })).toBeEnabled();
  return frame;
}
test('document execution is explicit; ordinary fixture has no plugin panel', async ({ page }) => {
  await page.goto('/?fixture=plugin-document'); await expect(page.locator('iframe[title="Plugin panel"]')).toHaveCount(0);
  await page.goto('/?fixture=chat'); await expect(page.locator('iframe[title="Plugin panel"]')).toHaveCount(0);
});
test('full React panel saves notes and compact setting across disable and reload', async ({ page }) => {
  let panel = await open(page);
  const text = 'Scene ' + Date.now(); await panel.getByLabel('Scene note', { exact: true }).fill(text);
  await panel.getByRole('button', { name: 'Save note' }).click(); await expect(panel.getByRole('status')).toHaveText('Saved');
  const setting = panel.getByRole('switch', { name: 'Compact layout' }); const previous = await setting.getAttribute('aria-checked');
  await setting.click(); await expect(panel.getByRole('status')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Disable plugin', exact: true }).click(); await expect(page.locator('iframe[title="Plugin panel"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Enable plugin', exact: true }).click();
  panel = page.frameLocator('iframe[title="Plugin panel"]'); await expect(panel.getByLabel('Scene note', { exact: true })).toHaveValue(text);
  await expect(panel.getByRole('switch', { name: 'Compact layout' })).toHaveAttribute('aria-checked', String(previous !== 'true'));
  await page.reload(); await page.getByRole('button', { name: 'Accept document risks and enable' }).click();
  await expect(page.frameLocator('iframe[title="Plugin panel"]').getByLabel('Scene note', { exact: true })).toHaveValue(text);
});
test('minimal global note does not depend on selected chat', async ({ page }) => {
  const panel = await open(page); const text = 'First ' + Date.now();
  await panel.getByLabel('Scene note', { exact: true }).fill(text); await panel.getByRole('button', { name: 'Save note' }).click();
  await expect(panel.getByRole('status')).toHaveText('Saved'); await page.getByRole('button', { name: 'Switch synthetic chat' }).click();
  await expect(panel.getByLabel('Scene note', { exact: true })).toBeEnabled();
  await expect(panel.getByLabel('Scene note', { exact: true })).toHaveValue(text);
});
test('minimal test plugin has no generation commands', async ({ page }) => {
  const panel = await open(page);
  await expect(panel.getByRole('button', { name: 'Stop generation', exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Stop requests')).toHaveText('0');
});
test('host theme changes reach document and custom CSS cannot affect host', async ({ page }) => {
  const panel = await open(page); const child = page.frames().find((frame) => frame.parentFrame());
  const before = await child.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect.poll(() => child.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  expect(await child.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe(before);
  await child.evaluate(() => { const style = document.createElement('style'); style.textContent = 'button { visibility:hidden }'; document.head.append(style); });
  await expect(page.getByRole('button', { name: 'Other area 0' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
});
test('minimal settings are visible without an extra dialog', async ({ page }) => {
  const panel = await open(page);
  await expect(panel.getByRole('region', { name: 'Scene Notes settings' })).toBeVisible();
  await expect(panel.getByRole('switch', { name: 'Compact layout' })).toBeEnabled();
  await expect(panel.getByRole('dialog')).toHaveCount(0);
});
test('mobile panel fits viewport; reduced motion and keyboard save work', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ reducedMotion: 'reduce' });
  const panel = await open(page); const child = page.frames().find((frame) => frame.parentFrame());
  await expect.poll(() => child.evaluate(() => document.documentElement.dataset.reducedMotion)).toBe('true');
  expect(await child.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await panel.getByLabel('Scene note', { exact: true }).fill('Keyboard save'); await page.keyboard.press('Control+s');
  await expect(panel.getByRole('status')).toHaveText('Saved');
});
test('revoke and safe mode remove panel; ordinary neighboring area stays usable', async ({ page }) => {
  await open(page); await page.getByRole('button', { name: 'Revoke permissions' }).click();
  await expect(page.locator('iframe[title="Plugin panel"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Other area 0' }).click(); await expect(page.getByRole('button', { name: 'Other area 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Reload package' }).click(); await expect(page.getByLabel('Plugin state')).toHaveText('active');
  await page.getByRole('button', { name: 'Toggle safe mode' }).click(); await expect(page.locator('iframe[title="Plugin panel"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Toggle safe mode' }).click(); await expect(page.getByLabel('Plugin state')).toHaveText('disabled');
});
test('opaque document cannot access parent DOM/storage or host-origin API', async ({ page }) => {
  await open(page); const child = page.frames().find((frame) => frame.parentFrame());
  const result = await child.evaluate(async () => {
    const data = {}; for (const [key, read] of [['parent', () => parent.document.body], ['storage', () => localStorage.length], ['cookie', () => document.cookie]]) {
      try { read(); data[key] = 'allowed'; } catch { data[key] = 'denied'; }
    }
    try { await fetch('http://127.0.0.1:4317/api/secrets'); data.network = 'allowed'; } catch { data.network = 'denied'; }
    return data;
  });
  expect(result).toEqual({ parent: 'denied', storage: 'denied', cookie: 'denied', network: 'denied' });
});
test('document CSP blocks image/CSS network, forms and nested workers', async ({ page }) => {
  await open(page); const child = page.frames().find((frame) => frame.parentFrame());
  const result = await child.evaluate(async () => {
    const violations = []; let workerDenied = false;
    document.addEventListener('securitypolicyviolation', (event) => violations.push(event.effectiveDirective));
    const img = document.createElement('img'); img.src = 'https://example.invalid/leak'; document.body.append(img);
    const style = document.createElement('style'); style.textContent = '@import url(https://example.invalid/style); body { background-image:url(https://example.invalid/css) }'; document.head.append(style);
    const form = document.createElement('form'); form.action = 'https://example.invalid/form'; document.body.append(form); form.submit();
    const url = URL.createObjectURL(new Blob(['postMessage("unexpected")'], { type: 'text/javascript' }));
    const worker = new Worker(url);
    worker.onerror = (event) => { event.preventDefault(); workerDenied = true; }; worker.onmessage = () => { workerDenied = false; };
    await new Promise((resolve) => setTimeout(resolve, 300)); worker.terminate(); URL.revokeObjectURL(url);
    return { violations, workerDenied, url: location.href };
  });
  expect(result.violations).toEqual(expect.arrayContaining(['img-src', 'style-src-elem', 'worker-src']));
  expect(result.workerDenied).toBe(true); expect(result.url).toBe('about:srcdoc');
  // sandbox without allow-forms blocks submission before a form-action violation is needed.
  await expect(page.locator('iframe[title="Plugin panel"]')).toHaveAttribute('sandbox', 'allow-scripts');
});
test('replacing document package terminates old panel without overlapping React roots', async ({ page }) => {
  await open(page);
  for (let index = 0; index < 3; index += 1) {
    await page.getByRole('button', { name: 'Reload package' }).click(); await expect(page.getByLabel('Plugin state')).toHaveText('active');
    await expect(page.locator('iframe[title="Plugin panel"]')).toHaveCount(1);
  }
});
test('activation failure is isolated and fixed diagnostics never expose plugin exception text', async ({ page }) => {
  await page.route('**/fixture/package', async (route) => {
    const response = await route.fetch(); const pack = await response.json();
    pack.source = 'export function activate(){throw new Error("PRIVATE_PLUGIN_EXCEPTION")}'; pack.css = '';
    await route.fulfill({ response, json: pack });
  });
  await page.goto('/?fixture=plugin-document'); await page.getByRole('button', { name: 'Accept document risks and enable' }).click();
  await expect(page.getByRole('alert')).toContainText('PLUGIN_');
  await expect(page.locator('iframe[title="Plugin panel"]')).toHaveCount(0);
  await expect(page.getByRole('alert')).not.toContainText('PRIVATE_PLUGIN_EXCEPTION');
  await page.getByRole('button', { name: 'Other area 0' }).click(); await expect(page.getByRole('button', { name: 'Other area 1' })).toBeVisible();
});
test('self-navigation remains a documented outbound-request risk and old ports are terminated', async ({ page }) => {
  let outbound = false;
  await page.route('https://example.invalid/navigation-risk', async (route) => { outbound = true; await route.fulfill({ contentType: 'text/html', body: '<p>Synthetic navigation</p>' }); });
  await page.route('**/fixture/package', async (route) => {
    const response = await route.fetch(); const pack = await response.json();
    pack.source = 'export function activate(api,element){element.textContent="Navigation test";setTimeout(()=>{location.href="https://example.invalid/navigation-risk"},150)}'; pack.css = '';
    await route.fulfill({ response, json: pack });
  });
  await page.goto('/?fixture=plugin-document'); await page.getByRole('button', { name: 'Accept document risks and enable' }).click();
  await expect.poll(() => outbound).toBe(true); await expect(page.locator('iframe[title="Plugin panel"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Other area 0' }).click(); await expect(page.getByRole('button', { name: 'Other area 1' })).toBeVisible();
});
