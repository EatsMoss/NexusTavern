import { test, expect } from './test.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';

test.beforeEach(async ({ page }) => { observeFixture(page); });
test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

async function openMenu(page, query = '') {
  await page.route('**/api/chats/*/metadata', (route) => route.fulfill({ json: { ok: true } }));
  await page.goto(`/?fixture=topbar-chat-popover${query}`);
  await page.locator('[data-topbar-chat-trigger="true"]').click();
  const menu = page.locator('[data-topbar-chat-popover="true"]');
  await expect(menu).toBeVisible();
  return menu;
}

for (const query of ['', '&solo=1']) {
  test(`chat title renames inline and persists only the selected chat (${query ? 'solo' : 'group'})`, async ({ page }) => {
    const menu = await openMenu(page, query);
    const title = menu.getByRole('button', { name: 'Evening adventure', exact: true });
    await expect(menu.getByText('Evening adventure', { exact: true })).toHaveCount(1);
    await expect(menu.getByText('Group', { exact: true })).toHaveCount(0);
    await expect(menu.getByText('original-branch', { exact: true })).toHaveCount(0);
    await expect(menu.getByRole('button', { name: 'Rename current chat', exact: true })).toHaveCount(0);
    await expect(menu.locator('.bb-avatar-stack')).toHaveCount(0);
    await expect(page.getByRole('banner').locator('.bb-avatar-stack')).toHaveCount(1);
    await title.click();
    const input = menu.getByRole('textbox');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Evening adventure');
    expect(await input.evaluate((element) => [element.selectionStart, element.selectionEnd])).toEqual([0, 17]);
    await expect(page.getByRole('dialog', { name: 'Rename Chat Branch' })).toHaveCount(0);
    await input.fill('  Renamed adventure  ');
    const requestPromise = page.waitForRequest('**/api/chats/*/metadata');
    await input.press('Enter');
    const request = await requestPromise;
    expect(request.method()).toBe('PATCH');
    expect(request.postDataJSON()).toEqual({
      file: 'original-branch.jsonl',
      metadata: { chat_title: 'Renamed adventure', chat_title_source: 'manual' },
      isGroup: !query,
    });
    await expect(page.locator('[data-topbar-chat-trigger="true"]')).toContainText('Renamed adventure');
    await expect(page.getByLabel('Roster name')).toHaveText('Roster name');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Renamed adventure', exact: true })).toBeVisible();
    for (const label of ['Chat catalog', 'Timeline chats']) {
      const chats = JSON.parse(await page.getByLabel(label).textContent());
      expect(chats[0].customTitle).toBe('Renamed adventure');
      expect(chats[1].customTitle).toBe('Other adventure');
    }
    await page.locator('[data-topbar-chat-trigger="true"]').click();
    await expect(menu).toHaveCount(0);
    await page.locator('[data-topbar-chat-trigger="true"]').click();
    await expect(menu.getByRole('button', { name: 'Renamed adventure', exact: true })).toBeVisible();
  });
}

test('persona name and portrait use the composer chip at the left edge and open persona management', async ({ page }) => {
  const menu = await openMenu(page);
  const persona = menu.getByRole('button', { name: 'Active persona: Morgan' });
  await expect(persona.locator('.bb-persona-chip__label')).toHaveText('Morgan');
  await expect(persona.locator('.bb-persona-chip__img')).toBeVisible();
  const strip = menu.locator('.bb-chat-pop__meta-strip');
  const bounds = await strip.evaluate((element) => {
    const chip = element.querySelector('.bb-persona-chip');
    const style = globalThis.getComputedStyle(element);
    return {
      first: element.firstElementChild === chip,
      left: chip.getBoundingClientRect().left - element.getBoundingClientRect().left,
      paddingLeft: parseFloat(style.paddingLeft),
    };
  });
  expect(bounds.first).toBe(true);
  expect(Math.abs(bounds.left - bounds.paddingLeft)).toBeLessThanOrEqual(1);
  await persona.click();
  await expect(menu).toHaveCount(0);
  await expect(page.getByLabel('Persona manager opens')).toHaveText('1');
});

