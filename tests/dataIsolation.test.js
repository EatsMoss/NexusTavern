import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { DEFAULT_USER_DIR, ROOT_DIR } from '../server/utils/paths.js';
import { startTunnel } from '../server/services/tunnel.js';

const pathsUrl = pathToFileURL(path.join(ROOT_DIR, 'server/utils/paths.js')).href;
const authUrl = pathToFileURL(path.join(ROOT_DIR, 'server/utils/auth.js')).href;
const run = (args, options = {}) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  let text = ''; let errors = '';
  child.stdout.on('data', (chunk) => { text += chunk; }); child.stderr.on('data', (chunk) => { errors += chunk; });
  child.on('error', reject); child.on('close', (code) => code === 0 ? resolve(text) : reject(new Error(errors || text)));
});

test('test process uses a private directory outside owner storage', () => {
  assert.ok(process.env.NODE_TEST_CONTEXT); assert.notEqual(DEFAULT_USER_DIR, path.join(ROOT_DIR, 'data/default-user'));
  assert.equal(fs.readFileSync(path.join(DEFAULT_USER_DIR, '.test-owner'), 'utf8'), String(process.pid));
});

test('configured and default production paths do not depend on cwd', () => {
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT; delete env.NEXUSTAVERN_DATA_DIR;
  const script = `import { DEFAULT_USER_DIR } from ${JSON.stringify(pathsUrl)}; console.log(JSON.stringify(DEFAULT_USER_DIR));`;
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: os.tmpdir(), env, encoding: 'utf8' });
  assert.equal(JSON.parse(output), path.join(ROOT_DIR, 'data/default-user'));
  const configured = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: os.tmpdir(), env: { ...env, NEXUSTAVERN_DATA_DIR: 'portable-fixture/default-user' }, encoding: 'utf8',
  });
  assert.equal(JSON.parse(configured), path.join(ROOT_DIR, 'portable-fixture/default-user'));
});

test('parallel direct tests ignore inherited owner paths and clean their own storage', async (t) => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-isolation-fixture-'));
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }));
  const owner = path.join(fixture, 'owner'); fs.mkdirSync(owner); fs.writeFileSync(path.join(owner, 'canary'), 'unchanged');
  const testFile = path.join(fixture, 'isolated.test.mjs');
  fs.writeFileSync(testFile, `import { test } from 'node:test'; import fs from 'node:fs';
    import { DEFAULT_USER_DIR } from ${JSON.stringify(pathsUrl)};
    import { rotateMasterKey } from ${JSON.stringify(authUrl)};
    test('direct isolation', async () => { rotateMasterKey(); fs.writeFileSync(DEFAULT_USER_DIR + '/fixture.json', '{}');
      console.log('PRIVATE_TEST_ROOT=' + DEFAULT_USER_DIR); await new Promise(resolve => setTimeout(resolve, 50)); });`);
  const env = { ...process.env, NEXUSTAVERN_DATA_DIR: owner }; delete env.NODE_TEST_CONTEXT;
  const results = await Promise.all([run(['--test', testFile], { cwd: os.tmpdir(), env }), run(['--test', testFile], { cwd: fixture, env })]);
  const directories = results.map((text) => text.match(/PRIVATE_TEST_ROOT=(.+)/)[1].trim());
  assert.notEqual(directories[0], directories[1]); assert.ok(directories.every((directory) => directory !== owner && !fs.existsSync(directory)));
  assert.deepEqual(fs.readdirSync(owner), ['canary']); assert.equal(fs.readFileSync(path.join(owner, 'canary'), 'utf8'), 'unchanged');
});

test('test bootstrap blocks external fetches and tunnel launch without contacting a provider', async () => {
  await assert.rejects(fetch('https://external.invalid/test'), /External fetch is disabled/);
  await assert.rejects(startTunnel(), /External tunnels are disabled/);
});

test('pairing corruption and persistent write failure never rotate an acknowledged key', async (t) => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-pairing-reliability-'));
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }));
  const user = path.join(fixture, 'user'); const privateDir = path.join(user, '.nexustavern'); fs.mkdirSync(privateDir, { recursive: true });
  const file = path.join(privateDir, 'pairing-secret.json'); fs.writeFileSync(file, 'damaged-key-canary');
  const env = { ...process.env, NEXUSTAVERN_DATA_DIR: user }; delete env.NODE_TEST_CONTEXT;
  const result = await run(['--input-type=module', '-e', `try { const auth = await import(${JSON.stringify(authUrl)}); auth.initializePairingKey(); process.exitCode = 1; }
    catch (error) { if (error.code !== 'STORED_DATA_INVALID') throw error; console.log('corruption rejected'); }`], { env });
  assert.match(result, /corruption rejected/); assert.equal(fs.readFileSync(file, 'utf8'), 'damaged-key-canary');
  fs.writeFileSync(file, JSON.stringify({ masterKeyHex: 'a'.repeat(64) }));
  const failure = await run(['--input-type=module', '-e', `import assert from 'node:assert/strict'; import fs from 'node:fs';
    const auth = await import(${JSON.stringify(authUrl)}); const before = auth.getMasterKeyHex(); const original = fs.renameSync;
    fs.renameSync = () => { throw Object.assign(new Error('synthetic busy'), { code: 'EBUSY' }); };
    assert.throws(() => auth.rotateMasterKey()); assert.equal(auth.getMasterKeyHex(), before); fs.renameSync = original;
    console.log('rotation failure preserved key');`], { env });
  assert.match(failure, /rotation failure preserved/); assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).masterKeyHex, 'a'.repeat(64));
});