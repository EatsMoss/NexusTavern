import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { MessageChannel } from 'node:worker_threads';
import { createPluginConnectionService } from '../server/services/pluginConnectionService.js';
import { createPluginConnectorStore } from '../server/services/pluginConnectorStore.js';
import { createPluginIntegrationJournal } from '../server/services/pluginIntegrationJournal.js';
import { createPluginEndpointTransport } from '../server/services/pluginEndpointTransport.js';
import { createApp } from '../server/app.js';
import { createPluginsRouter } from '../server/routes/plugins.js';
import { getDerivedAuthId } from '../server/utils/auth.js';
import { createPluginConnectionBridge } from '../src/app/plugins/connectionBridge.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';
import { validatePluginManifest } from '../src/core/plugins/manifest.js';
import { packageManifest } from './pluginPackageHelpers.js';

const declaration = { id: 'tts', label: 'Voice service', defaultUrl: 'https://voice.test', requiresSecret: true, localAllowed: true };
const request = (patch = {}) => ({ requestId: 'test-request', connectionId: 'hub', method: 'POST', path: '/rerank', body: { model: 'new-api' }, responseType: 'json', ...patch });
async function fixture(t, patch = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bb-connectors-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const secrets = { hubKey: 'server-secret-canary' }; let safeMode = false; let active = true;
  let grants = ['connections.endpoint.invoke', 'network.configured'];
  const pack = { id: 'fixture.package', digest: 'digest1', manifest: packageManifest({ connections: [declaration], permissions: { required: [], optional: grants } }) };
  const hub = { connections: [{ id: 'hub', name: 'Hub provider', type: 'custom', baseUrl: 'https://provider.test/v1', keys: [{ id: 'key', secretKey: 'hubKey', status: 'alive' }] }] };
  const connectors = createPluginConnectorStore({ filename: path.join(directory, 'connectors.json'), readSecrets: () => secrets,
    async setSecret(key, value) { secrets[key] = value; }, resolve: async () => [{ address: '127.0.0.1', family: 4 }] });
  const packages = { list: () => [pack], authorizeRuntime(id, token) { if (!active || id !== pack.id || token !== 'token') throw new Error('denied'); return grants; } };
  const journal = createPluginIntegrationJournal({ filename: path.join(directory, 'journal.json') });
  const calls = [];
  const service = createPluginConnectionService({ packages, getSafeMode: () => safeMode, connectors, readHub: () => hub, readSecrets: () => secrets, journal,
    transport: { async requestEndpoint(options) { calls.push(options); return { status: 200, contentType: 'application/json', responseType: options.request.responseType,
      data: options.request.responseType === 'json' ? { score: 1 } : 'hello' }; } }, ...patch });
  t.after(() => service.shutdown());
  return { directory, secrets, pack, hub, connectors, packages, journal, calls, service,
    revoke: () => { grants = []; }, disable: () => { active = false; }, safe: () => { safeMode = true; } };
}

test('connector manifest is bounded, detached and rejects invalid declarations and unsafe defaults', () => {
  const raw = packageManifest({ connections: [declaration] });
  assert.deepEqual(validatePluginManifest(raw).connections, [declaration]);
  for (const connections of [[declaration, declaration], [{ ...declaration, secret: 'forged' }], [{ ...declaration, id: '../x' }],
    [{ ...declaration, defaultUrl: 'https://user:secret@voice.test' }], [{ ...declaration, defaultUrl: 'https://voice.test/a/../b' }],
    [{ ...declaration, defaultUrl: 'https://voice.test?key=secret' }], [{ ...declaration, defaultUrl: 'http://voice.test', localAllowed: false }]]) {
    assert.throws(() => validatePluginManifest(packageManifest({ connections })), { code: 'PLUGIN_MANIFEST_INVALID' });
  }
});

