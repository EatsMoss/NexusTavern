import test from 'node:test';
import assert from 'node:assert/strict';
import { isFixtureModuleRequest, fixtureTransportRoute } from './browser/fixtureTransport.js';

const frame = {};
const request = (patch = {}) => ({ url: () => 'http://127.0.0.1:4317/src/app/AppShell.jsx',
  method: () => 'GET', frame: () => frame, resourceType: () => 'script', ...patch });

test('optional fixture transport admits only local main-frame host modules', () => {
  assert.equal(isFixtureModuleRequest(request(), frame), true);
  for (const patch of [
    { url: () => 'https://evil.test/src/app.js' },
    { url: () => 'http://127.0.0.1:4317/api/plugins/source.js' },
    { url: () => 'http://127.0.0.1:4317/user-data/source.js' },
    { frame: () => ({}) }, { method: () => 'POST' }, { resourceType: () => 'fetch' },
    { resourceType: () => 'document' },
  ]) assert.equal(isFixtureModuleRequest(request(patch), frame), false);
});

test('fixture transport preserves mocks, aborts and explicit continuations without fetching', async () => {
  const calls = [];
  const route = { request: () => request(), continue: (options) => calls.push(['continue', options]),
    abort: (code) => calls.push(['abort', code]), fulfill: (options) => calls.push(['fulfill', options]),
    fetch: () => { throw new Error('Unexpected fetch'); } };
  const proxy = fixtureTransportRoute(route, { mainFrame: () => frame });
  await proxy.abort('failed'); await proxy.fulfill({ status: 401 }); await proxy.continue({ headers: {} });
  assert.deepEqual(calls, [['abort', 'failed'], ['fulfill', { status: 401 }], ['continue', { headers: {} }]]);
  route.request = () => request({ frame: () => ({}) }); await proxy.continue();
  assert.deepEqual(calls.at(-1), ['continue', undefined]);
});

test('fixture transport preserves responses, refuses redirects/retries and disposes response bodies', async () => {
  const calls = []; const response = { dispose: () => calls.push('dispose') };
  const proxy = fixtureTransportRoute({ request: () => request(),
    fetch: (options) => { calls.push(options); return response; },
    fulfill: (options) => { assert.equal(options.response, response); calls.push('fulfill'); },
  }, { mainFrame: () => frame });
  await proxy.continue();
  assert.deepEqual(calls, [{ maxRedirects: 0, maxRetries: 0 }, 'fulfill', 'dispose']);
});

test('fixture transport does not suppress fetch or fulfillment errors', async () => {
  const error = new Error('Synthetic transport error'); let disposed = false;
  const route = { request: () => request(), fetch: () => { throw error; } };
  const proxy = fixtureTransportRoute(route, { mainFrame: () => frame });
  await assert.rejects(proxy.continue(), error);
  route.fetch = () => ({ dispose() { disposed = true; } }); route.fulfill = () => { throw error; };
  await assert.rejects(proxy.continue(), error); assert.equal(disposed, true);
});