import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.js';
import { DEFAULT_USER_DIR } from '../server/utils/paths.js';
import { getDerivedAuthId, decryptJsonPayload } from '../server/utils/auth.js';
import { StoredDataError } from '../server/utils/storedJson.js';
import { respondHttpError } from '../server/utils/httpErrorHandler.js';

async function listen(t, options) {
  const app = createApp(options);
  const server = await new Promise((resolve) => { const value = app.listen(0, '127.0.0.1', () => resolve(value)); });
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); });
  return `http://127.0.0.1:${server.address().port}`;
}

test('app factory creates no listener, migrations or default workspace', () => {
  const before = fs.readdirSync(DEFAULT_USER_DIR);
  const app = createApp();
  assert.equal(typeof app, 'function');
  assert.deepEqual(fs.readdirSync(DEFAULT_USER_DIR), before);
  assert.equal(fs.existsSync(path.join(DEFAULT_USER_DIR, 'settings.json')), false);
});

test('production app import has no library initialization side effects', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-import-side-effects-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const env = { ...process.env, NEXUSTAVERN_DATA_DIR: path.join(directory, 'uninitialized') }; delete env.NODE_TEST_CONTEXT;
  const output = execFileSync(process.execPath, [fileURLToPath(new URL('./fixtures/appImport.js', import.meta.url))], { env, encoding: 'utf8', timeout: 5000 });
  assert.match(output, /side-effect free/);
});

test('real app returns JSON contracts for parser, URI, route, origin, auth and internal errors', async (t) => {
  const url = await listen(t, { jsonLimit: '1kb', configureRoutes(app) {
    app.get('/api/test/throw', () => { throw new Error('private-stack-secret-canary'); });
    app.get('/api/test/manual-error', (_req, res) => res.status(500).json({ ok: false, error: 'private-error-canary', stack: 'private-stack-canary', secret: 'private-secret-canary' }));
    app.get('/api/test/storage', () => { throw new StoredDataError('JSONL', 7); });
  } });
  for (const [route, options, status, code] of [
    ['/api/test/missing', {}, 404, 'NOT_FOUND'],
    ['/api/chats/%zz/messages', {}, 400, 'INVALID_REQUEST'],
    ['/API/CHATS/fixture/MESSAGES/not-an-index', { method: 'DELETE' }, 400, 'INVALID_REQUEST'],
    ['/api/test/throw', {}, 500, 'INTERNAL_ERROR'],
    ['/api/test/manual-error', {}, 500, 'INTERNAL_ERROR'],
    ['/api/test/storage', {}, 409, 'STORED_DATA_INVALID'],
    ['/api/test/missing', { headers: { origin: 'https://evil.invalid' } }, 403, 'FORBIDDEN'],
    ['/API/test/missing', { headers: { 'x-forwarded-host': 'remote.example' } }, 401, 'UNAUTHORIZED'],
    ['/api/tools', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{private-invalid-json' }, 400, 'INVALID_REQUEST'],
    ['/api/tools', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ padding: 'x'.repeat(2000) }) }, 413, 'PAYLOAD_TOO_LARGE'],
  ]) {
    const response = await fetch(url + route, { ...options, signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, status, route);
    assert.match(response.headers.get('content-type'), /^application\/json/);
    const body = await response.json();
    assert.equal(body.ok, false);
    assert.equal(body.code, code);
    assert.equal(typeof body.error, 'string');
    assert.doesNotMatch(JSON.stringify(body), /private-|stack|<html/i);
  }
  const encrypted = await fetch(url + '/api/tools', { method: 'PUT', headers: {
    'x-forwarded-host': 'remote.example', 'x-bb-auth': getDerivedAuthId(), 'x-bb-e2ee': '1', 'content-type': 'application/json',
  }, body: '{bad', signal: AbortSignal.timeout(5000) });
  assert.equal(encrypted.status, 400);
  const wire = await encrypted.json();
  assert.equal(wire.e2ee, true);
  assert.equal(decryptJsonPayload(wire).code, 'INVALID_REQUEST');
});

test('invalid types, ranges and filenames cannot enter a mutation; write failure is never success', async (t) => {
  let mutations = 0;
  const url = await listen(t, { configureRoutes(app) {
    app.post('/api/test/mutate', (_req, res) => { mutations++; res.json({ ok: true }); });
    app.post('/api/test/write', (_req, res) => respondHttpError(Object.assign(new Error('secret path canary'), { code: 'ENOSPC' }), res, { fallbackStatus: 400 }));
  } });
  for (const body of [[], { file: '../owner.jsonl' }, { file: 'CON.jsonl' }, { file: {} }, { limit: -1 },
    { limit: '20' }, { persist: 'false' }, { indices: [0, -1] }, { files: ['../owner'] }, { requestId: 'bad/id' }]) {
    const response = await fetch(url + '/api/test/mutate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, 400);
  }
  assert.equal(mutations, 0);
  const wrongType = await fetch(url + '/api/test/mutate', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}', signal: AbortSignal.timeout(5000) });
  assert.equal(wrongType.status, 415);
  assert.equal(mutations, 0);
  const response = await fetch(url + '/api/test/write', { method: 'POST', signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { ok: false, code: 'INTERNAL_ERROR', error: 'Request failed. See the host console for details.' });
});

test('ordinary HTTP deadline is bounded while long SSE stays connected', async (t) => {
  const url = await listen(t, { requestTimeoutMs: 30, configureRoutes(app) {
    app.get('/api/test/hang', () => {});
    app.get('/api/test/stream', (_req, res) => { res.type('text/event-stream'); res.flushHeaders(); setTimeout(() => res.end('data: [DONE]\n\n'), 100); });
  } });
  const response = await fetch(url + '/api/test/hang', { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 504);
  const stream = await fetch(url + '/api/test/stream', { signal: AbortSignal.timeout(5000) });
  assert.equal(stream.status, 200);
  assert.match(await stream.text(), /DONE/);
});

test('a late JSON continuation after an HTTP deadline is ignored without a second response', async (t) => {
  let release;
  let finish;
  const completed = new Promise((resolve) => { finish = resolve; });
  const wait = new Promise((resolve) => { release = resolve; });
  const url = await listen(t, { requestTimeoutMs: 30, configureRoutes(app) {
    app.get('/api/test/late', async (req, res) => {
      await wait;
      assert.equal(req.operationSignal.aborted, true);
      res.json({ ok: true });
      finish();
    });
  } });
  const response = await fetch(url + '/api/test/late', { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 504);
  assert.equal((await response.json()).code, 'REQUEST_TIMEOUT');
  release();
  await completed;
});