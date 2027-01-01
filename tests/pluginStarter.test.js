import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { checkPluginDirectory, parsePluginManifest } from '../tools/plugin-dev/authoring.js';

const runFile = promisify(execFile);
const source = fileURLToPath(new URL('../tools/plugin-starter/selected-chat-status/', import.meta.url));
const devUrl = new URL('../tools/plugin-dev/authoring.js', import.meta.url).href;
const cli = fileURLToPath(new URL('../tools/plugin-dev/validate.js', import.meta.url));
const files = ['README.md', 'index.js', 'manifest.json', 'package.json', 'tests/host.test.js', 'tests/status.test.js'];

async function copy(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bookbound-plugin-starter-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const project = path.join(directory, 'author project'); const cwd = path.join(directory, 'other cwd');
  await fs.cp(source, project, { recursive: true }); await fs.mkdir(cwd);
  return { directory, project, cwd };
}

async function contents(project) {
  const walk = async (directory, relative = '') => {
    const entries = await fs.readdir(directory, { withFileTypes: true }); const result = {};
    for (const entry of entries) {
      const name = relative + entry.name; const target = path.join(directory, entry.name);
      if (entry.isDirectory()) Object.assign(result, await walk(target, name + '/'));
      else result[name] = (await fs.readFile(target)).toString('base64');
    }
    return result;
  };
  return walk(project);
}

async function run(project, cwd, file, overrides = {}) {
  const env = { ...process.env, ...overrides };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_OPTIONS;
  delete env.NEXUSTAVERN_DATA_DIR; delete env.NEXUSTAVERN_TEST_DATA_DIR;
  try {
    const { stdout, stderr } = await runFile(process.execPath,
      ['--test', '--test-reporter=tap', path.join(project, 'tests', file)], { cwd, env, timeout: 15_000 });
    return { code: 0, stdout, stderr };
  } catch (error) {
    if (error.killed || typeof error.code !== 'number') throw error;
    return { code: error.code, stdout: error.stdout, stderr: error.stderr };
  }
}

function passed(result, count) {
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.equal(result.stderr, ''); assert.match(result.stdout, new RegExp(`# pass ${count}\\b`));
  assert.match(result.stdout, /# fail 0\b/); assert.match(result.stdout, /# skipped 0\b/);
}

test('starter has complete private ESM package, exact runnable scripts, supported Node and no dependencies', async () => {
  const snapshot = await contents(source); assert.deepEqual(Object.keys(snapshot).sort(), files.slice().sort());
  const pkg = JSON.parse(await fs.readFile(path.join(source, 'package.json'), 'utf8'));
  assert.equal(pkg.private, true); assert.equal(pkg.type, 'module'); assert.equal(pkg.engines.node, '^24.24.0');
  assert.deepEqual(pkg.scripts, { test: 'node --test tests/status.test.js', 'test:host': 'node --test tests/host.test.js' });
  for (const name of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'exports', 'main']) {
    assert.equal(Object.hasOwn(pkg, name), false);
  }
});

test('starter manifest passes real read-only checker with implemented read capability and no execution', async () => {
  const manifest = parsePluginManifest(await fs.readFile(path.join(source, 'manifest.json'), 'utf8'));
  assert.equal(manifest.id, 'example.starter-status'); assert.equal(manifest.entry.client, 'index.js');
  assert.deepEqual(manifest.permissions, { required: ['context.chat.read'], optional: [] });
  const result = await checkPluginDirectory(source);
  assert.equal(result.ok, true); assert.equal(result.execution, 'not-performed'); assert.deepEqual(result.warnings, []);
});

