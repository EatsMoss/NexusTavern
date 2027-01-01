import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { createToolRegistry } from '../src/core/tools/registry.js';
import { FETCH_WEB_CONTENT_TOOL, WEB_FETCH_LIMITS } from '../src/core/tools/webFetch.js';
import { validateWebFetchDestination, WebFetchError } from '../server/services/webFetchPolicy.js';
import { extractWebFetchContent } from '../server/services/webFetchExtractor.js';
import { createWebFetchTransport } from '../server/services/webFetchTransport.js';
import { createWebFetchService } from '../server/services/webFetchService.js';
import { isPublicAddress } from '../server/utils/publicAddress.js';

const URL = 'https://example.com/article';
const publicRecords = [{ address: '8.8.8.8', family: 4 }];
const html = (body, title = 'Page &amp; title') => `<html><head><title>${title}</title></head><body>${body}</body></html>`;
const extract = (body, contentType = 'text/html') => extractWebFetchContent({ url: URL, contentType, body });

function mockNetwork(responses, { stalled = false } = {}) {
  const calls = []; const streams = [];
  const request = (url, options, callback) => {
    const upstream = new EventEmitter();
    upstream.destroyed = false;
    upstream.destroy = () => { upstream.destroyed = true; };
    upstream.end = () => queueMicrotask(() => {
      const spec = responses[calls.length - 1] || responses.at(-1);
      if (spec.error) { upstream.emit('error', new Error('private upstream diagnostic')); return; }
      const res = stalled ? new Readable({ read() {} }) : Readable.from(spec.chunks || [Buffer.from(spec.body ?? '<main>Hello</main>')]);
      res.statusCode = spec.status ?? 200;
      res.headers = { 'content-type': 'text/html; charset=utf-8', ...spec.headers };
      streams.push(res);
      callback(res);
    });
    calls.push({ url: url.href, options, upstream });
    return upstream;
  };
  return { request, calls, streams };
}

test('fetch tool validates a single URL argument and works with the existing registry', () => {
  const registry = createToolRegistry([FETCH_WEB_CONTENT_TOOL]);
  const call = registry.validateCall({ id: 'read-1', name: 'fetch_web_content', arguments: JSON.stringify({ url: URL + '#section' }) });
  assert.deepEqual(call.arguments, { url: URL });
  assert.equal(registry.list()[0].parameters.additionalProperties, false);
  for (const args of [{}, { url: URL, headers: {} }, { url: URL, method: 'POST' }, { url: 1 }, { url: 'relative' },
    { url: 'file:///tmp/page' }, { url: 'https://user:pass@example.com/' }, { url: 'https://example.com:8443/' },
    { url: 'https://example.com/a b' }, { url: 'https://example.com/\\a' }, { url: URL + 'x'.repeat(2048) }]) {
    assert.throws(() => FETCH_WEB_CONTENT_TOOL.validateArguments(args));
  }
});

test('destination policy blocks local, unusual IP forms, secrets and known actions', () => {
  for (const url of ['http://127.0.0.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://127.1/',
    'http://10.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://[::ffff:7f00:1]/',
    'http://[2002:0808:0808::]/', 'https://localhost/', 'https://foo.local/', 'https://metadata.google.internal/',
    'https://example.com./', URL + '?api_key=private', URL + '?access_token=private', URL + '?action=delete',
    'https://example.com/logout', 'https://example.com/%64elete/item', 'https://example.com/api/run', URL + '?sessionid=private']) {
    assert.throws(() => validateWebFetchDestination(url), { code: 'url_denied' });
  }
  for (const url of [URL, 'http://example.com/', 'https://deltarune.wiki/w/Noelle%27s_House',
    'https://example.com/index.php?title=Page&action=view', 'https://[2606:4700:4700::1111]/']) {
    assert.equal(validateWebFetchDestination(url).href, url);
  }
  for (const ip of ['0.0.0.0', '100.64.0.1', '192.0.2.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::', 'fc00::1', 'fe80::1', '2001:db8::1', '2001::1', 'invalid']) assert.equal(isPublicAddress(ip), false, ip);
  assert.equal(isPublicAddress('8.8.8.8'), true);
});

