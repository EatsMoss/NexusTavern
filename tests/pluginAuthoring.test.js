import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as authoring from '../tools/plugin-dev/authoring.js';
import * as api from '../src/core/plugins/apiVersion.js';
import * as capabilities from '../src/core/plugins/capabilities.js';
import * as errors from '../src/core/plugins/errors.js';
import * as manifests from '../src/core/plugins/manifest.js';
import * as schema from '../src/core/plugins/manifestSchema.js';
import * as checker from '../tools/plugin-dev/check.js';
import * as fixtures from '../tools/plugin-dev/fixture.js';

const runFile = promisify(execFile);
const entry = new URL('../tools/plugin-dev/authoring.js', import.meta.url);
const sample = fileURLToPath(new URL('../tools/plugin-dev/examples/authorStatus.test.js', import.meta.url));
const rawManifest = (patch = {}) => ({ manifestVersion: 1, id: 'example.author-contract', name: 'Author contract',
  version: '1.0.0', api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' },
  permissions: { required: ['context.chat.read'] }, ...patch });
const expected = { PLUGIN_API_VERSION: api.PLUGIN_API_VERSION, isPluginApiCompatible: api.isPluginApiCompatible,
  getPluginCapabilityCatalog: capabilities.getPluginCapabilityCatalog, PluginAccessError: errors.PluginAccessError,
  PluginContractError: errors.PluginContractError, PluginRuntimeError: errors.PluginRuntimeError,
  parsePluginManifest: manifests.parsePluginManifest, validatePluginManifest: manifests.validatePluginManifest,
  getPluginManifestSchema: schema.getPluginManifestSchema, checkPluginDirectory: checker.checkPluginDirectory,
  getPluginDevCapabilityCatalog: checker.getPluginDevCapabilityCatalog, createPluginDevFixture: fixtures.createPluginDevFixture };
const turn = () => new Promise((resolve) => setImmediate(resolve));

function setup(t) {
  const fixture = authoring.createPluginDevFixture(); t.after(() => fixture.shutdown()); return fixture;
}

test('authoring entry has exactly twelve explicit existing exports with identity, not wrapped duplicate contracts', () => {
  assert.deepEqual(Object.keys(authoring).sort(), Object.keys(expected).sort());
  for (const [name, value] of Object.entries(expected)) assert.equal(authoring[name], value, name);
  for (const name of ['createPluginHost', 'createPluginRegistry', 'createPluginAccessController', 'bind', 'setGrants',
    'register', 'activate', 'loadPlugin', 'runSelectedChatStatusSmoke']) assert.equal(Object.hasOwn(authoring, name), false);
});

test('authoring API version is the frozen actual host version and cannot be mutated through the local entry', () => {
  assert.equal(Object.isFrozen(authoring.PLUGIN_API_VERSION), true);
  assert.throws(() => { authoring.PLUGIN_API_VERSION.major = 9; }, TypeError);
  assert.equal(authoring.isPluginApiCompatible({ major: 1, minMinor: 0 }), true);
  assert.equal(authoring.isPluginApiCompatible({ major: 2, minMinor: 0 }), false);
});

test('authoring manifest parser normalizes optional permissions without granting or changing input', () => {
  const raw = rawManifest(); const before = structuredClone(raw);
  const parsed = authoring.parsePluginManifest(JSON.stringify(raw));
  assert.deepEqual(parsed.permissions, { required: ['context.chat.read'], optional: [] });
  const validated = authoring.validatePluginManifest(raw); validated.permissions.required.length = 0;
  assert.deepEqual(raw, before); assert.equal(Object.hasOwn(parsed, 'grants'), false);
});

