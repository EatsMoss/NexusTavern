import { test as base, expect } from '@playwright/test';
import { fixtureTransportRoute } from './fixtureTransport.js';

export { expect };
export const test = base.extend({
  page: async ({ page }, use) => {
    if (process.env.BOOKBOUND_BROWSER_FIXTURE_TRANSPORT !== '1') return use(page);
    const originalRoute = page.route.bind(page);
    page.route = (url, handler, options) => originalRoute(url,
      (route, request) => handler(fixtureTransportRoute(route, page), request), options);
    await page.route('**/*', (route) => route.continue());
    try { await use(page); } finally { page.route = originalRoute; }
  },
});