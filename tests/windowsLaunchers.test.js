import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Run the real launchers in an isolated directory with inert tool stubs. No
// packages are installed, servers started, or existing processes terminated.
async function launch(t, filename, { failure = false, args = '' } = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-launcher-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.copyFile(new URL(`../${filename}`, import.meta.url), path.join(directory, filename));
  await fs.mkdir(path.join(directory, 'tools', 'windows'), { recursive: true });
  for (const helper of ['select-node.cmd', 'select-node.ps1', 'welcome.cmd']) {
    await fs.copyFile(new URL(`../tools/windows/${helper}`, import.meta.url), path.join(directory, 'tools', 'windows', helper));
  }
  await fs.writeFile(path.join(directory, '.nvmrc'), process.versions.node);
  const bin = path.join(directory, 'bin');
  await fs.mkdir(bin);
  await fs.copyFile(process.execPath, path.join(bin, 'node.exe'));
  await fs.mkdir(path.join(directory, 'node_modules'));
  await fs.writeFile(path.join(bin, 'netstat.cmd'), '@echo off\r\nexit /b 0\r\n');
  await fs.writeFile(path.join(bin, 'npm.cmd'), [
    '@echo off', 'echo %*>>"%LAUNCHER_TEST_LOG%"',
    `if "%~1"=="install" exit /b ${failure ? 7 : 0}`,
    'if "%~2"=="build" (', '  mkdir dist 2>nul', '  echo fixture>dist\\index.html', '  echo fixture>dist\\favicon.ico', ')',
    'exit /b 0', '',
  ].join('\r\n'));
  const log = path.join(directory, 'calls.txt');
  const result = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', `.\\${filename} ${args}`], {
    cwd: directory, encoding: 'utf8', input: '\n\n', timeout: 10_000,
    env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'path')), PATH: `${bin};${process.env.PATH}`, NEXUSTAVERN_NODE_PATH: bin, LAUNCHER_TEST_LOG: log },
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(await fs.stat(log).then(() => true, () => false), true, result.stdout + result.stderr);
  return { result, calls: (await fs.readFile(log, 'utf8')).trim().split(/\r?\n/) };
}

for (const filename of ['start.bat', 'start-dev.bat']) {
  test(`${filename} synchronizes existing node_modules before launching`, { skip: process.platform !== 'win32' }, async (t) => {
    const { result, calls } = await launch(t, filename);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.ok(result.stdout.includes('/\\_/\\'), 'Launcher should display the cat ears');
    assert.ok(result.stdout.includes('( o.o )____________________________________'), 'Launcher should display the long cat');
    assert.ok(result.stdout.includes('= w =                                     )~~'), 'Launcher should display the whiskers and tail');
    assert.equal(result.stderr, '', 'Launcher should not emit console errors');
    assert.match(result.stdout, /NexusTavern - make yourself cozy!/);
    assert.equal(calls[0], 'install --include=dev --no-audit --no-fund');
    assert.deepEqual(calls.slice(1), filename === 'start.bat' ? ['run build', 'start'] : ['run dev']);
  });
  test(`${filename} stops before build/server startup if npm fails`, { skip: process.platform !== 'win32' }, async (t) => {
    const { result, calls } = await launch(t, filename, { failure: true });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.deepEqual(calls, ['install --include=dev --no-audit --no-fund']);
    assert.match(result.stdout, /Failed to sync dependencies/);
  });
}

test('development launcher preserves LAN opt-in after dependency sync', { skip: process.platform !== 'win32' }, async (t) => {
  const { result, calls } = await launch(t, 'start-dev.bat', { args: '--lan' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(calls, ['install --include=dev --no-audit --no-fund', 'run dev:lan']);
});