test('authoring keeps core semantic/API/unknown-field failures and safe error class identity', () => {
  for (const patch of [{ trusted: true }, { id: 'private-unsafe-canary' }, { api: { major: 2, minMinor: 0 } }]) {
    assert.throws(() => authoring.parsePluginManifest(JSON.stringify(rawManifest(patch))), (error) => {
      assert.ok(error instanceof errors.PluginContractError);
      assert.doesNotMatch(JSON.stringify(error), /private-unsafe-canary|"stack"/); return true;
    });
  }
});

test('declaration schema/catalog and dev availability stay detached and distinguish unavailable operations', () => {
  const original = authoring.getPluginManifestSchema();
  assert.deepEqual(original.properties.permissions.properties.required.items.enum, capabilities.PLUGIN_CAPABILITY_IDS);
  original.properties.permissions.properties.required.items.enum.length = 0;
  assert.equal(authoring.getPluginManifestSchema().properties.permissions.properties.required.items.enum.length, capabilities.PLUGIN_CAPABILITY_IDS.length);
  const declarations = authoring.getPluginCapabilityCatalog(); const available = authoring.getPluginDevCapabilityCatalog();
  assert.ok(declarations.every(({ status }) => status === 'experimental'));
  assert.ok(available.slice(1).every(({ status, operations }) => status === 'unavailable' && operations.length === 0));
  available[0].operations.length = 0; declarations.length = 0;
  assert.equal(authoring.getPluginDevCapabilityCatalog()[0].operations.length, 2);
  assert.equal(authoring.getPluginCapabilityCatalog().length, capabilities.PLUGIN_CAPABILITY_IDS.length);
});

test('read-only directory checker remains non-executing through the authoring entry', async () => {
  const reference = fileURLToPath(new URL('../tools/plugin-examples/selected-chat-status/', import.meta.url));
  const result = await authoring.checkPluginDirectory(reference);
  assert.equal(result.ok, true); assert.equal(result.execution, 'not-performed');
  assert.doesNotMatch(JSON.stringify(result), /"(?:grants|stack|path)"\s*:/);
});

test('entry-created fixture remains empty and default-deny before any trusted activation or owner read', async (t) => {
  const fixture = setup(t); let calls = 0;
  const manifest = authoring.validatePluginManifest(rawManifest());
  assert.deepEqual(fixture.host.list(), []);
  fixture.host.register(manifest, { activate() { calls += 1; } });
  await assert.rejects(fixture.host.enable(manifest.id), (error) => error instanceof authoring.PluginAccessError
    && error.code === 'PLUGIN_PERMISSION_DENIED');
  assert.equal(calls, 0); assert.deepEqual(fixture.snapshot().resources, { selectionReads: 0, statusReads: 0, subscriptions: 0 });
});

test('actual frozen activation/context/events shapes match documented author contract keys and read projection', async (t) => {
  const fixture = setup(t); let context;
  const manifest = authoring.validatePluginManifest(rawManifest());
  fixture.host.register(manifest, { activate(value) { context = value; } });
  fixture.host.setGrants(manifest.id, ['context.chat.read']); await fixture.host.enable(manifest.id);
  assert.deepEqual(Object.keys(context), ['pluginId', 'instanceId', 'signal', 'onDispose', 'context', 'events', 'commands']);
  assert.ok([context, context.context, context.events].every(Object.isFrozen));
  assert.deepEqual(Object.keys(context.context), ['getSelectedChat']);
  assert.deepEqual(Object.keys(context.events), ['subscribeSelectedChat']);
  const snapshot = await context.context.getSelectedChat();
  assert.deepEqual(Object.keys(snapshot), ['selectionRevision', 'chat']);
  assert.deepEqual(Object.keys(snapshot.chat), ['cardId', 'chatFile', 'loading', 'isGenerating']);
  assert.ok(Number.isSafeInteger(snapshot.selectionRevision));
  for (const key of ['loading', 'isGenerating']) assert.equal(typeof snapshot.chat[key], 'boolean');
  fixture.commit({ cardId: null, chatFile: null, loading: false, isGenerating: false });
  assert.equal((await context.context.getSelectedChat()).chat, null);
});