test('server endpoint defaults deny unknown runtime/grant, exposes safe catalog and never sends before exact approval', async (t) => {
  const f = await fixture(t); const id = f.pack.id;
  assert.deepEqual(f.service.listTargets(id, 'token', 'connections'), [{ connectionId: 'hub', label: 'Hub provider' }]);
  assert.deepEqual(f.service.listTargets(id, 'token', 'http'), []);
  assert.throws(() => f.service.listTargets(id, 'forged', 'connections'), { code: 'PLUGIN_INTEGRATION_DENIED' });
  const review = f.service.review(id, 'token', 'connections', request());
  assert.equal(review.task.status, 'awaiting-consent'); assert.equal(f.calls.length, 0);
  assert.doesNotMatch(JSON.stringify(review), /server-secret|credentials|keys/);
  assert.throws(() => f.service.poll('other.plugin', 'token', review.task.id), { code: 'PLUGIN_INTEGRATION_DENIED' });
  f.revoke(); assert.throws(() => f.service.review(id, 'token', 'connections', request()), { code: 'PLUGIN_INTEGRATION_DENIED' });
});

test('server dispatch uses one current server key, retains paged result and duplicate IDs never dispatch twice across restart', async (t) => {
  const f = await fixture(t); const id = f.pack.id;
  const review = f.service.review(id, 'token', 'connections', request());
  assert.equal(f.service.review(id, 'token', 'connections', request()).task.id, review.task.id);
  assert.throws(() => f.service.review(id, 'token', 'connections', request({ body: { different: true } })), { code: 'PLUGIN_INTEGRATION_CONFLICT' });
  await f.service.approve(id, 'token', review.task.id);
  await new Promise((resolve) => setImmediate(resolve));
  const result = f.service.poll(id, 'token', review.task.id);
  assert.equal(result.status, 'completed'); assert.deepEqual(JSON.parse(result.chunks.join('')), { score: 1 });
  assert.equal(f.calls[0].credentials.authorization, 'Bearer server-secret-canary');
  assert.deepEqual(f.calls[0].request.body, { model: 'new-api' });
  await assert.rejects(f.service.approve(id, 'token', review.task.id), { code: 'PLUGIN_INTEGRATION_CONFLICT' });
  assert.equal(f.calls.length, 1);
  const restarted = createPluginConnectionService({ packages: f.packages, readHub: () => f.hub, readSecrets: () => f.secrets, journal: f.journal });
  t.after(() => restarted.shutdown());
  const again = restarted.review(id, 'token', 'connections', request());
  await assert.rejects(restarted.approve(id, 'token', again.task.id), { code: 'PLUGIN_INTEGRATION_CONFLICT' });
  assert.doesNotMatch(await fs.readFile(path.join(f.directory, 'journal.json'), 'utf8'), /provider|secret|model|rerank/);
});

