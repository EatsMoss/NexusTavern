import { test, expect } from './test.js';

test('lore slider never rolls back while delayed workspace saves complete during a drag', async ({ page }) => {
  let serverSettings = { retrieval: { loreBudgetPercent: 0 } };
  let activeWrites = 0;
  let maxActiveWrites = 0;
  let writes = 0;
  await page.route('**/api/worlds', (route) => route.fulfill({ json: { worlds: [], scanSettings: serverSettings } }));
  await page.route('**/api/worlds/settings', async (route) => {
    activeWrites += 1;
    maxActiveWrites = Math.max(maxActiveWrites, activeWrites);
    writes += 1;
    const patch = route.request().postDataJSON();
    await new Promise((resolve) => setTimeout(resolve, writes % 2 === 1 ? 130 : 40));
    serverSettings = { ...serverSettings, ...patch, retrieval: { ...serverSettings.retrieval, ...patch.retrieval } };
    activeWrites -= 1;
    await route.fulfill({ json: { scanSettings: serverSettings } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?fixture=journal-retrieval&settings=1&modal=1&workspace=1');
  await page.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: /^Lorebooks/ }).click();
  const content = page.getByRole('region', { name: 'Settings content' });
  await content.getByRole('button', { name: /Retrieval & Budget/ }).click();
  const track = content.getByRole('slider', { name: 'Lore Budget', exact: true });
  await expect(track).toHaveValue('0');
  const box = await track.boundingBox();
  await page.mouse.move(box.x + 8, box.y + box.height / 2);
  await page.mouse.down();
  let previous = 0;
  for (let step = 1; step <= 10; step += 1) {
    await page.mouse.move(box.x + box.width * (0.08 + step * 0.07), box.y + box.height / 2);
    await page.mouse.move(box.x + box.width * (0.1 + step * 0.07), box.y + box.height / 2);
    const current = Number(await track.inputValue());
    expect(current).toBeGreaterThanOrEqual(previous);
    await page.waitForTimeout(100);
    expect(Number(await track.inputValue())).toBe(current);
    previous = current;
  }
  await page.mouse.up();
  await expect.poll(() => serverSettings.retrieval.loreBudgetPercent).toBe(previous);
  expect(writes).toBeGreaterThan(5);
  expect(maxActiveWrites).toBe(1);
  await expect(track).toHaveValue(String(previous));
});

test('lore sliders keep their track and value position when Auto becomes numeric', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?fixture=journal-retrieval&settings=1&modal=1');
  await page.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: /^Lorebooks/ }).click();
  const content = page.getByRole('region', { name: 'Settings content' });
  await content.getByRole('button', { name: /Retrieval & Budget/ }).click();
  const track = content.getByRole('slider', { name: 'Lore Budget', exact: true });
  const input = content.getByRole('textbox', { name: 'Lore Budget', exact: true });
  await expect(input).toHaveValue('Auto');
  const offset = () => input.evaluate((node) => node.offsetLeft);
  const initial = await offset();
  await track.focus();
  await track.press('ArrowRight');
  await expect(input).toHaveValue('1');
  expect(await offset()).toBe(initial);
  const box = await track.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 12 });
  await page.mouse.up();
  expect(Number(await input.inputValue())).toBeGreaterThan(60);
  expect(await offset()).toBe(initial);
});

test('lore provider and model menus stay next to their clicked segment inside settings', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto('/?fixture=journal-retrieval&settings=1&modal=1&connected=1');
  await page.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: /^Lorebooks/ }).click();
  const content = page.getByRole('region', { name: 'Settings content' });
  await content.getByRole('button', { name: /Retrieval & Budget/ }).click();
  await content.getByRole('button', { name: /^Embeddings/ }).click();
  for (const segment of ['provider', 'model']) {
    const trigger = content.locator(`.bb-conn-picker__seg--${segment}`).last();
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    const popup = page.locator('.bb-conn-picker__popover');
    await expect(popup).toBeVisible();
    await expect.poll(async () => {
      const anchor = await trigger.boundingBox();
      const menu = await popup.boundingBox();
      return Math.min(Math.abs(menu.y - anchor.y - anchor.height - 8), Math.abs(menu.y + menu.height - anchor.y + 10));
    }).toBeLessThan(2);
    const menu = await popup.boundingBox();
    expect(menu.y).toBeGreaterThanOrEqual(0);
    expect(menu.y + menu.height).toBeLessThanOrEqual(800);
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
  }
});

