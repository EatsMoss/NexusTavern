import { test, expect } from './test.js';

for (const width of [1200, 390]) test(`web mode cycles with keyboard and collapses with all generation toggles at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 });
  await page.goto('/?fixture=web-fetch');
  await expect(page.getByRole('button', { name: 'Web: Off', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show generation toggles' }).click();
  const off = page.getByRole('button', { name: 'Web: Off', exact: true });
  await off.focus(); await off.press('Enter');
  await expect(page.getByRole('button', { name: 'Web: Native', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Web: Native', exact: true }).press('Space');
  await expect(page.getByRole('button', { name: 'Web: Web Fetch', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Web mode data')).toHaveText('{"enable_web_search":false,"web_search_mode":"custom"}');
  await page.getByRole('button', { name: 'Hide generation toggles' }).click();
  await expect(page.getByRole('button', { name: 'Web: Web Fetch', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show generation toggles' }).click();
  await page.getByRole('button', { name: 'Web: Web Fetch', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Web: Off', exact: true })).toHaveAttribute('aria-pressed', 'false');
});

test('reading, clickable source and failure are inside the reasoning surface without model thoughts', async ({ page }) => {
  await page.goto('/?fixture=web-fetch');
  await page.getByRole('button', { name: 'Read fixture source' }).click();
  await page.getByRole('button', { name: 'Reading information on example.org…', exact: true }).click();
  await expect(page.getByRole('log', { name: 'Web reading actions' })).toContainText('Reading page…');
  await page.getByRole('button', { name: 'Finish fixture source' }).click();
  const source = page.getByRole('link', { name: 'Fixture source' });
  await expect(source).toHaveAttribute('href', 'https://example.org/source');
  await expect(source).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.getByRole('log')).toContainText('(truncated)');
  await page.getByRole('button', { name: 'Fail fixture source' }).click();
  await expect(page.getByRole('log')).toContainText('Unable to read this page.');
  await expect(page.getByRole('link', { name: 'Fixture source' })).toHaveCount(0);
});

for (const width of [1200, 390]) test(`Tools pauses Web Fetch but not Native and preserves selected mode at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 });
  await page.goto('/?fixture=web-fetch');
  await page.getByRole('button', { name: 'Show generation toggles' }).click();
  const tools = page.getByRole('button', { name: 'Tools', exact: true });
  await tools.click();
  await expect(tools).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Web: Off', exact: true }).click();
  const native = page.getByRole('button', { name: 'Web: Native', exact: true });
  await expect(native).toHaveAttribute('aria-pressed', 'true');
  await native.press('Space');
  const paused = page.getByRole('button', { name: 'Web: Web Fetch (Tools Off)', exact: true });
  await expect(paused).toHaveAttribute('aria-pressed', 'false');
  await expect(paused).toBeEnabled();
  const data = page.getByLabel('Web mode data');
  await expect(data).toHaveText('{"enable_web_search":false,"web_search_mode":"custom"}');
  await tools.press('Enter');
  await expect(page.getByRole('button', { name: 'Web: Web Fetch', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(data).toHaveText('{"enable_web_search":false,"web_search_mode":"custom"}');
  await tools.click();
  await expect(paused).toHaveAttribute('aria-pressed', 'false');
  await paused.press('Enter');
  await expect(page.getByRole('button', { name: 'Web: Off', exact: true })).toHaveAttribute('aria-pressed', 'false');
});

for (const body of ['', 'Partial answer', '<div>Partial HTML answer</div>']) test(`web reading uses only the reasoning indicator with ${body || 'empty answer'}`, async ({ page }) => {
  await page.goto(`/?fixture=web-fetch&body=${encodeURIComponent(body)}`);
  await page.getByRole('button', { name: 'Read fixture source' }).click();
  const heading = page.getByRole('button', { name: 'Reading information on example.org…', exact: true });
  await expect(heading).toBeVisible();
  await expect(heading).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.bb-recap-box__live-heading')).toHaveText('Reading information on example.org…');
  await expect(page.locator('.bb-message-decorator .bb-typing-dots')).toHaveCount(0);
  await expect(page.locator('.bb-message-decorator')).not.toContainText('Generating response');
  await page.getByRole('button', { name: 'Read next fixture source' }).click();
  await expect(page.getByRole('button', { name: 'Reading information on ru.wikipedia.org…', exact: true })).toBeVisible();
  await expect(page.locator('.bb-message-decorator .bb-typing-dots')).toHaveCount(0);
});

test('stream reading stays with committed answer and rejects wrong generation IDs', async ({ page }) => {
  await page.route('**/api/hub/generate', async (route) => {
    const requestId = route.request().postDataJSON().requestId;
    const events = [
      { type: 'web_fetch', requestId: 'other', callId: 'wrong', status: 'success', url: 'https://example.org/wrong', title: 'Wrong source' },
      { type: 'web_fetch', requestId, callId: 'one', status: 'reading', url: 'https://example.org/source' },
      { type: 'web_fetch', requestId, callId: 'one', status: 'success', url: 'https://example.org/source', title: 'Current source' },
      { type: 'done', text: 'Answer', message: { mes: 'Answer' } },
    ];
    await route.fulfill({ contentType: 'text/event-stream', body: events.map((event, index) => `data: ${JSON.stringify({ ...event, _seq: index + 1 })}\n\n`).join('') + 'data: [DONE]\n\n' });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start fixture generation' }).click();
  await expect(page.getByLabel('Fixture messages')).toContainText('Current source');
  await expect(page.getByLabel('Fixture messages')).not.toContainText('Wrong source');
  await page.getByRole('button', { name: 'Reasoning and source reading finished.', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Current source' })).toHaveAttribute('href', 'https://example.org/source');
});

for (const streaming of [true, false]) test(`collapsed source heading survives completed fetch with streaming=${streaming}`, async ({ page }) => {
  await page.goto(`/?fixture=web-fetch&stream=${streaming}&thoughts=Thinking`);
  await page.getByRole('button', { name: 'Read fixture source' }).click();
  await expect(page.getByRole('button', { name: 'Reading information on example.org…', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Finish fixture source' }).click();
  await expect(page.getByRole('button', { name: streaming ? 'Read page: Fixture source' : 'Reasoning and source reading finished.', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Finish untitled fixture source' }).click();
  await expect(page.getByRole('button', { name: streaming ? 'Read page: example.org' : 'Reasoning and source reading finished.', exact: true })).toBeVisible();
  await expect(page.locator('.bb-message-decorator')).not.toContainText('Reasoning and sources');
  await page.getByRole('button', { name: 'Fail fixture source' }).click();
  await expect(page.getByRole('button', { name: streaming ? 'Unable to read page.' : 'Reasoning and source reading finished.', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Finish fixture generation' }).click();
  await expect(page.getByRole('button', { name: 'Reasoning and source reading finished.', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.bb-message-decorator')).not.toContainText(/[\u0400-\u04ff]/);
});

test('reasoning without source reading finishes with the English reasoning label', async ({ page }) => {
  await page.goto('/?fixture=web-fetch&stream=true&thoughts=Thinking');
  await page.getByRole('button', { name: 'Finish fixture generation' }).click();
  await expect(page.getByRole('button', { name: 'Reasoning finished.', exact: true })).toHaveAttribute('aria-expanded', 'false');
});

for (const thoughts of ['', 'Thinking']) test(`successful source reading finishes only after generation completes, thoughts=${Boolean(thoughts)}`, async ({ page }) => {
  await page.goto(`/?fixture=web-fetch&stream=true&thoughts=${thoughts}`);
  await page.getByRole('button', { name: 'Read fixture source' }).click();
  await page.getByRole('button', { name: 'Finish fixture source' }).click();
  await expect(page.getByRole('button', { name: 'Read page: Fixture source', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reasoning and source reading finished.', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Finish fixture generation' }).click();
  await expect(page.getByRole('button', { name: 'Reasoning and source reading finished.', exact: true })).toHaveAttribute('aria-expanded', 'false');
});