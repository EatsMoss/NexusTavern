import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { validatePluginEndpointRequest } from '../src/core/plugins/connectionContracts.js';
import { createPluginEndpointTransport } from '../server/services/pluginEndpointTransport.js';
import { createPluginIntegrationTransport } from '../server/services/pluginIntegrationTransport.js';

const request = (patch = {}) => ({ method: 'POST', path: '/rerank', responseType: 'json', ...patch });
async function server(t, handler) {
  const instance = http.createServer(handler);
  await new Promise((resolve) => instance.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { instance.closeAllConnections(); instance.close(resolve); }));
  const baseUrl = `http://localhost:${instance.address().port}/v1`;
  return { baseUrl, local: true, addresses: ['127.0.0.1'] };
}
const transport = () => createPluginEndpointTransport({ lookup: async () => [{ address: '127.0.0.1', family: 4 }] });

test('endpoint vocabulary validates methods, relative paths, query, headers and serializes detached JSON', () => {
  const raw = request({ query: { q: 'hello & world', page: 1, exact: true }, headers: { 'X-Request-ID': 'req' }, body: { text: ['hello', 1, null] } });
  const result = validatePluginEndpointRequest(raw);
  assert.deepEqual(result.query, raw.query); assert.deepEqual(result.headers, { 'x-request-id': 'req' });
  assert.equal(result.body, '{"text":["hello",1,null]}'); assert.deepEqual(raw.body, { text: ['hello', 1, null] });
  for (const patch of [{ method: 'CONNECT' }, { method: 'PATCH' }, { path: 'https://evil.test/' }, { path: '//evil.test/' },
    { path: '/a/../secret' }, { path: '/a/./b' }, { path: '/a/%2fsecret' }, { path: '/a?key=x' }, { path: '/a#x' },
    { path: '/a\\b' }, { path: '/a b' }, { path: '/a\r\n' }, { responseType: 'html' }, { token: 'forged' },
    { query: { a: {} } }, { query: { a: Infinity } }, { query: { a: 'x'.repeat(4097) } }, { query: [] },
    { bodyType: 'raw' }, { body: '!', bodyType: 'base64' }, { method: 'GET', body: {} }, { body: Infinity }, { body: undefined, bodyType: 'bytes' }]) {
    assert.throws(() => validatePluginEndpointRequest(request(patch)), { code: 'PLUGIN_INTEGRATION_INVALID' });
  }
  for (const name of ['Authorization', 'Proxy-Authorization', 'X-API-Key', 'X-Goog-API-Key', 'Host', 'Cookie', 'Connection',
    'Content-Length', 'Transfer-Encoding', 'Accept-Encoding', 'Origin', 'Referer', 'Forwarded', 'X-Forwarded-Host']) {
    assert.throws(() => validatePluginEndpointRequest(request({ headers: { [name]: 'forged' } })), { code: 'PLUGIN_INTEGRATION_INVALID' });
  }
  for (const headers of [{ X: 'ok\r\ninjected: yes' }, { X: 'a', x: 'b' }, { 'invalid name': 'yes' }]) {
    assert.throws(() => validatePluginEndpointRequest(request({ headers })), { code: 'PLUGIN_INTEGRATION_INVALID' });
  }
});

test('endpoint validator never executes accessors or toJSON and denies cycles, sparse arrays and non-JSON records', () => {
  let reads = 0;
  const getter = {}; Object.defineProperty(getter, 'key', { enumerable: true, get() { reads += 1; return 'private'; } });
  const toJSON = { toJSON() { reads += 1; return 'private'; } };
  const cycle = {}; cycle.self = cycle;
  for (const patch of [{ headers: getter }, { query: getter }, { body: getter }, { body: toJSON }, { body: cycle },
    { body: new Date() }, { body: new Array(2) }, { body: { x: undefined } }, { body: { x: 1n } }]) {
    assert.throws(() => validatePluginEndpointRequest(request(patch)), { code: 'PLUGIN_INTEGRATION_INVALID' });
  }
  const raw = request(); Object.defineProperty(raw, 'body', { enumerable: true, get() { reads += 1; return {}; } });
  assert.throws(() => validatePluginEndpointRequest(raw), { code: 'PLUGIN_INTEGRATION_INVALID' }); assert.equal(reads, 0);
});