for (const width of [1440, 360]) {
  test(`settings navigation and subsection/card headings use the sans-serif UI font at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/?fixture=journal-retrieval&settings=1&modal=1');
    const nav = page.getByRole('navigation', { name: 'Settings categories' });
    const category = nav.getByRole('button', { name: /^Personalization/ });
    const expectUiFont = async (locator) => {
      expect(await locator.evaluate((node) => {
        const probe = node.ownerDocument.createElement('span');
        probe.style.fontFamily = 'var(--bb-font-body)';
        node.appendChild(probe);
        const expected = globalThis.getComputedStyle(probe).fontFamily;
        probe.remove();
        return globalThis.getComputedStyle(node).fontFamily === expected;
      })).toBe(true);
    };
    await expectUiFont(category.locator('span > span').first());
    if (width === 360) {
      await category.click();
      const destination = page.locator('.bb-settings-destinations').getByRole('button', { name: /Theme & Colors/ });
      await expectUiFont(destination.locator('.bb-category-workspace__destination-title'));
      await destination.click();
    } else {
      await nav.getByRole('button', { name: 'Theme & Colors', exact: true }).click();
    }
    const content = page.getByRole('region', { name: 'Settings content' });
    await expectUiFont(content.getByRole('heading', { name: 'Theme & Colors', exact: true }));
    const colorTitle = content.locator('.bb-text-color-card__title').first();
    await expect(colorTitle).toBeVisible();
    await expectUiFont(colorTitle);
    await expectUiFont(content.locator('.bb-settings-card__title').first());
    await expectUiFont(content.locator('.bb-section-heading').first());
  });
}

test('desktop categories expand, collapse and open combined sections directly', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?fixture=journal-retrieval&settings=1&modal=1');
  const nav = page.getByRole('navigation', { name: 'Settings categories' });
  const content = page.getByRole('region', { name: 'Settings content' });
  const category = nav.getByRole('button', { name: 'Personalization', exact: true });
  const workspace = page.locator('.bb-category-workspace');
  await workspace.evaluate((node) => node.style.setProperty('--bb-category-sidebar-width', '260px'));
  await expect.poll(() => page.getByLabel('Settings navigation').evaluate((node) => node.getBoundingClientRect().width)).toBeCloseTo(260, 1);
  await workspace.evaluate((node) => node.style.removeProperty('--bb-category-sidebar-width'));
  await expect(category).toHaveAttribute('aria-expanded', 'true');
  await category.click();
  await expect(category).toHaveAttribute('aria-expanded', 'false');
  await expect(nav.getByRole('button', { name: 'Theme & Colors', exact: true })).toHaveCount(0);
  await category.click();
  await nav.getByRole('button', { name: 'Theme & Colors', exact: true }).click();
  await expect(content.getByRole('heading', { name: 'Theme & Colors', exact: true })).toBeVisible();
  await expect(content.getByText('Theme Library', { exact: true })).toBeVisible();
  await expect(content.getByText('Appearance Mode', { exact: true })).toBeVisible();
  await expect(content.getByText('Advanced Color Overrides', { exact: true })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Theme & Colors', exact: true })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('button', { name: 'Fonts & Styling', exact: true }).click();
  await expect(content.getByText('Typography & Fonts', { exact: true })).toBeVisible();
  await expect(content.getByText('Advanced Stylesheet', { exact: true })).toBeVisible();
  const fontGutters = await content.getByText('Font Families', { exact: true }).evaluate((node) => {
    const card = node.closest('.bb-settings-card');
    const body = card.querySelector('.bb-settings-card__body');
    const bounds = card.getBoundingClientRect();
    return [...body.querySelectorAll('.bb-dropdown-wrap')].map((field) => {
      const rect = field.getBoundingClientRect();
      return { left: rect.left - bounds.left, right: bounds.right - rect.right };
    });
  });
  expect(fontGutters).toHaveLength(3);
  for (const gutters of fontGutters) {
    expect(gutters.left).toBeCloseTo(57, 0);
    expect(gutters.right).toBeCloseTo(40, 0);
  }
  const fontsHeader = content.getByRole('button', { name: /^Google Fonts & Local Font Files/ });
  await expect(fontsHeader).toHaveAttribute('aria-expanded', 'false');
  await fontsHeader.click();
  await expect(content.getByText('Add Google Font URL', { exact: true })).toBeVisible();
  await expect(fontsHeader).toHaveAttribute('aria-expanded', 'true');
  await fontsHeader.focus();
  await page.keyboard.press('Enter');
  await expect(content.getByText('Add Google Font URL', { exact: true })).toHaveCount(0);
  await nav.getByRole('button', { name: 'System & Data', exact: true }).click();
  await expect(category).toHaveAttribute('aria-expanded', 'false');
  await nav.getByRole('button', { name: 'Backup & Reset', exact: true }).click();
  await expect(content.getByRole('heading', { name: 'Backup & Reset', exact: true })).toBeVisible();
});

test('wide settings keep content capped and grow only centered side margins', async ({ page }) => {
  await page.addInitScript(() => globalThis.localStorage.setItem('nexustavern_editor_width_v1:settings', '2000'));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/?fixture=journal-retrieval&settings=1&modal=1');
  const nav = page.getByRole('navigation', { name: 'Settings categories' });
  await nav.getByRole('button', { name: 'Fonts & Styling', exact: true }).click();
  const measure = () => page.locator('.bb-settings-tome__main').evaluate((node) => {
    const main = node.getBoundingClientRect();
    const controls = node.querySelector('.bb-settings-controls').getBoundingClientRect();
    const header = node.querySelector('.bb-settings-tome__header').getBoundingClientRect();
    return { width: controls.width, headerWidth: header.width, left: controls.left - main.left, right: main.right - controls.right };
  });
  const before = await measure();
  await page.setViewportSize({ width: 2200, height: 1000 });
  await expect.poll(async () => (await measure()).left).toBeGreaterThan(before.left + 100);
  await expect.poll(async () => {
    const bounds = await measure();
    return Math.abs(bounds.left - bounds.right);
  }).toBeLessThan(4);
  const after = await measure();
  expect(before.width).toBeLessThanOrEqual(760.1);
  expect(after.width).toBeCloseTo(before.width, 0);
  expect(after.headerWidth).toBeCloseTo(after.width, 0);
  expect(Math.abs(after.left - after.right)).toBeLessThan(4);
  const toolbar = await page.locator('.bb-settings-tome__path').evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    const container = node.parentElement.getBoundingClientRect();
    const style = node.ownerDocument.defaultView.getComputedStyle(node);
    const close = node.querySelector('.bb-settings-tome__close').getBoundingClientRect();
    return { left: bounds.left - container.left, right: container.right - bounds.right,
      border: style.borderBottomWidth, closeInset: bounds.right - close.right };
  });
  expect(Math.abs(toolbar.left)).toBeLessThan(1);
  expect(Math.abs(toolbar.right)).toBeLessThan(1);
  expect(toolbar.border).toBe('1px');
  expect(toolbar.closeInset).toBeCloseTo(20, 0);
  expect(await page.locator('.bb-settings-controls').evaluate((node) => node.scrollWidth > node.clientWidth + 1)).toBe(false);
});

for (const width of [1440, 360]) {
  test(`related settings navigate across categories at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/?fixture=journal-retrieval&settings=1');
    const content = page.getByRole('region', { name: 'Settings content' });
    await expect(page.getByText('Your preferences, your workspace.', { exact: true })).toHaveCount(0);
    await page.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: /^System & Data/ }).click();
    await content.getByRole('button', { name: /^Performance/ }).click();
    await expect(content.locator('.bb-section-heading__icon')).toHaveCount(0);
    const headingFont = await content.getByRole('heading', { name: 'Performance & Motion', exact: true }).evaluate((node) => {
      const doc = node.ownerDocument;
      const style = doc.defaultView.getComputedStyle(node);
      const probe = doc.createElement('span');
      probe.style.fontFamily = style.getPropertyValue('--bb-font-body').trim();
      doc.body.append(probe);
      const expected = doc.defaultView.getComputedStyle(probe).fontFamily;
      probe.remove();
      return { actual: style.fontFamily, expected };
    });
    expect(headingFont.actual).toBe(headingFont.expected);
    expect(await content.getByRole('navigation', { name: 'Related settings' }).evaluate((node) =>
      node.ownerDocument.defaultView.getComputedStyle(node).borderTopWidth)).toBe('0px');
    await content.getByRole('navigation', { name: 'Related settings' }).getByRole('button', { name: /Stage Effects/ }).click();
    await expect(content.getByRole('heading', { name: 'Stage Effects', exact: true })).toBeVisible();
    await expect(content.getByRole('button', { name: 'Back to Personalization', exact: true })).toBeVisible();
    await content.getByRole('navigation', { name: 'Related settings' }).getByRole('button', { name: /Performance & Motion/ }).click();
    await expect(content.getByRole('heading', { name: 'Performance & Motion', exact: true })).toBeVisible();
    await expect(content.getByRole('button', { name: 'Back to System & Data', exact: true })).toBeVisible();
    expect(await page.locator('.bb-settings-controls').evaluate((node) => node.scrollWidth > node.clientWidth + 1)).toBe(false);
  });
}

