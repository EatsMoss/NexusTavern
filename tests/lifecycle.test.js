import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { fork, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLifecycle, installShutdownHandlers } from '../server/lifecycle.js';
import { createApp } from '../server/app.js';
import { withFileMutation, drainFileMutations } from '../server/utils/fileMutation.js';
import { createOrGetGenerationSession, getGenerationSession, pushGenerationEvent, attachResponseToGenerationSession, shutdownGenerationSessions } from '../server/services/generationSessionHub.js';
import { stopOwnedChild } from '../server/utils/childShutdown.js';
import { validateApiRequest } from '../server/utils/requestValidation.js';
import { resolveOrGenerateThumbnail, shutdownThumbnailWorkers } from '../server/services/thumbnails.js';

test('shutdown is idempotent, cancels background work and drains acknowledged atomic writes', async (t) => {
  const lifecycle = createLifecycle({ timeoutMs: 2000 });
  let release;
  let written = false;
  const work = withFileMutation(path.join(os.tmpdir(), `nt-lifecycle-${process.pid}`), async () => {
    await new Promise((resolve) => { release = resolve; }); written = true;
  });
  lifecycle.track(work);
  await new Promise((resolve) => setImmediate(resolve));
  lifecycle.onShutdown(() => { release(); return drainFileMutations(); });
  const app = createApp({ lifecycle, configureRoutes(app) {
    app.post('/api/test/mutate', (_req, res) => res.json({ ok: true }));
  } });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => server.closeAllConnections());
  const first = lifecycle.shutdown(server);
  assert.equal(lifecycle.shutdown(server), first);
  assert.equal(lifecycle.signal.aborted, true);
  // Admission middleware is exercised directly after the listener stops admission.
  let status;
  lifecycle.middleware({}, { status(value) { status = value; return this; }, json(value) { assert.equal(value.code, 'SERVER_SHUTTING_DOWN'); } }, () => assert.fail('New mutation admitted'));
  assert.equal(status, 503);
  validateApiRequest({ shutdownSignal: lifecycle.signal }, {}, (error) => {
    assert.equal(error?.status, 503, 'Late request bodies cannot enter a mutation during shutdown');
  });
  assert.deepEqual(await first, { graceful: true, timedOut: false });
  assert.equal(written, true);
  assert.equal(server.listening, false);
});

test('shutdown has an explicit deadline for an operation that ignores cancellation', async () => {
  const lifecycle = createLifecycle({ timeoutMs: 25 });
  lifecycle.track(new Promise(() => {}));
  const result = await lifecycle.shutdown();
  assert.deepEqual(result, { graceful: false, timedOut: true });
});

test('a failed shutdown hook does not skip independent cleanup or claim a timeout', async () => {
  const errors = [];
  const lifecycle = createLifecycle({ timeoutMs: 1000, onError: (error) => errors.push(error) });
  const failure = new Error('Synthetic cleanup failure');
  let cleaned = false;
  lifecycle.onShutdown(() => { throw failure; });
  lifecycle.onShutdown(async () => { await new Promise((resolve) => setImmediate(resolve)); cleaned = true; });
  assert.deepEqual(await lifecycle.shutdown(), { graceful: false, timedOut: false });
  assert.equal(cleaned, true);
  assert.deepEqual(errors, [failure]);
});

test('signal and Windows IPC hooks remove all subscriptions', async () => {
  const target = new EventEmitter();
  let stopped = 0;
  const remove = installShutdownHandlers(async () => { stopped++; return { graceful: true }; }, { target });
  target.emit('message', 'shutdown');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stopped, 1);
  remove();
  for (const name of ['SIGINT', 'SIGTERM', 'message']) assert.equal(target.listenerCount(name), 0);
});

