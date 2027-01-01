/* global document, getComputedStyle */
import { test, expect } from './test.js';

for (const width of [1440, 360]) {
  test(`composer keeps attachment and send controls in the bottom row at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/?fixture=composer-layout');
    const composer = page.locator('.bb-chat-viewport__composer');
    const bottom = composer.locator('.bb-chat-viewport__composer-chips');
    const attach = bottom.getByRole('button', { name: 'Attach files or images', exact: true });
    const send = bottom.getByRole('button', { name: 'Send message', exact: true });
    await expect(attach).toBeVisible();
    await expect(send).toBeVisible();
    await expect(composer).toHaveCSS('border-top-width', '2px');
    await expect(composer).toHaveCSS('border-top-left-radius', '20px');
    await expect(composer).toHaveCSS('padding-top', '4px');
    await expect(composer).toHaveCSS('padding-bottom', '4px');
    await expect(composer).toHaveCSS('row-gap', '2px');
    await expect(bottom).toHaveCSS('padding-top', '0px');
    await expect(bottom.locator('.bb-conn-picker__sep')).toBeHidden();
    await expect(bottom.locator('.bb-conn-picker__seg--provider')).toBeVisible();
    await expect(bottom.locator('.bb-conn-picker__seg--model')).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Temporary composer style controls' })).toHaveCount(0);
    await expect(composer.locator('.bb-chat-viewport__composer-row button[aria-label="Send message"]')).toHaveCount(0);
    const proxyBox = await bottom.locator('.bb-conn-picker').boundingBox();
    const attachBox = await attach.boundingBox();
    const personaBox = await bottom.locator('.bb-persona-picker').boundingBox();
    const sendBox = await send.boundingBox();
    expect(attachBox.x + attachBox.width).toBeLessThanOrEqual(proxyBox.x);
    expect(sendBox.x).toBeGreaterThanOrEqual(personaBox.x + personaBox.width);
    expect(attachBox.width).toBeLessThan(sendBox.width);
    expect(Math.abs(attachBox.y + attachBox.height / 2 - sendBox.y - sendBox.height / 2)).toBeLessThan(2);
    const composerBox = await composer.boundingBox();
    expect(attachBox.x - composerBox.x).toBeCloseTo(10, 0);
    expect(composerBox.x + composerBox.width - sendBox.x - sendBox.width).toBeCloseTo(10, 0);
    await expect(composer.locator('.bb-chat-viewport__composer-row')).toHaveCSS('padding-inline-start', '10px');
    const chooserPromise = page.waitForEvent('filechooser');
    await attach.click();
    const chooser = await chooserPromise;
    await chooser.setFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('Attachment') });
    await expect(composer).toContainText('note.txt');
    await composer.getByRole('textbox').fill('Hello');
    await send.click();
    const stop = bottom.getByRole('button', { name: 'Stop generation', exact: true });
    await expect(stop).toBeVisible();
    await expect(page.getByLabel('Sent messages')).toContainText('Hello');
    await stop.click();
    await expect(send).toBeVisible();
  });
}

for (const theme of ['light', 'dark']) {
  test(`Send highlights text with theme contrast and Stop stays subtle in ${theme} theme`, async ({ page }) => {
    await page.goto('/?fixture=composer-layout');
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    const composer = page.locator('.bb-chat-viewport__composer');
    const editor = composer.getByRole('textbox');
    const send = composer.getByRole('button', { name: 'Send message', exact: true });
    await editor.fill('   ');
    await expect(send).not.toHaveClass(/is-ready/);
    await editor.fill('Hello');
    await expect(send).toHaveClass(/is-ready/);
    const expected = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.backgroundColor = 'var(--md-sys-color-primary)';
      probe.style.color = 'var(--md-sys-color-on-primary)';
      document.body.append(probe);
      const style = getComputedStyle(probe);
      const result = { background: style.backgroundColor, icon: style.color };
      probe.remove();
      return result;
    });
    await expect(send).toHaveCSS('background-color', expected.background);
    await expect(send.locator('.bb-m3-btn__icon')).toHaveCSS('color', expected.icon);
    await send.hover();
    await expect(send.locator('.bb-m3-btn__icon')).toHaveCSS('color', expected.icon);
    await editor.fill('');
    await expect(send).not.toHaveClass(/is-ready/);
    await editor.fill('Hello');
    await send.click();
    const stop = composer.getByRole('button', { name: 'Stop generation', exact: true });
    await editor.hover();
    await expect(stop).toBeVisible();
    await expect(stop).not.toHaveClass(/is-ready/);
    await expect.poll(async () => stop.evaluate((node) => getComputedStyle(node).backgroundColor)).toMatch(/(?:0\.05\)|\/ 0\.05\))/);
    await stop.click();
    await expect(send).not.toHaveClass(/is-ready/);
  });
}

for (const width of [1440, 360]) {
  test(`generation settings open above composer and preserve edits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 360 ? 640 : 900 });
    await page.goto('/?fixture=composer-layout');
    const composer = page.locator('.bb-chat-viewport__composer');
    const button = composer.getByRole('button', { name: 'Generation settings', exact: true });
    const attach = composer.getByRole('button', { name: 'Attach files or images', exact: true });
    const panel = page.getByRole('region', { name: 'Generation settings', exact: true });
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(panel).toHaveCount(0);
    const attachBox = await attach.boundingBox();
    const buttonBox = await button.boundingBox();
    expect(buttonBox.x).toBeGreaterThanOrEqual(attachBox.x + attachBox.width);
    expect(Math.abs(buttonBox.y - attachBox.y)).toBeLessThan(2);
    await composer.getByRole('textbox').fill('Unsent draft');
    await button.click();
    await expect(panel.getByRole('slider', { name: 'Temperature', exact: true })).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const headingFont = await panel.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.fontFamily = 'var(--bb-font-heading)';
      document.body.append(probe);
      const expected = getComputedStyle(probe).fontFamily;
      probe.remove();
      return expected;
    });
    await expect(panel.locator('.bb-chat-viewport__generation-panel-header > strong')).toHaveCSS('font-family', headingFont);
    const panelBox = await panel.boundingBox();
    const composerBox = await composer.boundingBox();
    expect(panelBox.y).toBeGreaterThanOrEqual(0);
    expect(panelBox.y + panelBox.height).toBeLessThan(composerBox.y);
    expect(panelBox.x).toBeGreaterThanOrEqual(0);
    expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(width);
    const temperature = panel.getByRole('textbox', { name: 'Temperature', exact: true });
    await temperature.fill('0.42');
    await temperature.press('Enter');
    await expect(page.getByLabel('Saved generation settings')).toContainText('"temperature":0.42');
    await expect(page.getByLabel('Sent messages')).toHaveText('[]');
    await expect(composer.locator('textarea')).toHaveValue('Unsent draft');
    await expect(panel.locator('.bb-settings-group, .bb-settings-expander, .bb-settings-card')).toHaveCount(0);
    await expect(panel).not.toContainText('Prompt Processing & Behavior');
    await expect(panel).not.toContainText('Additional Parameters');
    await expect(panel).not.toContainText('Load sampler values');
    await expect(panel.getByRole('slider', { name: 'Context Size (Tokens)', exact: true })).toHaveCount(0);
    await expect(panel.getByRole('slider', { name: 'Max Response Length (Tokens)', exact: true })).toHaveCount(0);
    const surface = await panel.evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(surface).not.toBe('rgba(0, 0, 0, 0)');
    expect(surface).not.toMatch(/rgba\([^)]*,\s*0\.\d+\)/);
    const content = panel.locator('.bb-chat-viewport__generation-panel-content');
    await expect(content).toHaveCSS('overflow-y', 'auto');
    if (width === 360) expect(await content.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    await temperature.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(button).toBeFocused();
    await button.click();
    await expect(panel.getByRole('textbox', { name: 'Temperature', exact: true })).toHaveValue('0.42');
    await panel.getByRole('button', { name: 'Close generation settings' }).click();
    await expect(panel).toHaveCount(0);
    await button.click();
    await expect(panel).toBeVisible();
    await button.click();
    await expect(panel).toHaveCount(0);
  });
}

