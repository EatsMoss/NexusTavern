import { test, expect } from './test.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(({ page }) => {
  observeFixture(page);
  page.on('pageerror', (error) => { throw error; });
});
test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

test('browser fixture uses private optimized React in development and exercises StrictMode replay', async ({ page }) => {
  const scripts = [];
  page.on('request', (request) => { if (request.resourceType() === 'script') scripts.push(request.url()); });
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
    const element = globalThis.document.createElement('div'); globalThis.document.body.append(element);
    const root = createRoot(element);
    const events = [];
    function Probe() {
      React.useEffect(() => { events.push('mount'); return () => { events.push('cleanup'); }; }, []);
      return React.createElement('output', null, 'StrictMode fixture');
    }
    try {
      await React.act(async () => { root.render(React.createElement(React.StrictMode, null, React.createElement(Probe))); });
      return { events: [...events], text: element.textContent };
    } finally { await React.act(async () => root.unmount()); element.remove(); }
  });
  expect(result).toEqual({ events: ['mount', 'cleanup', 'mount'], text: 'StrictMode fixture' });
  expect(scripts.some((url) => /\/node_modules\/\.vite-browser-[^/]+\/deps\//.test(url))).toBe(true);
  expect(scripts.some((url) => url.includes('/node_modules/.vite/deps/'))).toBe(false);
});

test('manager fixture loads after adjacent fixtures without an unsolicited navigation', async ({ page }) => {
  await page.route('**/api/plugins/policy', (route) => route.fulfill({ json: { ok: true, canManage: true,
    policy: { version: 1, safeMode: false, revision: 0 } } }));
  const navigations = [];
  const reloads = [];
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations.push(frame.url()); });
  page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => {
    if (String(payload).includes('full-reload')) reloads.push(String(payload));
  }));
  for (const neighbor of ['plugin-contributions', 'plugin-document']) {
    await page.goto(`/?fixture=${neighbor}`);
    await page.goto('/?fixture=plugin-manager');
    await expect(page.getByLabel('Manager connection')).toHaveText('connected');
    await page.getByRole('button', { name: 'Manage plugins', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Manage plugins', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Managed worker plugin', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Manage plugins', exact: true })).toContainText('Managed worker');
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Enable plugin', exact: true })).toBeEnabled();
    await expect(page.getByLabel('Managed state')).toHaveText('disabled');
  }
  expect(navigations).toHaveLength(4);
  expect(reloads).toEqual([]);
});
