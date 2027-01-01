import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PLUGIN_API_VERSION } from '../src/core/plugins/apiVersion.js';
import { PLUGIN_CAPABILITY_IDS } from '../src/core/plugins/capabilities.js';
import { PLUGIN_MANIFEST_MAX_BYTES } from '../src/core/plugins/manifestSchema.js';
import { checkPluginDirectory, getPluginDevCapabilityCatalog } from '../tools/plugin-dev/check.js';

const runFile = promisify(execFile);
const cli = fileURLToPath(new URL('../tools/plugin-dev/validate.js', import.meta.url));
const reference = fileURLToPath(new URL('../tools/plugin-examples/selected-chat-status/', import.meta.url));
const manifest = (patch = {}) => ({ manifestVersion: 1, id: 'example.dev-check', name: 'Dev check', version: '1.0.0',
  api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'] }, ...patch });
const writeManifest = (directory, value) => fs.writeFile(path.join(directory, 'manifest.json'),
  typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bookbound-plugin-dev-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await writeManifest(directory, manifest());
  await fs.writeFile(path.join(directory, 'index.js'), 'export const activate = () => {};\n');
  return directory;
}

async function run(args, options = {}) {
  try {
    const { stdout, stderr } = await runFile(process.execPath, [cli, ...args], { timeout: 10_000, ...options });
    return { status: 0, stdout, stderr, result: JSON.parse(stdout) };
  } catch (error) {
    if (error.killed || typeof error.code !== 'number') throw error;
    return { status: error.code, stdout: error.stdout, stderr: error.stderr, result: JSON.parse(error.stdout) };
  }
}

function safe(result, ...canaries) {
  const text = JSON.stringify(result);
  assert.equal(result.execution, 'not-performed');
  for (const value of canaries) assert.ok(!text.includes(value), 'Diagnostic must not echo submitted private values.');
  assert.doesNotMatch(text, /"(?:stack|path|directory|grants|adapter)"\s*:/);
}

test('dev availability is detached, complete and distinct from capability declarations and grants', () => {
  const catalog = getPluginDevCapabilityCatalog();
  assert.deepEqual(catalog.map(({ id }) => id), PLUGIN_CAPABILITY_IDS);
  assert.deepEqual(catalog[0], { id: 'context.chat.read', scope: 'selected-chat', status: 'experimental-implemented',
    operations: ['context.getSelectedChat', 'events.subscribeSelectedChat'] });
  assert.ok(catalog.slice(1).every(({ status, operations }) => status === 'unavailable' && !operations.length));
  catalog[0].operations.push('fake'); catalog[0].status = 'granted'; catalog.length = 1;
  assert.equal(getPluginDevCapabilityCatalog().length, PLUGIN_CAPABILITY_IDS.length);
  assert.equal(getPluginDevCapabilityCatalog()[0].operations.length, 2);
});

test('real selected-chat reference passes the local dev check without activation or permission claims', async () => {
  const result = await checkPluginDirectory(reference);
  assert.equal(result.ok, true); assert.equal(result.code, 'PLUGIN_DEV_CHECK_PASSED');
  assert.deepEqual(result.plugin, { id: 'example.selected-chat-status', version: '1.0.0' });
  assert.deepEqual(result.api, PLUGIN_API_VERSION);
  assert.deepEqual(result.checks, { manifest: 'valid', entry: 'present-local-file' });
  assert.deepEqual(result.warnings, []);
  safe(result, reference);
});

test('local dev check does not read/import entry source, execute it or write files', async (t) => {
  const directory = await fixture(t);
  const marker = path.join(directory, 'execution-marker');
  const source = `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(marker)}, 'executed'); throw new Error('private-entry-canary');`;
  await fs.writeFile(path.join(directory, 'index.js'), source);
  await fs.writeFile(path.join(directory, 'package.json'), JSON.stringify({ type: 'module', scripts: {
    preinstall: 'exit 42', postinstall: 'exit 42', build: 'exit 42',
  } }));
  const before = await Promise.all(['index.js', 'manifest.json', 'package.json'].map((name) => fs.readFile(path.join(directory, name))));
  const result = await checkPluginDirectory(directory);
  assert.equal(result.ok, true); safe(result, directory, marker, 'private-entry-canary');
  await assert.rejects(fs.stat(marker), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(directory), ['index.js', 'manifest.json', 'package.json']);
  const after = await Promise.all(['index.js', 'manifest.json', 'package.json'].map((name) => fs.readFile(path.join(directory, name))));
  assert.deepEqual(after, before);
});

test('dev check rejects missing, non-directory and invalid arguments with safe diagnostics', async (t) => {
  const directory = await fixture(t);
  for (const value of [undefined, null, {}, 1, '', '  ', '\0', path.join(directory, 'private-missing'), path.join(directory, 'index.js')]) {
    const result = await checkPluginDirectory(value);
    assert.equal(result.code, 'PLUGIN_DEV_DIRECTORY_INVALID'); safe(result, directory, 'private-missing');
  }
});

test('dev manifest must exist as a regular file, not a directory', async (t) => {
  const directory = await fixture(t);
  await fs.unlink(path.join(directory, 'manifest.json'));
  assert.equal((await checkPluginDirectory(directory)).code, 'PLUGIN_DEV_MANIFEST_UNAVAILABLE');
  await fs.mkdir(path.join(directory, 'manifest.json'));
  const result = await checkPluginDirectory(directory);
  assert.equal(result.code, 'PLUGIN_DEV_MANIFEST_UNAVAILABLE'); assert.equal(result.field, 'manifest'); safe(result, directory);
});

test('dev parser preserves fixed core JSON, shape and semantic diagnostics', async (t) => {
  const directory = await fixture(t);
  for (const value of ['{private-json-canary', manifest({ secret: 'private-json-canary' }), manifest({ name: 'private-json-canary\n' }),
    manifest({ id: 'example.con' })]) {
    await writeManifest(directory, value);
    const result = await checkPluginDirectory(directory);
    assert.equal(result.ok, false); assert.equal(result.code, 'PLUGIN_MANIFEST_INVALID');
    safe(result, directory, 'private-json-canary');
  }
});

test('dev check uses the real host API version without caller overrides', async (t) => {
  const directory = await fixture(t);
  await writeManifest(directory, manifest({ api: { major: 1, minMinor: PLUGIN_API_VERSION.minor + 1 } }));
  let result = await checkPluginDirectory(directory);
  assert.equal(result.code, 'PLUGIN_API_INCOMPATIBLE'); assert.equal(result.field, 'api');
  await writeManifest(directory, manifest({ manifestVersion: 2 }));
  result = await checkPluginDirectory(directory);
  assert.equal(result.code, 'PLUGIN_MANIFEST_VERSION_UNSUPPORTED'); safe(result, directory);
});

test('dev check bounds raw manifest bytes before decoding and rejects non-UTF8 and BOM JSON', async (t) => {
  const directory = await fixture(t);
  await writeManifest(directory, Buffer.alloc(PLUGIN_MANIFEST_MAX_BYTES + 1, 32));
  let result = await checkPluginDirectory(directory);
  assert.equal(result.code, 'PLUGIN_DEV_MANIFEST_TOO_LARGE');
  for (const content of [Buffer.from([0xff, 0xfe, 0x7b]), Buffer.from('\uFEFF' + JSON.stringify(manifest()))]) {
    await writeManifest(directory, content);
    result = await checkPluginDirectory(directory);
    assert.equal(result.code, 'PLUGIN_MANIFEST_INVALID'); safe(result, directory);
  }
});

test('dev check accepts valid JSON exactly at the manifest byte limit', async (t) => {
  const directory = await fixture(t);
  const text = JSON.stringify(manifest());
  await writeManifest(directory, text + ' '.repeat(PLUGIN_MANIFEST_MAX_BYTES - Buffer.byteLength(text)));
  assert.equal((await checkPluginDirectory(directory)).ok, true);
});

test('manifest byte checks include multibyte UTF-8 instead of counting only characters', async (t) => {
  const directory = await fixture(t);
  const text = JSON.stringify(manifest({ name: 'Заметки 🌲' }));
  assert.ok(Buffer.byteLength(text) > text.length);
  await writeManifest(directory, text + ' '.repeat(PLUGIN_MANIFEST_MAX_BYTES - text.length));
  const result = await checkPluginDirectory(directory);
  assert.equal(result.code, 'PLUGIN_DEV_MANIFEST_TOO_LARGE'); safe(result, directory, 'Заметки 🌲');
});

test('manifest reading handles short reads and closes its handle before returning', async (t) => {
  const directory = await fixture(t);
  const content = Buffer.from(JSON.stringify(manifest())); let closes = 0; let reads = 0;
  const fake = { stat: async () => ({ isFile: () => true, size: content.length }),
    async read(buffer, offset, length, position) {
      reads += 1;
      const bytesRead = Math.min(7, length, content.length - position);
      content.copy(buffer, offset, position, position + bytesRead);
      return { bytesRead };
    }, async close() { closes += 1; } };
  t.mock.method(fs, 'open', async (file, flags) => {
    assert.equal(file, path.join(directory, 'manifest.json')); assert.equal(flags, 'r'); return fake;
  });
  const result = await checkPluginDirectory(directory);
  assert.equal(result.ok, true); assert.ok(reads > 2); assert.equal(closes, 1);
});

test('a manifest growing after stat cannot exceed the allocated byte bound and its handle closes', async (t) => {
  const directory = await fixture(t); let closes = 0; let requested = 0;
  t.mock.method(fs, 'open', async () => ({ stat: async () => ({ isFile: () => true, size: 1 }),
    async read(buffer, offset, length) {
      requested += length; buffer.fill(32, offset, offset + length); return { bytesRead: length };
    }, async close() { closes += 1; } }));
  const result = await checkPluginDirectory(directory);
  assert.equal(result.code, 'PLUGIN_DEV_MANIFEST_TOO_LARGE');
  assert.equal(requested, PLUGIN_MANIFEST_MAX_BYTES + 1); assert.equal(closes, 1);
});

test('manifest I/O failure closes the handle and does not forward raw filesystem errors', async (t) => {
  const directory = await fixture(t); let closes = 0;
  t.mock.method(fs, 'open', async () => ({ stat: async () => ({ isFile: () => true, size: 1 }),
    async read() { throw new Error('private-io-canary'); }, async close() { closes += 1; } }));
  const result = await checkPluginDirectory(directory);
  assert.equal(result.code, 'PLUGIN_DEV_MANIFEST_UNAVAILABLE'); assert.equal(closes, 1);
  safe(result, directory, 'private-io-canary');
});

test('declared but unimplemented required capabilities fail; optional ones warn without grants', async (t) => {
  const directory = await fixture(t);
  for (const id of ['storage.read', 'storage.write', 'ui.panel']) {
    await writeManifest(directory, manifest({ permissions: { required: ['context.chat.read', id] } }));
    const result = await checkPluginDirectory(directory);
    assert.equal(result.code, 'PLUGIN_DEV_REQUIRED_UNAVAILABLE');
    assert.deepEqual(result.capabilities, [id]); assert.equal(result.field, 'permissions.required');
  }
  await writeManifest(directory, manifest({ permissions: { required: [], optional: ['storage.read', 'context.chat.read', 'ui.panel'] } }));
  const result = await checkPluginDirectory(directory);
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings, [{ code: 'PLUGIN_DEV_OPTIONAL_UNAVAILABLE', capability: 'storage.read' },
    { code: 'PLUGIN_DEV_OPTIONAL_UNAVAILABLE', capability: 'ui.panel' }]);
  assert.ok(result.capabilities.every(({ required }) => required === false)); safe(result, directory);
});

test('unknown permissions still fail core manifest validation, never appear in diagnostics', async (t) => {
  const directory = await fixture(t);
  await writeManifest(directory, manifest({ permissions: { required: ['private-permission-canary'] } }));
  const result = await checkPluginDirectory(directory);
  assert.equal(result.code, 'PLUGIN_MANIFEST_INVALID'); safe(result, directory, 'private-permission-canary');
});

test('entry presence supports nested .mjs but does not validate ESM syntax or exports', async (t) => {
  const directory = await fixture(t);
  await fs.mkdir(path.join(directory, 'dist'));
  await fs.writeFile(path.join(directory, 'dist', 'entry.mjs'), 'intentionally not JavaScript');
  await writeManifest(directory, manifest({ entry: { client: 'dist/entry.mjs' } }));
  const result = await checkPluginDirectory(directory);
  assert.equal(result.ok, true); assert.deepEqual(result.checks, { manifest: 'valid', entry: 'present-local-file' });
  safe(result, directory, 'intentionally not JavaScript');
});

test('missing entry and file/directory mismatches fail with fixed entry diagnostics', async (t) => {
  const directory = await fixture(t);
  for (const client of ['missing.js', 'index.js/child.js', 'dist/entry.js']) {
    await writeManifest(directory, manifest({ entry: { client } }));
    const result = await checkPluginDirectory(directory);
    assert.equal(result.code, 'PLUGIN_DEV_ENTRY_UNAVAILABLE'); assert.equal(result.field, 'entry.client'); safe(result, directory, client);
  }
  await fs.mkdir(path.join(directory, 'folder.js'));
  await writeManifest(directory, manifest({ entry: { client: 'folder.js' } }));
  assert.equal((await checkPluginDirectory(directory)).code, 'PLUGIN_DEV_ENTRY_UNAVAILABLE');
});

test('traversal, URLs, drive paths and ambiguous separators are rejected before filesystem entry checks', async (t) => {
  const directory = await fixture(t);
  for (const client of ['../private-path-canary.js', 'https://private-path-canary.test/index.js', 'C:/private-path-canary.js',
    'dist\\private-path-canary.js', 'dist//private-path-canary.js', '/private-path-canary.js']) {
    await writeManifest(directory, manifest({ entry: { client } }));
    const result = await checkPluginDirectory(directory);
    assert.equal(result.code, 'PLUGIN_MANIFEST_INVALID'); assert.equal(result.field, 'entry.client'); safe(result, directory, 'private-path-canary');
  }
});

test('dev check rejects a linked plugin root and junctions inside both manifest and entry paths', async (t) => {
  const directory = await fixture(t);
  const target = path.join(directory, 'real'); await fs.mkdir(target);
  await fs.writeFile(path.join(target, 'entry.js'), 'throw new Error("private-linked-entry");');
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  const link = path.join(directory, 'linked'); await fs.symlink(target, link, type);
  assert.equal((await checkPluginDirectory(link)).code, 'PLUGIN_DEV_DIRECTORY_INVALID');
  await writeManifest(directory, manifest({ entry: { client: 'linked/entry.js' } }));
  let result = await checkPluginDirectory(directory);
  assert.equal(result.code, 'PLUGIN_DEV_PATH_UNSAFE'); assert.equal(result.field, 'entry.client');
  await fs.unlink(path.join(directory, 'manifest.json'));
  await fs.symlink(target, path.join(directory, 'manifest.json'), type);
  result = await checkPluginDirectory(directory);
  assert.equal(result.code, 'PLUGIN_DEV_PATH_UNSAFE'); assert.equal(result.field, 'manifest'); safe(result, directory, 'private-linked-entry');
});

test('external junctions cannot make an entry present outside the chosen plugin root', async (t) => {
  const directory = await fixture(t); const outside = await fixture(t);
  await fs.symlink(outside, path.join(directory, 'outside'), process.platform === 'win32' ? 'junction' : 'dir');
  await writeManifest(directory, manifest({ entry: { client: 'outside/index.js' } }));
  const result = await checkPluginDirectory(directory);
  assert.equal(result.code, 'PLUGIN_DEV_PATH_UNSAFE'); safe(result, directory, outside);
});

test('parallel local checks return independent reports without global registration state', async () => {
  const results = await Promise.all(Array.from({ length: 8 }, () => checkPluginDirectory(reference)));
  assert.ok(results.every(({ ok }) => ok));
  results[0].api.major = 99; results[0].capabilities[0].operations.length = 0;
  assert.equal(results[1].api.major, 1); assert.equal(results[1].capabilities[0].operations.length, 2);
});

test('CLI checks a reference using native Node from another directory and emits exactly one JSON line', async (t) => {
  const cwd = await fixture(t);
  const result = await run([reference], { cwd });
  assert.equal(result.status, 0); assert.equal(result.stderr, '');
  assert.equal(result.result.code, 'PLUGIN_DEV_CHECK_PASSED');
  assert.equal(result.stdout.split('\n').length, 2); safe(result.result, reference, cwd);
});

test('CLI resolves a relative directory against caller cwd without modifying its files', async (t) => {
  const cwd = await fixture(t);
  const directory = path.join(cwd, 'local-example'); await fs.mkdir(directory);
  await writeManifest(directory, manifest()); await fs.writeFile(path.join(directory, 'index.js'), '');
  const result = await run(['local-example'], { cwd });
  assert.equal(result.status, 0); assert.equal(result.result.code, 'PLUGIN_DEV_CHECK_PASSED');
  assert.deepEqual(await fs.readdir(directory), ['index.js', 'manifest.json']); safe(result.result, directory);
});

test('CLI optional warnings keep exit 0 while required unavailable capability returns exit 1', async (t) => {
  const directory = await fixture(t);
  await writeManifest(directory, manifest({ permissions: { required: [], optional: ['storage.read'] } }));
  let result = await run([directory]);
  assert.equal(result.status, 0); assert.deepEqual(result.result.warnings, [
    { code: 'PLUGIN_DEV_OPTIONAL_UNAVAILABLE', capability: 'storage.read' },
  ]);
  await writeManifest(directory, manifest({ permissions: { required: ['storage.read'] } }));
  result = await run([directory]);
  assert.equal(result.status, 1); assert.equal(result.result.code, 'PLUGIN_DEV_REQUIRED_UNAVAILABLE');
  assert.equal(result.stderr, ''); safe(result.result, directory);
});

test('CLI usage and argument failure have deterministic exit codes and never echo arguments', async () => {
  const help = await run(['--help']); assert.equal(help.status, 0); assert.equal(help.result.code, 'PLUGIN_DEV_USAGE');
  for (const args of [[], ['--private-argument-canary'], ['private-argument-canary', 'second'], ['--help', 'extra']]) {
    const result = await run(args);
    assert.equal(result.status, 1); assert.equal(result.stderr, '');
    assert.equal(result.result.code, 'PLUGIN_DEV_ARGUMENTS_INVALID'); safe(result.result, 'private-argument-canary', 'second');
  }
});

test('CLI validation failure is safe JSON with exit 1, and success never executes entry code', async (t) => {
  const directory = await fixture(t);
  await writeManifest(directory, '{private-cli-canary');
  let result = await run([directory]);
  assert.equal(result.status, 1); assert.equal(result.result.code, 'PLUGIN_MANIFEST_INVALID'); assert.equal(result.stderr, '');
  safe(result.result, directory, 'private-cli-canary');
  await writeManifest(directory, manifest());
  const marker = path.join(directory, 'cli-executed');
  await fs.writeFile(path.join(directory, 'index.js'), `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(marker)}, 'bad');`);
  result = await run([directory]); assert.equal(result.status, 0);
  await assert.rejects(fs.stat(marker), { code: 'ENOENT' }); safe(result.result, marker, directory);
});

test('dev tooling has no app/server consumers and checker source never imports an entry or constructs a host', async () => {
  const source = await fs.readFile(new URL('../tools/plugin-dev/check.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bimport\s*\(|createPluginHost|createPluginRegistry|\.writeFile\(|\.mkdir\(|\.readFile\(|\beval\s*\(/);
  async function check(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
      if (entry.isDirectory()) await check(url);
      else if (/\.(?:js|jsx)$/.test(entry.name)) assert.doesNotMatch(await fs.readFile(url, 'utf8'), /plugin-dev/);
    }
  }
  await check(new URL('../src/', import.meta.url)); await check(new URL('../server/', import.meta.url));
});