test('extractor keeps article order, entities, lists, dialogue, tables and safe deduplicated links', () => {
  const result = extract(html(`<nav>Navigation</nav><main><h1>Scene</h1><p>Noelle: &quot;Hello.&quot;</p>
    <script>evil()</script><style>private style</style><div hidden>Hidden</div><span aria-hidden="true">Hidden too</span>
    <ul><li>First choice</li><li>Second &amp; third</li></ul><table><tr><th>Name</th><th>Line</th></tr>
    <tr><td>Kris</td><td>Continue</td></tr></table><div class="navbox">Noise</div>
    <a href="/next">Next scene</a><a href="/next#two">Duplicate</a><a href="//other.com/lore">Other lore</a>
    <a href="#local">Local</a><a href="javascript:alert(1)">Unsafe</a><a href="http://127.0.0.1/">Localhost</a>
    <a href="/login?token=private">Secret</a><footer>Footer</footer></main>`));
  assert.equal(result.title, 'Page & title');
  assert.match(result.text, /Scene[\s\S]*Noelle: "Hello\."[\s\S]*- First choice[\s\S]*- Second & third[\s\S]*Name \| Line[\s\S]*Kris \| Continue/);
  assert.doesNotMatch(result.text, /Navigation|evil|private style|Hidden|Noise|Footer/);
  assert.deepEqual(result.links, [{ title: 'Next scene', url: 'https://example.com/next' }, { title: 'Other lore', url: 'https://other.com/lore' }]);
  assert.equal(result.truncated, false);
});

test('extractor prefers wiki article content, supports fallback and plain text', () => {
  assert.equal(extract('<html class="vector-toc-available"><body><main>Visible wiki article</main></body></html>').text, 'Visible wiki article');
  assert.equal(extract(html('<main>Outside<div id="mw-content-text"><p>Wiki article</p></div></main>')).text, 'Wiki article');
  assert.equal(extract(html('<main>Outside<article>Actual article</article></main>')).text, 'Actual article');
  assert.equal(extract(html('<p>Fallback body</p>')).text, 'Fallback body');
  assert.equal(extract('Line one\nLine two', 'text/plain').text, 'Line one\nLine two');
  for (const [body, contentType, code] of [['', 'text/plain', 'empty_text'], ['<script>only()</script>', 'text/html', 'empty_text'],
    ['binary', 'application/pdf', 'response_invalid'], [html('<p>Verify you are human</p>'), 'text/html', 'challenge'],
    [html('<p>Wait</p>', 'Just a moment...'), 'text/html', 'challenge']]) {
    assert.throws(() => extract(body, contentType), { code });
  }
});

test('extractor bounds text, links, titles and escaped JSON bytes, tolerates deep nesting', () => {
  const links = Array.from({ length: 40 }, (_, i) => `<a href="/page${i}">${'label'.repeat(100)}</a>`).join('');
  const result = extract(html(`<main><p>${'Л'.repeat(15000)}</p>${links}</main>`, 'title'.repeat(100)));
  assert.equal(result.text.length, 12000);
  assert.equal(result.title.length, 300);
  assert.equal(result.truncated, true);
  assert.ok(result.links.length <= 20);
  assert.ok(result.links.every((link) => link.title.length <= 160));
  assert.ok(Buffer.byteLength(JSON.stringify(result)) <= WEB_FETCH_LIMITS.resultBytes);
  const escaped = extract('\u0001'.repeat(12000), 'text/plain');
  assert.equal(escaped.truncated, true);
  assert.ok(Buffer.byteLength(JSON.stringify(escaped)) <= WEB_FETCH_LIMITS.resultBytes);
  assert.equal(extract(html('<main>' + '<div>'.repeat(3000) + 'Deep text' + '</div>'.repeat(3000) + '</main>')).text, 'Deep text');
});