test('generation replay/resume avoids duplicates and shutdown cleans sessions and subscribers', async (t) => {
  const id = `lifecycle-${process.pid}`;
  const { session } = createOrGetGenerationSession(id);
  assert.equal(createOrGetGenerationSession(id).isNew, false);
  pushGenerationEvent(session, { type: 'delta', text: 'one' });
  pushGenerationEvent(session, { type: 'delta', text: 'two' });
  const lifecycle = createLifecycle({ timeoutMs: 2000 }); lifecycle.onShutdown(shutdownGenerationSessions);
  const app = createApp({ lifecycle, configureRoutes(app) {
    app.post('/api/test/stream', (req, res) => attachResponseToGenerationSession(req, res, session, req.body.afterSeq));
  } });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await shutdownGenerationSessions(); });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/test/stream`, { method: 'POST',
    headers: { 'content-type': 'application/json' }, body: '{"afterSeq":1}', signal: AbortSignal.timeout(5000) });
  const reader = response.body.getReader(); const first = new TextDecoder().decode((await reader.read()).value);
  assert.match(first, /"two"/); assert.doesNotMatch(first, /"one"/);
  const result = await lifecycle.shutdown(server);
  assert.equal(result.graceful, true); assert.equal(session.abortCtrl.signal.aborted, true);
  assert.equal(session.subscribers.size, 0); assert.equal(getGenerationSession(id), null);
  await reader.cancel();
});

test('owned child termination waits for exit and leaves no child process', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  await once(child, 'spawn'); await stopOwnedChild(child, 100);
  assert.ok(child.exitCode !== null || child.signalCode);
});

test('permanent thumbnail shutdown drains an already admitted write and refuses new jobs', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-thumbnail-shutdown-'));
  t.after(async () => { await shutdownThumbnailWorkers(); fs.rmSync(directory, { recursive: true, force: true }); });
  const srcPath = path.join(directory, 'source.jpg');
  const thumbPath = path.join(directory, 'thumb.jpg');
  fs.writeFileSync(srcPath, 'Synthetic thumbnail bytes');
  let release;
  let entered;
  const ready = new Promise((resolve) => { entered = resolve; });
  const wait = new Promise((resolve) => { release = resolve; });
  const work = resolveOrGenerateThumbnail({ srcPath, thumbPath, isPngCandidate: false,
    ensureDestDir: () => { entered(); return wait; } });
  await ready;
  let stopped = false;
  const shutdown = shutdownThumbnailWorkers({ permanent: true }).then(() => { stopped = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stopped, false);
  await assert.rejects(resolveOrGenerateThumbnail({ srcPath, thumbPath, isPngCandidate: false }), (error) => error.code === 'SERVER_SHUTTING_DOWN');
  release();
  assert.equal(await work, thumbPath);
  await shutdown;
  assert.equal(fs.readFileSync(thumbPath, 'utf8'), 'Synthetic thumbnail bytes');
});

test('production process starts, gracefully closes and reuses its port on isolated data', { timeout: 20_000 }, async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-production-lifecycle-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const fixture = fileURLToPath(new URL('./fixtures/lifecycleServer.js', import.meta.url));
  let port = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    const env = { ...process.env, NEXUSTAVERN_DATA_DIR: directory, NEXUSTAVERN_SERVER_PORT: String(port) };
    delete env.NODE_TEST_CONTEXT;
    const child = fork(fixture, { env, execArgv: [], silent: true });
    t.after(() => { if (child.exitCode === null) child.kill(); });
    let errors = ''; child.stderr.on('data', (chunk) => { errors += chunk; }); child.stdout.resume();
    const [ready] = await once(child, 'message', { signal: AbortSignal.timeout(8000) });
    assert.equal(ready.ready, true, errors); port = ready.port;
    const response = await fetch(`http://127.0.0.1:${port}/api/tools`, { signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, 200);
    const body = await response.json(); assert.equal(body.ok, true);
    if (attempt === 1) assert.equal(body.config.enabled, true, 'An acknowledged mutation survives restart');
    if (attempt === 0) {
      const update = await fetch(`http://127.0.0.1:${port}/api/tools`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"enabled":true}', signal: AbortSignal.timeout(5000) });
      assert.equal(update.status, 200); assert.equal((await update.json()).config.enabled, true);
    }
    const exit = once(child, 'exit', { signal: AbortSignal.timeout(8000) });
    if (attempt === 1 && process.platform !== 'win32') child.kill('SIGTERM');
    else child.send('shutdown');
    assert.deepEqual(await exit, [0, null], errors);
  }
  assert.equal(fs.existsSync(path.join(directory, '.nexustavern/pairing-secret.json')), true);
});