test('desktop settings use the editor modal with left categories and right drill-down', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?fixture=journal-retrieval&settings=1&modal=1');
  const dialog = page.getByRole('dialog', { name: 'Application settings' });
  await expect(dialog).toBeVisible();
  const nav = dialog.getByRole('navigation', { name: 'Settings categories' });
  const content = dialog.getByRole('region', { name: 'Settings content' });
  const left = await nav.boundingBox(); const right = await content.boundingBox();
  expect(left.x + left.width).toBeLessThanOrEqual(right.x);
  await nav.getByRole('button', { name: /^Lorebooks/ }).click();
  await expect(content.getByRole('textbox', { name: 'Lore Budget', exact: true })).toHaveCount(0);
  await content.getByRole('button', { name: /Retrieval & Budget/ }).click();
  await expect(content.getByRole('textbox', { name: 'Lore Budget', exact: true })).toBeVisible();
  await content.getByRole('button', { name: 'Back to Lorebooks', exact: true }).click();
  await expect(content.getByRole('textbox', { name: 'Lore Budget', exact: true })).toHaveCount(0);
  await nav.getByRole('button', { name: 'AI', exact: true }).click();
  await expect(content.getByRole('button', { name: /^Prompt Caching/ })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close settings', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test('application settings open lore rules, preserve edits and return to Settings', async ({ page }) => {
  await page.goto('/?fixture=journal-retrieval&settings=1');
  const content = page.getByRole('region', { name: 'Settings content' });
  await page.getByRole('button', { name: /^Lorebooks/ }).click();
  await content.getByRole('button', { name: /Retrieval & Budget/ }).click();
  await expect(page.getByRole('heading', { name: 'Retrieval & Budget', exact: true })).toHaveCount(1);
  const cap = page.getByRole('textbox', { name: 'Hard Lore Cap (Optional)', exact: true });
  await cap.fill('500'); await cap.press('Enter');
  await expect(page.getByLabel('Saved scan settings')).toContainText('500');
  await page.getByRole('button', { name: 'Back to Lorebooks', exact: true }).click();
  await expect(cap).toHaveCount(0);
  await content.getByRole('button', { name: /Retrieval & Budget/ }).click();
  await expect(cap).toHaveValue('500');
  await page.getByRole('button', { name: 'Back to Lorebooks', exact: true }).click();
  await content.getByRole('button', { name: /^Scanning & Activation/ }).click();
  await expect(page.getByRole('textbox', { name: 'Scan Depth', exact: true })).toBeVisible();
  await expect(cap).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to Lorebooks', exact: true }).click();
  await content.getByRole('button', { name: /^Lore Inspector/ }).click();
  await content.getByRole('button', { name: /^Lore Inspector/ }).click();
  await page.route('**/api/hub/dry-run', (route) => route.fulfill({ json: { ok: true, loreRetrievalDiagnostics: {
    activatedEntries: [{ uid: 1, book: 'Book', title: 'Selected' }], skippedEntries: [],
  } } }));
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.locator('summary').filter({ hasText: 'Selected · Book' }).click();
  await page.getByRole('button', { name: 'Open entry Selected in Book' }).click();
  await expect(page.getByLabel('Inspector navigation')).toContainText('"book":"Book"');
});

