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
