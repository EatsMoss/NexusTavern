import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import cors from 'cors';
import { noReferrerPolicy } from '../server/utils/referrerPolicy.js';
import { httpErrorHandler } from '../server/utils/httpErrorHandler.js';

// Import the real middleware from a disposable server copy: importing auth creates a pairing key.
const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-security-'));
const projectRoot = new URL('../', import.meta.url);
fs.cpSync(new URL('server/', projectRoot), path.join(workspace, 'server'), { recursive: true });
fs.symlinkSync(fileURLToPath(new URL('node_modules/', projectRoot)), path.join(workspace, 'node_modules'), 'junction');
fs.writeFileSync(path.join(workspace, 'package.json'), '{"type":"module"}');
const auth = await import(pathToFileURL(path.join(workspace, 'server/utils/auth.js')).href);
const { createOriginPolicy, createOriginGuard } = await import(
  pathToFileURL(path.join(workspace, 'server/utils/requestOrigin.js')).href
);

let server;
let mutationCount = 0;
const originPolicy = createOriginPolicy({
  serverPort: 8088,
  clientPort: 5173,
  extraOrigins: '',
  getTunnelUrl: () => 'https://active-tunnel.example',
  getLanHosts: () => ['192.168.1.10'],
});

before(async () => {
  const app = express();
  app.use(noReferrerPolicy);
  app.use(createOriginGuard(originPolicy));
  app.use(cors((req, callback) => callback(null, {
    origin: originPolicy(req.headers.origin, req),
    allowedHeaders: ['Content-Type', 'X-BB-Auth', 'X-BB-E2EE'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  })));
  app.use(express.json());
  app.use(auth.securityGuard);
  app.get('/api/system/session', (_req, res) => res.json({ ok: true, session: 'private' }));
  for (const method of ['post', 'put', 'patch', 'delete']) {
    app[method]('/api/private', (_req, res) => {
      mutationCount += 1;
      res.json({ ok: true });
    });
  }
  app.post('/api/echo', (req, res) => res.json({ ok: true, received: req.body }));
  app.post('/api/owner-only', (req, res) => {
    if (!auth.isLocalHostRequest(req)) return res.status(403).json({ ok: false });
    return res.json({ ok: true });
  });
  app.use('/user-data', (_req, res) => res.json({ ok: true, asset: 'private' }));
  app.get('/api/sse', (_req, res) => res.type('text/event-stream').send('data: {"ok":true}\n\n'));
  app.get('/api/redirect', (_req, res) => res.redirect('/'));
  app.get('/api/throw', (_req, _res, next) => next(new Error('Failed /api/media?auth=synthetic-http-secret')));
  app.get('/', (_req, res) => res.send('Public application shell'));
  app.use((_req, res) => res.status(404).json({ ok: false }));
  app.use(httpErrorHandler);
  await new Promise((resolve, reject) => {
    server = app.listen(0, '127.0.0.1', resolve);
    server.once('error', reject);
  });
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  fs.rmSync(workspace, { recursive: true, force: true });
});

function request(requestPath, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1', port: server.address().port, path: requestPath, method,
      headers: { host: '192.168.1.10:8088', ...headers },
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      res.on('error', reject);
    });
    req.setTimeout(5000, () => req.destroy(new Error('Security test HTTP timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

test('remote API and user-data requests require pairing for every routed casing and root', async () => {
  for (const prefix of ['/api', '/API', '/Api', '/aPi']) {
    for (const suffix of ['', '/', '/system/session', '/system/session/', '//system/session']) {
      const res = await request(prefix + suffix);
      assert.equal(res.status, 401, prefix + suffix);
      assert.doesNotMatch(res.text, /"session":"private"/);
    }
  }
  for (const prefix of ['/user-data', '/USER-DATA', '/User-Data']) {
    for (const suffix of ['', '/', '/user/files/test.txt']) {
      assert.equal((await request(prefix + suffix)).status, 401, prefix + suffix);
    }
  }
  for (const requestPath of ['/api%2fsystem/session', '/%61pi/system/session', '//API/system/session']) {
    const res = await request(requestPath);
    assert.ok([401, 404].includes(res.status), requestPath);
  }
  assert.equal((await request('/')).status, 200, 'The public shell still loads before pairing');
});

test('no-referrer covers the shell, paired media, JSON/SSE, redirects and early errors', async () => {
  const paired = { 'x-bb-auth': auth.getDerivedAuthId() };
  for (const [requestPath, options, status] of [
    ['/', {}, 200],
    ['/api/system/session', { headers: paired }, 200],
    ['/api/sse', { headers: paired }, 200],
    [`/user-data/file?auth=${auth.getDerivedAuthId()}`, {}, 200],
    ['/api/redirect', { headers: paired }, 302],
    ['/API/system/session', {}, 401],
    ['/', { headers: { origin: 'https://evil.example' } }, 403],
    ['/api/missing', { headers: paired }, 404],
    ['/api/throw', { headers: paired }, 500],
    ['/api/echo', { method: 'POST', headers: { ...paired, 'content-type': 'application/json' }, body: '{' }, 400],
  ]) {
    const res = await request(requestPath, options);
    assert.equal(res.status, status, requestPath);
    assert.equal(res.headers['referrer-policy'], 'no-referrer', requestPath);
  }
});

test('unauthorized mixed-case mutations never execute their handlers', async () => {
  const beforeCount = mutationCount;
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const prefix of ['/api', '/API', '/Api']) {
      assert.equal((await request(`${prefix}/private`, { method })).status, 401);
    }
  }
  assert.equal(mutationCount, beforeCount);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal((await request('/API/private', {
      method, headers: { 'x-bb-auth': auth.getDerivedAuthId() },
    })).status, 200);
  }
  assert.equal(mutationCount, beforeCount + 4);
});

