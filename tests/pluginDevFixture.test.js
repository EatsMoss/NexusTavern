import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createSelectedChatStatusPlugin } from '../tools/plugin-examples/selected-chat-status/index.js';
import { createPluginDevFixture } from '../tools/plugin-dev/fixture.js';
import { runSelectedChatStatusSmoke } from '../tools/plugin-dev/smokeStatus.js';

const runFile = promisify(execFile);
const cli = fileURLToPath(new URL('../tools/plugin-dev/smoke.js', import.meta.url));
const manifest = (id = 'fixture.dev-status') => ({ manifestVersion: 1, id, name: 'Dev status', version: '1.0.0',
  api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'] } });
const selection = (chatFile = 'first.jsonl', patch = {}) => ({ cardId: chatFile === null ? null : 'Fixture.json', chatFile,
  loading: false, isGenerating: false, ...patch });
const turn = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve; const promise = new Promise((yes) => { resolve = yes; }); return { promise, resolve };
};

function setup(t, options) {
  const fixture = createPluginDevFixture(options);
  t.after(() => fixture.shutdown()); return fixture;
}

async function activate(fixture, adapter, id = 'fixture.dev-status') {
  fixture.host.register(manifest(id), adapter);
  fixture.host.setGrants(id, ['context.chat.read']);
  return fixture.host.enable(id);
}

async function run(args = [], options = {}) {
  try {
    const { stdout, stderr } = await runFile(process.execPath, [cli, ...args], { timeout: 15_000, ...options });
    return { status: 0, stdout, stderr, result: JSON.parse(stdout) };
  } catch (error) {
    if (error.killed || typeof error.code !== 'number') throw error;
    return { status: error.code, stdout: error.stdout, stderr: error.stderr, result: JSON.parse(error.stdout) };
  }
}

test('synthetic fixture starts with an empty real host, stable detached state and no plugin reads or consent', (t) => {
  const fixture = setup(t);
  assert.equal(Object.isFrozen(fixture), true); assert.equal(Object.isFrozen(fixture.host), true);
  assert.deepEqual(fixture.host.list(), []);
  assert.deepEqual(fixture.snapshot(), { selection: { revision: 0, cardId: 'Fixture.json', chatFile: 'first.jsonl' },
    status: { loading: false, isGenerating: false }, resources: { selectionReads: 0, statusReads: 0, subscriptions: 0 }, closed: false });
  fixture.snapshot().selection.cardId = 'private-mutation'; fixture.snapshot().resources.subscriptions = 99;
  assert.equal(fixture.snapshot().selection.cardId, 'Fixture.json'); assert.equal(fixture.snapshot().resources.subscriptions, 0);
});

test('fixture preserves real default-deny before invoking a supplied trusted adapter', async (t) => {
  const fixture = setup(t); let calls = 0;
  fixture.host.register(manifest(), { activate() { calls += 1; } });
  await assert.rejects(fixture.host.enable('fixture.dev-status'), { code: 'PLUGIN_PERMISSION_DENIED' });
  assert.equal(calls, 0); assert.deepEqual(fixture.host.getGrants('fixture.dev-status'), []);
  assert.deepEqual(fixture.snapshot().resources, { selectionReads: 0, statusReads: 0, subscriptions: 0 });
});

test('trusted adapters get only existing frozen lifecycle/context/events, not fixture or host authority', async (t) => {
  const fixture = setup(t); let context; let result;
  await activate(fixture, { async activate(value) { context = value; result = await value.context.getSelectedChat(); } });
  assert.equal(Object.isFrozen(context), true);
  assert.deepEqual(Object.keys(context), ['pluginId', 'instanceId', 'signal', 'onDispose', 'context', 'events', 'commands']);
  assert.deepEqual(result, { selectionRevision: 0, chat: { cardId: 'Fixture.json', chatFile: 'first.jsonl',
    loading: false, isGenerating: false } });
  assert.equal(fixture.snapshot().resources.statusReads, 1);
  await assert.rejects(context.context.getSelectedChat(selection()), { code: 'PLUGIN_CONTEXT_REQUEST_INVALID' });
});

test('synthetic commit validates complete detached data without invoking accessors or retaining input', (t) => {
  const fixture = setup(t); let calls = 0;
  const getter = { ...selection(), get cardId() { calls += 1; return 'private-getter-canary'; } };
  for (const raw of [null, [], {}, selection('', {}), selection('first.jsonl', { cardId: null }),
    selection(null, { cardId: 'Fixture.json' }), selection('x', { loading: 0 }), selection('x', { isGenerating: 'yes' }),
    selection('x', { extra: 'private-value' }), selection('x', { cardId: ' spaced ' }), getter]) {
    assert.throws(() => fixture.commit(raw), { name: 'TypeError', message: 'Supply a complete synthetic selected chat identity and status.' });
  }
  assert.equal(calls, 0); assert.equal(fixture.snapshot().selection.revision, 0);
  const raw = selection('second.jsonl'); fixture.commit(raw); raw.cardId = 'private-late-change';
  assert.equal(fixture.snapshot().selection.cardId, 'Fixture.json'); assert.equal(fixture.snapshot().selection.chatFile, 'second.jsonl');
});

test('selection epochs advance for switches, A-B-A and clearing but not status-only commits', (t) => {
  const fixture = setup(t);
  fixture.commit(selection('first.jsonl', { loading: true })); assert.equal(fixture.snapshot().selection.revision, 0);
  fixture.commit(selection('second.jsonl')); assert.equal(fixture.snapshot().selection.revision, 1);
  fixture.commit(selection('first.jsonl')); assert.equal(fixture.snapshot().selection.revision, 2);
  fixture.commit(selection(null)); assert.deepEqual(fixture.snapshot().selection, { revision: 3, cardId: null, chatFile: null });
  fixture.commit(selection(null)); assert.equal(fixture.snapshot().selection.revision, 3);
});

test('real named invalidations have no initial event or payload and ignore duplicate commits', async (t) => {
  const fixture = setup(t); const argumentsSeen = [];
  await activate(fixture, { activate({ events, onDispose }) {
    onDispose(events.subscribeSelectedChat((...args) => { argumentsSeen.push(args); }));
  } });
  await turn(); assert.deepEqual(argumentsSeen, []);
  fixture.commit(selection()); await turn(); assert.deepEqual(argumentsSeen, []);
  fixture.commit(selection('first.jsonl', { loading: true })); await turn(); assert.deepEqual(argumentsSeen, [[]]);
  fixture.commit(selection('first.jsonl', { loading: true })); await turn(); assert.deepEqual(argumentsSeen, [[]]);
});

test('fixture drives the real reference initial/status/switch/empty reads with one subscription', async (t) => {
  const fixture = setup(t); const updates = [];
  await activate(fixture, createSelectedChatStatusPlugin({ onUpdate(value) { updates.push(value); } }));
  assert.equal(updates.length, 1); assert.equal(fixture.snapshot().resources.subscriptions, 1);
  fixture.commit(selection('first.jsonl', { isGenerating: true })); await turn();
  assert.equal(updates.at(-1).snapshot.chat.isGenerating, true);
  fixture.commit(selection('second.jsonl')); await turn(); assert.equal(updates.at(-1).snapshot.chat.chatFile, 'second.jsonl');
  fixture.commit(selection(null)); await turn(); assert.equal(updates.at(-1).snapshot.chat, null);
  assert.equal(updates.length, 4); assert.equal(fixture.snapshot().resources.statusReads, 3);
});

test('synchronous commits coalesce through the existing event host and report the latest synthetic state', async (t) => {
  const fixture = setup(t); const updates = [];
  await activate(fixture, createSelectedChatStatusPlugin({ onUpdate(value) { updates.push(value); } }));
  fixture.commit(selection('second.jsonl')); fixture.commit(selection(null)); fixture.commit(selection('third.jsonl'));
  await turn(); assert.equal(updates.length, 2); assert.equal(updates.at(-1).snapshot.chat.chatFile, 'third.jsonl');
});

test('switching synchronously after a read starts rejects the old synthetic target via the real stale contract', async (t) => {
  const fixture = setup(t); let context;
  await activate(fixture, { activate(value) { context = value; } });
  const read = context.context.getSelectedChat(); const rejection = assert.rejects(read, { code: 'PLUGIN_CONTEXT_STALE' });
  fixture.commit(selection('second.jsonl')); await rejection;
  assert.equal((await context.context.getSelectedChat()).chat.chatFile, 'second.jsonl');
});

test('revoke detaches subscriptions, does not retract prior observations and regrant needs explicit restart', async (t) => {
  const fixture = setup(t); const updates = [];
  await activate(fixture, createSelectedChatStatusPlugin({ onUpdate(value) { updates.push(value); } }));
  const first = fixture.host.get('fixture.dev-status').instanceId;
  fixture.host.revoke('fixture.dev-status'); assert.equal(fixture.snapshot().resources.subscriptions, 0);
  fixture.commit(selection('second.jsonl')); await turn(); assert.equal(updates.length, 1);
  assert.equal(updates[0].snapshot.chat.chatFile, 'first.jsonl');
  fixture.host.setGrants('fixture.dev-status', ['context.chat.read']);
  fixture.commit(selection('third.jsonl')); await turn(); assert.equal(updates.length, 1);
  await fixture.host.disable('fixture.dev-status'); await fixture.host.enable('fixture.dev-status');
  assert.notEqual(fixture.host.get('fixture.dev-status').instanceId, first);
  assert.equal(updates.length, 2); assert.equal(updates[1].snapshot.chat.chatFile, 'third.jsonl');
});

test('disable/shutdown cancel queued reference work, close admission and share the drain promise', async (t) => {
  const fixture = setup(t); const updates = [];
  await activate(fixture, createSelectedChatStatusPlugin({ onUpdate(value) { updates.push(value); } }));
  fixture.commit(selection('second.jsonl')); await fixture.host.disable('fixture.dev-status'); await turn();
  assert.equal(updates.length, 1); assert.equal(fixture.snapshot().resources.subscriptions, 0);
  await fixture.host.enable('fixture.dev-status'); assert.equal(updates.length, 2);
  fixture.commit(selection('third.jsonl')); const pending = fixture.shutdown();
  assert.equal(pending, fixture.shutdown()); assert.equal(fixture.host.closed, true);
  assert.throws(() => fixture.commit(selection()), TypeError);
  assert.equal((await pending).graceful, true); await turn(); assert.equal(updates.length, 2);
  assert.equal(fixture.snapshot().resources.subscriptions, 0);
  await assert.rejects(fixture.host.enable('fixture.dev-status'), { code: 'PLUGIN_REGISTRY_CLOSED' });
});

test('fixture shutdown drains the reference running observer before settling, without preemption', async (t) => {
  const fixture = setup(t); const wait = deferred(); let calls = 0; let finished = false;
  t.after(() => wait.resolve());
  await activate(fixture, createSelectedChatStatusPlugin({ onUpdate() { calls += 1; if (calls === 2) return wait.promise; } }));
  fixture.commit(selection('second.jsonl')); await turn(); assert.equal(calls, 2);
  const pending = fixture.shutdown().then(() => { finished = true; }); await turn();
  assert.equal(finished, false); assert.equal(fixture.snapshot().resources.subscriptions, 0);
  wait.resolve(); await pending; assert.equal(finished, true); assert.equal(calls, 2);
});

test('fixture uses existing cleanup timeout and recovery quarantine for an unsettled observer', async (t) => {
  const fixture = setup(t, { registryOptions: { cleanupTimeoutMs: 20 } }); const wait = deferred(); let calls = 0;
  t.after(() => wait.resolve());
  await activate(fixture, createSelectedChatStatusPlugin({ onUpdate() { calls += 1; if (calls === 2) return wait.promise; } }));
  fixture.commit(selection('second.jsonl')); await turn();
  const result = await fixture.shutdown();
  assert.equal(result.graceful, false); assert.equal(result.plugins[0].recoveryRequired, true);
  assert.equal(result.plugins[0].error.code, 'PLUGIN_CLEANUP_TIMEOUT'); assert.equal(fixture.snapshot().resources.subscriptions, 0);
  wait.resolve(); await turn(); assert.equal((await fixture.shutdown()).graceful, false);
});

test('independent fixtures do not share synthetic state, grants, subscriptions or shutdown', async (t) => {
  const first = setup(t); const second = setup(t); let a; let b;
  await activate(first, { activate(value) { a = value; } }); await activate(second, { activate(value) { b = value; } });
  first.commit(selection('other.jsonl')); first.host.revoke('fixture.dev-status');
  await assert.rejects(a.context.getSelectedChat(), { code: 'PLUGIN_PERMISSION_DENIED' });
  assert.equal((await b.context.getSelectedChat()).chat.chatFile, 'first.jsonl');
  await first.shutdown(); assert.equal(second.host.closed, false); assert.equal(second.snapshot().selection.revision, 0);
});

test('trusted reference smoke returns ten passed stages, seven observations and graceful zero-subscription cleanup', async () => {
  const result = await runSelectedChatStatusSmoke();
  assert.equal(result.ok, true); assert.equal(result.code, 'PLUGIN_DEV_SMOKE_PASSED');
  assert.deepEqual(result.steps.map(({ name }) => name), ['default-deny', 'initial-read', 'status-update', 'chat-switch',
    'empty-selection', 'revoke', 'regrant-inert', 'reactivation', 'disable', 'shutdown']);
  assert.ok(result.steps.every(({ state }) => state === 'passed'));
  assert.equal(result.observations, 7); assert.deepEqual(result.cleanup, { graceful: true, subscriptions: 0 });
  assert.equal(result.execution, 'trusted-reference-only');
  assert.doesNotMatch(JSON.stringify(result), /Fixture\.json|\.jsonl|"(?:stack|path|grants|snapshot|messages)"\s*:/);
});

test('smoke initialization failures return fixed diagnostics, not manifest text or raw exceptions', async (t) => {
  t.mock.method(fs, 'readFile', async () => { throw new Error('private-smoke-canary'); });
  const result = await runSelectedChatStatusSmoke();
  assert.equal(result.ok, false); assert.equal(result.code, 'PLUGIN_DEV_SMOKE_FAILED');
  assert.equal(result.stage, 'initialization'); assert.deepEqual(result.steps, []);
  assert.doesNotMatch(JSON.stringify(result), /private-smoke-canary|"stack"/);
});

test('smoke assertion failure after activation still drains the real reference and returns no raw error', async (t) => {
  const equal = assert.equal;
  const mock = t.mock.method(assert, 'equal', (actual, expected, ...rest) => {
    if (actual === 1 && expected === 1) throw new Error('private-active-smoke-canary');
    return equal(actual, expected, ...rest);
  });
  const result = await runSelectedChatStatusSmoke(); mock.mock.restore();
  assert.equal(result.ok, false); assert.equal(result.code, 'PLUGIN_DEV_SMOKE_FAILED');
  assert.equal(result.stage, 'initial-read'); assert.deepEqual(result.cleanup, { graceful: true, subscriptions: 0 });
  assert.deepEqual(result.steps, [{ name: 'default-deny', state: 'passed' }]);
  assert.doesNotMatch(JSON.stringify(result), /private-active-smoke-canary|"stack"|\.jsonl/);
});

test('a reentrant fixture shutdown during synchronous lifecycle abort shares the already-published promise', async (t) => {
  const fixture = setup(t); let reentrant;
  await activate(fixture, { activate({ signal }) {
    signal.addEventListener('abort', () => { reentrant = fixture.shutdown(); }, { once: true });
  } });
  const pending = fixture.shutdown();
  assert.equal(reentrant, pending); assert.equal((await pending).graceful, true);
});

test('fixture host options cannot replace the synthetic port, registry or adapter state', async (t) => {
  let calls = 0; let context;
  const fixture = setup(t, { chatContext: { getSelection() { calls += 1; } },
    accessOptions: { registry: { get() { calls += 1; } } } });
  await activate(fixture, { activate(value) { context = value; } });
  assert.equal((await context.context.getSelectedChat()).chat.chatFile, 'first.jsonl');
  assert.equal(calls, 0);
});

test('parallel smoke runs have no cross-run lifecycle or observation state', async () => {
  const results = await Promise.all(Array.from({ length: 4 }, () => runSelectedChatStatusSmoke()));
  assert.ok(results.every(({ ok, observations, cleanup }) => ok && observations === 7 && cleanup.graceful));
  results[0].steps.length = 0; assert.equal(results[1].steps.length, 10);
});

test('native smoke CLI from another cwd emits one safe JSON line, exit 0 and writes no files', async (t) => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'bookbound-plugin-smoke-'));
  t.after(() => fs.rm(cwd, { recursive: true, force: true }));
  const result = await run([], { cwd });
  assert.equal(result.status, 0); assert.equal(result.stderr, '');
  assert.equal(result.result.code, 'PLUGIN_DEV_SMOKE_PASSED'); assert.equal(result.result.execution, 'trusted-reference-only');
  assert.equal(result.stdout.split('\n').length, 2); assert.deepEqual(await fs.readdir(cwd), []);
  assert.ok(!result.stdout.includes(cwd));
});

