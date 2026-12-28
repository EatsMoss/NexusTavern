import fs from 'node:fs/promises';

const diagnostics = new WeakMap();

/** Synthetic fixture diagnostics only: no screenshots, traces, provider or owner data. */
export function observeFixture(page) {
  const events = [];
  diagnostics.set(page, events);
  const record = (type, detail) => {
    if (events.length === 150) events.shift();
    events.push({ time: Date.now(), type, detail });
  };
  page.on('console', (message) => {
    if (message.type() === 'error' || message.text().startsWith('[vite]')) record('console', message.text());
  });
  page.on('pageerror', (error) => record('pageerror', error.message));
  page.on('requestfailed', (request) => record('requestfailed', { url: request.url(), error: request.failure()?.errorText }));
  page.on('response', (response) => {
    if (response.status() >= 400 || response.request().resourceType() === 'script') {
      record('response', { url: response.url(), status: response.status() });
    }
  });
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) record('navigation', frame.url());
  });
  page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => record('hmr', String(payload))));
}

export async function attachFixtureFailure(page, testInfo) {
  if (testInfo.status === testInfo.expectedStatus) return;
  const document = await page.evaluate(() => ({ url: globalThis.location.href, title: globalThis.document.title,
    readyState: globalThis.document.readyState, html: globalThis.document.body?.outerHTML.slice(0, 12000),
    scripts: [...globalThis.document.scripts].map((script) => script.src),
    resources: globalThis.performance.getEntriesByType('resource').map(({ name, duration, responseEnd }) => ({ name, duration, responseEnd })),
  })).catch(() => ({ unavailable: true }));
  const file = testInfo.outputPath('fixture-load.json');
  await fs.mkdir(testInfo.outputDir, { recursive: true });
  await fs.writeFile(file, JSON.stringify({ ...document, events: diagnostics.get(page) }, null, 2));
  await testInfo.attach('fixture-load-text', { path: file, contentType: 'application/json' });
}