test('scenario uses the regular card border and has no capacity badge', async ({ page }) => {
  const menu = await openMenu(page);
  const scenario = menu.locator('[data-group-scenario-dropzone="true"]');
  await expect(scenario.getByRole('button', { name: 'Inspect scenario Tavern scenario' })).toBeVisible();
  await expect(scenario.locator('.bb-gs-block-head .bb-m3-badge')).toHaveCount(0);
  await expect(scenario.getByText('1 / 1', { exact: true })).toHaveCount(0);
  const borders = await menu.evaluate((element) => {
    const scenarioRow = element.querySelector('[data-group-scenario-dropzone] .bb-gs-member-row');
    const characterRow = element.querySelector('[data-group-roster-list] .bb-gs-member-row');
    return [globalThis.getComputedStyle(scenarioRow).borderColor, globalThis.getComputedStyle(characterRow).borderColor];
  });
  expect(borders[0]).toBe(borders[1]);
});

test('read-only titles stay noninteractive and a missing persona portrait uses initials', async ({ page }) => {
  const menu = await openMenu(page, '&read-only=1&no-portrait=1&empty-scenario=1');
  await expect(menu.locator('.bb-chat-pop__title')).toHaveText('Evening adventure');
  await expect(menu.getByRole('button', { name: 'Evening adventure', exact: true })).toBeDisabled();
  await expect(menu.locator('.bb-inline-title__icon')).toHaveCount(0);
  await expect(menu.getByRole('button', { name: /Rename current chat/ })).toHaveCount(0);
  await expect(menu.locator('.bb-persona-chip__initials')).toHaveText('MO');
  const scenario = menu.locator('[data-group-scenario-dropzone="true"]');
  await expect(scenario.getByRole('button', { name: 'Choose scenario card…' })).toBeVisible();
  await expect(scenario.locator('.bb-gs-block-head .bb-m3-badge')).toHaveCount(0);
});

