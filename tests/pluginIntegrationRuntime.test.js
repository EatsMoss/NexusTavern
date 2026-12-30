import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getEventListeners } from 'node:events';
import test from 'node:test';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginIntegrationRuntime } from '../server/services/pluginIntegrationRuntime.js';
import { createPluginIntegrationJournal } from '../server/services/pluginIntegrationJournal.js';
import { validatePluginIntegrationRequest } from '../src/core/plugins/integrationContracts.js';

const permissions = ['integrations.external.read', 'integrations.local.read', 'integrations.local.submit'];
const manifest = (id = 'example.integration', version = '1.0.0') => ({ manifestVersion: 1, id, name: 'Integration', version,
  api: { major: 1, minMinor: 0 }, entry: { client: 'unused.js' }, permissions: { required: [], optional: permissions } });
const deferred = () => { let resolve; const promise = new Promise((yes) => { resolve = yes; }); return { promise, resolve }; };
const flush = () => new Promise((resolve) => setImmediate(resolve));
function setup(t, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-plugin-integrations-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const filename = path.join(directory, 'tasks.json');
  const runtime = createPluginIntegrationRuntime({ journal: createPluginIntegrationJournal({ filename }), ...options });
  const host = createPluginHost({ integrations: runtime, chatContext: { getSelection: () => null,
    readStatus: () => ({ loading: false, isGenerating: false }) }, registryOptions: { cleanupTimeoutMs: 100 } });
  t.after(async () => { await host.shutdown(); await runtime.shutdown(); });
  const add = async (id = 'example.integration', grants = permissions, version = '1.0.0') => {
    let context;
    host.register(manifest(id, version), { activate(value) { context = value; } });
    host.setGrants(id, grants); await host.enable(id); return context;
  };
  const approve = (extra = {}) => runtime.approveConnection({ pluginId: 'example.integration', version: '1.0.0', kind: 'external',
    endpoint: 'https://service.test/health', operations: ['service.health'], ...extra });
  return { runtime, host, add, approve, filename };
}
const request = (connection, requestId = 'first', operation = 'service.health') => ({ connection, operation, requestId });
const submitConnection = (approve) => approve({ kind: 'comfyui', endpoint: 'http://127.0.0.1:8188', local: true,
  addresses: ['127.0.0.1'], operations: ['comfyui.status', 'comfyui.submit'],
  workflow: { '1': { class_type: 'ApprovedNode', inputs: { text: 'Owner approved prompt' } } } });