test('endpoint uses configured base prefix, serialized query, exact methods and server-only credentials', async (t) => {
  const received = [];
  const options = await server(t, (req, res) => {
    const chunks = []; req.on('data', (chunk) => chunks.push(chunk)); req.on('end', () => {
      received.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      res.setHeader('content-type', 'application/json'); res.end('{"result":"ok"}');
    });
  });
  const endpoint = transport();
  for (const method of ['GET', 'POST', 'PUT', 'DELETE']) {
    const result = await endpoint.requestEndpoint({ ...options, credentials: { authorization: 'Bearer server-canary' },
      request: request({ method, query: { q: 'x&redirect=https://evil.test', exact: true }, headers: { 'X-Request-ID': 'r' },
        ...(method === 'GET' ? {} : { body: { input: 'source' } }) }) });
    assert.deepEqual(result, { status: 200, contentType: 'application/json', responseType: 'json', data: { result: 'ok' } });
  }
  assert.deepEqual(received.map((item) => item.method), ['GET', 'POST', 'PUT', 'DELETE']);
  for (const item of received) {
    const url = new URL(item.url, 'http://localhost'); assert.equal(url.pathname, '/v1/rerank');
    assert.equal(url.searchParams.get('q'), 'x&redirect=https://evil.test'); assert.equal(url.searchParams.has('redirect'), false);
    assert.equal(item.headers.authorization, 'Bearer server-canary'); assert.equal(item.headers['x-request-id'], 'r');
    assert.equal(item.headers['accept-encoding'], 'identity');
  }
  assert.equal(received[1].body.toString(), '{"input":"source"}');
});

test('endpoint supports text and base64 bodies, binary responses and incremental UTF-8 SSE fragments', async (t) => {
  const bodies = [];
  const options = await server(t, (req, res) => {
    const chunks = []; req.on('data', (chunk) => chunks.push(chunk)); req.on('end', () => {
      bodies.push(Buffer.concat(chunks));
      if (req.url.endsWith('/sse')) {
        res.setHeader('content-type', 'text/event-stream'); const bytes = Buffer.from('data: 🌲\n\ndata: done\n\n');
        res.write(bytes.subarray(0, 8)); setTimeout(() => res.end(bytes.subarray(8)), 30);
      } else if (req.url.endsWith('/bytes')) { res.setHeader('content-type', 'audio/wav'); res.end(Buffer.from([0, 255, 1])); }
      else { res.setHeader('content-type', 'text/plain'); res.end('hello 🌲'); }
    });
  });
  const endpoint = transport();
  const text = await endpoint.requestEndpoint({ ...options, request: request({ responseType: 'text', bodyType: 'text', body: 'source 🌲' }) });
  assert.equal(text.data, 'hello 🌲'); assert.equal(bodies[0].toString(), 'source 🌲');
  const binary = await endpoint.requestEndpoint({ ...options, request: request({ path: '/bytes', responseType: 'bytes', bodyType: 'base64', body: 'AP8B' }) });
  assert.equal(binary.data, 'AP8B'); assert.deepEqual(bodies[1], Buffer.from([0, 255, 1]));
  const fragments = [];
  const pending = endpoint.requestEndpoint({ ...options, onChunk: (text) => fragments.push(text),
    request: request({ method: 'GET', path: '/sse', responseType: 'sse' }) });
  const result = await pending; assert.ok(fragments.length >= 2);
  assert.equal(fragments.join(''), 'data: 🌲\n\ndata: done\n\n'); assert.equal(result.data, fragments.join(''));
});

test('endpoint rejects rebinding, mixed DNS, forbidden destinations and redirects before credential forwarding', async (t) => {
  let hits = 0;
  const options = await server(t, (_req, res) => { hits += 1; res.writeHead(302, { location: 'https://evil.test/stolen' }); res.end(); });
  for (const records of [[{ address: '169.254.169.254', family: 4 }], [{ address: '127.0.0.1', family: 6 }],
    [{ address: '127.0.0.1', family: 4 }, { address: '192.168.1.1', family: 4 }], []]) {
    await assert.rejects(createPluginEndpointTransport({ lookup: async () => records }).requestEndpoint({ ...options, request: request() }), { code: 'PLUGIN_INTEGRATION_DNS_DENIED' });
  }
  assert.equal(hits, 0);
  for (const baseUrl of ['https://user:secret@example.test', 'https://example.test?secret=key', 'http://example.test', 'https://169.254.169.254']) {
    await assert.rejects(transport().requestEndpoint({ baseUrl, request: request() }));
  }
  await assert.rejects(transport().requestEndpoint({ ...options, credentials: { authorization: 'canary' }, request: request() }),
    (error) => error.code === 'PLUGIN_INTEGRATION_REDIRECT_DENIED' && !JSON.stringify(error).includes('canary'));
  assert.equal(hits, 1);
  await assert.rejects(createPluginEndpointTransport({ lookup: async () => [{ address: '127.0.0.1', family: 4 }] })
    .requestEndpoint({ baseUrl: 'https://example.test', request: request() }), { code: 'PLUGIN_INTEGRATION_DNS_DENIED' });
});