test('application settings search locates lore rules on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/?fixture=journal-retrieval&settings=1');
  await page.getByRole('button', { name: /^Lorebooks/ }).click();
  await page.getByRole('button', { name: /^Scanning & Activation/ }).click();
  await expect(page.getByRole('navigation', { name: 'Settings categories' })).toBeHidden();
  await page.getByRole('button', { name: 'Back to Lorebooks', exact: true }).click();
  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Settings categories' })).toBeVisible();
  const search = page.getByRole('textbox', { name: /Search settings/ });
  await search.pressSequentially('lore budget');
  await expect(search).toBeFocused();
  await page.getByRole('region', { name: 'Settings content' }).getByRole('button', { name: /Retrieval & Budget/ }).click();
  await expect(page.getByRole('textbox', { name: 'Lore Budget', exact: true })).toBeVisible();
  await expect.poll(async () => {
    const bounds = await page.getByRole('heading', { name: 'Retrieval & Budget', exact: true }).boundingBox();
    return bounds.x >= 0 && bounds.x + bounds.width <= 360;
  }).toBe(true);
});

for (const theme of ['dark', 'light']) {
  test(`${theme}: every regrouped section renders without errors or overflow`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/?fixture=journal-retrieval&settings=1&modal=1');
    await page.locator('html').evaluate((node, value) => node.setAttribute('data-theme', value), theme);
    const nav = page.getByRole('navigation', { name: 'Settings categories' });
    const content = page.getByRole('region', { name: 'Settings content' });
    const sections = {
      Personalization: ['Theme & Colors', 'Background', 'Layout & Surfaces', 'Fonts & Styling', 'Stage Effects'],
      Chat: ['Input & Editing', 'Messages & Portraits', 'Streaming & Retries', 'Sounds & Notifications', 'Text Hygiene'],
      AI: ['Reasoning', 'Prompt Caching', 'Character Card Context'],
      Lorebooks: ['Retrieval & Budget', 'Scanning & Activation', 'Lore Inspector'],
      Network: ['Devices & Remote Access'],
      'System & Data': ['Startup', 'Performance & Motion', 'Privacy', 'Backup & Reset'],
    };
    for (const [category, titles] of Object.entries(sections)) {
      await nav.getByRole('button', { name: category, exact: true }).click();
      for (const title of titles) {
        await content.getByRole('button', { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).click();
        await expect(content.getByRole('heading', { name: title, exact: true })).toBeVisible();
        expect(await page.locator('.bb-settings-tome__header').evaluate((node) =>
          node.ownerDocument.defaultView.getComputedStyle(node).paddingTop)).toBe('6px');
        const icons = await content.locator('.bb-settings-related .bb-category-workspace__destination-icon svg').evaluateAll((nodes) =>
          nodes.map((node) => ({ shape: node.innerHTML, fill: node.getAttribute('fill') })));
        expect(new Set(icons.map((icon) => icon.shape)).size).toBe(icons.length);
        expect(icons.every((icon) => icon.fill === 'currentColor')).toBe(true);
        await expect(page.locator('.bb-settings-controls')).not.toBeEmpty();
        const missingIcons = await page.locator('.bb-settings-controls').evaluate((node) => {
          const rows = [...node.querySelectorAll('.bb-settings-card__row, .bb-settings-subrow__top, .bb-m3-slider--row .bb-m3-slider__head, .bb-text-color-card')];
          return rows.filter((row) => !row.querySelector('.bb-settings-card__icon, .bb-settings-subrow__icon, .bb-m3-slider__setting-icon, .bb-text-color-card__setting-icon'))
            .map((row) => row.querySelector('.bb-settings-card__title, .bb-m3-slider__label, .bb-text-color-card__title')?.textContent);
        });
        expect(missingIcons, title).toEqual([]);
        const iconGeometry = await page.locator('.bb-settings-controls .bb-settings-row-icon').evaluateAll((nodes) =>
          nodes.filter((node) => node.getClientRects().length).map((node) => {
            const box = node.getBoundingClientRect();
            const svg = node.querySelector('svg').getBoundingClientRect();
            const style = node.ownerDocument.defaultView.getComputedStyle(node);
            return { width: box.width, height: box.height, svgWidth: svg.width, svgHeight: svg.height,
              x: (box.left + box.right - svg.left - svg.right) / 2,
              y: (box.top + box.bottom - svg.top - svg.bottom) / 2,
              radius: style.borderTopLeftRadius, background: style.backgroundColor };
          }));
        for (const icon of iconGeometry) {
          expect(icon.width).toBeCloseTo(32, 2);
          expect(icon.height).toBeCloseTo(32, 2);
          expect(icon.svgWidth).toBeCloseTo(17, 2);
          expect(icon.svgHeight).toBeCloseTo(17, 2);
          expect(Math.abs(icon.x)).toBeLessThan(0.1);
          expect(Math.abs(icon.y)).toBeLessThan(0.1);
          expect(parseFloat(icon.radius)).toBeGreaterThan(0);
          expect(icon.background).not.toBe('rgba(0, 0, 0, 0)');
        }
        const repeatedIcons = await page.locator('.bb-settings-controls').evaluate((node) => {
          const rows = [...node.querySelectorAll('.bb-settings-card, .bb-settings-subrow, .bb-m3-slider--row, .bb-text-color-card')];
          const shape = (row) => row.querySelector(':scope > .bb-settings-card__row .bb-settings-card__icon svg, :scope > .bb-settings-subrow__top .bb-settings-subrow__icon, :scope > .bb-m3-slider__head .bb-m3-slider__setting-icon, :scope > .bb-text-color-card__setting-icon')?.innerHTML;
          return rows.filter((row) => row.previousElementSibling && shape(row)
            && shape(row) === shape(row.previousElementSibling)).map((row) => row.textContent.slice(0, 100));
        });
        expect(repeatedIcons, title).toEqual([]);
        const textColorGeometry = await page.locator('.bb-settings-controls .bb-text-color-card').evaluateAll((cards) => cards.map((card) => {
          const box = card.getBoundingClientRect();
          const icon = card.querySelector('.bb-text-color-card__setting-icon').getBoundingClientRect();
          const svg = card.querySelector('.bb-text-color-card__setting-icon svg');
          const ink = svg.getBBox();
          return { top: icon.top - box.top,
            left: icon.left - box.left, inkWidth: ink.width, inkHeight: ink.height,
            normal: card.querySelector('.bb-text-color-card__title').textContent === 'Normal Prose' };
        }));
        for (const geometry of textColorGeometry) {
          expect(geometry.top).toBeCloseTo(14, 2);
          expect(geometry.left).toBeGreaterThanOrEqual(14);
          if (geometry.normal) {
            expect(geometry.inkWidth).toBe(18);
            expect(geometry.inkHeight).toBe(18);
          }
        }
        const rowIconOffsets = await page.locator('.bb-settings-controls .bb-settings-card__row .bb-settings-row-icon, .bb-settings-controls .bb-settings-subrow__icon, .bb-settings-controls .bb-m3-slider--row .bb-settings-row-icon').evaluateAll((icons) => icons.map((icon) => {
          const row = icon.closest('.bb-settings-card__row, .bb-settings-subrow, .bb-m3-slider--row');
          return icon.getBoundingClientRect().top - row.getBoundingClientRect().top;
        }));
        for (const offset of rowIconOffsets) expect(offset).toBeCloseTo(14, 2);
        const inactiveButtons = await page.locator('.bb-settings-controls .bb-settings-expander__header').evaluateAll((nodes) =>
          nodes.filter((node) => node.getAttribute('role') === 'button' && node.getAttribute('aria-expanded') === 'true'
            && !node.querySelector('.bb-settings-expander__chevron')).map((node) => node.textContent));
        expect(inactiveButtons).toEqual([]);
        const overflowing = await page.locator('.bb-settings-controls').evaluate((node) => node.scrollWidth > node.clientWidth + 1);
        expect(overflowing, title).toBe(false);
        await content.getByRole('button', { name: `Back to ${category}`, exact: true }).click();
      }
    }
    expect(errors).toEqual([]);
    await page.screenshot({ path: `test-results/settings-regroup-${theme}.png` });
  });
}