test('fixed operation requests reject all extra authority, getters, prototypes and unknown methods', () => {
  const valid = request('connection_' + 'a'.repeat(64));
  assert.deepEqual(validatePluginIntegrationRequest(valid), valid);
  let calls = 0;
  for (const raw of [{ ...valid, url: 'https://private.test/' }, { ...valid, headers: {} }, { ...valid, pluginId: 'other' },
    { ...valid, operation: 'http.fetch' }, { ...valid, connection: 'known-id' }, { ...valid, requestId: '../file' },
    Object.create(valid), { ...valid, [Symbol('secret')]: 1 },
    Object.defineProperty({ ...valid }, 'operation', { get() { calls += 1; return 'service.health'; } }),
    Object.defineProperty({ connection: valid.connection, requestId: valid.requestId }, 'operation',
      { enumerable: false, get() { calls += 1; return 'service.health'; } })]) {
    assert.throws(() => validatePluginIntegrationRequest(raw), { code: 'PLUGIN_INTEGRATION_INVALID' });
  }
  assert.equal(calls, 0);
});
test('server binding checks identity/version/grants/exact connection and exposes no administration or secrets', async (t) => {
  let calls = 0;
  const { add, approve, host } = setup(t, { transport: { async request() { calls += 1; return { ok: true, secret: 'not returned' }; } } });
  const api = await add(); const ref = approve();
  assert.deepEqual(Object.keys(api.integrations).sort(), ['cancel', 'execute']);
  assert.deepEqual(await api.integrations.execute(request(ref)), { available: true });
  assert.equal(calls, 1);
  const other = await add('example.other');
  await assert.rejects(other.integrations.execute(request(ref)), { code: 'PLUGIN_INTEGRATION_DENIED' });
  const wrongVersion = approve({ version: '2.0.0' });
  await assert.rejects(api.integrations.execute(request(wrongVersion)), { code: 'PLUGIN_INTEGRATION_DENIED' });
  host.revoke('example.integration');
  await assert.rejects(api.integrations.execute(request(ref, 'denied')), { code: 'PLUGIN_INTEGRATION_DENIED' });
  await assert.rejects(api.integrations.execute(request(ref), 'extra'), { code: 'PLUGIN_INTEGRATION_INVALID' });
});
test('credentials remain server-only, selected outputs strip service fields and credential echoes fail closed', async (t) => {
  const canary = 'private-fake-key-canary'; let received;
  const { add, approve } = setup(t, { transport: { async request(options) { received = options;
    return { data: [{ id: options.destination.endsWith('/echo') ? canary : 'synthetic-model', key: canary }], secrets: canary }; } } });
  const api = await add();
  const credentials = async () => ({ authorization: `Bearer ${canary}` });
  const ref = approve({ kind: 'api-hub', endpoint: 'https://service.test/models', operations: ['api-hub.models'], credentials });
  const value = await api.integrations.execute(request(ref, 'models', 'api-hub.models'));
  assert.deepEqual(value, { models: [{ id: 'synthetic-model' }] });
  assert.equal(received.headers.authorization, `Bearer ${canary}`);
  const echo = approve({ kind: 'api-hub', endpoint: 'https://service.test/echo', operations: ['api-hub.models'], credentials });
  await assert.rejects(api.integrations.execute(request(echo, 'echo', 'api-hub.models')),
    (error) => error.code === 'PLUGIN_INTEGRATION_RESPONSE_INVALID' && !JSON.stringify(error).includes(canary));
});
test('side effects require separate exact owner consent, run once across concurrent tabs and retain durable tombstones', async (t) => {
  let calls = 0; let sent;
  const { add, approve, runtime, filename } = setup(t, { transport: { async request(value) { calls += 1; sent = value;
    return { prompt_id: '11111111-1111-4111-8111-111111111111', number: 0, node_errors: {} }; } } });
  const api = await add(); const ref = submitConnection(approve); const operation = request(ref, 'submit', 'comfyui.submit');
  await assert.rejects(api.integrations.execute(operation), { code: 'PLUGIN_INTEGRATION_CONSENT_REQUIRED' });
  runtime.approveSideEffect(api.integrations, operation);
  const values = await Promise.all([api.integrations.execute(operation), api.integrations.execute(operation)]);
  assert.deepEqual(values[0], values[1]); assert.equal(values[0].submitted, true); assert.equal(calls, 1);
  assert.equal(sent.destination, 'http://127.0.0.1:8188/prompt');
  assert.equal(JSON.parse(sent.body).prompt['1'].inputs.text, 'Owner approved prompt');
  await flush();
  const journal = fs.readFileSync(filename, 'utf8');
  assert.doesNotMatch(journal, /Owner|127\.0\.0\.1|prompt_id|example/);
  await assert.rejects(api.integrations.execute(request(ref, 'second', 'comfyui.submit')), { code: 'PLUGIN_INTEGRATION_CONSENT_REQUIRED' });
  assert.throws(() => runtime.approveSideEffect({}, operation), { code: 'PLUGIN_INTEGRATION_DENIED' });
});
test('journal recreation blocks replay after restart and atomic failure/corruption never dispatches', async (t) => {
  let calls = 0;
  const { add, approve, runtime, filename } = setup(t, { transport: { async request() { calls += 1;
    return { prompt_id: '11111111-1111-4111-8111-111111111111', number: 1 }; } } });
  const api = await add(); const ref = submitConnection(approve); const operation = request(ref, 'restart', 'comfyui.submit');
  runtime.approveSideEffect(api.integrations, operation); await api.integrations.execute(operation); await flush();
  const second = setup(t, { journal: createPluginIntegrationJournal({ filename }), transport: { async request() { calls += 1; } } });
  const afterRestart = await second.add(); const nextRef = submitConnection(second.approve);
  const replay = request(nextRef, 'restart', 'comfyui.submit'); second.runtime.approveSideEffect(afterRestart.integrations, replay);
  await assert.rejects(afterRestart.integrations.execute(replay), { code: 'PLUGIN_INTEGRATION_CONFLICT' }); assert.equal(calls, 1);
  fs.writeFileSync(filename, '{private-canary');
  const broken = request(nextRef, 'corrupt', 'comfyui.submit'); second.runtime.approveSideEffect(afterRestart.integrations, broken);
  await assert.rejects(afterRestart.integrations.execute(broken), { code: 'PLUGIN_INTEGRATION_STORAGE_INVALID' });
  assert.equal(fs.readFileSync(filename, 'utf8'), '{private-canary'); assert.equal(calls, 1);
});
test('request identities conflict rather than silently reexecute a different connection', async (t) => {
  const { add, approve } = setup(t, { transport: { async request() { return { ok: true }; } } });
  const api = await add(); const first = approve(); const second = approve({ endpoint: 'https://other.test/health' });
  await api.integrations.execute(request(first));
  await assert.rejects(api.integrations.execute(request(second)), { code: 'PLUGIN_INTEGRATION_CONFLICT' });
});
test('duplicate requests recheck grants at result delivery and cannot return a cached value after revoke', async (t) => {
  const { add, approve, host } = setup(t, { transport: { async request() { return { ok: true }; } } });
  const api = await add(); const ref = approve(); await api.integrations.execute(request(ref));
  const duplicate = api.integrations.execute(request(ref)); host.revoke('example.integration');
  await assert.rejects(duplicate, { code: 'PLUGIN_INTEGRATION_DENIED' });
});
test('consent expiry, changed connection and a new active instance cannot reuse an old approval or result', async (t) => {
  let clock = 0;
  const { add, approve, runtime, host } = setup(t, { now: () => clock, consentTtlMs: 10,
    transport: { async request() { return { prompt_id: '11111111-1111-4111-8111-111111111111', number: 0 }; } } });
  const api = await add(); const ref = submitConnection(approve); const operation = request(ref, 'expired', 'comfyui.submit');
  runtime.approveSideEffect(api.integrations, operation); clock = 10;
  await assert.rejects(api.integrations.execute(operation), { code: 'PLUGIN_INTEGRATION_CONSENT_REQUIRED' });
  const approved = request(ref, 'approved', 'comfyui.submit'); runtime.approveSideEffect(api.integrations, approved);
  const changed = submitConnection(approve);
  await assert.rejects(api.integrations.execute(request(changed, 'approved', 'comfyui.submit')), { code: 'PLUGIN_INTEGRATION_CONSENT_REQUIRED' });
  await api.integrations.execute(approved);
  await host.disable('example.integration'); await host.unregister('example.integration');
  const next = await add();
  await assert.rejects(next.integrations.execute(approved), { code: 'PLUGIN_INTEGRATION_CONFLICT' });
});
test('revoke and regrant invalidate unconsumed consent rather than restoring it', async (t) => {
  const { add, approve, runtime, host } = setup(t, { transport: { async request() { throw new Error('Must not dispatch'); } } });
  const api = await add(); const ref = submitConnection(approve); const operation = request(ref, 'regrant', 'comfyui.submit');
  runtime.approveSideEffect(api.integrations, operation); host.revoke('example.integration');
  host.setGrants('example.integration', permissions);
  await assert.rejects(api.integrations.execute(operation), { code: 'PLUGIN_INTEGRATION_CONSENT_REQUIRED' });
});
test('atomic journal failure, cancellation before commit and quota prevent all side-effect dispatch', async (t) => {
  let calls = 0;
  const writeStarted = deferred(); const writeFinished = deferred();
  const journal = { async reserve(_key, _signature, authorize) { authorize(); writeStarted.resolve(); await writeFinished.promise;
    authorize(); throw new Error('private-write-canary'); }, async settle() {} };
  const { add, approve, runtime } = setup(t, { journal, transport: { async request() { calls += 1; } } });
  const api = await add(); const ref = submitConnection(approve); const operation = request(ref, 'atomic', 'comfyui.submit');
  runtime.approveSideEffect(api.integrations, operation);
  const pending = api.integrations.execute(operation); const failed = assert.rejects(pending,
    (error) => error.code === 'PLUGIN_INTEGRATION_UNAVAILABLE' && !JSON.stringify(error).includes('canary'));
  await writeStarted.promise; writeFinished.resolve(); await failed; assert.equal(calls, 0);
  const directory = path.dirname(setup(t).filename); const filename = path.join(directory, 'quota.json');
  const store = createPluginIntegrationJournal({ filename, maxRecords: 1 });
  await store.reserve('a'.repeat(64), 'b'.repeat(64), () => {});
  await assert.rejects(store.reserve('c'.repeat(64), 'd'.repeat(64), () => {}), { code: 'PLUGIN_INTEGRATION_LIMIT' });
  const content = fs.readFileSync(filename, 'utf8');
  const broken = createPluginIntegrationJournal({ filename, write: async () => { throw new Error('private-write-canary'); } });
  await assert.rejects(broken.settle('a'.repeat(64))); assert.equal(fs.readFileSync(filename, 'utf8'), content);
  await assert.rejects(broken.reserve('e'.repeat(64), 'f'.repeat(64), () => { throw new Error('cancelled'); }));
  assert.equal(fs.readFileSync(filename, 'utf8'), content);
});
test('Stop during atomic reservation prevents dispatch and retains a durable uncertain-operation tombstone', async (t) => {
  const writeStarted = deferred(); const writeFinished = deferred(); let calls = 0;
  const initial = setup(t); const journal = createPluginIntegrationJournal({ filename: initial.filename,
    write: async (filename, content) => { writeStarted.resolve(); await writeFinished.promise; fs.writeFileSync(filename, content); } });
  const { add, approve, runtime } = setup(t, { journal, transport: { async request() { calls += 1; } } });
  const api = await add(); const ref = submitConnection(approve); const operation = request(ref, 'stop-commit', 'comfyui.submit');
  runtime.approveSideEffect(api.integrations, operation);
  const pending = api.integrations.execute(operation); const rejected = assert.rejects(pending, { code: 'PLUGIN_INTEGRATION_CANCELLED' });
  await writeStarted.promise; api.integrations.cancel(operation.requestId); await rejected;
  writeFinished.resolve(); await flush(); await flush();
  assert.equal(calls, 0); assert.match(fs.readFileSync(initial.filename, 'utf8'), /reserved/);
});
test('revoke/disable/safe mode/connection revoke and Stop cancel pending tasks and discard late responses', async (t) => {
  for (const action of ['revoke', 'disable', 'safe', 'connection', 'stop']) {
    const started = deferred(); const finish = deferred(); let signal;
    const { add, approve, runtime, host } = setup(t, { transport: { async request(value) { signal = value.signal;
      started.resolve(); return finish.promise; } } });
    const api = await add(); const ref = approve();
    const pending = api.integrations.execute(request(ref)); const rejected = assert.rejects(pending, { code: 'PLUGIN_INTEGRATION_CANCELLED' });
    await started.promise;
    if (action === 'revoke') host.revoke('example.integration');
    if (action === 'disable') await host.disable('example.integration');
    if (action === 'safe') runtime.setSafeMode(true);
    if (action === 'connection') runtime.revokeConnection(ref);
    if (action === 'stop') api.integrations.cancel('first');
    await rejected; assert.equal(signal.aborted, true); finish.resolve({ ok: true }); await flush();
    assert.equal(runtime.status.pending, 0);
  }
});
test('deadlines retain uncooperative pending budgets, errors are sanitized and shutdown is bounded', async (t) => {
  const started = deferred(); const finish = deferred();
  const { add, approve, runtime } = setup(t, { timeoutMs: 10, shutdownTimeoutMs: 10, maxPending: 1,
    transport: { async request() { started.resolve(); return finish.promise; } } });
  const api = await add(); const ref = approve();
  const pending = api.integrations.execute(request(ref)); await started.promise;
  await assert.rejects(pending, { code: 'PLUGIN_INTEGRATION_TIMEOUT' }); assert.equal(runtime.status.pending, 1);
  await assert.rejects(api.integrations.execute(request(ref, 'second')), { code: 'PLUGIN_INTEGRATION_LIMIT' });
  assert.deepEqual(await runtime.shutdown(), { graceful: false });
  await assert.rejects(api.integrations.execute(request(ref, 'closed')), { code: 'PLUGIN_INTEGRATION_CLOSED' });
  finish.resolve({ ok: true }); await flush(); assert.equal(runtime.status.pending, 0);
});
test('connection and retained task limits fail closed and release signal listeners without minute throttling', async (t) => {
  const { add, approve } = setup(t, { now: () => 0, maxConnections: 2, maxTasks: 2,
    transport: { async request() { return { ok: true }; } } });
  const api = await add(); const ref = approve(); const count = getEventListeners(api.signal, 'abort').length;
  await api.integrations.execute(request(ref));
  assert.equal(getEventListeners(api.signal, 'abort').length, count);
  await api.integrations.execute(request(ref, 'second'));
  await assert.rejects(api.integrations.execute(request(ref, 'third')), { code: 'PLUGIN_INTEGRATION_LIMIT' });
  submitConnection(approve); assert.throws(() => approve(), { code: 'PLUGIN_INTEGRATION_LIMIT' });
});

