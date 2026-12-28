import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => { throw error; });
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto('/');
});

test('native browser event boundary denies forged authority, coalesces payload-free callbacks and revokes immediately', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createPluginHost } = await import('/src/core/plugins/host.js');
    const listeners = new Set();
    const host = createPluginHost({ chatContext: {
      getSelection: () => ({ revision: 1, cardId: null, chatFile: null }), readStatus: () => ({}),
      subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    } });
    let context;
    host.register({ manifestVersion: 1, id: 'fixture.events', name: 'Events', version: '1.0.0',
      api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: [], optional: ['context.chat.read'] } },
    { activate(value) { context = value; } });
    await host.enable('fixture.events');
    const code = (action) => { try { action(); return 'unexpected'; } catch (error) { return error.code; } };
    const denied = code(() => context.events.subscribeSelectedChat(() => {}));
    const forged = code(() => context.events.subscribeSelectedChat(() => {}, { pluginId: 'forged', grants: ['context.chat.read'] }));
    host.setGrants('fixture.events', ['context.chat.read']);
    const received = [];
    const unsubscribe = context.events.subscribeSelectedChat((...args) => { received.push(args); });
    for (let index = 0; index < 20; index += 1) for (const listener of listeners) listener({ private: 'private-history' });
    const synchronous = received.length;
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (const listener of listeners) listener('private-token');
    host.revoke('fixture.events');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const afterRevoke = listeners.size;
    host.setGrants('fixture.events', ['context.chat.read']); unsubscribe();
    context.events.subscribeSelectedChat(() => {});
    await host.disable('fixture.events');
    const afterStop = listeners.size;
    const old = code(() => context.events.subscribeSelectedChat(() => {}));
    await host.shutdown();
    return { denied, forged, synchronous, received, afterRevoke, afterStop, old,
      keys: Object.keys(context.events), frozen: Object.isFrozen(context.events) };
  });
  expect(result).toEqual({ denied: 'PLUGIN_PERMISSION_DENIED', forged: 'PLUGIN_EVENT_LISTENER_INVALID', synchronous: 0,
    received: [[]], afterRevoke: 0, afterStop: 0, old: 'PLUGIN_ACCESS_INSTANCE_INVALID',
    keys: ['subscribeSelectedChat'], frozen: true });
});

test('native browser owner closure cancels queued notifications and async listener failures stay local', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createPluginHost } = await import('/src/core/plugins/host.js');
    const { createSelectedChatNotifications } = await import('/src/core/plugins/chatNotifications.js');
    const source = createSelectedChatNotifications();
    const host = createPluginHost({ chatContext: { getSelection: () => ({ revision: 1, cardId: null, chatFile: null }),
      readStatus: () => ({}), subscribe: source.subscribe } });
    let events; let healthy = 0; let failing = 0;
    host.register({ manifestVersion: 1, id: 'fixture.events', name: 'Events', version: '1.0.0',
      api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'] } },
    { activate(value) { events = value.events; } });
    host.setGrants('fixture.events', ['context.chat.read']); await host.enable('fixture.events');
    events.subscribeSelectedChat(() => { failing += 1; return Promise.reject(new Error('private-secret')); });
    events.subscribeSelectedChat(() => { healthy += 1; });
    source.publish({ revision: 1, loading: false, isGenerating: false });
    await new Promise((resolve) => setTimeout(resolve, 0));
    source.publish({ revision: 2, loading: false, isGenerating: false }); source.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    let closed;
    try { events.subscribeSelectedChat(() => {}); } catch (error) { closed = error.code; }
    await host.shutdown();
    return { healthy, failing, closed };
  });
  expect(result).toEqual({ healthy: 1, failing: 1, closed: 'PLUGIN_EVENT_SOURCE_CLOSED' });
});
