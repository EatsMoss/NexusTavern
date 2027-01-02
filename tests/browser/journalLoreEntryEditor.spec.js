import { test, expect } from './test.js';

async function workspaceFixture(page) {
  const books = {
    Book: { name: 'Book', entries: [{ uid: 1, comment: 'Owned entry', content: 'Owned lore', disable: false,
      key: ['owned'], custom: { retained: true } }], rawBookExtra: { customBook: 'preserved' } },
    'Other book': { name: 'Other book', entries: [{ uid: 3, content: 'Other lore', disable: true,
      key: ['other'], custom: { unrelated: true } }], rawBookExtra: {} },
  };
  const writes = [];
  await page.route('**/api/worlds', (route) => route.fulfill({ json: { worlds: [], scanSettings: {} } }));
  await page.route('**/api/worlds/*', (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1));
    if (!books[name]) return route.fulfill({ json: {} });
    if (route.request().method() === 'PUT') {
      const payload = route.request().postDataJSON();
      books[name] = { ...books[name], ...payload };
      writes.push({ name, payload });
    }
    return route.fulfill({ json: { book: books[name] } });
  });
  await page.goto('/?fixture=journal-retrieval');
  await page.getByRole('button', { name: 'Toggle workspace actions' }).click();
  return { books, writes, section: page.getByRole('region', { name: 'Workspace actions fixture' }) };
}

test('editor Duplicate/Delete use the owning book rather than the opened book', async ({ page }) => {
  const { books, writes, section } = await workspaceFixture(page);
  await section.getByRole('button', { name: 'Navigate to Book entry' }).click();
  await expect(section.getByLabel('Workspace target')).toContainText('Owned entry');
  await section.getByRole('button', { name: 'Open other book' }).click();
  await section.getByRole('button', { name: 'Duplicate entry', exact: true }).click();
  await expect(section.getByLabel('Workspace target')).toContainText('Owned entry (Copy)');
  expect(books.Book.entries).toHaveLength(2);
  expect(books.Book.entries[1].rawExtra.custom).toEqual({ retained: true });
  await section.getByRole('button', { name: 'Delete entry', exact: true }).click();
  await expect(section.getByLabel('Workspace target')).toHaveText('null');
  expect(books.Book.entries).toHaveLength(1);
  expect(books['Other book'].entries).toHaveLength(1);
  expect(writes.map((write) => write.name)).toEqual(['Book', 'Book']);
  expect(writes[0].payload.rawBookExtra).toEqual({ customBook: 'preserved' });
});

test('navigation and editor actions wait for dirty-draft decisions', async ({ page }) => {
  const { writes, section } = await workspaceFixture(page);
  await section.getByRole('button', { name: 'Navigate to Book entry' }).click();
  await section.getByRole('tab', { name: 'Keywords Only', exact: true }).click();
  await section.getByRole('button', { name: 'Navigate to Book entry' }).click();
  await expect(section.getByRole('dialog')).toBeVisible();
  await section.getByRole('button', { name: 'Cancel navigation' }).click();
  await expect(section.getByRole('tab', { name: 'Keywords Only', exact: true })).toHaveAttribute('aria-selected', 'true');
  await section.getByRole('button', { name: 'Duplicate entry', exact: true }).click();
  expect(writes).toHaveLength(0);
  await section.getByRole('button', { name: 'Save and proceed' }).click();
  await expect(section.getByLabel('Workspace target')).toContainText('(Copy)');
  expect(writes).toHaveLength(2);
  expect(writes[1].payload.entries[1].retrievalMode).toBe('keywords_only');
  await section.getByRole('tab', { name: 'Auto (Keys + Smart)', exact: true }).click();
  await section.getByRole('button', { name: 'Delete entry', exact: true }).click();
  await expect(section.getByRole('dialog')).toBeVisible();
  expect(writes).toHaveLength(2);
  await section.getByRole('button', { name: 'Discard and proceed' }).click();
  await expect(section.getByLabel('Workspace target')).toHaveText('null');
});

test('bulk strategies preserve disabled state, metadata and unrelated fields', async ({ page }) => {
  const { books, section } = await workspaceFixture(page);
  await section.getByRole('button', { name: 'Open other book' }).click();
  await section.getByRole('button', { name: 'Select multiple', exact: true }).click();
  const bar = section.getByRole('region', { name: 'Multi-select actions' });
  await bar.getByRole('button', { name: 'Select all', exact: true }).click();
  for (const [label, mode, constant] of [['Keywords Only', 'keywords_only', false], ['Always', 'keywords_only', true], ['Auto', 'auto', false]]) {
    await bar.getByRole('button', { name: label, exact: true }).click();
    await expect.poll(() => books['Other book'].entries[0].retrievalMode).toBe(mode);
    await expect.poll(() => books['Other book'].entries[0].constant).toBe(constant);
    expect(books['Other book'].entries[0].disable).toBe(true);
    expect(books['Other book'].entries[0].custom).toEqual({ unrelated: true });
    expect(books['Other book'].entries[0].key).toEqual(['other']);
  }
});

test('lore entry drag handle stays visible while searching and returns to active when cleared', async ({ page }) => {
  const { section, writes } = await workspaceFixture(page);
  await section.getByRole('button', { name: 'Open other book' }).click();
  const handle = section.locator('.bb-lore-row__grip');
  await expect(handle).toBeVisible();
  await expect(handle).not.toHaveClass(/is-disabled/);
  const search = section.getByPlaceholder('Search titles, keys, or lore text...');
  await search.fill('Other lore');
  await expect(handle).toBeVisible();
  await expect(handle).toHaveClass(/is-disabled/);
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 40, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.bb-sortable-tree-drag-ghost')).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await search.fill('');
  await expect(handle).toBeVisible();
  await expect(handle).not.toHaveClass(/is-disabled/);
});

test('author strategy, Outlet and preservation controls save through the real editor', async ({ page }) => {
  await page.goto('/?fixture=journal-retrieval');
  await page.getByRole('button', { name: 'Toggle lore editor' }).click();
  const editor = page.getByRole('region', { name: 'Lore editor fixture' });
  await editor.getByRole('tab', { name: 'Keywords Only', exact: true }).click();
  await editor.getByRole('button', { name: 'Before Character Info', exact: true }).click();
  await page.getByText('Outlet (Macro / Template)', { exact: true }).click();
  await editor.getByRole('textbox', { name: 'Outlet Name' }).fill('scene_lore');
  await editor.getByRole('button', { name: /^Advanced Trigger & Timed Rules/ }).click();
  await editor.getByRole('switch', { name: 'Keep Whole Entry', exact: true }).click();
  await editor.getByRole('switch', { name: 'Ignore Lore Budget', exact: true }).click();
  await editor.getByRole('button', { name: /^Character \/ Tag Filter/ }).click();
  await editor.getByRole('textbox', { name: 'Filter 1 Name' }).fill('mage');
  await editor.getByRole('button', { name: 'Save Entry', exact: true }).click();
  const saved = page.getByLabel('Saved lore entry');
  for (const value of ['"retrievalMode":"keywords_only"', '"position":7', '"outletName":"scene_lore"',
    '"keepWhole":true', '"ignoreBudget":true', '"name":"mage"', '"custom":"retained"']) {
    await expect(saved).toContainText(value);
  }
});