for (const change of ['grant', 'disable', 'safeMode', 'digest', 'url', 'secret']) test(`endpoint rejects in-flight ${change} and stale output`, async (t) => {
  let release; let signal;
  const f = await fixture(t, { transport: { requestEndpoint(options) { signal = options.signal; return new Promise((resolve) => { release = resolve; }); } } });
  const task = f.service.review(f.pack.id, 'token', 'connections', request()).task;
  await f.service.approve(f.pack.id, 'token', task.id); await new Promise((resolve) => setImmediate(resolve));
  if (change === 'grant') f.revoke(); if (change === 'disable') f.disable(); if (change === 'safeMode') f.safe();
  if (change === 'digest') f.pack.digest = 'changed'; if (change === 'url') f.hub.connections[0].baseUrl = 'https://evil.test';
  if (change === 'secret') f.secrets.hubKey = 'new-key';
  await new Promise((resolve) => setTimeout(resolve, 130)); assert.equal(signal.aborted, true);
  release({ status: 200, responseType: 'json', contentType: 'application/json', data: { private: 'late' } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.throws(() => f.service.poll(f.pack.id, 'token', task.id));
});

test('connector owner settings keep secrets out of metadata/export, reject stale revision and reset after package update', async (t) => {
  const f = await fixture(t); const id = f.pack.id;
  await assert.rejects(f.service.configure(id, { connectorId: 'tts', baseUrl: 'http://localhost:9999', local: true, revision: 0, secret: 'connector-canary' }, () => false), { code: 'PLUGIN_INTEGRATION_DENIED' });
  const saved = await f.service.configure(id, { connectorId: 'tts', baseUrl: 'http://localhost:9999', local: true, revision: 0, secret: 'connector-canary' }, () => true);
  assert.equal(saved[0].configured, true); assert.equal(saved[0].hasSecret, true);
  assert.doesNotMatch(JSON.stringify(saved), /connector-canary|secretKey/);
  assert.doesNotMatch(await fs.readFile(path.join(f.directory, 'connectors.json'), 'utf8'), /connector-canary/);
  assert.deepEqual(f.service.listTargets(id, 'token', 'http'), [{ connectorId: 'tts', label: 'Voice service' }]);
  await assert.rejects(f.service.configure(id, { connectorId: 'tts', baseUrl: 'http://localhost:9999', local: true, revision: 0, secret: 'bad' }, () => true), { code: 'PLUGIN_INTEGRATION_CONFLICT' });
  const { connectionId: _id, ...input } = request();
  const review = f.service.review(id, 'token', 'http', { ...input, connectorId: 'tts' });
  await f.service.approve(id, 'token', review.task.id); await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.calls[0].credentials.authorization, 'Bearer connector-canary'); assert.deepEqual(f.calls[0].addresses, ['127.0.0.1']);
  f.pack.digest = 'digest2'; assert.equal(f.service.settings(id)[0].configured, false); assert.equal(f.service.settings(id)[0].hasSecret, false);
  assert.throws(() => f.service.review(id, 'token', 'http', { ...input, requestId: 'new', connectorId: 'tts' }), { code: 'PLUGIN_INTEGRATION_DENIED' });
});

test('connector store refuses corrupt metadata rather than replacing it and failed save keeps approved key unchanged', async (t) => {
  const f = await fixture(t); const filename = path.join(f.directory, 'connectors.json');
  await fs.writeFile(filename, '{private-corrupt');
  assert.throws(() => f.service.settings(f.pack.id));
  await assert.rejects(f.service.configure(f.pack.id, { connectorId: 'tts', baseUrl: 'https://voice.test', local: false, revision: 0, secret: 'key' }, () => true));
  assert.equal(await fs.readFile(filename, 'utf8'), '{private-corrupt');
});

test('endpoint secret echo is rejected in JSON, binary and across SSE fragments before full secret disclosure', async (t) => {
  for (const responseType of ['json', 'bytes', 'sse']) {
    const f = await fixture(t, { transport: { async requestEndpoint(options) {
      if (responseType === 'sse') { options.onChunk('data: server-secret-'); options.onChunk('canary\n\n'); }
      return { status: 200, contentType: 'application/json', responseType,
        data: responseType === 'bytes' ? Buffer.from('server-secret-canary').toString('base64') : { key: 'server-secret-canary' } };
    } } });
    const task = f.service.review(f.pack.id, 'token', 'connections', request({ responseType })).task;
    await f.service.approve(f.pack.id, 'token', task.id); await new Promise((resolve) => setImmediate(resolve));
    const result = f.service.poll(f.pack.id, 'token', task.id); assert.equal(result.status, 'failed');
    assert.equal(result.code, 'PLUGIN_INTEGRATION_RESPONSE_INVALID'); assert.doesNotMatch(result.chunks.join(''), /server-secret-canary/);
  }
});

test('real host/RPC endpoint SDK performs review, approval, chunk polling and JSON decoding without token disclosure', async (t) => {
  const f = await fixture(t); const tokens = new Map([[f.pack.id, 'token']]);
  const bridge = createPluginConnectionBridge({ tokens, async transport(id, kind, action, body) {
    if (action === 'targets') return { targets: f.service.listTargets(id, body.token, kind) };
    if (action === 'review') return f.service.review(id, body.token, kind, body.request);
    return { task: await f.service[action](id, body.token, body.id, body.offset) };
  } });
  const chatContext = { getSelection: () => null, readStatus: () => ({}), subscribe: () => () => {} };
  const host = createPluginHost({ chatContext, connections: bridge }); let context;
  host.register(f.pack.manifest, { activate(api) { context = api; } }); host.setGrants(f.pack.id, ['connections.endpoint.invoke', 'network.configured']);
  await host.enable(f.pack.id); t.after(() => host.shutdown());
  const { port1, port2 } = new MessageChannel(); const channel = 'a'.repeat(64);
  const broker = createPluginRpcBroker({ port: port1, channel, context });
  const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); });
  assert.deepEqual(await client.api.connections.listTargets(), [{ connectionId: 'hub', label: 'Hub provider' }]);
  const pending = client.api.connections.request(request());
  for (let count = 0; count < 100 && !bridge.list().length; count += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(bridge.list()[0].status, 'awaiting-consent'); assert.equal(f.calls.length, 0);
  assert.doesNotMatch(JSON.stringify(bridge.list()), /"token"|server-secret-canary/);
  await bridge.approve(bridge.list()[0].id); const result = await pending;
  assert.deepEqual(result.data, { score: 1 }); assert.equal(bridge.list().length, 0);
  host.setGrants(f.pack.id, []); await assert.rejects(client.api.connections.listTargets(), { code: 'PLUGIN_PERMISSION_DENIED' });
});