test('smoke CLI help and all path/flag arguments never execute a reference and have deterministic exits', async () => {
  const help = await run(['--help']); assert.equal(help.status, 0); assert.equal(help.result.execution, 'not-performed');
  for (const args of [['private-plugin-path-canary'], ['--execute'], ['--help', 'extra']]) {
    const result = await run(args);
    assert.equal(result.status, 1); assert.equal(result.stderr, '');
    assert.equal(result.result.code, 'PLUGIN_DEV_SMOKE_ARGUMENTS_INVALID'); assert.equal(result.result.execution, 'not-performed');
    assert.doesNotMatch(result.stdout, /private-plugin-path-canary/);
  }
});

test('fixture/smoke only compose existing core boundaries and explicit reference imports, never a manifest loader', async () => {
  const source = await fs.readFile(new URL('../tools/plugin-dev/fixture.js', import.meta.url), 'utf8');
  assert.match(source, /createSelectedChatAdapter/); assert.match(source, /createSelectedChatNotifications/); assert.match(source, /createPluginHost/);
  assert.doesNotMatch(source, /src\/features|src\/app|node:(?:fs|http|net)|\bfetch\(|\bimport\s*\(/);
  const smoke = await fs.readFile(new URL('../tools/plugin-dev/smokeStatus.js', import.meta.url), 'utf8');
  assert.match(smoke, /from '\.\.\/plugin-examples\/selected-chat-status\/index\.js'/);
  assert.doesNotMatch(smoke, /\bimport\s*\(|\.entry\.client|\.writeFile\(|\bfetch\(/);
});
