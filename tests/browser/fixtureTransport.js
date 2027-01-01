const origin = 'http://127.0.0.1:4317';

/** Only host fixture modules; never API, plugin frames, navigation or remote resources. */
export function isFixtureModuleRequest(request, mainFrame) {
  const url = new URL(request.url());
  return request.method() === 'GET' && request.frame() === mainFrame
    && url.origin === origin && ['script', 'stylesheet'].includes(request.resourceType())
    && ['/src/', '/tests/browser/', '/tools/plugin-sdk/', '/node_modules/', '/@vite/', '/@react-refresh']
      .some((prefix) => url.pathname.startsWith(prefix));
}

/** Preserve test mocks/aborts, substituting only their final network continuation. */
export function fixtureTransportRoute(route, page) {
  return new Proxy(route, { get(target, key) {
    if (key === 'continue') return async (options) => {
      if (options !== undefined || !isFixtureModuleRequest(target.request(), page.mainFrame())) {
        return target.continue(options);
      }
      // APIRequestContext is outside Chromium's OS network-change cancellation.
      // No retries, redirect following, new CORS headers or security flags.
      const response = await target.fetch({ maxRedirects: 0, maxRetries: 0 });
      try { await target.fulfill({ response }); } finally { await response.dispose(); }
    };
    const value = Reflect.get(target, key);
    return typeof value === 'function' ? value.bind(target) : value;
  } });
}