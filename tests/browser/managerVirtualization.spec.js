import { test, expect } from './test.js';

async function mountManager(page, kind, grouped = false, count = 3000, manyGroups = false) {
  await page.goto('/?fixture=compact-cards');
  await page.evaluate(async ({ kind, grouped, count, manyGroups }) => {
    const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
    const { OverlayScrollArea } = await import('/src/ui/atoms/OverlayScrollArea/OverlayScrollArea.jsx');
    const modules = {
      prompts: ['/src/ui/organisms/PromptManager/PromptManager.jsx', 'PromptManager'],
      regex: ['/src/ui/organisms/RegexManager/RegexManager.jsx', 'RegexManager'],
      lorebooks: ['/src/features/worlds/JournalHubView.jsx', 'JournalHubView'],
      entries: ['/src/features/worlds/JournalBookView.jsx', 'JournalBookView'],
    };
    const [path, name] = modules[kind];
    const Component = (await import(path))[name];
    await import('/src/features/worlds/JournalTomePanel.css');
    const container = globalThis.document.createElement('div');
    globalThis.document.body.replaceChildren(container);
    function Fixture() {
      const scrollRef = React.useRef(null);
      const [query, setQuery] = React.useState('');
      const [selection, setSelection] = React.useState(null);
      const [items, setItems] = React.useState(() => Array.from({ length: count }, (_, index) => {
        if (kind === 'prompts') return { identifier: `prompt-${index}`, name: `Prompt ${index}`, content: 'Instructions', enabled: true, role: index % 2 ? 'user' : 'system' };
        if (kind === 'regex') return { id: `rule-${index}`, scriptName: `Rule ${index}`, findRegex: '/test/g', replaceString: 'result', placement: [2], disabled: false };
        if (kind === 'lorebooks') return { name: `Book ${String(index).padStart(4, '0')}`, entriesCount: 1,
          libraryFolder: manyGroups ? `Folder ${String(index).padStart(4, '0')}` : grouped ? 'Large folder' : '', libraryOrder: index };
        return { uid: index, comment: `Entry ${index}`, content: 'Lore', key: ['key'], order: 100, disable: false };
      }));
      const props = kind === 'prompts' ? {
        orderedPrompts: manyGroups ? items.flatMap((item, index) => [
          { identifier: `open-${index}`, name: `▼ [grp_${index}] <folder_${index}>`, content: `<folder_${index}>`, enabled: true, role: 'system' },
          item,
          { identifier: `close-${index}`, name: `[▲ grp_${index}] </folder_${index}>`, content: `</folder_${index}>`, enabled: true, role: 'system' },
        ]) : grouped ? [
          { identifier: 'open', name: '▼ [grp_0001] <large>', content: '<large>', enabled: true, role: 'system' },
          ...items,
          { identifier: 'close', name: '[▲ grp_0001] </large>', content: '</large>', enabled: true, role: 'system' },
        ] : items,
        onChangePrompts: ({ orderedPrompts }) => setItems(grouped ? orderedPrompts.filter((item) => item.identifier !== 'open' && item.identifier !== 'close') : orderedPrompts),
        onChangeEditorSelection: setSelection,
      } : kind === 'regex' ? {
        globalScripts: items, activeScripts: items, onSaveScripts: setItems,
        scopeFolders: manyGroups ? items.map((item, index) => ({ id: `folder-${index}`, name: `Folder ${index}` }))
          : grouped ? [{ id: 'folder', name: 'Large folder' }] : [],
        scopeAssignments: manyGroups ? Object.fromEntries(items.map((item, index) => [item.id, `folder-${index}`]))
          : grouped ? Object.fromEntries(items.map((item) => [item.id, 'folder'])) : {},
      } : kind === 'lorebooks' ? {
        worlds: items, filteredWorlds: items.filter((book) => book.name.toLowerCase().includes(query.toLowerCase())),
        bookQuery: query, onChangeBookQuery: setQuery, scrollRef,
        onOpenBook: setSelection,
        onCommitLibraryLayout: ({ folders, rootWorlds }) => setItems([
          ...folders.flatMap((folder) => folder.items.map((book, index) => ({ ...book, libraryFolder: folder.name, libraryOrder: index }))),
          ...rootWorlds.map((book, index) => ({ ...book, libraryFolder: '', libraryOrder: index })),
        ]),
      } : {
        bookDoc: { name: 'Virtual book', entries: items, organization: grouped ? {
          folders: [{ id: 'folder', title: 'Large folder' }],
          entryPlacement: Object.fromEntries(items.map((item) => [item.uid, { folderId: 'folder' }])),
        } : {} },
        onSelectEntry: (entry) => setSelection(entry.uid),
      };
      return React.createElement(React.Fragment, null,
        React.createElement(OverlayScrollArea, { ref: scrollRef, style: { width: 'min(460px, 100vw)', height: 600 }, 'aria-label': 'Manager viewport' },
          React.createElement(Component, props)),
        React.createElement('output', { hidden: true, 'aria-label': 'Manager selection' }, JSON.stringify(selection)),
        React.createElement('output', { hidden: true, 'aria-label': 'Manager items' }, JSON.stringify(items.map((item) => item.identifier || item.id || item.name || item.uid))),
      );
    }
    createRoot(container).render(React.createElement(React.StrictMode, null, React.createElement(Fixture)));
  }, { kind, grouped, count, manyGroups });
}

