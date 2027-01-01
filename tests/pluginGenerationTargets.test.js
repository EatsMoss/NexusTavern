import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { createPluginGenerationService } from '../server/services/pluginGeneration.js';
import { listPluginGenerationTargets } from '../server/services/pluginGenerationProvider.js';
import { createPluginGenerationBridge } from '../src/app/plugins/generationBridge.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';
import { packageManifest } from './pluginPackageHelpers.js';

const target = { connectionId: 'c', connectionName: 'Connection', modelId: 'm', modelName: 'Model', protocol: 'anthropic', isCurrent: true };

test('target catalog projects protocol per model, current selection and no connection secrets', () => {
  const choices = listPluginGenerationTargets({ activeConnectionId: 'c', activeModelId: 'm', connections: [{
    id: 'c', name: 'Connection', keys: [{ secret: 'PRIVATE' }], baseUrl: 'PRIVATE',
    models: [{ id: 'm', name: 'Model', protocol: 'anthropic', extra: 'PRIVATE' }, { id: 'other', protocol: 'gemini' }],
  }] });
  assert.equal(choices[0].current, true); assert.equal(choices[1].current, false);
  assert.equal(choices[1].protocol, 'gemini'); assert.equal(choices[1].modelName, 'other');
  assert.doesNotMatch(JSON.stringify(choices), /PRIVATE|keys|baseUrl/);
});

test('server target listing requires current runtime grant, copies safe fields and never dispatches', () => {
  let grants = ['generation.request']; let reads = 0;
  const source = { ...target, current: true, apiKey: 'PRIVATE', url: 'PRIVATE' };
  const service = createPluginGenerationService({ authorizeRuntime(id, token) {
    if (id !== 'plugin' || token !== 'token') throw new Error('Denied'); return grants;
  }, targets() { reads += 1; return [source]; }, run() { assert.fail('No provider call'); } });
  assert.deepEqual(service.listTargets('plugin', 'token'), [target]);
  const result = service.listTargets('plugin', 'token'); result[0].modelId = 'changed';
  assert.equal(source.modelId, 'm');
  grants = []; assert.throws(() => service.listTargets('plugin', 'token'), { code: 'PLUGIN_GENERATION_DENIED' });
  assert.throws(() => service.listTargets('plugin', 'expired'));
  assert.equal(reads, 2); service.shutdown();
  const empty = createPluginGenerationService({ authorizeRuntime: () => ['generation.request'], targets: () => [] });
  assert.deepEqual(empty.listTargets('plugin', 'token'), []); empty.shutdown();
});

async function fixture(t, transport) {
  const tokens = new Map([['fixture.package', 'token']]);
  const chatContext = { getSelection: () => ({ revision: 1, cardId: null, chatFile: null }),
    readStatus: () => ({ loading: false, isGenerating: false }), subscribe: () => () => {} };
  const bridge = createPluginGenerationBridge({ tokens, chatContext, transport });
  const host = createPluginHost({ chatContext, generation: bridge }); t.after(() => host.shutdown());
  let context;
  const manifest = packageManifest({ permissions: { required: [], optional: ['generation.request'] } });
  host.register(manifest, { activate(api) { context = api; } }); await host.enable(manifest.id);
  return { host, tokens, context, id: manifest.id };
}

test('real RPC target listing is default-denied, accepts no parameters and rechecks revocation', async (t) => {
  let calls = 0;
  const { host, context, id } = await fixture(t, async (pluginId, operation, body, signal) => {
    calls += 1; assert.equal(pluginId, 'fixture.package'); assert.equal(operation, 'targets');
    assert.deepEqual(body, { token: 'token' }); assert.equal(signal.aborted, false); return { targets: [target] };
  });
  const { port1, port2 } = new MessageChannel(); const channel = 'a'.repeat(64);
  const broker = createPluginRpcBroker({ port: port1, channel, context });
  const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); });
  await assert.rejects(client.api.generation.listTargets(), { code: 'PLUGIN_PERMISSION_DENIED' }); assert.equal(calls, 0);
  host.setGrants(id, ['generation.request']);
  assert.deepEqual(await client.api.generation.listTargets(), [target]);
  await assert.rejects(client.api.generation.listTargets({ token: 'forged' }), { code: 'PLUGIN_RPC_METHOD_INVALID' });
  host.setGrants(id, []);
  await assert.rejects(client.api.generation.listTargets(), { code: 'PLUGIN_PERMISSION_DENIED' }); assert.equal(calls, 1);
});

for (const change of ['token', 'grant', 'disable', 'safeMode']) test(`in-flight target listing rejects stale ${change}`, async (t) => {
  let release; let signal;
  const { host, tokens, context, id } = await fixture(t, (_id, _operation, _body, incoming) => {
    signal = incoming; return new Promise((resolve) => { release = resolve; });
  });
  host.setGrants(id, ['generation.request']);
  const pending = context.generation.listTargets(); const rejected = assert.rejects(pending);
  if (change === 'token') tokens.set(id, 'new-token');
  if (change === 'grant') host.setGrants(id, []);
  if (change === 'disable') await host.disable(id);
  if (change === 'safeMode') await host.setSafeMode(true);
  release({ targets: [target] }); await rejected;
  if (change !== 'token') assert.equal(signal.aborted, true);
});