test('valid pairing works through headers and media query tokens; invalid tokens do not', async () => {
  const token = auth.getDerivedAuthId();
  for (const requestPath of ['/api/system/session', '/API/system/session', '/Api/system/session']) {
    const res = await request(requestPath, { headers: { 'x-bb-auth': token } });
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(res.text).session, 'private');
    assert.equal((await request(requestPath, { headers: { 'x-bb-auth': 'invalid' } })).status, 401);
  }
  assert.equal((await request(`/USER-DATA/user/files/test.txt?auth=${token}`)).status, 200);
  assert.equal((await request(`/API/system/session?auth=invalid&auth=${token}`)).status, 401);
});

test('localhost bypass requires a valid loopback host and trusted direct socket', async () => {
  assert.equal((await request('/API/system/session', { headers: { host: 'localhost:8088' } })).status, 200);
  for (const headers of [
    { host: 'active-tunnel.example' },
    { host: 'localhost:8088', 'x-forwarded-for': '192.168.1.50' },
    { host: 'localhost:8088', 'x-forwarded-host': 'active-tunnel.example' },
    { host: 'localhost:8088', 'x-forwarded-for': ',' },
    { host: 'localhost:8088', 'x-forwarded-host': ',' },
  ]) {
    assert.equal((await request('/API/system/session', { headers })).status, 401);
  }
  for (const host of ['', 'localhost:8088/evil', '[::1]evil', 'localhost:bad']) {
    assert.equal(auth.isLocalHostRequest({ headers: { host }, socket: { remoteAddress: '127.0.0.1' } }), false);
  }
  assert.equal(auth.isLocalHostRequest({
    headers: { host: 'localhost:8088', 'x-forwarded-for': '127.0.0.1' },
    socket: { remoteAddress: '192.168.1.50' },
  }), false);
  assert.equal((await request('/api/owner-only', {
    method: 'POST', headers: { 'x-bb-auth': auth.getDerivedAuthId() },
  })).status, 403, 'Pairing does not grant host-only privileges');
});

test('untrusted web origins cannot use local bypass, pairing or spoofed forwarded hosts', async () => {
  for (const origin of ['https://evil.example', 'null', 'http://192.168.1.99:8088']) {
    const res = await request('/API/private', {
      method: 'POST', headers: { host: 'localhost:8088', origin, 'x-bb-auth': auth.getDerivedAuthId() },
    });
    assert.equal(res.status, 403, origin);
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  }
  assert.equal((await request('/api/private', {
    method: 'POST', headers: {
      origin: 'https://evil.example', 'x-forwarded-host': 'evil.example', 'x-bb-auth': auth.getDerivedAuthId(),
    },
  })).status, 403);
  for (const origin of ['http://localhost:5173', 'http://192.168.1.99:8088']) {
    assert.equal((await request('/api/private', {
      method: 'POST', headers: { origin, 'x-bb-auth': auth.getDerivedAuthId() },
    })).status, 403, 'Remote origins cannot impersonate localhost or another LAN host');
  }
});

test('localhost, host LAN and the active tunnel share consistent origin and preflight decisions', async () => {
  for (const [host, origin, token] of [
    ['localhost:8088', 'http://localhost:5173', undefined],
    ['192.168.1.10:8088', 'http://192.168.1.10:8088', auth.getDerivedAuthId()],
    ['active-tunnel.example', 'https://active-tunnel.example', auth.getDerivedAuthId()],
  ]) {
    const headers = { host, origin, ...(token ? { 'x-bb-auth': token } : {}) };
    const res = await request('/API/system/session', { headers });
    assert.equal(res.status, 200, origin);
    assert.equal(res.headers['access-control-allow-origin'], origin);
    const preflight = await request('/API/private', {
      method: 'OPTIONS', headers: { ...headers, 'access-control-request-method': 'POST' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers['access-control-allow-origin'], origin);
  }
  assert.equal((await request('/API/private', {
    method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
  })).status, 403);
});

test('paired mixed-case requests retain JSON E2EE, including body decryption', async () => {
  const body = { message: 'Private text' };
  const res = await request('/API/echo', {
    method: 'POST',
    headers: { 'x-bb-auth': auth.getDerivedAuthId(), 'x-bb-e2ee': '1', 'content-type': 'application/json' },
    body: JSON.stringify(auth.encryptJsonPayload(body)),
  });
  assert.equal(res.status, 200);
  assert.deepEqual(auth.decryptJsonPayload(JSON.parse(res.text)), { ok: true, received: body });
  assert.equal((await request('/API/echo', {
    method: 'POST', headers: { 'x-bb-auth': auth.getDerivedAuthId(), 'content-type': 'application/json' },
    body: JSON.stringify({ e2ee: true, iv: 'invalid', data: 'invalid' }),
  })).status, 400);
});

test('pairing rotation invalidates old credentials without writing to project data', async () => {
  const oldToken = auth.getDerivedAuthId();
  auth.rotateMasterKey();
  assert.equal((await request('/API/system/session', { headers: { 'x-bb-auth': oldToken } })).status, 401);
  assert.equal((await request('/API/system/session', {
    headers: { 'x-bb-auth': auth.getDerivedAuthId() },
  })).status, 200);
  const persisted = JSON.parse(fs.readFileSync(
    (await import(pathToFileURL(path.join(workspace, 'server/utils/paths.js')).href)).NEXUSTAVERN_PAIRING_SECRET_FILE, 'utf8',
  ));
  assert.equal(persisted.masterKeyHex, auth.getMasterKeyHex());
});