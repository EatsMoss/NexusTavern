import { test, expect } from './test.js';

for (const width of [1440, 360]) {
  for (const subtitle of ['', 'Unsaved edits']) {
    test(`subscreen header has equal vertical spacing ${subtitle ? 'with' : 'without'} subtitle at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/?fixture=compact-cards');
      await page.evaluate(async ({ subtitle }) => {
        const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
        const { PanelScreenHeader } = await import('/src/ui/molecules/PanelScreenHeader/PanelScreenHeader.jsx');
        const { Button } = await import('/src/ui/atoms/Button/Button.jsx');
        const container = globalThis.document.createElement('section');
        container.setAttribute('aria-label', 'Header spacing fixture');
        container.style.cssText = 'position: fixed; inset: 0; padding: 12px;';
        globalThis.document.body.append(container);
        createRoot(container).render(React.createElement(React.Fragment, null,
          React.createElement(PanelScreenHeader, {
            title: 'Lorebook', subtitle, icon: 'book', onBack: () => {},
            actions: React.createElement(Button, { size: 'sm', icon: 'save', 'aria-label': 'Save' }),
          }),
          React.createElement(PanelScreenHeader, { title: 'Worlds', variant: 'page' }),
        ));
      }, { subtitle });

      const fixture = page.getByRole('region', { name: 'Header spacing fixture' });
      const header = fixture.locator('.bb-panel-screen-header--subscreen');
      await expect(header).toBeVisible();
      if (subtitle) await expect(header).toContainText(subtitle);
      const spacing = await header.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        const children = Array.from(node.children, (child) => child.getBoundingClientRect());
        const style = globalThis.getComputedStyle(node);
        return {
          paddingTop: style.paddingTop,
          paddingBottom: style.paddingBottom,
          above: Math.min(...children.map((child) => child.top)) - rect.top,
          below: rect.bottom - Math.max(...children.map((child) => child.bottom)),
        };
      });
      expect(spacing.paddingTop).toBe('8px');
      expect(spacing.paddingBottom).toBe(spacing.paddingTop);
      expect(spacing.above).toBeGreaterThan(0);
      expect(Math.abs(spacing.above - spacing.below)).toBeLessThan(1);

      const pagePadding = await fixture.locator('.bb-panel-screen-header--page').evaluate((node) => {
        const style = globalThis.getComputedStyle(node);
        return [style.paddingTop, style.paddingBottom];
      });
      expect(pagePadding).toEqual(['2px', '2px']);
    });
  }
}