test('transport pins public DNS records, keeps TLS host and sends only fixed GET headers', async () => {
  const network = mockNetwork([{ body: '<main>Read this</main>' }]); let lookups = 0;
  const transport = createWebFetchTransport({ request: network.request, lookup: async (host, options) => {
    lookups += 1; assert.equal(host, 'example.com'); assert.deepEqual(options, { all: true, verbatim: true }); return publicRecords;
  } });
  const result = await transport.read(URL);
  assert.equal(result.body, '<main>Read this</main>');
  assert.equal(lookups, 1);
  const options = network.calls[0].options;
  assert.equal(options.method, 'GET'); assert.equal(options.agent, false);
  assert.equal(options.headers['accept-encoding'], 'identity');
  assert.equal(options.headers.authorization, undefined); assert.equal(options.headers.cookie, undefined);
  assert.equal(options.rejectUnauthorized, undefined);
  options.lookup('example.com', { all: true }, (error, records) => { assert.equal(error, null); assert.deepEqual(records, publicRecords); });
  options.lookup('example.com', {}, (error, address, family) => { assert.equal(error, null); assert.equal(address, '8.8.8.8'); assert.equal(family, 4); });
});

test('transport rejects all mixed or invalid DNS sets before opening a connection', async () => {
  for (const records of [[], [null], [{ address: '8.8.8.8', family: 6 }], [...publicRecords, { address: '10.1.1.1', family: 4 }],
    [{ address: '::ffff:8.8.8.8', family: 6 }], Array(33).fill(publicRecords[0])]) {
    const network = mockNetwork([{}]);
    await assert.rejects(createWebFetchTransport({ request: network.request, lookup: async () => records }).read(URL), { code: 'dns_denied' });
    assert.equal(network.calls.length, 0);
  }
});

test('transport revalidates and re-resolves redirects, rejects rebinding and private destinations', async () => {
  const network = mockNetwork([{ status: 302, headers: { location: '/next' } }, { body: 'Final' }]); let count = 0;
  const transport = createWebFetchTransport({ request: network.request, lookup: async () => { count += 1; return publicRecords; } });
  assert.equal((await transport.read(URL)).url, 'https://example.com/next'); assert.equal(count, 2);
  assert.equal(network.streams[0].destroyed, true);
  for (const location of ['http://127.0.0.1/', 'http://example.com/plain', '/logout', '?token=private', URL]) {
    const mock = mockNetwork([{ status: 302, headers: { location } }]);
    await assert.rejects(createWebFetchTransport({ request: mock.request, lookup: async () => publicRecords }).read(URL), { code: 'redirect_denied' });
    assert.equal(mock.calls.length, 1);
  }
  const rebound = mockNetwork([{ status: 302, headers: { location: '/next' } }]); let lookups = 0;
  await assert.rejects(createWebFetchTransport({ request: rebound.request, lookup: async () => ++lookups === 1
    ? publicRecords : [{ address: '127.0.0.1', family: 4 }] }).read(URL), { code: 'dns_denied' });
  assert.equal(rebound.calls.length, 1);
  const chain = mockNetwork(Array.from({ length: 6 }, (_, i) => ({ status: 302, headers: { location: `/next${i}` } })));
  await assert.rejects(createWebFetchTransport({ request: chain.request, lookup: async () => publicRecords }).read(URL), { code: 'redirect_denied' });
  assert.equal(chain.calls.length, 6);
});