const selectors = {
  prompts: '.bb-pm-name', regex: '.bb-rx-item__name', lorebooks: '.bb-lorebook-row', entries: '.bb-lore-row',
};
const queries = {
  prompts: 'Search prompts by title or content...', regex: 'Search rules or patterns...', lorebooks: 'Filter lorebooks...',
};
const labels = { prompts: 'Prompt', regex: 'Rule', lorebooks: 'Book', entries: 'Entry' };

for (const width of [360, 1440]) {
  for (const kind of Object.keys(selectors)) {
    for (const grouped of [false, true]) {
      test(`${kind} windows 3,000 ${grouped ? 'nested' : 'root'} rows at ${width}px`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setViewportSize({ width, height: 900 });
        await page.route('**/embedding-status', (route) => route.fulfill({ json: { ok: true, state: 'idle', totalChunks: 0 } }));
        await mountManager(page, kind, grouped);
        const viewport = kind === 'entries' ? page.locator('.bb-journal-book__entries-scroll') : page.getByLabel('Manager viewport');
        const rows = page.locator(selectors[kind]);
        await expect(rows.first()).toBeVisible();
        await expect.poll(() => rows.count()).toBeLessThan(70);
        await expect.poll(() => viewport.evaluate((node) => node.scrollHeight)).toBeGreaterThan(100000);
        await viewport.evaluate((node) => { node.scrollTop = node.scrollHeight / 2; });
        await expect.poll(() => rows.count()).toBeLessThan(70);
        for (let pass = 0; pass < 3; pass += 1) {
          await viewport.evaluate((node) => { node.scrollTop = node.scrollHeight; });
          await expect.poll(() => rows.count()).toBeLessThan(70);
        }
        const finalName = `${labels[kind]} ${kind === 'lorebooks' ? '2999' : 2999}`;
        await expect(rows.filter({ hasText: finalName })).toBeVisible();
        await expect.poll(() => page.locator('[data-virtual-key]').count()).toBeLessThan(80);
        if (kind === 'prompts') {
          await rows.filter({ hasText: finalName }).click();
          await expect(page.getByLabel('Manager selection')).toContainText('prompt-2999');
        } else if (kind === 'lorebooks') {
          await rows.filter({ hasText: finalName }).locator('.bb-lorebook-row__body').click();
          await expect(page.getByLabel('Manager selection')).toHaveText('"Book 2999"');
        }
        if (queries[kind]) {
          await page.getByPlaceholder(queries[kind]).fill(finalName);
          await expect(rows.filter({ hasText: finalName })).toBeVisible();
          await expect(rows).toHaveCount(1);
          await page.getByPlaceholder(queries[kind]).fill('no-match-virtual-fixture');
          await expect(rows).toHaveCount(0);
          await page.getByPlaceholder(queries[kind]).fill('');
          await viewport.evaluate((node) => { node.scrollTop = 0; });
          await expect(rows.first()).toBeVisible();
        }
        expect(errors).toEqual([]);
      });
    }
  }
}

