import test from 'node:test';
import assert from 'node:assert/strict';
import { createPluginIntegrationRuntime } from '../server/services/pluginIntegrationRuntime.js';
import { createPluginZipIntegrations } from '../server/services/pluginZipIntegrations.js';
import { createPluginIntegrationBridge } from '../src/app/plugins/integrationBridge.js';
import { packageManifest } from './pluginPackageHelpers.js';

function setup(t, options = {}) {
  let allowed = true; let safeMode = false; let calls = 0; let grants;
  const manifest = packageManifest({ permissions: { required: ['integrations.local.read', 'integrations.local.submit'] } });
  grants = manifest.permissions.required;
  const runtime = createPluginIntegrationRuntime({ transport: { async request({ signal }) { calls += 1;
    if (options.wait) await options.wait(signal); return { system: { comfyui_version: 'synthetic' }, devices: [] }; } },
    journal: { async reserve() {}, async settle() {} } });
  const service = createPluginZipIntegrations({ runtime, getSafeMode: () => safeMode,
    packages: { authorizeRuntime(id, token) { if (!allowed || id !== manifest.id || token !== 'token') throw new Error('denied'); return grants; },
      list: () => [{ id: manifest.id, manifest }] },
    connections: { list: async () => [{ id: 'configured', label: 'Configured synthetic service' }],
      approve: async () => runtime.approveConnection({ pluginId: manifest.id, version: manifest.version, kind: 'comfyui',
        endpoint: 'http://127.0.0.1:8188', local: true, addresses: ['127.0.0.1'], operations: ['comfyui.status', 'comfyui.submit'],
        workflow: { '1': { class_type: 'Approved', inputs: {} } } }) } });
  t.after(async () => { service.shutdown(); await runtime.shutdown(); });
  return { service, manifest, calls: () => calls, revoke: () => { allowed = false; }, safe: () => { safeMode = true; },
    replaceGrants: (value) => { grants = value; }, runtime };
}
test('ZIP integration requires connection consent; duplicate, cross-token, extras and arbitrary HTTP are refused', async (t) => {
  const { service, manifest, calls } = setup(t); const id = manifest.id;
  const request = { operation: 'comfyui.status', requestId: 'status' };
  const review = await service.review(id, 'token', request); assert.equal(calls(), 0);
  assert.deepEqual(await service.review(id, 'token', request), review);
  await assert.rejects(service.review(id, 'token', { ...request, url: 'https://evil.test' }), { code: 'PLUGIN_INTEGRATION_INVALID' });
  await assert.rejects(service.review(id, 'token', { ...request, operation: 'http.fetch' }), { code: 'PLUGIN_INTEGRATION_INVALID' });
  assert.throws(() => service.poll(id, 'other', review.task.id), { code: 'PLUGIN_INTEGRATION_DENIED' });
  await assert.rejects(service.approve(id, 'token', review.task.id, 'other'), { code: 'PLUGIN_INTEGRATION_DENIED' });
  await service.approve(id, 'token', review.task.id, 'configured');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(service.poll(id, 'token', review.task.id).status, 'completed'); assert.equal(calls(), 1);
  await assert.rejects(service.approve(id, 'token', review.task.id, 'configured'), { code: 'PLUGIN_INTEGRATION_CONFLICT' });
});
test('concurrent duplicate reviews share one consent task', async (t) => {
  const { service, manifest } = setup(t);
  const request = { operation: 'comfyui.status', requestId: 'concurrent' };
  const reviews = await Promise.all(Array.from({ length: 8 }, () => service.review(manifest.id, 'token', request)));
  assert.equal(new Set(reviews.map((review) => review.task.id)).size, 1);
});
test('grant replacement refuses approval immediately, before the background guard runs', async (t) => {
  const { service, manifest, replaceGrants, calls } = setup(t);
  const review = await service.review(manifest.id, 'token', { operation: 'comfyui.status', requestId: 'replacement' });
  replaceGrants(['integrations.local.submit']);
  await assert.rejects(service.approve(manifest.id, 'token', review.task.id, 'configured'), { code: 'PLUGIN_INTEGRATION_DENIED' });
  assert.equal(calls(), 0);
});
test('safe mode, runtime closure and revocation cancel in-flight server work and prevent late reads', async (t) => {
  let stopped = false;
  const { service, manifest, revoke } = setup(t, { wait: (signal) => new Promise((resolve) => signal.addEventListener('abort', () => { stopped = true; resolve(); }, { once: true })) });
  const review = await service.review(manifest.id, 'token', { operation: 'comfyui.status', requestId: 'revoked' });
  await service.approve(manifest.id, 'token', review.task.id, 'configured'); revoke();
  await new Promise((resolve) => setTimeout(resolve, 180)); assert.equal(stopped, true);
  assert.throws(() => service.poll(manifest.id, 'token', review.task.id), { code: 'PLUGIN_INTEGRATION_DENIED' });
});
test('safe mode and cancelled reviews cannot approve a submission', async (t) => {
  const { service, manifest, calls, safe } = setup(t);
  const review = await service.review(manifest.id, 'token', { operation: 'comfyui.submit', requestId: 'job' });
  assert.equal(calls(), 0); service.cancel(manifest.id, 'token', review.task.id);
  await assert.rejects(service.approve(manifest.id, 'token', review.task.id, 'configured'), { code: 'PLUGIN_INTEGRATION_CONFLICT' });
  safe(); await assert.rejects(service.review(manifest.id, 'token', { operation: 'comfyui.status', requestId: 'safe' }), { code: 'PLUGIN_INTEGRATION_DENIED' });
});
test('confirmed submission dispatches once; closure prevents replacement token from reading its result', async (t) => {
  const { service, manifest, calls } = setup(t);
  const request = { operation: 'comfyui.submit', requestId: 'confirmed-job' };
  const review = await service.review(manifest.id, 'token', request);
  assert.equal(calls(), 0);
  await service.approve(manifest.id, 'token', review.task.id, 'configured');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls(), 1);
  await assert.rejects(service.approve(manifest.id, 'token', review.task.id, 'configured'), { code: 'PLUGIN_INTEGRATION_CONFLICT' });
  service.close(manifest.id, 'token');
  assert.throws(() => service.poll(manifest.id, 'token', review.task.id), { code: 'PLUGIN_INTEGRATION_DENIED' });
});
test('browser bridge keeps token and approval out of plugin API and cleans resources on disposal', async () => {
  const calls = []; const controller = new AbortController(); let dispose;
  const bridge = createPluginIntegrationBridge({ tokens: new Map([['example.plugin', 'secret']]), transport: async (id, action, body) => {
    calls.push({ id, action, body }); return action === 'review' ? { task: { id: 'server', status: 'awaiting-consent' }, targets: [{ id: 'c', label: 'C' }] }
      : { task: { id: 'server', status: action === 'approve' ? 'running' : 'completed', result: { available: true } } };
  } });
  const api = bridge.bind({ pluginId: 'example.plugin', instanceId: 'one', onDispose(fn) { dispose = fn; } },
    { createCapabilityLease: () => ({ signal: controller.signal, assertCurrent() { controller.signal.throwIfAborted(); }, cancel() { controller.abort(); }, close() {} }) });
  assert.deepEqual(Object.keys(api).sort(), ['cancel', 'poll', 'start']);
  const id = await api.start({ operation: 'api-hub.models', requestId: 'models' });
  assert.equal(calls.length, 1); assert.equal(bridge.list()[0].status, 'awaiting-consent');
  await bridge.approve(id, 'c'); assert.equal((await api.poll(id)).status, 'completed');
  dispose(); assert.equal(bridge.list().length, 0);
});