test('author getSelectedChat accepts zero arguments and rejects explicit undefined or forged target/grants', async (t) => {
  const fixture = setup(t); let context; const manifest = authoring.validatePluginManifest(rawManifest());
  fixture.host.register(manifest, { activate(value) { context = value; } });
  fixture.host.setGrants(manifest.id, ['context.chat.read']); await fixture.host.enable(manifest.id);
  for (const value of [undefined, { pluginId: 'private-other', grants: ['context.chat.read'] }]) {
    await assert.rejects(context.context.getSelectedChat(value), { code: 'PLUGIN_CONTEXT_REQUEST_INVALID' });
  }
});

test('author listener signature is payload-free with synchronous idempotent cleanup, no initial notification', async (t) => {
  const fixture = setup(t); let context; const manifest = authoring.validatePluginManifest(rawManifest());
  fixture.host.register(manifest, { activate(value) { context = value; } });
  fixture.host.setGrants(manifest.id, ['context.chat.read']); await fixture.host.enable(manifest.id);
  const calls = []; const cleanup = context.events.subscribeSelectedChat((...args) => { calls.push(args); });
  await turn(); assert.deepEqual(calls, []);
  fixture.commit({ cardId: 'Fixture.json', chatFile: 'second.jsonl', loading: false, isGenerating: false });
  await turn(); assert.deepEqual(calls, [[]]);
  assert.equal(cleanup(), undefined); assert.equal(cleanup(), undefined);
  assert.equal(fixture.snapshot().resources.subscriptions, 0);
  assert.throws(() => context.events.subscribeSelectedChat(() => {}, undefined), { code: 'PLUGIN_EVENT_LISTENER_INVALID' });
});

test('author deactivate sees the same aborted context and disposer drains once using real lifecycle', async (t) => {
  const fixture = setup(t); let active; let stopped; let cleanups = 0;
  const manifest = authoring.validatePluginManifest(rawManifest());
  fixture.host.register(manifest, { activate(value) { active = value; value.onDispose(async () => { cleanups += 1; }); },
    deactivate(value) { stopped = value; } });
  fixture.host.setGrants(manifest.id, ['context.chat.read']); await fixture.host.enable(manifest.id);
  await fixture.host.disable(manifest.id); assert.equal(active, stopped); assert.equal(stopped.signal.aborted, true);
  assert.equal(cleanups, 1); await fixture.shutdown(); assert.equal(cleanups, 1);
});