test('endpoint bounds response bytes, rejects invalid media/encoding/status/UTF-8 and isolates callback failure', async (t) => {
  const options = await server(t, (req, res) => {
    res.setHeader('content-type', req.url.endsWith('/sse') ? 'text/event-stream' : 'application/json');
    if (req.url.endsWith('/status')) res.statusCode = 500;
    if (req.url.endsWith('/encoding')) res.setHeader('content-encoding', 'gzip');
    if (req.url.endsWith('/media')) res.setHeader('content-type', 'text/html');
    if (req.url.endsWith('/header')) res.setHeader('content-length', 1000);
    if (req.url.endsWith('/utf8')) return res.end(Buffer.from([255]));
    if (req.url.endsWith('/invalid')) return res.end('{private-error');
    res.end('{"ok":true}');
  });
  for (const path of ['/status', '/encoding', '/media', '/header', '/utf8', '/invalid', '/large']) {
    await assert.rejects(transport().requestEndpoint({ ...options, maxBytes: path === '/large' ? 5 : 100,
      request: request({ path }) }), (error) => error.code.startsWith('PLUGIN_INTEGRATION_') && !JSON.stringify(error).includes('private-error'));
  }
  await assert.rejects(transport().requestEndpoint({ ...options, request: request({ responseType: 'sse' }) }), { code: 'PLUGIN_INTEGRATION_RESPONSE_INVALID' });
  await assert.rejects(transport().requestEndpoint({ ...options, request: request({ path: '/sse', responseType: 'sse' }),
    onChunk() { throw new Error('private-callback'); } }), { code: 'PLUGIN_INTEGRATION_RESPONSE_INVALID' });
  for (const maxBytes of [0, Infinity, 33 * 1024 * 1024]) {
    await assert.rejects(transport().requestEndpoint({ ...options, maxBytes, request: request() }), { code: 'PLUGIN_INTEGRATION_INVALID' });
  }
});

test('endpoint cancels open streams and distinguishes deadline expiry from caller cancellation', async (t) => {
  const options = await server(t, (_req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: partial\n\n'); });
  const endpoint = transport();
  await assert.rejects(endpoint.requestEndpoint({ ...options, timeoutMs: 30, request: request({ responseType: 'sse' }) }), { code: 'PLUGIN_INTEGRATION_TIMEOUT' });
  const controller = new AbortController();
  const pending = endpoint.requestEndpoint({ ...options, signal: controller.signal, request: request({ responseType: 'sse' }) });
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(pending, { code: 'PLUGIN_INTEGRATION_CANCELLED' });
  await assert.rejects(endpoint.requestEndpoint({ ...options, signal: controller.signal, request: request() }), { code: 'PLUGIN_INTEGRATION_CANCELLED' });
});

test('fixed-operation transport still rejects query, non-JSON and local destinations without approval', async (t) => {
  const options = await server(t, (_req, res) => { res.setHeader('content-type', 'text/plain'); res.end('hello'); });
  const fixed = createPluginIntegrationTransport({ lookup: async () => [{ address: '127.0.0.1', family: 4 }] });
  await assert.rejects(fixed.request({ destination: options.baseUrl + '?q=test', local: true, addresses: options.addresses }), { code: 'PLUGIN_INTEGRATION_URL_DENIED' });
  await assert.rejects(fixed.request({ destination: options.baseUrl, local: true, addresses: options.addresses }), { code: 'PLUGIN_INTEGRATION_RESPONSE_INVALID' });
  await assert.rejects(fixed.request({ destination: options.baseUrl }), { code: 'PLUGIN_INTEGRATION_URL_DENIED' });
});

test('endpoint deadline and cancellation reject a stalled DNS lookup without accepting its late result', async (t) => {
  let hits = 0; let release;
  const options = await server(t, (_req, res) => { hits += 1; res.end('{}'); });
  const endpoint = createPluginEndpointTransport({ lookup: () => new Promise((resolve) => { release = resolve; }) });
  await assert.rejects(endpoint.requestEndpoint({ ...options, timeoutMs: 20, request: request() }), { code: 'PLUGIN_INTEGRATION_TIMEOUT' });
  release([{ address: '127.0.0.1', family: 4 }]);
  const controller = new AbortController();
  const pending = endpoint.requestEndpoint({ ...options, signal: controller.signal, request: request() });
  setTimeout(() => controller.abort(), 10);
  await assert.rejects(pending, { code: 'PLUGIN_INTEGRATION_CANCELLED' });
  release([{ address: '127.0.0.1', family: 4 }]);
  await new Promise((resolve) => setImmediate(resolve)); assert.equal(hits, 0);
});

test('endpoint enforces exact request and streamed response byte boundaries', async (t) => {
  const exactBody = 'x'.repeat(8 * 1024 * 1024);
  assert.equal(validatePluginEndpointRequest(request({ body: exactBody, bodyType: 'text' })).body.length, exactBody.length);
  assert.throws(() => validatePluginEndpointRequest(request({ body: exactBody + 'x', bodyType: 'text' })), { code: 'PLUGIN_INTEGRATION_INVALID' });
  const options = await server(t, (req, res) => {
    res.setHeader('content-type', 'text/plain');
    res.write('x'.repeat(1024)); res.end(req.url.endsWith('/overflow') ? 'x' : '');
  });
  assert.equal((await transport().requestEndpoint({ ...options, maxBytes: 1024,
    request: request({ responseType: 'text' }) })).data.length, 1024);
  await assert.rejects(transport().requestEndpoint({ ...options, maxBytes: 1024,
    request: request({ responseType: 'text', path: '/overflow' }) }), { code: 'PLUGIN_INTEGRATION_RESPONSE_INVALID' });
});