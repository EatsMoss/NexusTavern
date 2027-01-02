import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile, utimes, unlink, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { readSourceSnapshot, changedSourceFiles, startDevServer } from '../tools/dev-server.js';

async function fixture(t) {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'nexus-dev-watch-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const directory = path.join(cwd, 'server');
  await mkdir(directory);
  return { cwd, directory };
}

test('source snapshots ignore touches and identical rewrites but detect content/add/delete changes', async (t) => {
  const { directory } = await fixture(t);
  const filename = path.join(directory, 'portGuard.js');
  await writeFile(filename, 'export const value = 1;');
  const original = await readSourceSnapshot(directory);
  const future = new Date(Date.now() + 3_600_000);
  await utimes(filename, future, future);
  assert.deepEqual(changedSourceFiles(original, await readSourceSnapshot(directory)), []);
  await writeFile(filename, 'export const value = 1;');
  assert.deepEqual(changedSourceFiles(original, await readSourceSnapshot(directory)), []);
  await writeFile(filename, 'export const value = 2;');
  assert.deepEqual(changedSourceFiles(original, await readSourceSnapshot(directory)), ['portGuard.js']);
  await mkdir(path.join(directory, 'nested'));
  await writeFile(path.join(directory, 'nested', 'new.js'), 'new');
  await unlink(filename);
  assert.deepEqual(changedSourceFiles(original, await readSourceSnapshot(directory)), [path.join('nested', 'new.js'), 'portGuard.js']);
});

test('live dev supervisor keeps PID on timestamp changes and gracefully restarts only for new contents', async (t) => {
  const { cwd, directory } = await fixture(t);
  const entry = path.join(directory, 'index.js');
  const events = path.join(cwd, 'events.log');
  await writeFile(entry, `const fs = require('node:fs');
    fs.appendFileSync(${JSON.stringify(events)}, 'start:' + process.pid + '\\n');
    process.on('message', (value) => { if (value === 'shutdown') {
      fs.appendFileSync(${JSON.stringify(events)}, 'stop:' + process.pid + '\\n'); process.exit(0);
    } });`);
  const guard = path.join(directory, 'portGuard.js');
  await writeFile(guard, 'original');
  const logs = [];
  const supervisor = await startDevServer({ cwd, directory, entry, pollMs: 30, log: (message) => logs.push(message) });
  t.after(() => supervisor.stop());
  const lines = async () => {
    try { return (await readFile(events, 'utf8')).trim().split('\n'); }
    catch { return []; }
  };
  const waitFor = async (count) => {
    const deadline = Date.now() + 5000;
    while ((await lines()).length < count && Date.now() < deadline) await delay(20);
    assert.equal((await lines()).length, count, logs.join('\n'));
  };
  await waitFor(1);
  const initial = await lines();
  const future = new Date(Date.now() + 3_600_000);
  await utimes(guard, future, future);
  await delay(200);
  assert.deepEqual(await lines(), initial);
  // Atomic replacement with identical content also must not restart.
  await writeFile(guard, 'original');
  await delay(200);
  assert.deepEqual(await lines(), initial);
  await writeFile(guard, 'changed');
  await waitFor(3);
  const restarted = await lines();
  assert.equal(restarted[1], initial[0].replace('start:', 'stop:'));
  assert.notEqual(restarted[2], initial[0]);
  assert.equal(logs.filter((message) => message.includes('Source content changed:')).length, 1);
  assert.ok(logs.some((message) => message.includes('portGuard.js')));
  await supervisor.stop();
  await waitFor(4);
});

test('all server dev commands use content watching instead of native watch-path', async () => {
  const { scripts } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  for (const name of ['dev', 'dev:tunnel', 'dev:lan', 'dev:server']) {
    assert.ok(scripts[name].includes('node tools/dev-server.js'));
    assert.ok(!scripts[name].includes('--watch-path'));
  }
  assert.equal(scripts.start, 'node server/index.js --open');
});