test('starter source is an intentional editable copy of the tested reference, not an internal source import', async () => {
  const entry = await fs.readFile(path.join(source, 'index.js'), 'utf8');
  const reference = await fs.readFile(new URL('../tools/plugin-examples/selected-chat-status/index.js', import.meta.url), 'utf8');
  assert.equal(entry.replace(/\r\n/g, '\n'), reference.replace(/\r\n/g, '\n'));
  assert.doesNotMatch(entry, /\bimport\b|\b(?:window|document|fetch|localStorage|process|eval)\s*[.(]|set(?:Timeout|Interval)\(/);
});

test('copied starter unit tests execute offline from another cwd without dev URL, aliases or generated files', async (t) => {
  const { project, cwd } = await copy(t); const before = await contents(project);
  passed(await run(project, cwd, 'status.test.js', { NEXUSTAVERN_PLUGIN_DEV_URL: '' }), 8);
  assert.deepEqual(await contents(project), before); assert.deepEqual(await fs.readdir(cwd), []);
});

test('copied starter real-host tests execute from another cwd with only explicit trusted dev module URL', async (t) => {
  const { project, cwd } = await copy(t); const before = await contents(project);
  passed(await run(project, cwd, 'host.test.js', { NEXUSTAVERN_PLUGIN_DEV_URL: devUrl }), 6);
  assert.deepEqual(await contents(project), before); assert.deepEqual(await fs.readdir(cwd), []);
});

test('copied manifest identity can be edited independently and the real-host test uses that local manifest', async (t) => {
  const { project, cwd } = await copy(t);
  const manifestFile = path.join(project, 'manifest.json'); const manifest = JSON.parse(await fs.readFile(manifestFile, 'utf8'));
  manifest.id = 'author.local-status'; manifest.name = 'My local status'; manifest.version = '1.2.3';
  await fs.writeFile(manifestFile, JSON.stringify(manifest));
  const checked = await checkPluginDirectory(project);
  assert.deepEqual(checked.plugin, { id: 'author.local-status', version: '1.2.3' });
  passed(await run(project, cwd, 'host.test.js', { NEXUSTAVERN_PLUGIN_DEV_URL: devUrl }), 6);
  const original = JSON.parse(await fs.readFile(path.join(source, 'manifest.json'), 'utf8'));
  assert.equal(original.id, 'example.starter-status');
});

test('edited copied source is actually tested: a deliberate regression fails and restoring the source passes', async (t) => {
  const { project, cwd } = await copy(t); const entry = path.join(project, 'index.js');
  const original = await fs.readFile(entry, 'utf8');
  const edited = original.replace("state: 'ready'", "state: 'edited-state'"); assert.notEqual(edited, original);
  await fs.writeFile(entry, edited);
  const failure = await run(project, cwd, 'status.test.js', { NEXUSTAVERN_PLUGIN_DEV_URL: '' });
  assert.equal(failure.code, 1); assert.match(failure.stdout, /edited-state/); assert.match(failure.stdout, /# fail [1-9]/);
  await fs.writeFile(entry, original); passed(await run(project, cwd, 'status.test.js', { NEXUSTAVERN_PLUGIN_DEV_URL: '' }), 8);
  assert.equal(await fs.readFile(path.join(source, 'index.js'), 'utf8'), original);
});

test('host tests fail explicitly rather than skip or auto-discover a checkout when dev URL is absent', async (t) => {
  const { project, cwd } = await copy(t);
  const result = await run(project, cwd, 'host.test.js', { NEXUSTAVERN_PLUGIN_DEV_URL: '' });
  assert.equal(result.code, 1); assert.match(result.stdout, /Set NEXUSTAVERN_PLUGIN_DEV_URL/);
  assert.match(result.stdout, /# fail 1\b/); assert.match(result.stdout, /# skipped 0\b/);
});

test('host tests reject network, UNC, query/hash, non-authoring and malformed dev module URLs before import', async (t) => {
  const { project, cwd } = await copy(t);
  for (const url of ['https://private-origin-canary/authoring.js', 'file://private-host-canary/share/authoring.js',
    devUrl + '?private-query-canary', devUrl + '#private-hash-canary', 'C:\\private-path-canary\\authoring.js',
    new URL('../tools/plugin-dev/fixture.js', import.meta.url).href]) {
    const result = await run(project, cwd, 'host.test.js', { NEXUSTAVERN_PLUGIN_DEV_URL: url });
    assert.equal(result.code, 1); assert.match(result.stdout, /Set NEXUSTAVERN_PLUGIN_DEV_URL/);
    assert.doesNotMatch(result.stdout + result.stderr, /private-(?:origin|host|query|hash|path)-canary/);
  }
  assert.deepEqual(await fs.readdir(cwd), []);
});

test('host test import failure or wrong trusted module exports uses a fixed configuration message', async (t) => {
  const { project, cwd, directory } = await copy(t); const fake = path.join(directory, 'authoring.js');
  await fs.writeFile(fake, 'throw new Error("private-import-canary");');
  const url = pathToFileURL(fake).href;
  for (const content of [null, 'export const unrelated = true;']) {
    if (content !== null) await fs.writeFile(fake, content);
    const result = await run(project, cwd, 'host.test.js', { NEXUSTAVERN_PLUGIN_DEV_URL: url });
    assert.equal(result.code, 1); assert.match(result.stdout, /Set NEXUSTAVERN_PLUGIN_DEV_URL/);
    assert.doesNotMatch(result.stdout + result.stderr, /private-import-canary/);
  }
});

test('copied project checker rejects unavailable required permissions without importing edited source', async (t) => {
  const { project } = await copy(t); const manifestFile = path.join(project, 'manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestFile, 'utf8')); manifest.permissions.required = ['storage.write'];
  await fs.writeFile(manifestFile, JSON.stringify(manifest));
  const marker = path.join(project, 'must-not-execute');
  await fs.writeFile(path.join(project, 'index.js'), `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(marker)}, 'bad');`);
  const result = await checkPluginDirectory(project);
  assert.equal(result.code, 'PLUGIN_DEV_REQUIRED_UNAVAILABLE'); assert.equal(result.execution, 'not-performed');
  await assert.rejects(fs.stat(marker), { code: 'ENOENT' });
});

test('read-only CLI validates copied starter from another cwd without package scripts or entry execution', async (t) => {
  const { project, cwd } = await copy(t); const before = await contents(project);
  const { stdout, stderr } = await runFile(process.execPath, [cli, project], { cwd, timeout: 10_000 });
  const result = JSON.parse(stdout); assert.equal(stderr, ''); assert.equal(result.ok, true);
  assert.equal(result.execution, 'not-performed'); assert.equal(result.plugin.id, 'example.starter-status');
  assert.deepEqual(await contents(project), before); assert.deepEqual(await fs.readdir(cwd), []);
});

test('only host test imports explicit dev module; starter plugin/unit tests have no checkout paths or reference imports', async () => {
  for (const file of ['index.js', 'tests/status.test.js', 'tests/host.test.js', 'package.json']) {
    const text = await fs.readFile(path.join(source, file), 'utf8');
    assert.doesNotMatch(text, /src\/core|src\/app|src\/features|@core|@app|@features|plugin-examples|[Cc]:[\\/]|setupAliases/);
    if (file !== 'tests/host.test.js') assert.doesNotMatch(text, /plugin-dev|authoring\.js|NEXUSTAVERN_PLUGIN_DEV_URL/);
  }
  const host = await fs.readFile(path.join(source, 'tests/host.test.js'), 'utf8');
  assert.match(host, /import\(url\.href\)/); assert.match(host, /readFile\(new URL\('\.\.\/manifest\.json', import\.meta\.url\)/);
  assert.doesNotMatch(host, /entry\.client|readdir|\.writeFile\(|fetch\(/);
});

test('starter README documents actual scripts, explicit trust, no build/install and copy boundary', async () => {
  const text = await fs.readFile(path.join(source, 'README.md'), 'utf8');
  for (const phrase of ['npm.cmd test', 'npm.cmd run test:host', 'NEXUSTAVERN_PLUGIN_DEV_URL', 'not a sandbox',
    'no npm install', 'no build', 'editable copy', 'not a published SDK', 'node --test']) assert.ok(text.includes(phrase), phrase);
});

test('normal app/server has no starter consumer, loader or startup activation from this dev project', async () => {
  const walk = async (directory) => {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
      if (entry.isDirectory()) await walk(url);
      else if (/\.(?:js|jsx|mjs)$/.test(entry.name)) {
        assert.doesNotMatch(await fs.readFile(url, 'utf8'), /plugin-starter|example\.starter-status|NEXUSTAVERN_PLUGIN_DEV_URL/,
          fileURLToPath(url));
      }
    }
  };
  await walk(new URL('../src/', import.meta.url)); await walk(new URL('../server/', import.meta.url));
});
