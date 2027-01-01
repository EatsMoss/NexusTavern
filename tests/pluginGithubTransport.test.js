import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { createPluginGithubTransport } from '../server/services/pluginGithubSource.js';

function fixture(responses, records = [{ address: '8.8.8.8', family: 4 }]) {
  const hits = []; let lookups = 0;
  const transport = createPluginGithubTransport({ lookup: async () => { lookups += 1; return typeof records === 'function' ? records(lookups) : records; },
    request(url, options, callback) {
      const request = new EventEmitter(); request.destroy = () => {}; request.end = () => {
        const index = hits.length; hits.push({ url: url.href, options });
        queueMicrotask(() => {
          const response = new PassThrough(); const value = responses[index];
          response.statusCode = value.status ?? 200; response.headers = value.headers ?? {};
          callback(response);
          if (!value.slow) response.end(value.body ?? 'ready');
        });
      };
      options.signal?.addEventListener('abort', () => request.emit('error', new Error('private-error')), { once: true });
      return request;
    } });
  return { transport, hits, get lookups() { return lookups; } };
}
test('actual download transport validates every redirect, pins fresh DNS and sends no credentials', async () => {
  const state = fixture([{ status: 302, headers: { location: 'https://release-assets.githubusercontent.com/asset?signature=opaque' } }, { body: 'zip' }]);
  assert.equal((await state.transport.request('https://github.com/owner/plugin/releases/download/v1/plugin.zip', { maxBytes: 16 })).toString(), 'zip');
  assert.equal(state.lookups, 2); assert.equal(state.hits.length, 2);
  for (const hit of state.hits) {
    assert.equal(hit.options.agent, false); assert.equal(hit.options.headers.Authorization, undefined); assert.equal(hit.options.headers.Cookie, undefined);
    const pinned = await new Promise((resolve, reject) => hit.options.lookup('unused', {}, (error, address) => error ? reject(error) : resolve(address)));
    assert.equal(pinned, '8.8.8.8');
  }
});
test('unsafe redirect and DNS rebinding never create a second request', async () => {
  for (const location of ['http://github.com/file', 'https://evil.example/file', 'https://user:secret@api.github.com/file']) {
    const state = fixture([{ status: 302, headers: { location } }]);
    await assert.rejects(state.transport.request('https://github.com/owner/plugin', { maxBytes: 16 }), { code: 'PLUGIN_GITHUB_DESTINATION' });
    assert.equal(state.hits.length, 1);
  }
  const state = fixture([{ status: 302, headers: { location: 'https://release-assets.githubusercontent.com/asset' } }],
    (count) => [{ address: count === 1 ? '8.8.8.8' : '127.0.0.1', family: 4 }]);
  await assert.rejects(state.transport.request('https://github.com/owner/plugin', { maxBytes: 16 }), { code: 'PLUGIN_GITHUB_DESTINATION' });
  assert.equal(state.hits.length, 1);
});
test('actual download transport bounds stream/headers/redirects and handles rate limits and cancellation', async () => {
  for (const [response, code] of [[{ body: 'x'.repeat(100) }, 'PLUGIN_PACKAGE_LIMIT'],
    [{ headers: { 'content-length': '100' } }, 'PLUGIN_PACKAGE_LIMIT'], [{ status: 429 }, 'PLUGIN_GITHUB_RATE_LIMIT'],
    [{ status: 403, headers: { 'x-ratelimit-remaining': '0' } }, 'PLUGIN_GITHUB_RATE_LIMIT'],
    [{ status: 404 }, 'PLUGIN_GITHUB_MISSING'], [{ headers: { 'content-encoding': 'gzip' } }, 'PLUGIN_GITHUB_UNAVAILABLE']]) {
    await assert.rejects(fixture([response]).transport.request('https://github.com/owner/plugin', { maxBytes: 16 }), { code });
  }
  const loop = fixture(Array.from({ length: 5 }, () => ({ status: 302, headers: { location: 'https://github.com/owner/plugin' } })));
  await assert.rejects(loop.transport.request('https://github.com/owner/plugin', { maxBytes: 16 }), { code: 'PLUGIN_GITHUB_DESTINATION' });
  const controller = new AbortController(); const slow = fixture([{ slow: true }]);
  const pending = slow.transport.request('https://github.com/owner/plugin', { maxBytes: 16, signal: controller.signal });
  setTimeout(() => controller.abort(), 10); await assert.rejects(pending, { code: 'PLUGIN_PACKAGE_CANCELLED' });
});
test('download cancellation interrupts DNS that never resolves', async () => {
  const controller = new AbortController(); const transport = createPluginGithubTransport({ lookup: () => new Promise(() => {}) });
  const pending = transport.request('https://github.com/owner/plugin', { maxBytes: 16, signal: controller.signal });
  controller.abort(); await assert.rejects(pending, { code: 'PLUGIN_PACKAGE_CANCELLED' });
});
