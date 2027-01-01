import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import test from 'node:test';
import { createPluginIntegrationConnections } from '../server/services/pluginIntegrationConnections.js';
import { createPluginIntegrationRuntime } from '../server/services/pluginIntegrationRuntime.js';
import { createPluginIntegrationJournal } from '../server/services/pluginIntegrationJournal.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginContributionHost } from '../src/core/plugins/contributions.js';
import { createLifecycle } from '../server/lifecycle.js';
import { createApp } from '../server/app.js';
import { createPluginPolicyStore } from '../server/services/pluginPolicyStore.js';
import { createToolExecution } from '../server/services/toolExecution.js';
import { createServiceIntegration, manifest as referenceManifest } from '../tools/plugin-examples/service-integration/index.js';

const owner = { pluginId: 'example.integration', version: '1.0.0' };
const permissions = ['integrations.external.read', 'integrations.local.read', 'integrations.local.submit', 'tools.execute'];
const manifest = { manifestVersion: 1, id: owner.pluginId, name: 'Integration', version: owner.version,
  api: { major: 1, minMinor: 0 }, entry: { client: 'unused.js' }, permissions: { required: [], optional: permissions } };
const request = (connection, operation, requestId = 'first') => ({ connection, operation, requestId });
async function setup(t, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-plugin-connections-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const runtime = createPluginIntegrationRuntime({ journal: createPluginIntegrationJournal({ filename: path.join(directory, 'tasks.json') }),
    ...options });
  const contributions = createPluginContributionHost();
  const host = createPluginHost({ integrations: runtime, contributions, chatContext: { getSelection: () => null,
    readStatus: () => ({ loading: false, isGenerating: false }) } });
  let api;
  host.register(manifest, { activate(value) { api = value; } }); host.setGrants(owner.pluginId, permissions); await host.enable(owner.pluginId);
  t.after(async () => { await host.shutdown(); await runtime.shutdown(); });
  return { runtime, api, directory, contributions };
}
test('API Hub connection uses one selected existing server key, supports official OpenAI and revokes endpoint changes', async (t) => {
  let connection = { id: 'native-hub', type: 'official_api', officialProviderId: 'openai', baseUrl: 'https://api.openai.test/v1',
    keys: [{ id: 'one', secretKey: 'private-one' }, { id: 'two', secretKey: 'private-two' }], preferredKeyId: 'two' };
  const calls = [];
  const { runtime, api } = await setup(t, { transport: { async request(value) { calls.push(value); return { data: [{ id: 'synthetic' }] }; } } });
  const connections = createPluginIntegrationConnections({ runtime, readHub: () => ({ connections: [connection] }),
    readSecrets: () => ({ 'private-one': 'fake-key-one', 'private-two': 'fake-key-two' }) });
  const ref = connections.approveApiHub({ ...owner, connectionId: 'native-hub' });
  assert.match(ref, /^connection_[a-f0-9]{64}$/);
  assert.deepEqual(await api.integrations.execute(request(ref, 'api-hub.models')), { models: [{ id: 'synthetic' }] });
  assert.equal(calls[0].headers.authorization, 'Bearer fake-key-two'); assert.equal(calls[0].destination, connection.baseUrl + '/models');
  connection = { ...connection, baseUrl: 'https://other.test/v1' };
  await assert.rejects(api.integrations.execute(request(ref, 'api-hub.models', 'changed')), { code: 'PLUGIN_INTEGRATION_CANCELLED' });
  assert.equal(calls.length, 1);
  for (const invalid of [{ ...connection, type: 'official_api', officialProviderId: 'claude' },
    { ...connection, type: 'custom_endpoint', endpointMode: 'rp_proxy' }, { ...connection, baseUrl: 'http://127.0.0.1:8188' }]) {
    connection = invalid; assert.throws(() => connections.approveApiHub({ ...owner, connectionId: 'native-hub' }));
  }
});
test('real fake ComfyUI status and submission use exact endpoint/configured workflow; tool declaration is not consent', async (t) => {
  let hits = 0; let posted;
  const server = http.createServer((req, res) => {
    hits += 1; res.setHeader('content-type', 'application/json');
    if (req.url === '/system_stats') return res.end('{"system":{"comfyui_version":"fake-1","private":"not returned"}}');
    assert.equal(req.url, '/prompt'); let body = '';
    req.on('data', (chunk) => { body += chunk; }); req.on('end', () => { posted = JSON.parse(body);
      res.end('{"prompt_id":"11111111-1111-4111-8111-111111111111","number":1,"node_errors":{}}'); });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  const { runtime, api, contributions } = await setup(t);
  let config = { enabled: true, useFunctionTool: true, address: `http://127.0.0.1:${server.address().port}`,
    imported: { prompt: { '1': { class_type: 'CLIPTextEncode', inputs: { text: 'Old imported text' } } } },
    workflowSettings: { values: {}, bindings: { positive: { nodeId: '1', inputName: 'text' }, negative: null, seeds: [] } } };
  const connections = createPluginIntegrationConnections({ runtime, comfyStore: { read: async () => structuredClone(config) } });
  const ref = await connections.approveComfy({ ...owner, addresses: ['127.0.0.1'], submit: true,
    definitions: { CLIPTextEncode: { input: { required: { text: ['STRING', { multiline: true }] } } } },
    prompts: { positive: 'Owner-reviewed forest', negative: '' } });
  assert.deepEqual(await api.integrations.execute(request(ref, 'comfyui.status')), { available: true, version: 'fake-1' });
  const submission = request(ref, 'comfyui.submit', 'submit');
  // A registered tool handler still invokes the same broker and cannot grant its own consent.
  let toolCalls = 0;
  api.tools.register({ id: 'image', definition: { description: 'Submit an approved workflow.', parameters: {
    type: 'object', properties: {}, required: [], additionalProperties: false } } },
  async () => { toolCalls += 1; return api.integrations.execute(submission); });
  const tools = contributions.createToolRuntime({ enabled: true });
  const handler = tools.handlers.values().next().value;
  await assert.rejects(handler({}, { signal: new AbortController().signal }));
  assert.equal(toolCalls, 1); assert.equal(hits, 1);
  runtime.approveSideEffect(api.integrations, submission);
  assert.equal((await api.integrations.execute(submission)).submitted, true);
  assert.equal(posted.prompt['1'].inputs.text, 'Owner-reviewed forest'); assert.equal(hits, 2);
  config = { ...config, enabled: false };
  await assert.rejects(api.integrations.execute(request(ref, 'comfyui.status', 'disabled')), { code: 'PLUGIN_INTEGRATION_CANCELLED' });
  assert.equal(hits, 2);
});
test('ordinary app integration composition is inert and has no public proxy, grants or arbitrary server entry', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-plugin-inert-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const policy = createPluginPolicyStore({ filename: path.join(directory, 'policy.json') });
  const app = createApp({ pluginPolicyStore: policy });
  assert.deepEqual(app.locals.pluginIntegrations.status, { closed: false, safeMode: false, pending: 0, retainedTasks: 0, connections: 0 });
  assert.equal(fs.existsSync(path.join(directory, 'policy.json')), false);
  const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => { await app.locals.pluginIntegrations.shutdown(); await new Promise((resolve) => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}/api/plugins`;
  for (const route of ['/integrations', '/execute', '/connections', '/server-entry']) {
    assert.equal((await fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 404);
  }
  const response = await fetch(base + '/policy', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: 0, safeMode: true }) });
  assert.equal(response.status, 200); assert.equal(app.locals.pluginIntegrations.status.safeMode, true);
});
test('server lifecycle cancels integration tasks, retains no automatic restart work and shuts down without leaks', async (t) => {
  const lifecycle = createLifecycle({ timeoutMs: 1000 });
  let started; const begin = new Promise((resolve) => { started = resolve; });
  const { runtime, api } = await setup(t, { lifecycle, transport: { request({ signal }) { started();
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('private-canary')), { once: true })); } } });
  const ref = runtime.approveConnection({ ...owner, kind: 'external', endpoint: 'https://fake.test/health', operations: ['service.health'] });
  const pending = api.integrations.execute(request(ref, 'service.health'));
  const rejected = assert.rejects(pending, { code: 'PLUGIN_INTEGRATION_CANCELLED' }); await begin;
  const result = await lifecycle.shutdown(); await rejected;
  assert.equal(result.graceful, true); assert.equal(runtime.status.pending, 0); assert.equal(runtime.status.closed, true);
});

test('complete reference tool uses existing execution, explicit consent, replay protection and generation Stop', async (t) => {
  let calls = 0; let resolveStarted;
  const started = new Promise((resolve) => { resolveStarted = resolve; });
  const { runtime, contributions } = await setup(t, { transport: { request({ signal }) {
    calls += 1;
    if (calls === 1) return Promise.resolve({ prompt_id: '11111111-1111-4111-8111-111111111111', number: 0 });
    resolveStarted();
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('private-canary')), { once: true }));
  } } });
  const host = createPluginHost({ integrations: runtime, contributions, chatContext: { getSelection: () => null,
    readStatus: () => ({ loading: false, isGenerating: false }) } });
  t.after(() => host.shutdown());
  const ref = runtime.approveConnection({ pluginId: referenceManifest.id, version: referenceManifest.version, kind: 'comfyui',
    endpoint: 'http://127.0.0.1:8188', operations: ['comfyui.submit'], local: true, addresses: ['127.0.0.1'],
    workflow: { '1': { class_type: 'Approved', inputs: {} } } });
  let api;
  host.register(referenceManifest, createServiceIntegration({ connection: ref, submissionId: 'reference', onReady(value) { api = value; } }));
  host.setGrants(referenceManifest.id, referenceManifest.permissions.required); await host.enable(referenceManifest.id);
  const tools = contributions.createToolRuntime({ enabled: true }); const name = tools.registry.list()[0].name;
  const run = () => {
    let turns = 0;
    return createToolExecution(tools).run({ protocol: 'openai', payload: { messages: [] }, enabled: true,
      requestTurn: async () => ++turns === 1 ? { calls: [{ id: 'synthetic', name, arguments: {} }] } : { calls: [], text: 'Done' } });
  };
  const denied = await run(); assert.equal(denied.transcript[0].results[0].isError, true); assert.equal(calls, 0);
  runtime.approveSideEffect(api, request(ref, 'comfyui.submit', 'reference'));
  const accepted = await run(); assert.equal(accepted.transcript[0].results[0].output.submitted, true); assert.equal(calls, 1);
  await run(); assert.equal(calls, 1);
  await host.disable(referenceManifest.id); await host.unregister(referenceManifest.id);
  host.register(referenceManifest, createServiceIntegration({ connection: ref, submissionId: 'stop', onReady(value) { api = value; } }));
  host.setGrants(referenceManifest.id, referenceManifest.permissions.required); await host.enable(referenceManifest.id);
  runtime.approveSideEffect(api, request(ref, 'comfyui.submit', 'stop'));
  const controller = new AbortController();
  const cancellableTools = contributions.createToolRuntime({ enabled: true, signal: controller.signal });
  const pending = cancellableTools.handlers.values().next().value({}, { signal: controller.signal });
  const rejected = assert.rejects(pending); await started; controller.abort(); await rejected;
  await new Promise((resolve) => setImmediate(resolve)); assert.equal(runtime.status.pending, 0); assert.equal(calls, 2);
});