test('transport rejects unsupported, oversized, malformed and failed responses without exposing body', async () => {
  for (const [response, code] of [
    [{ status: 403, body: 'private error' }, 'http_error'], [{ status: 302 }, 'redirect_denied'],
    [{ headers: { 'content-type': 'application/pdf' } }, 'response_invalid'],
    [{ headers: { 'content-encoding': 'gzip' } }, 'response_invalid'],
    [{ headers: { 'content-length': String(WEB_FETCH_LIMITS.bodyBytes + 1) } }, 'body_too_large'],
    [{ chunks: [Buffer.alloc(WEB_FETCH_LIMITS.bodyBytes), Buffer.from('x')] }, 'body_too_large'],
    [{ chunks: [Buffer.from([0xff])] }, 'response_invalid'], [{ body: 'binary\0data' }, 'response_invalid'],
    [{ headers: { 'content-type': 'text/plain; charset=not-a-charset' } }, 'response_invalid'],
    [{ error: true }, 'unavailable'],
  ]) {
    const network = mockNetwork([response]);
    await assert.rejects(createWebFetchTransport({ request: network.request, lookup: async () => publicRecords }).read(URL), { code });
    assert.equal(network.calls[0].upstream.destroyed, true);
  }
  const exact = mockNetwork([{ chunks: [Buffer.alloc(WEB_FETCH_LIMITS.bodyBytes, 97)], headers: { 'content-type': 'text/plain' } }]);
  assert.equal((await createWebFetchTransport({ request: exact.request, lookup: async () => publicRecords }).read(URL)).body.length, WEB_FETCH_LIMITS.bodyBytes);
});

test('transport deadline includes stalled DNS; cancellation ignores late DNS and closes open body', async () => {
  let release; const keepAlive = setInterval(() => {}, 1000);
  try {
    const network = mockNetwork([{}]);
    const transport = createWebFetchTransport({ request: network.request, timeoutMs: 20,
      lookup: () => new Promise((resolve) => { release = resolve; }) });
    await assert.rejects(transport.read(URL), { code: 'timeout' });
    release(publicRecords); await new Promise((resolve) => setImmediate(resolve)); assert.equal(network.calls.length, 0);
    const controller = new AbortController();
    const pending = transport.read(URL, { signal: controller.signal });
    setTimeout(() => controller.abort(), 5);
    await assert.rejects(pending, { code: 'cancelled' }); release(publicRecords);
    await assert.rejects(transport.read(URL, { signal: controller.signal }), { code: 'cancelled' });
    const body = mockNetwork([{}], { stalled: true });
    await assert.rejects(createWebFetchTransport({ request: body.request, lookup: async () => publicRecords, timeoutMs: 20 }).read(URL), { code: 'timeout' });
    assert.equal(body.streams[0].destroyed, true); assert.equal(body.calls[0].upstream.destroyed, true);
    const stopped = mockNetwork([{}], { stalled: true }); const stop = new AbortController();
    const reading = createWebFetchTransport({ request: stopped.request, lookup: async () => publicRecords }).read(URL, { signal: stop.signal });
    setTimeout(() => stop.abort(), 5); await assert.rejects(reading, { code: 'cancelled' });
    assert.equal(stopped.streams[0].destroyed, true);
  } finally { clearInterval(keepAlive); }
});

test('service provides bounded results and safe explicit failures without persisting anything', async () => {
  const service = createWebFetchService({ transport: { read: async (url) => ({ url, contentType: 'text/html', body: html('<main>Source text</main>') }) } });
  assert.equal((await service.fetchContent({ url: URL })).text, 'Source text');
  assert.equal((await service.fetchContent({ url: 'private' })).code, 'url_denied');
  for (const error of [new Error('private credentials canary'), new WebFetchError('timeout')]) {
    const result = await createWebFetchService({ transport: { read: async () => { throw error; } } }).fetchContent({ url: URL });
    assert.equal(result.status, 'failed'); assert.doesNotMatch(JSON.stringify(result), /canary|credentials canary/);
    assert.equal(result.code, error instanceof WebFetchError ? 'timeout' : 'unavailable');
  }
  const controller = new AbortController(); controller.abort();
  assert.equal((await service.fetchContent({ url: URL }, { signal: controller.signal })).code, 'cancelled');
});