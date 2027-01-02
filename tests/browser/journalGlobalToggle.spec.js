import { test, expect } from './test.js';

for (const width of [1440, 360]) {
  test(`lorebook global toggle uses the planet icon and remains accessible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/api/worlds/Book/embedding-status', (route) => route.fulfill({
      json: { ok: true, state: 'idle', indexedChunks: 0, totalChunks: 0 },
    }));
    await page.goto('/?fixture=compact-cards');
    await page.evaluate(async () => {
      const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
      const { JournalBookView } = await import('/src/features/worlds/JournalBookView.jsx');
      const container = globalThis.document.createElement('div');
      globalThis.document.body.append(container);
      function Fixture() {
        const [isGlobal, setGlobal] = React.useState(false);
        const [changes, setChanges] = React.useState([]);
        return React.createElement('section', { 'aria-label': 'Global toggle fixture' },
          React.createElement(JournalBookView, {
            bookDoc: { name: 'Book', entries: [] },
            isGlobal,
            onToggleGlobal: (name, enabled) => {
              setChanges((previous) => [...previous, { name, enabled }]);
              setGlobal(enabled);
            },
          }),
          React.createElement('output', { 'aria-label': 'Global changes' }, JSON.stringify(changes)),
        );
      }
      createRoot(container).render(React.createElement(Fixture));
    });
    const fixture = page.getByRole('region', { name: 'Global toggle fixture' });
    const toggle = fixture.getByRole('switch', { name: 'Enable this lorebook globally across all chats', exact: true });
    const label = fixture.locator('.bb-journal-book__head-actions .bb-m3-switch-inline__label');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(label).toHaveText('');
    await expect(label.locator('svg')).toBeVisible();
    await label.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(fixture.getByLabel('Global changes')).toHaveText('[{"name":"Book","enabled":true}]');
    await toggle.focus();
    await expect(page.getByRole('tooltip')).toContainText('Enable this lorebook globally across all chats');
    await toggle.press('Space');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(fixture.getByLabel('Global changes')).toHaveText('[{"name":"Book","enabled":true},{"name":"Book","enabled":false}]');
  });
}