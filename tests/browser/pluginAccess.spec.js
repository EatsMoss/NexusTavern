import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => { throw error; });
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto('/');
});

test('browser plugin context denies ungranted and forged instances and only returns allowlisted chat status', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createPluginRegistry } = await import('/src/core/plugins/registry.js');
    const { createPluginAccessController } = await import('/src/core/plugins/access.js');
    const { createPluginContextHost } = await import('/src/core/plugins/context.js');
    const registry = createPluginRegistry();
    const access = createPluginAccessController({ registry });
    let reads = 0;
    const host = createPluginContextHost({ access,
      getSelection: () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl', secrets: 'private' }),
      readStatus() { reads += 1; return { loading: false, isGenerating: true, messages: ['private'], providerKey: 'private' }; },
    });
    let context;
    registry.register({ manifestVersion: 1, id: 'fixture.notes', name: 'Notes', version: '1.0.0',
      api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'] } },
    { activate(value) { context = value; } });
    await registry.enable('fixture.notes');
    const api = host.bind(context);
    const denied = await api.getSelectedChat().then(() => 'unexpected', (error) => error.code);
    const deniedReads = reads;
    let forged;
    try { host.bind({ ...context }); } catch (error) { forged = error.code; }
    access.setGrants('fixture.notes', ['context.chat.read']);
    const snapshot = await api.getSelectedChat();
    access.dispose(); await registry.shutdown();
    return { denied, deniedReads, forged, snapshot, reads };
  });
  expect(result).toEqual({ denied: 'PLUGIN_PERMISSION_DENIED', deniedReads: 0,
    forged: 'PLUGIN_ACCESS_INSTANCE_INVALID', reads: 1,
    snapshot: { selectionRevision: 1, chat: { cardId: 'Fixture.json', chatFile: 'first.jsonl', loading: false, isGenerating: true } } });
});

test('browser revocation aborts pending context status and regrant cannot revive its answer', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createPluginRegistry } = await import('/src/core/plugins/registry.js');
    const { createPluginAccessController } = await import('/src/core/plugins/access.js');
    const { createPluginContextHost } = await import('/src/core/plugins/context.js');
    const registry = createPluginRegistry();
    const access = createPluginAccessController({ registry });
    let entered;
    let release;
    const started = new Promise((resolve) => { entered = resolve; });
    const wait = new Promise((resolve) => { release = resolve; });
    let signal;
    let pending = true;
    const host = createPluginContextHost({ access,
      getSelection: () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }),
      readStatus(value) {
        signal = value.signal; entered();
        return pending ? wait : { loading: false, isGenerating: false };
      },
    });
    let context;
    registry.register({ manifestVersion: 1, id: 'fixture.notes', name: 'Notes', version: '1.0.0',
      api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'] } },
    { activate(value) { context = value; } });
    access.setGrants('fixture.notes', ['context.chat.read']); await registry.enable('fixture.notes');
    const api = host.bind(context);
    const old = api.getSelectedChat().then(() => 'unexpected', (error) => error.code);
    await started;
    access.revoke('fixture.notes');
    const abortedImmediately = signal.aborted;
    access.setGrants('fixture.notes', ['context.chat.read']);
    const code = await old;
    release({ loading: false, isGenerating: false }); pending = false;
    const fresh = await api.getSelectedChat();
    access.dispose(); await registry.shutdown();
    return { code, abortedImmediately, fresh };
  });
  expect(result).toEqual({ code: 'PLUGIN_PERMISSION_REVOKED', abortedImmediately: true,
    fresh: { selectionRevision: 1, chat: { cardId: 'Fixture.json', chatFile: 'first.jsonl', loading: false, isGenerating: false } } });
});

test('browser context rejects A to B to A selection and invalidates a stopped lifecycle binding', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createPluginRegistry } = await import('/src/core/plugins/registry.js');
    const { createPluginAccessController } = await import('/src/core/plugins/access.js');
    const { createPluginContextHost } = await import('/src/core/plugins/context.js');
    const registry = createPluginRegistry();
    const access = createPluginAccessController({ registry });
    let selected = { revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' };
    let entered;
    let release;
    const started = new Promise((resolve) => { entered = resolve; });
    const wait = new Promise((resolve) => { release = resolve; });
    const host = createPluginContextHost({ access, getSelection: () => selected,
      readStatus() { entered(); return wait; } });
    let context;
    registry.register({ manifestVersion: 1, id: 'fixture.notes', name: 'Notes', version: '1.0.0',
      api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'] } },
    { activate(value) { context = value; } });
    access.setGrants('fixture.notes', ['context.chat.read']); await registry.enable('fixture.notes');
    const api = host.bind(context);
    const old = api.getSelectedChat().then(() => 'unexpected', (error) => error.code);
    await started;
    selected = { ...selected, revision: 2, chatFile: 'second.jsonl' };
    selected = { ...selected, revision: 3, chatFile: 'first.jsonl' };
    release({ loading: false, isGenerating: false });
    const stale = await old;
    await registry.disable('fixture.notes'); await registry.enable('fixture.notes');
    const stopped = await api.getSelectedChat().then(() => 'unexpected', (error) => error.code);
    access.dispose(); await registry.shutdown();
    return { stale, stopped };
  });
  expect(result).toEqual({ stale: 'PLUGIN_CONTEXT_STALE', stopped: 'PLUGIN_ACCESS_INSTANCE_INVALID' });
});
