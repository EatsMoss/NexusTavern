import { test, expect } from './test.js';

for (const width of [1440, 360]) {
  for (const state of ['idle', 'ready']) {
    test(`embedding status has equal divider spacing when ${state} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.route('**/api/worlds/Book/embedding-status', (route) => route.fulfill({
        json: { ok: true, state, indexedChunks: state === 'ready' ? 10 : 0, totalChunks: 10 },
      }));
      await page.goto('/?fixture=compact-cards');
      await page.evaluate(async () => {
        const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
        const { JournalBookView } = await import('/src/features/worlds/JournalBookView.jsx');
        await import('/src/features/worlds/JournalTomePanel.css');
        const container = globalThis.document.createElement('section');
        container.setAttribute('aria-label', 'Embedding spacing fixture');
        container.style.height = '800px';
        globalThis.document.body.append(container);
        createRoot(container).render(React.createElement(JournalBookView, {
          bookDoc: { name: 'Book', entries: [] },
        }));
      });
      const status = page.getByRole('region', { name: 'Embedding spacing fixture' })
        .getByRole('status', { name: 'Lorebook embedding status' });
      await expect(status).toHaveClass(`bb-journal-index is-${state}`);
      const spacing = await status.evaluate((node) => {
        const above = node.previousElementSibling.getBoundingClientRect();
        const below = node.parentElement.nextElementSibling.getBoundingClientRect();
        const rect = node.getBoundingClientRect();
        const button = node.querySelector('.bb-journal-index__btn').getBoundingClientRect();
        const style = globalThis.getComputedStyle(node);
        return {
          above: rect.top - above.bottom,
          below: below.top - rect.bottom,
          contentAbove: button.top - above.bottom,
          contentBelow: below.top - button.bottom,
          paddingTop: style.paddingTop,
          paddingBottom: style.paddingBottom,
        };
      });
      expect(spacing.above).toBeGreaterThan(0);
      expect(Math.abs(spacing.above - spacing.below)).toBeLessThan(1);
      expect(Math.abs(spacing.contentAbove - spacing.contentBelow)).toBeLessThan(1);
      expect(spacing.paddingTop).toBe(spacing.paddingBottom);
    });
  }
}

for (const width of [1440, 360]) test(`embedding summary is vertically centered at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.route('**/api/worlds/Synthetic%20book/embedding-status', (route) => route.fulfill({ json: {
    ok: true, state: 'ready', indexedChunks: 2438, totalChunks: 2438,
  } }));
  await page.goto('/?fixture=journal-retrieval');
  const status = page.getByRole('status', { name: 'Lorebook embedding status' });
  await expect(status).toContainText('2438 / 2438');
  const centers = await status.evaluate((node) => {
    const center = (selector) => {
      const rect = node.querySelector(selector).getBoundingClientRect();
      return rect.top + rect.height / 2;
    };
    return ['.bb-journal-index__summary', '.bb-journal-index__label', '.bb-journal-index__progress', '.bb-journal-index__btn'].map(center);
  });
  for (const center of centers.slice(1)) expect(Math.abs(center - centers[0])).toBeLessThan(1);
});

test('opened book reads status and only explicit click starts indexing, then shows Ready', async ({ page }) => {
  let state = 'idle'; let posts = 0;
  await page.route('**/api/worlds/retrieval-status', (route) => route.fulfill({ json: {
    ok: true, state, books: [{ name: 'Synthetic book', state, indexedChunks: state === 'ready' ? 10 : 4, totalChunks: 10 }],
  } }));
  await page.route('**/api/worlds/Synthetic%20book/embedding-status', (route) => {
    expect(route.request().method()).toBe('GET');
    return route.fulfill({ json: { ok: true, state, indexedChunks: state === 'ready' ? 10 : 4, totalChunks: 10,
      indexedBatches: state === 'ready' ? 2 : 0, totalBatches: state === 'idle' ? null : 2 } });
  });
  await page.route('**/api/worlds/Synthetic%20book/embedding-index', (route) => {
    expect(route.request().method()).toBe('POST'); posts += 1; state = 'indexing';
    return route.fulfill({ status: 202, json: { ok: true, state, indexedChunks: 4, totalChunks: 10, indexedBatches: 0, totalBatches: 2 } });
  });
  await page.goto('/?fixture=journal-retrieval');
  const status = page.getByRole('status', { name: 'Lorebook embedding status' });
  await expect(status).toContainText('Not fully indexed'); expect(posts).toBe(0);
  await expect(status).toContainText('4 / 10 passages');
  await status.getByRole('button', { name: 'Index lorebook' }).click();
  await expect(status).toContainText('Indexing'); expect(posts).toBe(1);
  await expect(status).toContainText('0 / 2 batches');
  await expect(status.getByRole('button', { name: 'Indexing…' })).toBeDisabled();
  await page.waitForTimeout(1200);
  state = 'ready';
  await expect(status).toContainText('10 / 10 passages', { timeout: 6500 });
  await expect(status).toContainText('2 / 2 batches');
  await expect(status.getByRole('button', { name: 'Indexed', exact: true })).toBeDisabled();
  expect(posts).toBe(1);
  await expect(page.locator('.bb-toast--success')).toContainText('Lorebook indexed');
});

test('app observer notifies error once and completion even after closing the book', async ({ page }) => {
  let state = 'indexing'; let calls = 0;
  await page.route('**/api/worlds/retrieval-status', (route) => {
    calls += 1;
    return route.fulfill({ json: { ok: true, state, lastError: state === 'degraded' ? 'Rate limited; retry later.' : '',
      books: [{ name: 'Synthetic book', state, indexedChunks: state === 'ready' ? 10 : 4, totalChunks: 10,
        lastError: state === 'degraded' ? 'Rate limited; retry later.' : '' }] } });
  });
  await page.goto('/?fixture=journal-retrieval');
  await expect.poll(() => calls).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Toggle opened book' }).click();
  state = 'degraded';
  const error = page.locator('.bb-toast--error').filter({ hasText: 'Lorebook embedding error' });
  await expect(error).toContainText('Synthetic book: Rate limited');
  await error.hover();
  await page.waitForTimeout(2200);
  await expect(error).toHaveCount(1);
  await expect(error.locator('.bb-toast__repeat')).toHaveCount(0);
  state = 'ready';
  await expect(page.locator('.bb-toast--success')).toContainText('Synthetic book: 10 / 10');
});

test('fast completed runs and provider query errors notify without waiting for an indexing poll', async ({ page }) => {
  let books = []; let lastError = ''; let calls = 0;
  await page.route('**/api/worlds/retrieval-status', (route) => {
    calls += 1;
    return route.fulfill({ json: { ok: true, state: lastError ? 'degraded' : 'ready', books, lastError } });
  });
  await page.goto('/?fixture=journal-retrieval');
  await expect.poll(() => calls).toBeGreaterThan(0);
  books = [{ name: 'Fast book', state: 'ready', runId: 'new-run', startedAt: Date.now(), indexedChunks: 2, totalChunks: 2 }];
  const success = page.locator('.bb-toast--success');
  await expect(success).toContainText('Fast book: 2 / 2');
  await success.hover();
  await page.waitForTimeout(2200);
  await expect(success.locator('.bb-toast__repeat')).toHaveCount(0);
  lastError = 'Embedding query failed; using BM25/Router.';
  await expect(page.locator('.bb-toast--error')).toContainText(lastError);
});

test('already ready books do not emit success and POST failures emit an error toast', async ({ page }) => {
  await page.route('**/api/worlds/retrieval-status', (route) => route.fulfill({ json: { ok: true, state: 'ready',
    books: [{ name: 'Old ready book', state: 'ready', runId: 'old', startedAt: 1, indexedChunks: 10, totalChunks: 10 }] } }));
  await page.route('**/api/worlds/Synthetic%20book/embedding-status', (route) => route.fulfill({ json: {
    ok: true, state: 'idle', indexedChunks: 0, totalChunks: 10 } }));
  await page.route('**/api/worlds/Synthetic%20book/embedding-index', (route) => route.fulfill({ status: 500, json: { error: 'failure' } }));
  await page.goto('/?fixture=journal-retrieval');
  await page.getByRole('button', { name: 'Index lorebook', exact: true }).click();
  await expect(page.locator('.bb-toast--error')).toContainText('Could not start embedding indexing');
  await expect(page.locator('.bb-toast--success')).toHaveCount(0);
});

test('disabled and cooldown statuses prevent provider starts and show guidance', async ({ page }) => {
  let state = 'disabled'; let posts = 0;
  await page.route('**/api/worlds/Synthetic%20book/embedding-status', (route) => route.fulfill({ json: {
    ok: true, state, indexedChunks: 0, totalChunks: 10, retryAt: Date.now() + 60000,
    lastError: state === 'degraded' ? 'Rate limited; wait before retry.' : '' } }));
  await page.route('**/api/worlds/Synthetic%20book/embedding-index', (route) => {
    posts += 1; return route.fulfill({ status: 500, json: {} });
  });
  await page.goto('/?fixture=journal-retrieval');
  const status = page.getByRole('status', { name: 'Lorebook embedding status' });
  await expect(status).toContainText('Embeddings disabled');
  await expect(status.getByRole('button', { name: 'Index lorebook' })).toBeDisabled();
  await expect(status).not.toContainText('Indexing privacy & cost');
  state = 'degraded';
  await expect(status).toContainText('Rate limited', { timeout: 6500 });
  await expect(status.getByRole('button', { name: 'Index lorebook' })).toBeDisabled();
  expect(posts).toBe(0);
});

test('idle status failures and zero-batch cache hits do not emit spurious toasts', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/worlds/retrieval-status', (route) => {
    calls += 1;
    if (calls <= 4) return route.fulfill({ status: 500, json: { error: 'dev server restarting' } });
    return route.fulfill({ json: {
      ok: true, state: 'ready',
      books: [{ name: 'Cached book', state: 'ready', runId: 'cache-hit', startedAt: Date.now(),
        indexedChunks: 10, totalChunks: 10, indexedBatches: 0, totalBatches: 0 }],
    } });
  });
  await page.goto('/?fixture=journal-retrieval');
  await expect.poll(() => calls, { timeout: 7000 }).toBeGreaterThanOrEqual(6);
  await expect(page.locator('.bb-toast')).toHaveCount(0);
});

test('persistent status failures while indexing is active emit unavailable toast after threshold', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/worlds/retrieval-status', (route) => {
    calls += 1;
    if (calls === 1) return route.fulfill({ json: {
      ok: true, state: 'indexing',
      books: [{ name: 'Synthetic book', state: 'indexing', indexedChunks: 2, totalChunks: 10, totalBatches: 2 }],
    } });
    return route.fulfill({ status: 500, json: { error: 'server down' } });
  });
  await page.goto('/?fixture=journal-retrieval');
  await expect.poll(() => calls, { timeout: 7000 }).toBeGreaterThanOrEqual(3);
  await expect(page.locator('.bb-toast--error')).toHaveCount(0);
  await expect(page.locator('.bb-toast--error')).toContainText('Embedding status unavailable', { timeout: 5000 });
});