test('real local endpoint proxy handles configured connector binary bytes without contacting paid providers', async (t) => {
  let received;
  const upstream = http.createServer((req, res) => { received = req.headers; res.setHeader('content-type', 'audio/wav'); res.end(Buffer.from([0, 255, 2])); });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { upstream.closeAllConnections(); upstream.close(resolve); }));
  const f = await fixture(t, { transport: createPluginEndpointTransport({ lookup: async () => [{ address: '127.0.0.1', family: 4 }] }) });
  await f.service.configure(f.pack.id, { connectorId: 'tts', baseUrl: `http://localhost:${upstream.address().port}`, local: true, revision: 0, secret: 'voice-key' }, () => true);
  const task = f.service.review(f.pack.id, 'token', 'http', { requestId: 'tts-request', connectorId: 'tts', method: 'POST', path: '/speak', body: { text: 'hello' }, responseType: 'bytes' }).task;
  await f.service.approve(f.pack.id, 'token', task.id);
  let result;
  for (let count = 0; count < 100; count += 1) { result = f.service.poll(f.pack.id, 'token', task.id); if (result.status !== 'running') break; await new Promise((resolve) => setTimeout(resolve, 10)); }
  assert.equal(result.status, 'completed'); assert.equal(result.chunks.join(''), 'AP8C'); assert.equal(received.authorization, 'Bearer voice-key');
});

test('owner-only HTTP gateway rejects remote settings/approval and binds runtime identities independently of request body', async (t) => {
  const f = await fixture(t);
  const app = createApp({ configureRoutes(application) {
    application.use('/api/plugins', createPluginsRouter({ packages: f.packages, store: { read: () => ({ safeMode: false }) },
      connectionOptions: { readHub: () => f.hub, readSecrets: () => f.secrets, connectors: f.connectors, journal: f.journal,
        transport: { async requestEndpoint() { return { status: 200, responseType: 'json', contentType: 'application/json', data: { ok: true } }; } } } }));
  } });
  const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  const send = (action, body, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request(`http://127.0.0.1:${server.address().port}/api/plugins/packages/${f.pack.id}/${action}`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    }, (res) => { let text = ''; res.setEncoding('utf8'); res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) })); });
    req.on('error', reject); req.end(JSON.stringify(body));
  });
  const remote = { 'x-forwarded-for': '192.168.1.9', 'x-bb-auth': getDerivedAuthId() };
  const denied = await send('connectors', { connectorId: 'tts', baseUrl: 'https://voice.test', local: false, revision: 0, secret: 'private-owner' }, remote);
  assert.equal(denied.status, 403); assert.equal(denied.body.code, 'PLUGIN_MANAGER_OWNER_ONLY');
  const forged = await send('connections/review', { token: 'forged', request: request() });
  assert.equal(forged.status, 403); assert.equal(forged.body.code, 'PLUGIN_INTEGRATION_DENIED');
  const reviewed = await send('connections/review', { token: 'token', request: request() }); assert.equal(reviewed.status, 200);
  const approval = await send('connections/approve', { token: 'token', id: reviewed.body.task.id }, remote);
  assert.equal(approval.status, 403);
  assert.equal((await send('connections/approve', { token: 'token', id: reviewed.body.task.id })).status, 200);
});