test('application settings retain context, output, preset loading and prompt processing without samplers', async ({ page }) => {
  await page.goto('/?fixture=composer-layout');
  await page.getByRole('button', { name: 'Application prompt settings', exact: true }).click();
  const settings = page.getByRole('region', { name: 'Application prompt settings', exact: true });
  await expect(settings.getByRole('slider', { name: 'Context Size (Tokens)', exact: true })).toBeVisible();
  await expect(settings.getByRole('slider', { name: 'Max Response Length (Tokens)', exact: true })).toBeVisible();
  await expect(settings.getByRole('slider', { name: 'Temperature', exact: true })).toHaveCount(0);
  await expect(settings).toContainText('Load sampler values when switching presets');
  await expect(settings).toContainText('Prompt Processing & Behavior');
  await expect(settings).toContainText('Additional Parameters');
  const context = settings.getByRole('textbox', { name: 'Context Size (Tokens)', exact: true });
  await context.fill('32768');
  await context.press('Enter');
  await expect(page.getByLabel('Saved generation settings')).toContainText('"openai_max_context":32768');
});

for (const theme of ['light', 'dark']) {
  test(`samplers use the solid popup surface in ${theme} theme even with transparent cards`, async ({ page }) => {
    await page.goto('/?fixture=composer-layout');
    await page.evaluate((value) => {
      document.documentElement.setAttribute('data-theme', value);
      document.documentElement.style.setProperty('--bb-page-card-bg', 'rgba(0, 0, 0, 0.1)');
    }, theme);
    await page.getByRole('button', { name: 'Generation settings', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Generation settings', exact: true });
    await expect(panel.getByRole('slider', { name: 'Temperature', exact: true })).toBeVisible();
    const colors = await panel.evaluate((node) => {
      const probe = document.createElement('span');
      probe.style.background = 'var(--bb-sheet-bg, #1e1e25)';
      document.body.append(probe);
      const expected = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { actual: getComputedStyle(node).backgroundColor, expected };
    });
    expect(colors.actual).toBe(colors.expected);
    expect(colors.actual).not.toMatch(/rgba\([^)]*,\s*(?:0|0\.\d+)\)/);
    await expect(panel.locator('.bb-settings-group, .bb-settings-expander, .bb-settings-card')).toHaveCount(0);
  });
}