test('mobile menu fits the viewport and chat title can be activated from the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const menu = await openMenu(page);
  const box = await menu.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  const title = menu.getByRole('button', { name: 'Evening adventure', exact: true });
  await title.focus();
  await title.press('Enter');
  await expect(menu.getByRole('textbox')).toBeFocused();
  await menu.getByRole('textbox').fill('Mobile adventure');
  await menu.getByRole('textbox').press('Enter');
  await expect(menu.getByRole('button', { name: 'Mobile adventure', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Rename Chat Branch' })).toHaveCount(0);
});

test('losing focus commits the inline chat title without closing the menu', async ({ page }) => {
  const menu = await openMenu(page);
  await menu.getByRole('button', { name: 'Evening adventure', exact: true }).click();
  await menu.getByRole('textbox').fill('Blur adventure');
  await menu.locator('.bb-chat-pop__meta-strip').click({ position: { x: 200, y: 5 } });
  await expect(menu.getByRole('button', { name: 'Blur adventure', exact: true })).toBeVisible();
  await expect(page.locator('[data-topbar-chat-trigger="true"]')).toContainText('Blur adventure');
});

test('clicking outside the menu commits the edited title before dismissal', async ({ page }) => {
  const menu = await openMenu(page);
  await menu.getByRole('button', { name: 'Evening adventure', exact: true }).click();
  await menu.getByRole('textbox').fill('Outside adventure');
  await page.getByLabel('Roster name').click();
  await expect(menu).toHaveCount(0);
  await expect(page.locator('[data-topbar-chat-trigger="true"]')).toContainText('Outside adventure');
});

for (const mobile of [false, true]) {
  test(`Escape cancels editing before dismissing the menu (${mobile ? 'mobile' : 'desktop'})`, async ({ page }) => {
    if (mobile) await page.setViewportSize({ width: 360, height: 800 });
    const requests = [];
    page.on('request', (request) => { if (request.url().endsWith('/metadata')) requests.push(request); });
    const menu = await openMenu(page);
    await menu.getByRole('button', { name: 'Evening adventure', exact: true }).click();
    await menu.getByRole('textbox').fill('Cancelled adventure');
    await menu.getByRole('textbox').press('Escape');
    await expect(menu).toBeVisible();
    const title = menu.getByRole('button', { name: 'Evening adventure', exact: true });
    await expect(title).toBeVisible();
    await title.click();
    await expect(menu.getByRole('textbox')).toHaveValue('Evening adventure');
    await menu.getByRole('textbox').press('Escape');
    expect(requests).toHaveLength(0);
    await title.focus();
    await title.press('Escape');
    await expect(menu).toHaveCount(0);
  });
}

test('blank and unchanged titles do not save, and the default title clears custom metadata', async ({ page }) => {
  const requests = [];
  page.on('request', (request) => { if (request.url().endsWith('/metadata')) requests.push(request.postDataJSON()); });
  const menu = await openMenu(page);
  for (const value of ['   ', 'Evening adventure']) {
    await menu.getByRole('button', { name: 'Evening adventure', exact: true }).click();
    await menu.getByRole('textbox').fill(value);
    await menu.getByRole('textbox').press('Enter');
    await expect(menu.getByRole('button', { name: 'Evening adventure', exact: true })).toBeVisible();
  }
  expect(requests).toHaveLength(0);
  await menu.getByRole('button', { name: 'Evening adventure', exact: true }).click();
  await menu.getByRole('textbox').fill('original-branch');
  await menu.getByRole('textbox').press('Enter');
  await expect(menu.getByRole('button', { name: 'original-branch', exact: true })).toBeVisible();
  expect(requests).toEqual([{
    file: 'original-branch.jsonl', metadata: { chat_title: null, chat_title_source: null }, isGroup: true,
  }]);
});

test('save failure keeps the previous title and allows retry after the pending save', async ({ page }) => {
  const menu = await openMenu(page);
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/chats/*/metadata', async (route) => {
    await pending;
    await route.fulfill({ status: 400, json: { error: 'Cannot rename this chat' } });
  });
  await menu.getByRole('button', { name: 'Evening adventure', exact: true }).click();
  await menu.getByRole('textbox').fill('Rejected adventure');
  await menu.getByRole('textbox').press('Enter');
  await expect(page.getByLabel('Rename saving')).toHaveText('true');
  await expect(menu.getByRole('button', { name: 'Evening adventure', exact: true })).toBeDisabled();
  release();
  await expect(page.getByLabel('Rename saving')).toHaveText('false');
  await expect(page.getByLabel('Rename toasts')).toContainText('Cannot rename this chat');
  await expect(menu.getByRole('button', { name: 'Evening adventure', exact: true })).toBeEnabled();
  await page.route('**/api/chats/*/metadata', (route) => route.fulfill({ json: { ok: true } }));
  await menu.getByRole('button', { name: 'Evening adventure', exact: true }).click();
  await menu.getByRole('textbox').fill('Retry adventure');
  await menu.getByRole('textbox').press('Enter');
  await expect(menu.getByRole('button', { name: 'Retry adventure', exact: true })).toBeVisible();
});

for (const kind of ['branch', 'timeline']) {
  test(`existing ${kind} rename dialog still saves from the chat list`, async ({ page }) => {
    await openMenu(page);
    await page.locator('[data-topbar-chat-trigger="true"]').click();
    await page.getByRole('button', { name: `Rename ${kind} from chat list`, exact: true }).click();
    const modal = page.getByRole('dialog', { name: kind === 'branch' ? 'Rename Chat Branch' : 'Rename Timeline' });
    await expect(modal).toBeVisible();
    await modal.getByRole('textbox').fill('Dialog adventure');
    const requestPromise = page.waitForRequest('**/api/chats/*/metadata');
    await modal.getByRole('button', { name: 'Save', exact: true }).click();
    const request = await requestPromise;
    expect(request.postDataJSON().metadata).toEqual(kind === 'branch'
      ? { chat_title: 'Dialog adventure', chat_title_source: 'manual' }
      : { timeline_title: 'Dialog adventure' });
    await expect(modal).toHaveCount(0);
    await expect(page.getByLabel('Rename saving')).toHaveText('false');
  });
}