test('sequential integration calls exceed former minute budget and receive the 32 MiB transport safeguard', async (t) => {
  let calls = 0;
  const { add, approve } = setup(t, { now: () => 0, transport: { async request(options) {
    calls += 1; assert.equal(options.maxBytes, 32 * 1024 * 1024); return { ok: true };
  } } });
  const api = await add(); const ref = approve();
  for (let index = 0; index < 40; index += 1) assert.deepEqual(await api.integrations.execute(request(ref, `call-${index}`)), { available: true });
  assert.equal(calls, 40);
});
test('failed journal cleanup keeps replay protection and reports non-graceful shutdown with sanitized diagnostics', async (t) => {
  let cleanup = 0; const diagnostics = [];
  const { add, approve, runtime } = setup(t, { journal: { async reserve() {}, async settle() {
    cleanup += 1; throw new Error('private-cleanup-canary'); } }, onDiagnostic: (value) => diagnostics.push(value),
  transport: { async request() { return { prompt_id: '11111111-1111-4111-8111-111111111111', number: 0 }; } } });
  const api = await add(); const ref = submitConnection(approve); const operation = request(ref, 'cleanup', 'comfyui.submit');
  runtime.approveSideEffect(api.integrations, operation); await api.integrations.execute(operation);
  assert.deepEqual(await runtime.shutdown(), { graceful: false }); assert.equal(cleanup, 1);
  assert.equal(diagnostics.length, 1); assert.doesNotMatch(JSON.stringify(diagnostics), /canary/);
});
