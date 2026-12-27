import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { errorPayload } from '../src/core/api/apiErrors.js';

// All imports with storage side effects run inside a disposable copy, never the owner's library.
const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-channel-security-'));
for (const directory of ['server', 'src']) {
  fs.cpSync(path.join(projectRoot, directory), path.join(workspace, directory), { recursive: true });
}
fs.symlinkSync(path.join(projectRoot, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');
fs.writeFileSync(path.join(workspace, 'package.json'), '{"type":"module"}');
const load = (file) => import(pathToFileURL(path.join(workspace, file)).href);
const auth = await load('server/utils/auth.js');
const { noReferrerPolicy } = await load('server/utils/referrerPolicy.js');
const { httpErrorHandler } = await load('server/utils/httpErrorHandler.js');
const { systemRouter } = await load('server/routes/system.js');
const logger = await load('server/services/consoleLogger.js');
const hub = await load('server/services/generationSessionHub.js');
let server;
let parserVisits = 0;
const requestIds = new Set();

before(async () => {
  const app = express();
  app.use(noReferrerPolicy);
  // The fallback also lets regression checks exercise the previous implementation's behavior.
  if (auth.authorizeRequest) app.use(auth.authorizeRequest);
  app.use((_req, _res, next) => { parserVisits += 1; next(); });
  app.use(express.json({ limit: '1kb' }));
  app.use(auth.decryptRequestBody || auth.securityGuard);
  app.post('/api/echo', (req, res) => res.json({ ok: true, received: req.body }));
  app.get('/api/marked', (_req, res) => res.json({ e2ee: true, message: 'private-route-canary' }));
  app.get('/api/error', (_req, res) => res.status(409).json({ error: 'private-route-error' }));
  app.get('/api/throw', (_req, _res, next) => next(new Error('private-throw-canary')));
  app.use('/api/system', systemRouter);
  app.get('/api/generation/:id', (req, res) => {
    const session = hub.getGenerationSession(req.params.id);
    if (!session) return res.status(404).json({ error: 'Generation not found' });
    return hub.attachResponseToGenerationSession(req, res, session, req.query.afterSeq);
  });
  app.get('/user-data/fixture.txt', (_req, res) => res.type('text/plain').send('synthetic media bytes'));
  app.get('/', (_req, res) => res.send('Public shell'));
  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use(httpErrorHandler);
  await new Promise((resolve, reject) => {
    server = app.listen(0, '127.0.0.1', resolve);
    server.once('error', reject);
  });
});

after(async () => {
  for (const id of requestIds) hub.cleanupGenerationSession(id);
  if (server) await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  fs.unlinkSync(path.join(workspace, 'node_modules'));
  fs.rmSync(workspace, { recursive: true, force: true });
});

const remoteHeaders = (e2ee = true) => ({
  host: 'synthetic-tunnel.example', 'x-bb-auth': auth.getDerivedAuthId(),
  ...(e2ee ? { 'x-bb-e2ee': '1' } : {}),
});

function request(requestPath, { method = 'GET', headers = remoteHeaders(), body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: server.address().port, path: requestPath, method, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      res.on('error', reject);
    });
    req.setTimeout(5000, () => req.destroy(new Error('Channel security HTTP timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

function decode(response, e2ee = true) {
  assert.equal(response.headers['referrer-policy'], 'no-referrer');
  const payload = JSON.parse(response.text);
  assert.equal(payload.e2ee === true, e2ee);
  return e2ee ? auth.decryptJsonPayload(payload) : payload;
}

test('standalone authorizes protected requests before parsing and decrypts only after JSON parsing', () => {
    const source = fs.readFileSync(path.join(projectRoot, 'server/app.js'), 'utf8');
  const authorize = source.indexOf('app.use(authorizeRequest)');
  const parser = source.indexOf('app.use(express.json(');
  const decrypt = source.indexOf('app.use(decryptRequestBody)');
  assert.ok(authorize >= 0 && authorize < parser && parser < decrypt);
});

test('unauthorized malformed and oversized bodies are rejected before any parser visit', async () => {
  for (const body of ['{', JSON.stringify({ text: 'x'.repeat(2000) })]) {
    const beforeCount = parserVisits;
    const response = await request('/API/echo', {
      method: 'POST', headers: { host: 'synthetic-tunnel.example', 'x-bb-e2ee': '1', 'content-type': 'application/json' }, body,
    });
    assert.equal(response.status, 401);
    assert.equal(parserVisits, beforeCount);
    assert.equal(decode(response, false).ok, false);
  }
});

test('paired parser errors preserve encrypted 400, 413 and 415 statuses without raw request text', async () => {
  for (const [body, extraHeaders, status] of [
    ['{"private-parser-canary":', {}, 400],
    [JSON.stringify({ text: 'private-size-canary'.repeat(100) }), {}, 413],
    ['{}', { 'content-encoding': 'unsupported' }, 415],
  ]) {
    const response = await request('/API/echo', {
      method: 'POST', headers: { ...remoteHeaders(), 'content-type': 'application/json', ...extraHeaders }, body,
    });
    assert.equal(response.status, status);
    assert.deepEqual(decode(response), errorPayload(status));
    assert.doesNotMatch(response.text, /private-parser-canary|private-size-canary/);
  }
});

test('invalid encrypted envelopes return encrypted errors before route handlers execute', async () => {
  for (const envelope of [{ e2ee: true }, { e2ee: true, iv: 'invalid', data: 'invalid' }]) {
    const response = await request('/API/echo', {
      method: 'POST', headers: { ...remoteHeaders(), 'content-type': 'application/json' }, body: JSON.stringify(envelope),
    });
    assert.equal(response.status, 400);
    assert.match(decode(response).error, /Failed to decrypt E2EE payload/);
  }
});

test('route payloads cannot bypass response encryption with a user-controlled e2ee field', async () => {
  const response = await request('/api/marked');
  assert.equal(response.status, 200);
  assert.doesNotMatch(response.text, /private-route-canary/);
  assert.deepEqual(decode(response), { e2ee: true, message: 'private-route-canary' });
});

test('localhost, paired LAN and E2EE retain JSON bodies, route errors and neutral thrown errors', async () => {
  for (const [headers, e2ee] of [
    [{ host: 'localhost:8088' }, false],
    [{ ...remoteHeaders(false), host: '192.168.1.10:8088' }, false],
    [remoteHeaders(), true],
  ]) {
    const payload = { message: 'synthetic JSON upload', file: { name: 'fixture.txt', data: 'c3ludGhldGlj' } };
    const response = await request('/API/echo', {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(e2ee ? auth.encryptJsonPayload(payload) : payload),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(decode(response, e2ee), { ok: true, received: payload });
    for (const [url, status, expected] of [
      ['/api/error', 409, { error: 'private-route-error' }],
      ['/api/throw', 500, errorPayload(500)],
      ['/api/missing', 404, { error: 'Not found' }],
    ]) {
      const error = await request(url, { headers });
      assert.equal(error.status, status);
      assert.deepEqual(decode(error, e2ee), expected);
    }
  }
});

test('authorized media remains binary/plaintext rather than being mislabelled JSON E2EE', async () => {
  const authorized = await request(`/user-data/fixture.txt?auth=${auth.getDerivedAuthId()}`, {
    headers: { host: 'synthetic-tunnel.example', 'x-bb-e2ee': '1' },
  });
  assert.equal(authorized.status, 200);
  assert.equal(authorized.text, 'synthetic media bytes');
  assert.equal(authorized.headers['referrer-policy'], 'no-referrer');
  assert.equal((await request('/user-data/fixture.txt', { headers: { host: 'synthetic-tunnel.example' } })).status, 401);
});

async function readSse(requestPath, headers, onOpened, eventCount) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  let reader;
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${requestPath}`, { headers, signal: controller.signal });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/event-stream/);
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    reader = response.body.getReader();
    await onOpened?.();
    const decoder = new TextDecoder();
    let raw = '';
    const events = [];
    let pending = '';
    while (events.length < eventCount) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      raw += chunk;
      pending += chunk;
      let end;
      while ((end = pending.indexOf('\n\n')) !== -1) {
        const frame = pending.slice(0, end);
        pending = pending.slice(end + 2);
        if (!frame.startsWith('data: ') || frame === 'data: [DONE]') continue;
        const wire = JSON.parse(frame.slice(6));
        const e2ee = headers['x-bb-e2ee'] === '1';
        assert.equal(wire.e2ee === true, e2ee);
        events.push(e2ee ? auth.decryptJsonPayload(wire) : wire);
      }
    }
    assert.equal(events.length, eventCount);
    return { events, raw };
  } finally {
    clearTimeout(timer);
    await reader?.cancel();
    controller.abort();
  }
}

test('real console SSE protects snapshot and live log events in remote E2EE mode', async () => {
  for (const headers of [{ host: 'localhost:8088' }, remoteHeaders(false), remoteHeaders()]) {
    logger.clearConsoleLogs();
    logger.recordConsoleLog({ title: 'private-log-canary', summary: '/media?auth=synthetic-token' });
    const result = await readSse('/api/system/logs/stream', headers, () => {
      logger.recordConsoleLog({ title: 'private-live-log-canary' });
    }, 2);
    assert.equal(result.events[0].type, 'snapshot');
    assert.equal(result.events[0].entries[0].title, 'private-log-canary');
    assert.equal(result.events[1].type, 'entry');
    assert.doesNotMatch(JSON.stringify(result.events), /synthetic-token/);
    if (headers['x-bb-e2ee'] === '1') assert.doesNotMatch(result.raw, /private-log-canary|private-live-log-canary/);
  }
});

test('real generation SSE encrypts replay, resume, live deltas and generation errors', async () => {
  for (const headers of [{ host: 'localhost:8088' }, remoteHeaders(false), remoteHeaders()]) {
    const id = `synthetic-${requestIds.size}`;
    requestIds.add(id);
    const { session } = hub.createOrGetGenerationSession(id);
    hub.pushGenerationEvent(session, { type: 'delta', text: 'private-replay-canary' });
    hub.pushGenerationEvent(session, { type: 'error', error: 'private-generation-error' });
    const result = await readSse(`/api/generation/${id}?afterSeq=1`, headers, () => {
      hub.pushGenerationEvent(session, { type: 'delta', text: 'private-live-canary' });
      hub.finalizeGenerationSession(session);
    }, 2);
    assert.deepEqual(result.events.map((event) => event._seq), [2, 3]);
    assert.equal(result.events[0].error, 'private-generation-error');
    assert.equal(result.events[1].text, 'private-live-canary');
    if (headers['x-bb-e2ee'] === '1') assert.doesNotMatch(result.raw, /private-generation-error|private-live-canary/);
    hub.cleanupGenerationSession(id);
    const finished = hub.createOrGetGenerationSession(`${id}-finished`).session;
    requestIds.add(finished.requestId);
    hub.pushGenerationEvent(finished, { type: 'delta', text: 'private-finished-canary' });
    hub.finalizeGenerationSession(finished);
    const replay = await readSse(`/api/generation/${finished.requestId}`, headers, null, 1);
    assert.equal(replay.events[0].text, 'private-finished-canary');
    hub.cleanupGenerationSession(finished.requestId);
  }
});