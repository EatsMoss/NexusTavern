import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => { throw error; });
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto('/');
});

test('browser host composition requires explicit grants and supplies only a bound context to its trusted adapter', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createPluginHost } = await import('/src/core/plugins/host.js');
    let ownerReads = 0;
    const host = createPluginHost({ chatContext: {
      getSelection() { ownerReads += 1; return { revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }; },
      readStatus() { return { loading: false, isGenerating: false, messages: ['private-message'] }; },
    } });
    let context;
    let initial;
    let disposed = 0;
    host.register({ manifestVersion: 1, id: 'fixture.reference', name: 'Reference', version: '1.0.0',
      api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'] } },
    { async activate(value) {
      context = value; value.onDispose(() => { disposed += 1; });
      initial = await value.context.getSelectedChat();
    } });
    const denied = await host.enable('fixture.reference').then(() => 'unexpected', (error) => error.toJSON());
    const deniedOwnerReads = ownerReads;
    const deniedState = host.get('fixture.reference').state;
    host.setGrants('fixture.reference', ['context.chat.read']);
    await host.enable('fixture.reference');
    const contextKeys = Object.keys(context);
    const apiKeys = Object.keys(context.context);
    const frozen = Object.isFrozen(context) && Object.isFrozen(context.context);
    const firstId = context.instanceId;
    await host.disable('fixture.reference');
    const oldCode = await context.context.getSelectedChat().then(() => 'unexpected', (error) => error.code);
    await host.enable('fixture.reference');
    const newInstance = context.instanceId !== firstId;
    const shutdown = await host.shutdown();
    return { deniedCode: denied.code, deniedOperation: denied.operation, deniedOwnerReads, deniedState,
      contextKeys, apiKeys, frozen, initial, oldCode, newInstance, disposed, graceful: shutdown.graceful };
  });
  expect(result).toEqual({ deniedCode: 'PLUGIN_PERMISSION_DENIED', deniedOperation: 'enable', deniedOwnerReads: 0,
    deniedState: 'disabled', contextKeys: ['pluginId', 'instanceId', 'signal', 'onDispose', 'context', 'events', 'commands'],
    apiKeys: ['getSelectedChat'], frozen: true, initial: { selectionRevision: 1,
      chat: { cardId: 'Fixture.json', chatFile: 'first.jsonl', loading: false, isGenerating: false } },
    oldCode: 'PLUGIN_ACCESS_INSTANCE_INVALID', newInstance: true, disposed: 2, graceful: true });
});

test('browser host rechecks grants before activation and a failed admission does not call trusted cleanup', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createPluginHost } = await import('/src/core/plugins/host.js');
    const host = createPluginHost({ chatContext: {
      getSelection: () => ({ revision: 1, cardId: null, chatFile: null }),
      readStatus: () => ({ loading: false, isGenerating: false }),
    } });
    let activated = 0;
    let deactivated = 0;
    host.register({ manifestVersion: 1, id: 'fixture.reference', name: 'Reference', version: '1.0.0',
      api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'] } },
    { activate() { activated += 1; }, deactivate() { deactivated += 1; } });
    host.setGrants('fixture.reference', ['context.chat.read']);
    const enabled = host.enable('fixture.reference').then(() => 'unexpected', (error) => error.code);
    host.revoke('fixture.reference');
    const code = await enabled;
    const failed = { activated, deactivated, state: host.get('fixture.reference').state };
    host.setGrants('fixture.reference', ['context.chat.read']); await host.enable('fixture.reference');
    await host.shutdown();
    return { code, failed, activated, deactivated };
  });
  expect(result).toEqual({ code: 'PLUGIN_ACTIVATION_FAILED', failed: { activated: 0, deactivated: 0, state: 'failed' },
    activated: 1, deactivated: 1 });
});

test('browser host shutdown cancels requests immediately, shares its promise and drains independent cleanup', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createPluginHost } = await import('/src/core/plugins/host.js');
    let releaseRead;
    let readStarted;
    let releaseCleanup;
    const started = new Promise((resolve) => { readStarted = resolve; });
    const cleanup = new Promise((resolve) => { releaseCleanup = resolve; });
    const host = createPluginHost({ chatContext: {
      getSelection: () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }),
      readStatus() { readStarted(); return new Promise((resolve) => { releaseRead = resolve; }); },
    } });
    let context;
    let reentered;
    let disposed = 0;
    host.register({ manifestVersion: 1, id: 'fixture.reference', name: 'Reference', version: '1.0.0',
      api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'] } },
    { activate(value) {
      context = value;
      value.signal.addEventListener('abort', () => { reentered = host.shutdown(); }, { once: true });
      value.onDispose(() => cleanup);
      value.onDispose(() => { disposed += 1; });
    } });
    host.setGrants('fixture.reference', ['context.chat.read']); await host.enable('fixture.reference');
    const pending = context.context.getSelectedChat().then(() => 'unexpected', (error) => error.code);
    await started;
    const shutdown = host.shutdown();
    const closedImmediately = host.closed && context.signal.aborted;
    const shared = shutdown === host.shutdown() && reentered === shutdown;
    const readCode = await pending;
    let finished = false;
    void shutdown.then(() => { finished = true; });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const waiting = !finished && disposed === 1;
    releaseCleanup(); releaseRead({ loading: false, isGenerating: false });
    return { closedImmediately, shared, readCode, waiting, graceful: (await shutdown).graceful };
  });
  expect(result).toEqual({ closedImmediately: true, shared: true, readCode: 'PLUGIN_ACCESS_CLOSED', waiting: true, graceful: true });
});