for (const kind of ['prompts', 'regex', 'lorebooks']) {
  test(`${kind} windows thousands of folder containers`, async ({ page }) => {
    await mountManager(page, kind, true, 3000, true);
    const groupSelector = { prompts: '.bb-pm-group', regex: '.bb-rx-folder', lorebooks: '.bb-tree-group' }[kind];
    const groups = page.locator(groupSelector);
    await expect(groups.first()).toBeVisible();
    await expect.poll(() => groups.count()).toBeLessThan(40);
    const viewport = page.getByLabel('Manager viewport');
    await viewport.evaluate((node) => { node.scrollTop = node.scrollHeight; });
    await expect(page.locator(selectors[kind]).filter({ hasText: `${labels[kind]} 2999` })).toBeVisible();
    await expect.poll(() => groups.count()).toBeLessThan(40);
  });

  test(`${kind} keeps the focused row mounted while scrolling`, async ({ page }) => {
    await mountManager(page, kind);
    const row = page.locator(selectors[kind]).first();
    const control = row.locator('xpath=ancestor-or-self::*[contains(@class, "bb-pm-row") or contains(@class, "bb-rx-item") or contains(@class, "bb-lorebook-row")]')
      .locator('button, [role="switch"], input').first();
    await control.focus();
    const key = await control.evaluate((node) => node.closest('[data-virtual-key]').dataset.virtualKey);
    await page.getByLabel('Manager viewport').evaluate((node) => { node.scrollTop = 30000; });
    await expect(control).toBeFocused();
    await expect(page.locator(`[data-virtual-key="${key}"]`)).toHaveCount(1);
    await expect.poll(() => page.locator('[data-virtual-key]').count()).toBeLessThan(80);
    await control.evaluate((node) => node.blur());
    await expect(page.locator(`[data-virtual-key="${key}"]`)).toHaveCount(0);
  });

  test(`${kind} collapses a large folder without losing its contents`, async ({ page }) => {
    await mountManager(page, kind, true);
    const rows = page.locator(selectors[kind]);
    await expect(rows.first()).toBeVisible();
    const collapse = {
      prompts: '.bb-pm-group-collapse-btn', regex: '.bb-rx-folder__collapse-btn', lorebooks: '.bb-tree-group__collapse-btn',
    }[kind];
    await page.locator(collapse).first().click();
    await expect(rows).toHaveCount(0);
    await page.locator(collapse).first().click();
    await expect(rows.first()).toBeVisible();
    await expect.poll(() => rows.count()).toBeLessThan(70);
    expect(JSON.parse(await page.getByLabel('Manager items').textContent())).toHaveLength(3000);
  });

  test(`${kind} retains an offscreen drag source and reorders logical slots`, async ({ page }) => {
    await mountManager(page, kind);
    const handleSelector = { prompts: '.bb-pm-grip', regex: '.bb-rx-item__grip', lorebooks: '[data-bb-drag-handle]' }[kind];
    const handle = page.locator(handleSelector).first();
    const rect = await handle.boundingBox();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2 + 20);
    await expect(page.locator('.bb-sortable-tree-drag-ghost, .bb-journal-drag-ghost')).toHaveCount(1);
    const viewport = page.getByLabel('Manager viewport');
    await viewport.evaluate((node) => { node.scrollTop = 30000; });
    await expect(page.locator('[data-virtual-key]').filter({ has: page.locator('.is-dragging-source') })).toHaveCount(1);
    await page.mouse.move(rect.x + rect.width / 2, 300);
    await page.mouse.up();
    await expect.poll(async () => JSON.parse(await page.getByLabel('Manager items').textContent())[0]).not.toBe(
      { prompts: 'prompt-0', regex: 'rule-0', lorebooks: 'Book 0000' }[kind]);
    await expect.poll(() => page.locator('[data-virtual-key]').count()).toBeLessThan(80);
  });
}

test('regex bulk selection includes unmounted rules', async ({ page }) => {
  await mountManager(page, 'regex');
  await page.getByRole('button', { name: 'Select multiple' }).click();
  await page.getByRole('button', { name: /Select all/i }).click();
  await expect(page.locator('.bb-m3-multiselect-bar')).toContainText('3000');
  await expect.poll(() => page.locator('.bb-rx-item').count()).toBeLessThan(70);
});

test('prompt role and XML group filters search the full logical list', async ({ page }) => {
  await mountManager(page, 'prompts', true);
  await page.getByPlaceholder(queries.prompts).fill('Prompt 2999');
  await page.getByRole('tab', { name: 'System', exact: true }).click();
  await expect(page.locator('.bb-pm-name')).toHaveCount(0);
  await page.getByRole('tab', { name: 'User', exact: true }).click();
  await expect(page.locator('.bb-pm-name')).toHaveText('Prompt 2999');
  await page.getByRole('tab', { name: 'All', exact: true }).click();
  await page.getByPlaceholder(queries.prompts).fill('<large>');
  await expect.poll(() => page.locator('.bb-pm-name').count()).toBeGreaterThan(1);
  await expect.poll(() => page.locator('.bb-pm-name').count()).toBeLessThan(70);
  await expect.poll(() => page.getByLabel('Manager viewport').evaluate((node) => node.scrollHeight)).toBeGreaterThan(100000);
});