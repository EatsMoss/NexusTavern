import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPluginPackageStore } from '../server/services/pluginPackageStore.js';
import { packageZip, packageManifest } from './pluginPackageHelpers.js';
import { createPluginHistoryService, pluginHistoryRevision } from '../server/services/pluginHistory.js';
import { createPluginHistoryWrites } from '../server/services/pluginHistoryWrites.js';
import { readParsedJsonlChat, writeParsedJsonlChat } from '../server/services/chatJsonlCodec.js';
import { createPluginContributionHost } from '../src/core/plugins/contributions.js';
import { createPluginZipContributions } from '../server/services/pluginZipContributions.js';
import { createPluginSceneStorage } from '../server/services/pluginSceneStorage.js';
import { createPluginChatEventJournal } from '../server/services/pluginChatEvents.js';
import { createPluginGenerationBridge } from '../src/app/plugins/generationBridge.js';
import { createPluginGenerationService } from '../server/services/pluginGeneration.js';
import { migratePluginPackageScenes } from '../server/services/pluginPackageMigration.js';

const target = { cardId: 'fixture', chatFile: 'first.jsonl' };
const temp = (t) => { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-section3-')); t.after(() => fs.rmSync(directory, { recursive: true, force: true })); return directory; };
test('durable operation claims serialize two tabs and refuse uncertain replay after server recreation', async (t) => {
  const directory = temp(t); const store = createPluginPackageStore({ directory });
  const review = await store.reviewLocal(packageZip().toString('base64'));
  const installed = await store.commit({ token: review.token, grants: [], acceptDocumentRisks: false });
  const first = store.openRuntime(installed.id, installed.digest, false); const second = store.openRuntime(installed.id, installed.digest, false);
  const claims = await Promise.all([store.claimOperation(installed.id, first.token, 'event:once'), store.claimOperation(installed.id, second.token, 'event:once')]);
  assert.equal(claims.filter((item) => item.claimed).length, 1);
  const restarted = createPluginPackageStore({ directory }); const runtime = restarted.openRuntime(installed.id, installed.digest, false);
  assert.equal((await restarted.claimOperation(installed.id, runtime.token, 'event:once')).claimed, false);
  assert.equal((await restarted.claimOperation(installed.id, runtime.token, 'generation:new')).claimed, true);
});
test('explicit context selects latest messages and separately denies card, persona and lore', async (t) => {
  const directory = temp(t); const filePath = path.join(directory, 'chat.jsonl');
  await writeParsedJsonlChat(filePath, {}, Array.from({ length: 15 }, (_, index) => ({ mes: `text-${index}`, is_user: index % 2 === 0 })));
  const service = createPluginHistoryService({ authorizeRuntime: () => ['history.read'], resolve: () => ({ filePath }) });
  const result = await service.execute('fixture.package', 'token', 'context', target, { last: 10 });
  assert.equal(result.messages.length, 10); assert.equal(result.messages[0].content, 'text-5');
  for (const source of ['card', 'persona', 'lore']) await assert.rejects(service.execute('fixture.package', 'token', 'context', target, { last: 10, [source]: true }), { code: 'PLUGIN_HISTORY_DENIED' });
  await assert.rejects(service.execute('fixture.package', 'token', 'context', target, { last: 1, revision: 'a'.repeat(64) }), { code: 'PLUGIN_HISTORY_STALE' });
});
test('history review is inert, commit is CAS, undo preserves variants and refuses foreign edits', async (t) => {
  const directory = temp(t); const filePath = path.join(directory, 'chat.jsonl');
  await writeParsedJsonlChat(filePath, {}, [{ mes: 'before', swipes: ['before', 'other'], swipe_id: 0 }], { pluginIdentity: true });
  let grants = ['history.write']; const writes = createPluginHistoryWrites({ authorizeRuntime: () => grants, resolve: () => ({ filePath }) });
  let parsed = readParsedJsonlChat(filePath);
  const request = { messageId: parsed.messages[0].extra.nexustavern.messageId, revision: pluginHistoryRevision(parsed.messages), text: 'after' };
  const review = await writes.review('fixture.package', 'token', target, request);
  assert.equal(readParsedJsonlChat(filePath).messages[0].mes, 'before');
  const saved = await writes.commit('fixture.package', 'token', review.id);
  assert.equal(readParsedJsonlChat(filePath).messages[0].swipes[0], 'after');
  await writes.undo('fixture.package', 'token', saved.undoId);
  assert.equal(readParsedJsonlChat(filePath).messages[0].swipes[0], 'before');
  const next = await writes.review('fixture.package', 'token', target, request); const changed = await writes.commit('fixture.package', 'token', next.id);
  parsed = readParsedJsonlChat(filePath); parsed.messages[0].mes = 'foreign'; await writeParsedJsonlChat(filePath, parsed.header, parsed.messages);
  await assert.rejects(writes.undo('fixture.package', 'token', changed.undoId), { code: 'PLUGIN_HISTORY_STALE' });
  assert.equal(readParsedJsonlChat(filePath).messages[0].mes, 'foreign');
  grants = []; await assert.rejects(writes.review('fixture.package', 'token', target, request), { code: 'PLUGIN_HISTORY_DENIED' });
});
test('ZIP strict prompt participates in canonical preparation, is revision-bound and disappears on close', async (t) => {
  const contributions = createPluginContributionHost();
  const parsed = { messages: [] }; const revision = pluginHistoryRevision(parsed.messages);
  const zip = createPluginZipContributions({ contributions, authorizeRuntime: () => ['prompt.contribute', 'history.read'], resolve: () => ({ filePath: 'fixture' }), read: () => parsed });
  t.after(() => zip.shutdown());
  zip.execute('fixture.package', 'token', 'prompt', { id: 'memory', target, revision, strictRevision: true, value: { content: 'memory', role: 'system', position: 'before-history', tokenBudget: 20 } });
  const context = { target, contextTokens: 100 };
  assert.equal((await contributions.preparePrompt(context, { estimateTokens: () => 2 })).contributions[0].content, 'memory');
  parsed.messages.push({ mes: 'changed' });
  const stale = await contributions.preparePrompt(context, { estimateTokens: () => 2 });
  assert.equal(stale.contributions.length, 0); assert.equal(stale.trace[0].status, 'skipped');
  zip.close('fixture.package', 'token'); assert.equal((await contributions.preparePrompt(context, { estimateTokens: () => 2 })).trace.length, 0);
});
test('ZIP tools validate result schemas, preserve call ID and cancel queued work on disable', async (t) => {
  const contributions = createPluginContributionHost({ timeoutMs: 500 });
  const zip = createPluginZipContributions({ contributions, authorizeRuntime: () => ['tools.execute'] }); t.after(() => zip.shutdown());
  const schema = { type: 'object', properties: { count: { type: 'integer' } }, required: ['count'], additionalProperties: false };
  zip.execute('fixture.package', 'token', 'tool', { id: 'inventory', target, definition: { description: 'Inventory', parameters: schema }, resultSchema: schema });
  const runtime = contributions.createToolRuntime({ enabled: true, target, executionId: 'generation-1' }); const handler = [...runtime.handlers.values()][0];
  assert.equal(contributions.createToolRuntime({ enabled: true, target: { ...target, chatFile: 'other.jsonl' } }).handlers.size, 0);
  const promise = handler({ count: 1 }, { callId: 'provider-call', signal: new AbortController().signal });
  await new Promise((resolve) => setTimeout(resolve, 5));
  const [call] = zip.execute('fixture.package', 'token', 'next', {}); assert.deepEqual(call.arguments, { count: 1 });
  assert.throws(() => zip.execute('fixture.package', 'token', 'result', { id: call.id, value: { count: 'wrong' } }));
  zip.execute('fixture.package', 'token', 'result', { id: call.id, value: { count: 2 } }); assert.deepEqual(await promise, { count: 2 });
  zip.close('fixture.package', 'token'); assert.equal(contributions.createToolRuntime({ enabled: true }).handlers.size, 0);
});
test('scene migration and deletion are scoped atomic CAS operations', async (t) => {
  const scenes = createPluginSceneStorage({ directory: temp(t), authorizeRuntime: () => ['storage.read', 'storage.write'] });
  const id = packageManifest().id;
  await scenes.execute(id, 'token', target, { operation: 'write', key: 'old', value: { count: 1 }, revision: 0 });
  await scenes.execute(id, 'token', target, { operation: 'migrate-scene', value: [{ from: 'old', to: 'new' }], revision: 1 });
  assert.deepEqual((await scenes.execute(id, 'token', target, { operation: 'read', key: 'new' })).value, { count: 1 });
  await assert.rejects(scenes.execute(id, 'token', target, { operation: 'delete-scene', revision: 1 }), { code: 'PLUGIN_STORAGE_CONFLICT' });
  await scenes.execute(id, 'token', target, { operation: 'delete-scene', revision: 2 });
  assert.equal((await scenes.execute(id, 'token', target, { operation: 'read', key: 'new' })).value, null);
});
test('event claims reject own-result loops, stale revisions, unknown events and wrong epochs', async (t) => {
  const directory = temp(t); const filePath = path.join(directory, 'chat.jsonl');
  await writeParsedJsonlChat(filePath, {}, [{ mes: 'event text' }]);
  const revision = pluginHistoryRevision(readParsedJsonlChat(filePath).messages);
  const key = process.platform === 'win32' ? path.resolve(filePath).toLowerCase() : path.resolve(filePath);
  const events = createPluginChatEventJournal(); const claimed = new Set();
  const service = createPluginHistoryService({ authorizeRuntime: () => ['events.chat.read'], resolve: () => ({ filePath }), events,
    claimOperation: async (_id, _token, operation) => { const fresh = !claimed.has(operation); claimed.add(operation); return { claimed: fresh }; } });
  const own = events.publish(key, 'message.edited', revision, { type: 'plugin', pluginId: 'fixture.package' });
  const external = events.publish(key, 'generation.completed', revision);
  const epoch = events.read(key).epoch;
  assert.equal((await service.execute('fixture.package', 'token', 'claimEvent', target, { id: own.id, epoch })).claimed, false);
  assert.equal((await service.execute('fixture.package', 'token', 'claimEvent', target, { id: external.id, epoch })).claimed, true);
  assert.equal((await service.execute('fixture.package', 'other-tab', 'claimEvent', target, { id: external.id, epoch })).claimed, false);
  await assert.rejects(service.execute('fixture.package', 'token', 'claimEvent', target, { id: external.id, epoch: 'wrong' }), { code: 'PLUGIN_HISTORY_STALE' });
  const stale = events.publish(key, 'message.edited', 'a'.repeat(64));
  await assert.rejects(service.execute('fixture.package', 'token', 'claimEvent', target, { id: stale.id, epoch }), { code: 'PLUGIN_HISTORY_STALE' });
});
test('generation context is materialized for consent and changed card/lore fingerprint refuses dispatch', async () => {
  const controller = new AbortController(); let fingerprint = 'first'; let approved = 0;
  const history = { bind: () => ({ context: async () => ({ revision: 'a'.repeat(64), contextRevision: fingerprint, messages: [{ role: 'user', content: 'selected recent text' }] }) }) };
  const bridge = createPluginGenerationBridge({ tokens: new Map([['fixture.package', 'token']]), history,
    chatContext: { getSelection: () => target }, transport: async (_id, operation, body) => {
      if (operation === 'review') { assert.equal(body.request.messages[0].content, 'selected recent text'); assert.equal(body.request.context, undefined);
        return { task: { id: 'server', status: 'awaiting-consent' }, targets: [], selected: {} }; }
      if (operation === 'approve') approved += 1;
      return {};
    } });
  const lifecycle = { pluginId: 'fixture.package', instanceId: 'one', signal: controller.signal, onDispose() {} };
  const api = bridge.bind(lifecycle, { createCapabilityLease: () => ({ signal: controller.signal, assertCurrent() {}, cancel() {}, close() {} }) });
  const id = await api.start({ requestId: 'ctx-1', instruction: '', messages: [], context: { last: 10, card: true }, maxTokens: 100, stream: false });
  fingerprint = 'changed'; await assert.rejects(bridge.approve(id, {}), { code: 'PLUGIN_GENERATION_CANCELLED' }); assert.equal(approved, 0);
});
test('scene management export/delete isolates another package and retains recovery backup', async (t) => {
  const directory = temp(t); const service = createPluginSceneStorage({ directory, authorizeRuntime: () => ['storage.read', 'storage.write'] });
  for (const id of ['fixture.package', 'fixture.other']) await service.execute(id, 'token', target, { operation: 'write', key: 'inventory', value: 1, revision: 0 });
  assert.equal(Object.keys(service.exportPackage('fixture.package').scenes).length, 1);
  await service.removePackage('fixture.package', () => true);
  assert.equal(Object.keys(service.exportPackage('fixture.package').scenes).length, 0);
  assert.equal(Object.keys(service.exportPackage('fixture.other').scenes).length, 1);
  assert.ok(fs.readdirSync(path.join(directory, '.backups')).length > 0);
});
test('ZIP tool cancellation aborts its queued invocation and never accepts a late result', async (t) => {
  const contributions = createPluginContributionHost({ timeoutMs: 500 });
  const zip = createPluginZipContributions({ contributions, authorizeRuntime: () => ['tools.execute'] }); t.after(() => zip.shutdown());
  const schema = { type: 'object', properties: {}, required: [], additionalProperties: false };
  zip.execute('fixture.package', 'token', 'tool', { id: 'cancel', target, definition: { description: 'Cancel test', parameters: schema }, resultSchema: schema });
  const runtime = contributions.createToolRuntime({ enabled: true, target });
  const controller = new AbortController();
  const promise = [...runtime.handlers.values()][0]({}, { signal: controller.signal, callId: 'cancel-one' });
  const rejected = assert.rejects(promise);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const [call] = zip.execute('fixture.package', 'token', 'next', {});
  controller.abort(); await rejected;
  const [cancelled] = zip.execute('fixture.package', 'token', 'next', {});
  assert.equal(cancelled.id, call.id); assert.equal(cancelled.cancelled, true);
  assert.throws(() => zip.execute('fixture.package', 'token', 'result', { id: call.id, value: {} }));
});

test('package updates atomically migrate all scenes and global data; restart, retain and delete preserve scope', async (t) => {
  const root = temp(t); const options = { directory: path.join(root, 'packages') };
  const store = createPluginPackageStore(options);
  const grants = ['storage.read', 'storage.write'];
  const manifest = packageManifest({ permissions: { required: grants, optional: [] } });
  const review = await store.reviewLocal(packageZip({ manifest }).toString('base64'));
  const installed = await store.commit({ token: review.token, grants });
  const runtime = store.openRuntime(installed.id, installed.digest, false);
  const scenes = createPluginSceneStorage({ packages: store, authorizeRuntime: store.authorizeRuntime });
  await store.runtimeStorage(installed.id, { token: runtime.token, operation: 'write', key: 'old', value: 'global', revision: 0 });
  for (const [index, chatFile] of ['first.jsonl', 'second.jsonl'].entries()) {
    await scenes.execute(installed.id, runtime.token, { ...target, chatFile }, { operation: 'write', key: 'old', value: index, revision: index });
  }
  const competing = await Promise.allSettled([1, 2].map((value) => scenes.execute(installed.id, runtime.token, target,
    { operation: 'write', key: 'count', value, revision: 2 })));
  assert.equal(competing.filter((item) => item.status === 'fulfilled').length, 1);
  store.closeRuntime(installed.id, runtime.token);
  const descriptor = { packageVersion: 1, runtime: 'worker', dataVersion: 2, migrations: [{ from: 1, to: 2,
    operations: [{ op: 'rename', key: 'old', to: 'new' }], sceneOperations: [{ op: 'rename', key: 'old', to: 'new' }] }] };
  const archive = packageZip({ manifest: { ...manifest, version: '2.0.0' }, descriptor }).toString('base64');
  const candidate = await store.reviewLocal(archive);
  const file = path.join(options.directory, `${installed.id}.json`); const before = fs.readFileSync(file);
  const broken = createPluginPackageStore({ ...options, atomicWrite: async () => { throw Object.assign(new Error(), { code: 'ENOSPC' }); } });
  const failed = await broken.reviewLocal(archive);
  await assert.rejects(broken.commit({ token: failed.token, grants }));
  assert.deepEqual(fs.readFileSync(file), before);
  const updated = await store.commit({ token: candidate.token, grants });
  const restarted = createPluginPackageStore(options);
  assert.equal(restarted.exportData(installed.id).data.values.new, 'global');
  assert.deepEqual(Object.values(restarted.exportScenes(installed.id).scenes).map((value) => value.new).sort(), [0, 1]);
  assert.equal(JSON.parse(fs.readFileSync(file)).dataVersion, 2);
  await restarted.remove(installed.id, { revision: updated.revision, data: 'retain' });
  assert.equal(Object.keys(restarted.exportScenes(installed.id).scenes).length, 2);
  await restarted.remove(installed.id, { revision: updated.revision + 1, data: 'delete' });
  assert.equal(Object.keys(restarted.exportScenes(installed.id).scenes).length, 0);
});

test('legacy scenes import without modification; collision and revoked retry keep the entire envelope', async (t) => {
  const root = temp(t); const directory = path.join(root, 'packages'); const sceneDirectory = path.join(root, 'scenes');
  const grants = ['storage.read', 'storage.write']; const manifest = packageManifest({ permissions: { required: grants, optional: [] } });
  const store = createPluginPackageStore({ directory, sceneDirectory });
  const review = await store.reviewLocal(packageZip({ manifest }).toString('base64'));
  const installed = await store.commit({ token: review.token, grants });
  const file = path.join(directory, `${installed.id}.json`); const old = JSON.parse(fs.readFileSync(file));
  delete old.scenes; fs.writeFileSync(file, JSON.stringify(old));
  const legacy = createPluginSceneStorage({ directory: sceneDirectory, authorizeRuntime: () => grants });
  await legacy.execute(installed.id, 'legacy', target, { operation: 'restore-scene', revision: 0, value: { old: 1, new: 2 } });
  const legacyFile = path.join(sceneDirectory, `${installed.id}.json`); const legacyBefore = fs.readFileSync(legacyFile);
  const descriptor = { packageVersion: 1, runtime: 'worker', dataVersion: 2, migrations: [{ from: 1, to: 2, operations: [],
    sceneOperations: [{ op: 'rename', key: 'old', to: 'new' }] }] };
  const before = fs.readFileSync(file);
  await assert.rejects(store.reviewLocal(packageZip({ manifest: { ...manifest, version: '2.0.0' }, descriptor }).toString('base64')), { code: 'PLUGIN_PACKAGE_MIGRATION' });
  assert.deepEqual(fs.readFileSync(file), before);
  let runtime; const revoking = createPluginPackageStore({ directory, sceneDirectory, atomicWrite: async () => {
    revoking.closeRuntime(installed.id, runtime.token); throw Object.assign(new Error(), { code: 'EPERM' });
  } });
  runtime = revoking.openRuntime(installed.id, installed.digest, false);
  const scenes = createPluginSceneStorage({ packages: revoking, authorizeRuntime: revoking.authorizeRuntime });
  await assert.rejects(scenes.execute(installed.id, runtime.token, target, { operation: 'write', key: 'count', value: 1, revision: 1 }));
  assert.deepEqual(fs.readFileSync(file), before); assert.deepEqual(fs.readFileSync(legacyFile), legacyBefore);
  const goodRuntime = store.openRuntime(installed.id, installed.digest, false);
  await createPluginSceneStorage({ packages: store, authorizeRuntime: store.authorizeRuntime }).execute(installed.id, goodRuntime.token, target,
    { operation: 'write', key: 'count', value: 1, revision: 1 });
  assert.equal(JSON.parse(fs.readFileSync(file)).scenes.revision, 2);
  assert.deepEqual(fs.readFileSync(legacyFile), legacyBefore);
});

test('heartbeat expiry and grant revocation release ZIP registrations and queued tools', async (t) => {
  let clock = 0; let allowed = true;
  const contributions = createPluginContributionHost();
  const zip = createPluginZipContributions({ contributions, now: () => clock, authorizeRuntime: () => {
    if (!allowed) throw new Error('revoked'); return ['tools.execute'];
  } }); t.after(() => zip.shutdown());
  const schema = { type: 'object', properties: {}, required: [], additionalProperties: false };
  const registration = { id: 'expiry', target, definition: { description: 'Expiry', parameters: schema }, resultSchema: schema };
  zip.execute('fixture.package', 'token', 'tool', registration);
  assert.throws(() => zip.execute('fixture.package', 'token', 'tool', registration));
  const handler = [...contributions.createToolRuntime({ enabled: true, target }).handlers.values()][0];
  const pending = handler({}, { callId: 'expire', signal: new AbortController().signal }); const rejected = assert.rejects(pending);
  clock = 14_000; zip.execute('fixture.package', 'token', 'heartbeat', {});
  clock = 28_000; await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(contributions.createToolRuntime({ enabled: true, target }).handlers.size, 1);
  clock = 30_000; await rejected;
  assert.equal(contributions.createToolRuntime({ enabled: true, target }).handlers.size, 0);
  zip.execute('fixture.package', 'token', 'tool', registration); allowed = false;
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(contributions.createToolRuntime({ enabled: true, target }).handlers.size, 0);
});

test('two generation services share durable dispatch claims after restart without paying twice', async (t) => {
  const directory = temp(t); const store = createPluginPackageStore({ directory });
  const review = await store.reviewLocal(packageZip({ manifest: packageManifest({ permissions: { required: ['generation.request'], optional: [] } }) }).toString('base64'));
  const installed = await store.commit({ token: review.token, grants: ['generation.request'] });
  const destination = { connectionId: 'synthetic', modelId: 'model', label: 'Synthetic', current: true }; let calls = 0;
  const request = { requestId: 'once', instruction: '', messages: [{ role: 'user', content: 'Synthetic request' }], maxTokens: 100, stream: false };
  for (let index = 0; index < 2; index += 1) {
    const current = index ? createPluginPackageStore({ directory }) : store;
    const runtime = current.openRuntime(installed.id, installed.digest, false);
    const service = createPluginGenerationService({ authorizeRuntime: current.authorizeRuntime, claimOperation: current.claimOperation,
      targets: () => [destination], run: async () => { calls += 1; return { finishReason: 'stop' }; } }); t.after(() => service.shutdown());
    const candidate = service.review(installed.id, runtime.token, request);
    service.approve(installed.id, runtime.token, candidate.task.id, destination);
    for (let attempt = 0; attempt < 100 && service.poll(installed.id, runtime.token, candidate.task.id).status === 'running'; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(service.poll(installed.id, runtime.token, candidate.task.id).status, index ? 'failed' : 'completed');
  }
  assert.equal(calls, 1);
});

test('scene envelope retries recheck safe mode as well as package grants', async (t) => {
  const directory = temp(t); let safeMode = false; let retry = false;
  const normal = createPluginPackageStore({ directory }); const grants = ['storage.read', 'storage.write'];
  const review = await normal.reviewLocal(packageZip({ manifest: packageManifest({ permissions: { required: grants, optional: [] } }) }).toString('base64'));
  const installed = await normal.commit({ token: review.token, grants });
  const file = path.join(directory, `${installed.id}.json`); const before = fs.readFileSync(file);
  const store = createPluginPackageStore({ directory, atomicWrite: async () => {
    retry = true; safeMode = true; throw Object.assign(new Error(), { code: 'EPERM' });
  } });
  const runtime = store.openRuntime(installed.id, installed.digest, false);
  const scenes = createPluginSceneStorage({ packages: store, authorizeRuntime: (id, token) => safeMode ? [] : store.authorizeRuntime(id, token) });
  await assert.rejects(scenes.execute(installed.id, runtime.token, target, { operation: 'write', key: 'count', value: 1, revision: 0 }));
  assert.equal(retry, true); assert.deepEqual(fs.readFileSync(file), before);
});

test('scene version migration retains the scene quota rather than applying the smaller global namespace quota', () => {
  const values = Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`key-${index}`, 'x'.repeat(7000)]));
  const record = { version: 1, revision: 1, scenes: { ['a'.repeat(64)]: values } };
  const migrated = migratePluginPackageScenes(record, 1, { dataVersion: 2, migrations: [{ from: 1, to: 2, operations: [], sceneOperations: [] }] });
  assert.deepEqual(migrated.scenes, record.scenes); assert.equal(migrated.revision, 2);
});