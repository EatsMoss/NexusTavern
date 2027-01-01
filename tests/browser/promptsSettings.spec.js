import { test, expect } from './test.js';

for (const width of [1440, 360]) {
  test(`global behavior and samplers save independently of prompt presets at ${width}px`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/?fixture=prompts-page&short=1');
    await page.getByText('Samplers & Context', { exact: true }).click();
    await page.getByRole('textbox', { name: 'Context Size (Tokens)', exact: true }).fill('8192');
    await page.getByRole('textbox', { name: 'Context Size (Tokens)', exact: true }).press('Enter');
    await expect.poll(async () => JSON.parse(await page.getByLabel('Global generation settings').textContent()).openai_max_context).toBe(8192);
    await page.getByText('Samplers & Context', { exact: true }).click();
    await page.getByRole('button', { name: 'Open application settings' }).click();
    const modal = page.getByRole('dialog', { name: 'Application settings' });
    await modal.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: /^Prompts/ }).click();
    await expect(modal.getByRole('heading', { name: 'Prompt Preset Settings', exact: true })).toBeVisible();
    const loadSamplers = modal.getByRole('switch', { name: /Load sampler values when switching presets/ });
    await expect(loadSamplers).not.toBeChecked();
    await loadSamplers.click();
    await expect.poll(async () => JSON.parse(await page.getByLabel('Global generation settings').textContent()).load_samplers_on_preset_change).toBe(true);
    await loadSamplers.click();
    await expect(loadSamplers).not.toBeChecked();
    await expect(modal.getByText('Use System Prompt', { exact: true })).toHaveCount(0);
    await expect(modal.getByText('Active Prompt Preset', { exact: true })).toHaveCount(0);
    await expect(modal.getByText('Samplers & Context', { exact: true })).toHaveCount(0);
    await expect(modal.getByRole('button', { name: 'Save preset', exact: true })).toHaveCount(0);
    await modal.getByRole('switch', { name: /Squash Consecutive System Messages/ }).click();
    await expect.poll(async () => JSON.parse(await page.getByLabel('Global generation settings').textContent()).squash_system_messages).toBe(false);
    await modal.getByText('Context Wrapping Templates', { exact: true }).click();
    await modal.getByRole('textbox', { name: 'Scenario Format ({{scenario}})', exact: true }).fill('Fixture {{scenario}}');
    await expect.poll(async () => JSON.parse(await page.getByLabel('Global generation settings').textContent()).scenario_format).toBe('Fixture {{scenario}}');
    await modal.getByText('Request Body & Header Overrides', { exact: true }).click();
    await modal.getByRole('textbox', { name: 'Include Body Parameters', exact: true }).fill('seed: 42');
    await expect.poll(async () => JSON.parse(await page.getByLabel('Global generation settings').textContent()).custom_include_body).toBe('seed: 42');
    await modal.getByRole('button', { name: 'Close settings', exact: true }).filter({ visible: true }).first().click();
    await expect(modal).toHaveCount(0);
    await expect.poll(async () => page.getByLabel('Prompt fixture document').textContent()).toBe(await page.getByLabel('Saved prompt preset').textContent());
    await expect.poll(async () => page.getByLabel('Saved prompt preset').textContent()).toBe(await page.getByLabel('Prompt fixture document').textContent());
    await page.getByRole('button', { name: 'Switch fixture preset', exact: true }).click();
    await expect.poll(async () => JSON.parse(await page.getByLabel('Global generation settings').textContent()).openai_max_context).toBe(8192);
    await expect.poll(async () => JSON.parse(await page.getByLabel('Global generation settings').textContent()).custom_include_body).toBe('seed: 42');
    await expect(page.locator('.bb-pm-footer').getByRole('button', { name: 'New', exact: true })).toBeInViewport();
    await page.getByRole('button', { name: 'Open application settings' }).click();
    await modal.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: /^Prompts/ }).click();
    await expect(modal.getByRole('switch', { name: /Squash Consecutive System Messages/ })).not.toBeChecked();
    await modal.getByPlaceholder('Search settings...').fill('continue postfix');
    await modal.locator('.bb-settings-destinations').getByRole('button', { name: /Prompt Preset Settings/ }).click();
    await expect(modal.getByRole('heading', { name: 'Prompt Preset Settings', exact: true })).toBeVisible();
    expect(await modal.locator('.bb-settings-tome__scroll').evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('global prompt settings remain editable without a selected preset', async ({ page }) => {
  await page.goto('/?fixture=prompts-page&empty=1');
  await page.getByRole('button', { name: 'Open application settings' }).click();
  const modal = page.getByRole('dialog', { name: 'Application settings' });
  await modal.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: /^Prompts/ }).click();
  await expect(modal.getByRole('switch', { name: /Squash Consecutive System Messages/ })).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Save preset', exact: true })).toHaveCount(0);
});