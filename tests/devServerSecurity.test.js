import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { createServer, preview } from 'vite';
import config from '../vite.config.js';
import { noReferrerPolicy } from '../server/utils/referrerPolicy.js';

// All server imports and HTTP fixtures use disposable data, including the persisted pairing key.
const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-dev-security-'));
for (const directory of ['server', 'src']) {
  fs.cpSync(path.join(projectRoot, directory), path.join(workspace, directory), { recursive: true });
}
fs.symlinkSync(path.join(projectRoot, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');
fs.writeFileSync(path.join(workspace, 'package.json'), '{"type":"module"}');
fs.writeFileSync(path.join(workspace, 'server/utils/network.js'),
  "export function getLanAddresses() { return [{ interface: 'Test LAN', address: '192.168.1.10' }]; }\n");
fs.copyFileSync(path.join(workspace, 'server/services/tunnel.js'), path.join(workspace, 'server/services/fixtureActualTunnel.js'));
fs.writeFileSync(path.join(workspace, 'server/services/tunnel.js'), `
export { getTunnelStatus, stopTunnel, buildPairingUrl, generateQrSvg, refreshActiveTunnelPairing } from './fixtureActualTunnel.js';
export const fixture = { buildReady: true, starts: [] };
export async function ensureFreshDistBuild() { return fixture.buildReady; }
export async function startTunnel(port) { fixture.starts.push(port); return { active: false, targetPort: port }; }
`);
const { fixture: tunnelFixture } = await import(pathToFileURL(path.join(workspace, 'server/services/tunnel.js')).href);
const auth = await import(pathToFileURL(path.join(workspace, 'server/utils/auth.js')).href);
const { systemRouter } = await import(pathToFileURL(path.join(workspace, 'server/routes/system.js')).href);
const originalLifecycle = process.env.npm_lifecycle_event;
let backend;
let dev;

function request(port, requestPath, { hostname = '127.0.0.1', headers = {}, method = 'GET', body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname, port, path: requestPath, headers, method }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers }));
      res.on('error', reject);
    });
    req.setTimeout(5000, () => req.destroy(new Error('Dev security HTTP timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

async function unusedLoopbackPort() {
  const probe = net.createServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const port = probe.address().port;
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function startDev(host = config.server.host) {
  const port = backend.address().port;
  return createServer({
    configFile: false, root: workspace, plugins: [], logLevel: 'silent',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: {
      ...config.server, host, port: await unusedLoopbackPort(), open: false, hmr: false, watch: null,
      proxy: Object.fromEntries(Object.entries(config.server.proxy).map(([prefix, options]) => [
        prefix, { ...options, target: `http://127.0.0.1:${port}` },
      ])),
    },
  });
}

before(async () => {
  fs.mkdirSync(path.join(workspace, 'data/default-user'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'index.html'), '<!doctype html><h1>Disposable dev shell</h1>');
  fs.writeFileSync(path.join(workspace, 'fixture.js'), 'export const fixture = "public source";');
  fs.writeFileSync(path.join(workspace, 'data/default-user/secrets.json'), '{"fixture":"private-data-canary"}');
  const app = express();
  app.use(noReferrerPolicy);
  app.use(express.json());
  app.use(auth.securityGuard);
  app.get('/api/session', (req, res) => res.json({ ok: true, local: auth.isLocalHostRequest(req) }));
  app.post('/api/owner-only', (req, res) => res.status(auth.isLocalHostRequest(req) ? 200 : 403).json({ ok: true }));
  app.use('/api/system', systemRouter);
  app.use('/user-data', (_req, res) => res.send('Authorized media fixture'));
  await new Promise((resolve, reject) => {
    backend = app.listen(0, '127.0.0.1', resolve);
    backend.once('error', reject);
  });
  dev = await startDev();
  await dev.listen();
});

after(async () => {
  if (originalLifecycle === undefined) delete process.env.npm_lifecycle_event;
  else process.env.npm_lifecycle_event = originalLifecycle;
  await dev?.close();
  if (backend) await new Promise((resolve, reject) => backend.close((err) => err ? reject(err) : resolve()));
  fs.rmSync(workspace, { recursive: true, force: true });
});

test('default dev and preview configuration is loopback-only with host checking', async () => {
  assert.equal(config.server.host, '127.0.0.1');
  assert.deepEqual(config.server.allowedHosts, []);
  assert.equal(config.preview.host, '127.0.0.1');
  assert.deepEqual(config.preview.allowedHosts, []);
  assert.equal(dev.httpServer.address().address, '127.0.0.1');
  assert.equal((await request(dev.httpServer.address().port, '/')).status, 200);
  fs.mkdirSync(path.join(workspace, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'dist/index.html'), '<!doctype html><h1>Preview fixture</h1>');
  const server = await preview({
    configFile: false, root: workspace, logLevel: 'silent',
    preview: { ...config.preview, port: await unusedLoopbackPort(), open: false },
  });
  try {
    assert.equal(server.httpServer.address().address, '127.0.0.1');
    assert.equal((await request(server.httpServer.address().port, '/')).status, 200);
    assert.equal((await request(server.httpServer.address().port, '/', {
      headers: { host: 'untrusted.example' },
    })).status, 403);
  } finally {
    await new Promise((resolve, reject) => server.httpServer.close((err) => err ? reject(err) : resolve()));
  }
});

test('Vite rejects unknown Host and untrusted Origin instead of allowing source reads', async () => {
  const port = dev.httpServer.address().port;
  assert.equal((await request(port, '/fixture.js', { headers: { host: 'untrusted.example' } })).status, 403);
  const res = await request(port, '/fixture.js', { headers: { origin: 'https://untrusted.example' } });
  assert.equal(res.headers['access-control-allow-origin'], undefined);
});

test('Vite never serves private data directly, including raw and import filesystem requests', async () => {
  const port = dev.httpServer.address().port;
  const absoluteFile = path.join(workspace, 'data/default-user/secrets.json').replace(/\\/g, '/');
  for (const requestPath of [
    '/data/default-user/secrets.json', '/data/default-user/secrets.json?raw',
    '/data/default-user/secrets.json?import', `/@fs/${absoluteFile}`, `/@fs/${absoluteFile}?raw`,
  ]) {
    const res = await request(port, requestPath);
    assert.equal(res.status, 403, requestPath);
    assert.ok(!res.text.includes('private-data-canary'), requestPath);
  }
});

test('local Vite proxies preserve direct PC access for API and authorized media', async () => {
  const port = dev.httpServer.address().port;
  const session = await request(port, '/api/session');
  assert.equal(session.status, 200);
  assert.equal(JSON.parse(session.text).local, true);
  assert.equal((await request(port, '/user-data/characters/fixture.txt')).status, 200);
  assert.equal((await request(port, '/api/owner-only', { method: 'POST' })).status, 200);
});

test('Vite dev, static preview and proxied resources send no-referrer', async () => {
  const port = dev.httpServer.address().port;
  for (const requestPath of ['/', '/fixture.js', '/api/session', '/user-data/characters/fixture.txt']) {
    assert.equal((await request(port, requestPath)).headers['referrer-policy'], 'no-referrer', requestPath);
  }
  const instance = await preview({
    configFile: false, root: workspace, logLevel: 'silent',
    preview: { ...config.preview, port: 0, open: false },
  });
  try {
    const res = await request(instance.httpServer.address().port, '/');
    assert.equal(res.status, 200);
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
  } finally {
    await new Promise((resolve) => instance.httpServer.close(resolve));
  }
});

test('explicit LAN dev binds the network but still requires pairing and blocks owner actions', async () => {
  const lan = await startDev('0.0.0.0');
  await lan.listen();
  try {
    assert.equal(lan.httpServer.address().address, '0.0.0.0');
    const port = lan.httpServer.address().port;
    const headers = { host: '192.168.1.10:5173' };
    assert.equal((await request(port, '/')).status, 200);
    assert.equal((await request(port, '/api/session', { headers })).status, 401);
    assert.equal((await request(port, '/user-data/characters/fixture.txt', { headers })).status, 401);
    const paired = { ...headers, 'x-bb-auth': auth.getDerivedAuthId() };
    const session = await request(port, '/api/session', { headers: paired });
    assert.equal(session.status, 200);
    assert.equal(JSON.parse(session.text).local, false);
    assert.equal((await request(port, '/user-data/characters/fixture.txt', { headers: paired })).status, 200);
    assert.equal((await request(port, '/api/owner-only', { headers: paired, method: 'POST' })).status, 403);
    assert.equal((await request(port, '/', { headers: { host: 'untrusted.example' } })).status, 403);
    // Physical LAN acceptance is separate; automated requests stay on loopback.
  } finally {
    await lan.close();
  }
});

test('pairing status advertises Vite LAN links only for explicit dev:lan, with production links intact', async () => {
  const port = backend.address().port;
  process.env.npm_lifecycle_event = 'dev';
  let res = await request(port, '/api/system/status');
  let status = JSON.parse(res.text);
  assert.equal(res.status, 200);
  assert.equal(status.devLanEnabled, false);
  assert.equal(status.lanAddresses[0].devUrl, null);
  assert.equal(status.lanAddresses[0].devQrSvg, null);
  assert.ok(status.lanAddresses[0].authorizedServerUrl.startsWith('http://192.168.1.10:8088/#bbkey='));
  process.env.npm_lifecycle_event = 'dev:lan';
  res = await request(port, '/api/system/status');
  status = JSON.parse(res.text);
  assert.equal(status.devLanEnabled, true);
  assert.ok(status.lanAddresses[0].authorizedDevUrl.startsWith('http://192.168.1.10:5173/#bbkey='));
  const remote = JSON.parse((await request(port, '/api/system/status', {
    headers: { host: '192.168.1.10:8088', 'x-bb-auth': auth.getDerivedAuthId() },
  })).text);
  assert.equal(remote.lanAddresses[0].authorizedServerUrl, undefined);
  assert.equal(remote.lanAddresses[0].authorizedDevUrl, undefined);
});

test('internet tunnel targets standalone only and fails closed when dist is unavailable', async () => {
  const port = backend.address().port;
  const options = { method: 'POST', headers: { 'content-type': 'application/json' } };
  assert.equal((await request(port, '/api/system/tunnel/start', {
    ...options, body: JSON.stringify({ targetPort: 5173 }),
  })).status, 400);
  assert.deepEqual(tunnelFixture.starts, []);
  fs.rmSync(path.join(workspace, 'dist'), { recursive: true, force: true });
  tunnelFixture.buildReady = false;
  assert.equal((await request(port, '/api/system/tunnel/start', options)).status, 503);
  assert.deepEqual(tunnelFixture.starts, []);
  tunnelFixture.buildReady = true;
  assert.equal((await request(port, '/api/system/tunnel/start', options)).status, 200);
  assert.deepEqual(tunnelFixture.starts, [8088]);
});

test('remote access UI chooses standalone links unless LAN development is explicitly enabled', () => {
  const readFunction = (relative, name) => {
    const source = fs.readFileSync(path.join(projectRoot, relative), 'utf8');
    const match = source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`));
    assert.ok(match, name);
    return vm.runInNewContext(`(${match[0]})`, { window: { location: { port: '5173' } } });
  };
  const resolveMode = readFunction('src/ui/organisms/RemoteAccessModal/RemoteAccessModal.jsx', 'resolveDefaultLanPortMode');
  const resolveUrls = readFunction('src/features/customization/sections/SystemSection.jsx', 'resolvePreferredLanUrls');
  const lan = {
    serverUrl: 'http://192.168.1.10:8088', authorizedServerUrl: 'server-pairing-fixture',
    devUrl: 'http://192.168.1.10:5173', authorizedDevUrl: 'dev-pairing-fixture',
  };
  const status = { clientPort: 5173, hasDistBuild: false };
  assert.equal(resolveMode(status), 'server');
  assert.equal(resolveUrls(lan, status).copyUrl, lan.authorizedServerUrl);
  assert.equal(resolveMode({ ...status, devLanEnabled: true }), 'dev');
  assert.equal(resolveUrls(lan, { ...status, devLanEnabled: true }).copyUrl, lan.authorizedDevUrl);
});