import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => { throw error; });
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto('/');
});

test('plugin contracts and registry run as native browser ESM with owned cleanup and no duplicate activation', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createPluginRegistry } = await import('/src/core/plugins/registry.js');
    const { parsePluginManifest } = await import('/src/core/plugins/manifest.js');
    const manifest = parsePluginManifest(JSON.stringify({ manifestVersion: 1, id: 'fixture.notes', name: 'Notes',
      version: '1.0.0', api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: [] } }));
    const registry = createPluginRegistry();
    let activations = 0;
    let disposed = 0;
    let context;
    const states = [];
    registry.subscribe(() => { states.push(registry.get(manifest.id)?.state); });
    registry.register(manifest, { activate(value) {
      activations += 1; context = value;
      value.onDispose(() => { disposed += 1; });
    } });
    const first = registry.enable(manifest.id);
    const sharedEnable = registry.enable(manifest.id) === first;
    await first;
    await registry.enable(manifest.id);
    const active = registry.get(manifest.id);
    active.manifest.name = 'Changed';
    const detached = registry.get(manifest.id).manifest.name === 'Notes';
    const disabled = registry.disable(manifest.id);
    const abortedImmediately = context.signal.aborted;
    const sharedDisable = registry.disable(manifest.id) === disabled;
    await disabled;
    await registry.enable(manifest.id);
    const newInstance = active.instanceId !== registry.get(manifest.id).instanceId;
    const shutdown = await registry.shutdown();
    return { activations, disposed, states, sharedEnable, sharedDisable, abortedImmediately,
      detached, newInstance, graceful: shutdown.graceful, finalState: registry.get(manifest.id).state };
  });
  expect(result).toEqual({ activations: 2, disposed: 2,
    states: ['disabled', 'activating', 'active', 'deactivating', 'disabled', 'activating', 'active',
      'deactivating', 'disabled', 'disabled'],
    sharedEnable: true, sharedDisable: true, abortedImmediately: true, detached: true,
    newInstance: true, graceful: true, finalState: 'disabled' });
});

test('browser registry rejects late activation and drains resources registered after cancellation', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createPluginRegistry } = await import('/src/core/plugins/registry.js');
    const registry = createPluginRegistry();
    let entered;
    let release;
    const started = new Promise((resolve) => { entered = resolve; });
    const wait = new Promise((resolve) => { release = resolve; });
    let disposed = 0;
    let signal;
    registry.register({ manifestVersion: 1, id: 'fixture.late', name: 'Late', version: '1.0.0',
      api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: [] } },
    { async activate(context) {
      signal = context.signal; entered(); await wait;
      context.onDispose(() => { disposed += 1; });
    } });
    const enabled = registry.enable('fixture.late').then(() => 'unexpected-active', (error) => error.code);
    await started;
    const disabled = registry.disable('fixture.late');
    const abortedImmediately = signal.aborted;
    const stoppingState = registry.get('fixture.late').state;
    release();
    const code = await enabled;
    await disabled;
    const snapshot = registry.get('fixture.late');
    const shutdown = await registry.shutdown();
    return { code, disposed, abortedImmediately, stoppingState, state: snapshot.state,
      recoveryRequired: snapshot.recoveryRequired, instanceId: snapshot.instanceId, graceful: shutdown.graceful };
  });
  expect(result).toEqual({ code: 'PLUGIN_OPERATION_CANCELLED', disposed: 1, abortedImmediately: true,
    stoppingState: 'deactivating', state: 'disabled', recoveryRequired: false, instanceId: null, graceful: true });
});
