import { test, expect } from './test.js';

for (const width of [1440, 360]) {
  for (const short of [false, true]) {
    test(`prompt footer stays at the page bottom at ${width}px with ${short ? 'short' : 'long'} list`, async ({ page }) => {
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/?fixture=prompts-page${short ? '&short=1' : ''}`);
      const viewport = page.getByLabel('Prompts page scroll');
      const footer = page.locator('.bb-pm-footer');
      const newPrompt = footer.getByRole('button', { name: 'New', exact: true });
      const folder = footer.getByRole('button', { name: 'Create folder', exact: true });
      const checkFooter = async () => {
        await expect(newPrompt).toBeInViewport();
        await expect(folder).toBeInViewport();
        await expect(footer.getByRole('button', { name: /Unlinked Prompts/ })).toBeInViewport();
        const box = await footer.boundingBox();
        const scrollBox = await viewport.boundingBox();
        expect(Math.abs(box.y + box.height - scrollBox.y - scrollBox.height)).toBeLessThan(20);
        expect(await footer.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      };
      await checkFooter();
      if (!short) {
        await viewport.evaluate((node) => { node.scrollTop = (node.scrollHeight - node.clientHeight) / 2; });
        await checkFooter();
        await viewport.evaluate((node) => { node.scrollTop = node.scrollHeight; });
        await checkFooter();
        const last = page.locator('.bb-pm-name').filter({ hasText: /^Prompt 45$/ });
        await expect(last).toBeInViewport();
        expect((await last.boundingBox()).y + (await last.boundingBox()).height).toBeLessThanOrEqual((await footer.boundingBox()).y);
      }
      await newPrompt.click();
      await expect(page.getByLabel('Prompt fixture document')).toContainText('New Prompt');
      await expect(page.getByLabel('Prompt fixture selection')).toContainText('prompt');
      await checkFooter();
      await folder.click();
      await expect(page.getByLabel('Prompt fixture selection')).toContainText('group');
      await checkFooter();
      await footer.getByRole('button', { name: /Unlinked Prompts/ }).click();
      await expect(page.getByRole('option', { name: /Removed prompt/ })).toBeVisible();
      await page.getByRole('option', { name: /Removed prompt/ }).click();
      await expect.poll(async () => JSON.parse(await page.getByLabel('Prompt fixture document').textContent()).unlinkedPrompts.length).toBe(0);
      await checkFooter();
      await page.getByPlaceholder('Search prompts by title or content...').fill('No matching fixture prompt');
      await checkFooter();
      await page.getByPlaceholder('Search prompts by title or content...').fill('');
      await checkFooter();
      await expect(page.getByRole('tab', { name: 'Settings', exact: true })).toHaveCount(0);
      await expect(page.getByRole('tab', { name: 'Prompts', exact: true })).toHaveCount(0);
      await expect(page.getByText('Samplers & Context', { exact: true })).toHaveCount(1);
      await checkFooter();
      expect(errors).toEqual([]);
    });
  }
}