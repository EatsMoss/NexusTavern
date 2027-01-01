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