for (const change of ['token', 'grant', 'disable', 'safeMode']) test(`endpoint bridge rejects an asynchronous target catalog after ${change}`, async (t) => {
  const f = await fixture(t); const tokens = new Map([[f.pack.id, 'token']]); let release;
  const bridge = createPluginConnectionBridge({ tokens, transport: () => new Promise((resolve) => { release = resolve; }) });
  const host = createPluginHost({ chatContext: { getSelection: () => null, readStatus: () => ({}) }, connections: bridge }); let context;
  host.register(f.pack.manifest, { activate(api) { context = api; } }); host.setGrants(f.pack.id, ['connections.endpoint.invoke']);
  await host.enable(f.pack.id); t.after(() => host.shutdown());
  const pending = context.connections.listTargets(); const rejected = assert.rejects(pending);
  if (change === 'token') tokens.set(f.pack.id, 'new'); if (change === 'grant') host.setGrants(f.pack.id, []);
  if (change === 'disable') await host.disable(f.pack.id); if (change === 'safeMode') await host.setSafeMode(true);
  release({ targets: [{ connectionId: 'hub', label: 'private late' }] }); await rejected;
});

test('SDK encodes Uint8Array before real RPC and cancellation during request review closes the server task', async (t) => {
  const f = await fixture(t); const tokens = new Map([[f.pack.id, 'token']]);
  const bridge = createPluginConnectionBridge({ tokens, async transport(id, kind, action, body) {
    if (action === 'review') return f.service.review(id, body.token, kind, body.request);
    return { task: await f.service[action](id, body.token, body.id, body.offset) };
  } });
  const host = createPluginHost({ chatContext: { getSelection: () => null, readStatus: () => ({}) }, connections: bridge }); let context;
  host.register(f.pack.manifest, { activate(api) { context = api; } }); host.setGrants(f.pack.id, ['connections.endpoint.invoke']);
  await host.enable(f.pack.id); t.after(() => host.shutdown());
  const { port1, port2 } = new MessageChannel(); const channel = 'a'.repeat(64);
  const broker = createPluginRpcBroker({ port: port1, channel, context });
  const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); });
  const controller = new AbortController(); const pending = client.api.connections.request(request({ body: new Uint8Array([0, 255, 2]) }), { signal: controller.signal });
  const rejected = assert.rejects(pending, { code: 'PLUGIN_INTEGRATION_CANCELLED' });
  for (let count = 0; count < 100 && !bridge.list().length; count += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(bridge.list()[0].request.body, 'AP8C'); assert.equal(bridge.list()[0].request.bodyType, 'base64');
  controller.abort(); await rejected; assert.equal(f.calls.length, 0);
});

