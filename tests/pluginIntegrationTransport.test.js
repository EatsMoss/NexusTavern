import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createPluginIntegrationTransport, isPluginPublicAddress, isPluginLocalAddress,
  validatePluginIntegrationDestination } from '../server/services/pluginIntegrationTransport.js';
import { PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES } from '../src/core/plugins/resourceLimits.js';

async function service(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}
test('public network policy denies private, metadata, mapped, multicast and reserved addresses', () => {
  for (const address of ['0.1.2.3', '10.2.3.4', '100.64.1.1', '127.0.0.1', '169.254.169.254',
    '172.16.1.1', '192.168.1.1', '192.0.0.1', '192.0.2.1', '198.18.1.1', '198.51.100.1',
    '203.0.113.1', '224.0.0.1', '255.255.255.255', '::', '::1', '::ffff:127.0.0.1',
    '::ffff:7f00:1', 'fe80::1', 'fd00::1', '2001:db8::1', '2002:7f00:1::', '2001::1', 'invalid']) {
    assert.equal(isPluginPublicAddress(address), false, address);
  }
  for (const address of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPluginPublicAddress(address), true);
  for (const address of ['127.0.0.1', '10.1.2.3', '172.31.1.1', '192.168.1.1', '::1', 'fd00::1']) {
    assert.equal(isPluginLocalAddress(address), true);
  }
  for (const address of ['8.8.8.8', '169.254.169.254', '100.64.0.1', 'fe80::1', '::ffff:127.0.0.1']) {
    assert.equal(isPluginLocalAddress(address), false);
  }
});
test('destinations reject credentials, schemes, normalization tricks, queries and local access without exact approval', () => {
  for (const url of ['http://example.test/health', 'https://user:secret@example.test/', 'file:///etc/passwd',
    'https://example.test/a/../health', 'https://example.test/a/./health', 'https://example.test/%2e%2e/health',
    'https://example.test/a\\health', 'https://example.test./health', 'https://example.test/?key=secret',
    'https://example.test/#secret', 'https://127.1/', 'https://2130706433/', 'https://0x7f000001/',
    'https://[::ffff:127.0.0.1]/', ' https://example.test/']) {
    assert.throws(() => validatePluginIntegrationDestination(url));
  }
  assert.equal(validatePluginIntegrationDestination('https://example.test/health').pathname, '/health');
  assert.throws(() => validatePluginIntegrationDestination('http://127.0.0.1:8188', { local: true }),
    { code: 'PLUGIN_INTEGRATION_DNS_DENIED' });
  assert.throws(() => validatePluginIntegrationDestination('http://127.0.0.1:8188', { local: true, addresses: ['169.254.169.254'] }));
});
test('external DNS rejects mixed answers and local rebinding before creating a socket', async (t) => {
  let hits = 0;
  await service(t, (_req, res) => { hits += 1; res.end('{}'); });
  for (const records of [[{ address: '127.0.0.1', family: 4 }],
    [{ address: '8.8.8.8', family: 4 }, { address: '10.1.1.1', family: 4 }],
    [{ address: '8.8.8.8', family: 6 }], []]) {
    const transport = createPluginIntegrationTransport({ lookup: async () => records });
    await assert.rejects(transport.request({ destination: 'https://example.test/health' }), { code: 'PLUGIN_INTEGRATION_DNS_DENIED' });
  }
  const rebound = createPluginIntegrationTransport({ lookup: async () => [{ address: '192.168.1.2', family: 4 }] });
  await assert.rejects(rebound.request({ destination: 'http://local.test:8188/system_stats', local: true,
    addresses: ['127.0.0.1'] }), { code: 'PLUGIN_INTEGRATION_DNS_DENIED' });
  assert.equal(hits, 0);
});
test('real socket pins the checked DNS answer, preserves hostname and never follows redirect with credentials', async (t) => {
  let hits = 0; let received; let lookups = 0;
  const base = await service(t, (req, res) => {
    hits += 1; received = { host: req.headers.host, authorization: req.headers.authorization };
    if (req.url === '/redirect') { res.writeHead(302, { location: '/stolen' }); res.end(); }
    else { res.setHeader('content-type', 'application/json'); res.end('{"ok":true}'); }
  });
  // Keep the suite's external-network guard intact; localhost still exercises fresh DNS and socket pinning.
  const endpoint = base.replace('127.0.0.1', 'localhost');
  const transport = createPluginIntegrationTransport({ lookup: async () => {
    lookups += 1; return [{ address: '127.0.0.1', family: 4 }];
  } });
  const options = { local: true, addresses: ['127.0.0.1'], headers: { authorization: 'Bearer fake-canary' } };
  assert.deepEqual(await transport.request({ destination: endpoint + '/health', ...options }), { ok: true });
  assert.equal(lookups, 1); assert.equal(received.host, new URL(endpoint).host);
  assert.equal(received.authorization, 'Bearer fake-canary');
  await assert.rejects(transport.request({ destination: endpoint + '/redirect', ...options }),
    (error) => error.code === 'PLUGIN_INTEGRATION_REDIRECT_DENIED' && !JSON.stringify(error).includes('canary'));
  assert.equal(lookups, 2); assert.equal(hits, 2);
});
test('real transport bounds responses, rejects encoding/HTML/errors and observes cancellation without raw errors', async (t) => {
  const base = await service(t, (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/slow') return;
    if (req.url === '/html') res.setHeader('content-type', 'text/html');
    if (req.url === '/compressed') res.setHeader('content-encoding', 'gzip');
    if (req.url === '/error') res.statusCode = 500;
    res.end(req.url === '/invalid' ? '{private-canary' : JSON.stringify({ secret: 'x'.repeat(200) }));
  });
  const transport = createPluginIntegrationTransport();
  const options = { local: true, addresses: ['127.0.0.1'] };
  for (const route of ['/html', '/compressed', '/invalid', '/large', '/error']) {
    await assert.rejects(transport.request({ destination: base + route, ...options, maxBytes: route === '/large' ? 10 : 1024 }),
      (error) => error.code.startsWith('PLUGIN_INTEGRATION_') && !JSON.stringify(error).includes('canary'));
  }
  const controller = new AbortController();
  const pending = transport.request({ destination: base + '/slow', ...options, signal: controller.signal });
  setTimeout(() => controller.abort(), 10);
  await assert.rejects(pending, { code: 'PLUGIN_INTEGRATION_CANCELLED' });
});

test('real integration transport accepts exactly 32 MiB JSON and rejects header and streamed byte overflow', async (t) => {
  const exact = JSON.stringify({ text: 'x'.repeat(PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES - 11) });
  assert.equal(Buffer.byteLength(exact), PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES);
  const base = await service(t, (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/header') { res.setHeader('content-length', PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES + 1); res.end(); }
    else if (req.url === '/stream') { res.write(exact); res.end(' '); }
    else res.end(exact);
  });
  const transport = createPluginIntegrationTransport(); const options = { local: true, addresses: ['127.0.0.1'] };
  assert.equal((await transport.request({ destination: base, ...options })).text.length, PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES - 11);
  for (const path of ['/header', '/stream']) await assert.rejects(transport.request({ destination: base + path, ...options }), { code: 'PLUGIN_INTEGRATION_RESPONSE_INVALID' });
  for (const maxBytes of [0, -1, NaN, Infinity, '32mb', PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES + 1]) {
    await assert.rejects(transport.request({ destination: base, ...options, maxBytes }), { code: 'PLUGIN_INTEGRATION_RESPONSE_INVALID' });
  }
});