test('JSDoc contract module has no runtime exports/imports and local entry aliases actual core typedefs', async () => {
  const contracts = await import('../src/core/plugins/authorContracts.js'); assert.deepEqual(Object.keys(contracts), []);
  const source = await fs.readFile(new URL('../src/core/plugins/authorContracts.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /^\s*import\s|export (?:const|function|class)|\bstorage\s*:|\bui\s*:/m);
  const blocks = [...source.matchAll(/\/\*\*([\s\S]*?)\*\//g)];
  const local = await fs.readFile(entry, 'utf8');
  for (const name of ['PluginSelectedChat', 'PluginSelectedChatSnapshot', 'PluginReadContext', 'PluginReadEvents',
    'PluginActivationContext', 'PluginCleanupCallback', 'PluginSelectedChatListener', 'TrustedPluginAdapter']) {
    assert.ok(blocks.some(([, block]) => block.includes('@typedef') && new RegExp(`\\b${name}\\b`).test(block)));
    assert.ok(local.includes(`authorContracts.js').${name}`));
  }
});

test('runtime implementation references author typedefs in comments without adding static runtime imports', async () => {
  for (const file of ['host.js', 'context.js', 'events.js']) {
    const source = await fs.readFile(new URL(`../src/core/plugins/${file}`, import.meta.url), 'utf8');
    assert.ok(source.includes("import('./authorContracts.js')."));
    assert.doesNotMatch(source, /^import .*authorContracts/m);
  }
});

test('static contract guard ignores JSDoc types but still rejects executable imports and ambient operations', () => {
  const guard = /\b(?:window|document|localStorage|fetch|process|eval)\s*[.(]|\bimport\s*\(/;
  const type = "/** @type {import('./authorContracts.js').PluginActivationContext} */";
  const code = (source) => source.replace(/\/\*\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(code(type + '\nconst context = Object.freeze({});'), guard);
  for (const statement of ["import('./private.js');", "fetch('/private');", 'process.exit(1);']) {
    assert.match(code(type + '\n' + statement), guard);
  }
});

test('authoring import from another cwd has no activation/read/write side effects or alias-loader requirement', async (t) => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'bookbound-author-import-'));
  t.after(() => fs.rm(cwd, { recursive: true, force: true }));
  const script = `import fs from 'node:fs/promises'; import { createPluginHost } from ${JSON.stringify(new URL('../src/core/plugins/host.js', import.meta.url).href)};
    const calls = []; const original = fs.readFile; fs.readFile = (...args) => { calls.push('read'); return original(...args); };
    const api = await import(${JSON.stringify(entry.href)});
    if (calls.length) throw new Error('Unexpected import read');
    const fixture = api.createPluginDevFixture();
    if (fixture.host.list().length || fixture.snapshot().resources.selectionReads) throw new Error('Unexpected host admission');
    await fixture.shutdown(); if (typeof createPluginHost !== 'function') throw new Error('Missing host');
    console.log(JSON.stringify(Object.keys(api).sort()));`;
  const { stdout, stderr } = await runFile(process.execPath, ['--input-type=module', '--eval', script], { cwd, timeout: 10_000 });
  assert.deepEqual(JSON.parse(stdout), Object.keys(expected).sort()); assert.equal(stderr, '');
  assert.deepEqual(await fs.readdir(cwd), []);
});

test('complete author example runs natively from another cwd and leaves that directory untouched', async (t) => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'bookbound-author-example-'));
  t.after(() => fs.rm(cwd, { recursive: true, force: true }));
  // A genuinely separate native runner must not inherit the parent's node:test child context.
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
  const { stdout, stderr } = await runFile(process.execPath, ['--test', sample], { cwd, env, timeout: 15_000 });
  assert.equal(stderr, ''); assert.match(stdout, /(?:#|ℹ) pass 2/); assert.match(stdout, /(?:#|ℹ) fail 0/);
  assert.deepEqual(await fs.readdir(cwd), []);
  const source = (await fs.readFile(sample, 'utf8')).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  assert.doesNotMatch(source, /src\/core|@core|@app|@features|\bimport\s*\(|\bfetch\(/);
});

test('local entry has explicit reexports only and never imports an example, smoke or external module', async () => {
  const source = (await fs.readFile(entry, 'utf8')).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '').replace(/\r\n/g, '\n');
  assert.doesNotMatch(source, /export \*|^import\s|plugin-examples|smoke|\bimport\s*\(|\bawait\b|\bnew\b|process\./m);
  const reexports = [...source.matchAll(/^export \{ ([^}]+) \} from '([^']+)';$/gm)];
  assert.equal(reexports.length, 7);
  assert.ok(reexports.every(([, , target]) => target.startsWith('../../src/core/plugins/') || ['./check.js', './fixture.js'].includes(target)));
});

test('app/server never consume the authoring entry and core typedefs do not import dev tooling', async () => {
  const walk = async (directory) => {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
      if (entry.isDirectory()) await walk(url);
      else if (/\.(?:js|jsx|mjs)$/.test(entry.name)) {
        const source = (await fs.readFile(url, 'utf8')).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
        assert.doesNotMatch(source, /plugin-dev|tools\/plugin-examples/, fileURLToPath(url));
      }
    }
  };
  await walk(new URL('../src/', import.meta.url)); await walk(new URL('../server/', import.meta.url));
});