test('paged result bounds each RPC response and SSE is incremental without duplication', async (t) => {
  const text = 'x'.repeat(1024 * 1024);
  const f = await fixture(t, { transport: { async requestEndpoint(options) {
    options.onChunk('data: first fragment is longer than the secret\n\n'); await new Promise((resolve) => setTimeout(resolve, 50));
    options.onChunk(text); return { status: 200, responseType: 'sse', contentType: 'text/event-stream', data: 'data: first fragment is longer than the secret\n\n' + text };
  } } });
  const task = f.service.review(f.pack.id, 'token', 'connections', request({ responseType: 'sse' })).task;
  await f.service.approve(f.pack.id, 'token', task.id); await new Promise((resolve) => setTimeout(resolve, 10));
  const early = f.service.poll(f.pack.id, 'token', task.id); assert.equal(early.status, 'running'); assert.ok(early.chunks.length > 0);
  await new Promise((resolve) => setTimeout(resolve, 70)); let output = ''; let offset = 0;
  for (;;) { const page = f.service.poll(f.pack.id, 'token', task.id, offset);
    assert.ok(page.chunks.length <= 8); assert.ok(page.chunks.every((chunk) => chunk.length <= 32 * 1024));
    output += page.chunks.join(''); offset = page.nextOffset; if (offset === page.totalChunks) break;
  }
  assert.equal(output, 'data: first fragment is longer than the secret\n\n' + text);
});

test('four in-flight requests per plugin exhaust admission without dispatching a fifth and shutdown aborts sockets', async (t) => {
  const pending = [];
  const f = await fixture(t, { transport: { requestEndpoint(options) { return new Promise((resolve) => pending.push({ resolve, signal: options.signal })); } } });
  for (let index = 0; index < 4; index += 1) {
    const task = f.service.review(f.pack.id, 'token', 'connections', request({ requestId: `req-${index}` })).task;
    await f.service.approve(f.pack.id, 'token', task.id); await new Promise((resolve) => setImmediate(resolve));
  }
  const fifth = f.service.review(f.pack.id, 'token', 'connections', request({ requestId: 'req-5' })).task;
  await assert.rejects(f.service.approve(f.pack.id, 'token', fifth.id), { code: 'PLUGIN_INTEGRATION_LIMIT' });
  assert.equal(pending.length, 4); f.service.shutdown(); assert.ok(pending.every((item) => item.signal.aborted));
  for (const item of pending) item.resolve({ status: 200, responseType: 'json', contentType: 'application/json', data: {} });
});

test('connector settings serialize competing owners and writer failure never rotates the approved key', async (t) => {
  const f = await fixture(t); const raw = { connectorId: 'tts', baseUrl: 'https://voice.test', local: false, revision: 0, secret: 'original-key' };
  const results = await Promise.allSettled([f.service.configure(f.pack.id, raw, () => true), f.service.configure(f.pack.id, raw, () => true)]);
  assert.equal(results.filter((item) => item.status === 'fulfilled').length, 1);
  const previous = f.connectors.get(f.pack, 'tts'); const filename = path.join(f.directory, 'connectors.json');
  const broken = createPluginConnectorStore({ filename, readSecrets: () => f.secrets,
    async setSecret(key, value) { f.secrets[key] = value; }, async write() { throw new Error('private-writer'); } });
  await assert.rejects(broken.configure(f.pack, { ...raw, revision: 1, secret: 'replacement-key' }, () => {}));
  assert.equal(f.connectors.get(f.pack, 'tts').secretKey, previous.secretKey); assert.equal(f.secrets[previous.secretKey], 'original-key');
});

test('API Hub endpoint auth follows provider protocol without switching global model or retrying another key', async (t) => {
  for (const [provider, header] of [['claude', 'x-api-key'], ['makersuite', 'x-goog-api-key']]) {
    const f = await fixture(t); f.hub.connections[0].officialProviderId = provider;
    f.hub.connections[0].keys.push({ id: 'second', secretKey: 'secondKey', status: 'alive' }); f.secrets.secondKey = 'never-failover';
    const task = f.service.review(f.pack.id, 'token', 'connections', request()).task;
    await f.service.approve(f.pack.id, 'token', task.id); await new Promise((resolve) => setImmediate(resolve));
    assert.equal(f.calls[0].credentials[header], 'server-secret-canary');
    assert.equal(f.calls.length, 1); assert.equal(f.hub.activeModelId, undefined);
  }
});