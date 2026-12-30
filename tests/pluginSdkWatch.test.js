import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { packageManifest } from './pluginPackageHelpers.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = path.join(root, 'tools/plugin-sdk/cli.js');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(check, description, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await pause(50);
  }
  assert.fail(`Timed out: ${description}`);
}
async function read(file) {
  try { return await fs.readFile(file, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
}
async function listen() {
  const server = net.createServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening'); return server;
}
async function close(server) { await new Promise((resolve) => server.close(resolve)); }
async function project() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-sdk-watch-'));
  await fs.mkdir(path.join(directory, 'src'));
  await fs.symlink(path.join(root, 'node_modules'), path.join(directory, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  await fs.writeFile(path.join(directory, 'package.json'), '{"type":"module"}');
  await fs.writeFile(path.join(directory, 'manifest.json'), JSON.stringify(packageManifest({ runtime: 'document',
    entry: { client: 'dist/plugin.js' }, handler: 'dist/handler.js' })));
  await fs.writeFile(path.join(directory, 'src/shared.ts'), 'export const shared: string = "shared-initial";');
  await fs.writeFile(path.join(directory, 'src/index.ts'), 'import { shared } from "./shared"; export function activate() { return "ui-initial:" + shared; }');
  await fs.writeFile(path.join(directory, 'src/handler.ts'), 'import { shared } from "./shared"; export function activate() { return "handler-initial:" + shared; }');
  return directory;
}
function start(directory, port) {
  const child = spawn(process.execPath, [cli, 'dev', '--port', String(port)], { cwd: directory,
    env: { ...process.env, NEXUSTAVERN_PLUGIN_FIXTURE_DATA: path.join(directory, 'fixture-data') }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; child.stdout.on('data', (chunk) => { output += chunk; }); child.stderr.on('data', (chunk) => { output += chunk; });
  const exited = once(child, 'exit');
  return { child, exited, output: () => output };
}

test('SDK dual-entry watch rebuilds UI/handler/shared imports independently and releases the dev port', { timeout: 45000 }, async (t) => {
  const directory = await project(); const reservation = await listen(); const port = reservation.address().port; await close(reservation);
  const runtime = start(directory, port);
  t.after(async () => { if (runtime.child.exitCode === null && runtime.child.signalCode === null) runtime.child.kill(); await runtime.exited;
    await fs.rm(directory, { recursive: true, force: true }); });
  await waitFor(() => {
    assert.equal(runtime.child.exitCode, null, runtime.output());
    return runtime.output().includes('PLUGIN_FIXTURE_READY');
  }, 'both initial bundles before fixture readiness');
  const ui = path.join(directory, 'dist/plugin.js'); const handler = path.join(directory, 'dist/handler.js');
  assert.match(await read(ui), /ui-initial/); const originalHandler = await read(handler); assert.match(originalHandler, /handler-initial/);
  const endpoint = `http://127.0.0.1:${port}`;
  const packageResponse = await fetch(`${endpoint}/fixture/package`); assert.equal(packageResponse.status, 200);
  assert.equal((await packageResponse.json()).ok, true);
  const initialVersion = await (await fetch(`${endpoint}/fixture/version`)).text();
  await fs.writeFile(path.join(directory, 'src/index.ts'), 'import { shared } from "./shared"; export function activate() { return "ui-rebuilt:" + shared; }');
  await waitFor(async () => (await read(ui)).includes('ui-rebuilt'), 'UI rebuild');
  assert.equal(await read(handler), originalHandler, 'UI rebuild must preserve the independent handler bundle');
  await waitFor(async () => (await (await fetch(`${endpoint}/fixture/version`)).text()) !== initialVersion, 'UI fixture version');
  const uiVersion = await (await fetch(`${endpoint}/fixture/version`)).text();
  const rebuiltUi = await read(ui);
  await fs.writeFile(path.join(directory, 'src/handler.ts'), 'import { shared } from "./shared"; export function activate() { return "handler-rebuilt:" + shared; }');
  await waitFor(async () => (await read(handler)).includes('handler-rebuilt'), 'handler rebuild');
  assert.equal(await read(ui), rebuiltUi, 'handler rebuild must preserve the UI bundle');
  await waitFor(async () => (await (await fetch(`${endpoint}/fixture/version`)).text()) !== uiVersion, 'handler-only fixture version');
  await fs.writeFile(path.join(directory, 'src/shared.ts'), 'export const shared: string = "shared-rebuilt";');
  await waitFor(async () => (await read(ui)).includes('shared-rebuilt') && (await read(handler)).includes('shared-rebuilt'), 'both shared dependency rebuilds');
  assert.equal((await (await fetch(`${endpoint}/fixture/package`)).json()).ok, true);
  runtime.child.kill('SIGTERM'); await runtime.exited;
  await assert.rejects(fetch(endpoint));
  const reclaimed = net.createServer(); reclaimed.listen(port, '127.0.0.1'); await once(reclaimed, 'listening'); await close(reclaimed);
});

test('SDK watch startup failure closes both watchers instead of keeping a failed dev process alive', { timeout: 20000 }, async (t) => {
  const directory = await project(); const occupied = await listen();
  const runtime = start(directory, occupied.address().port);
  t.after(async () => { if (runtime.child.exitCode === null && runtime.child.signalCode === null) runtime.child.kill(); await runtime.exited;
    await close(occupied); await fs.rm(directory, { recursive: true, force: true }); });
  await waitFor(() => runtime.child.exitCode !== null, 'watcher cleanup after listen failure');
  assert.equal(runtime.child.exitCode, 1, runtime.output());
  assert.match(runtime.output(), /PLUGIN_FIXTURE_UNAVAILABLE/);
  assert.doesNotMatch(runtime.output(), /PLUGIN_FIXTURE_READY/);
});