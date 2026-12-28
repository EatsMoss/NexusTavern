import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStaleTabRecovery, isChunkLoadError } from '../src/core/session/staleTabRecovery.js';

function fixture({ store = new Map(), entry = '/assets/app-old.js', fetchPage, parseDocument } = {}) {
  const browser = new EventTarget();
  browser.document = new EventTarget();
  browser.document.visibilityState = 'visible';
  browser.document.querySelectorAll = () => entry ? [{ getAttribute: () => entry }] : [];
  browser.navigator = { onLine: true };
  let reloads = 0;
  browser.location = { href: 'https://bookbound.example/workspace?bbkey=private#bbauth=private',
    pathname: '/workspace', reload: () => { reloads++; } };
  browser.sessionStorage = { getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value), removeItem: (key) => store.delete(key) };
  const recovery = createStaleTabRecovery({ browser, fetchPage,
    parseDocument: parseDocument ?? ((html) => ({ querySelectorAll: () => [{ getAttribute: () => html }] })) });
  return { browser, recovery, store, reloads: () => reloads };
}

test('only known lazy module errors are eligible, not arbitrary render/provider/storage errors', () => {
  for (const message of ['Failed to fetch dynamically imported module: /assets/old.js',
    'error loading dynamically imported module', 'Importing a module script failed.', 'Loading chunk 42 failed.',
    'Unable to preload CSS for /assets/old.css', 'Loading CSS chunk 42 failed.']) {
    assert.equal(isChunkLoadError(new TypeError(message)), true);
  }
  assert.equal(isChunkLoadError({ name: 'ChunkLoadError' }), true);
  for (const error of [null, {}, new Error('Synthetic editor failure'), new Error('Failed to fetch'),
    { code: 'STORED_DATA_INVALID' }, { status: 401, code: 'UNAUTHORIZED' }]) assert.equal(isChunkLoadError(error), false);
});

test('a stale chunk reloads once across remounts/reloads of the same entry, and a new build can recover', () => {
  const first = fixture();
  const error = new TypeError('Failed to fetch dynamically imported module');
  assert.equal(first.recovery.recoverChunkError(error), true);
  assert.equal(first.recovery.recoverChunkError(error), true);
  assert.equal(first.reloads(), 1);
  const repeated = fixture({ store: first.store });
  assert.equal(repeated.recovery.recoverChunkError(error), false);
  assert.equal(repeated.reloads(), 0);
  const next = fixture({ store: first.store, entry: '/assets/app-new.js' });
  assert.equal(next.recovery.recoverChunkError(error), true);
  assert.equal(next.reloads(), 1);
  assert.ok([...first.store.values()].every((value) => !value.includes('private')));
});

test('persistent authorization failure gets one attempt, rearmed only by a successful status check', () => {
  const first = fixture();
  const unauthorized = { status: 401, code: 'UNAUTHORIZED' };
  for (const error of [{ status: 403, code: 'FORBIDDEN' }, { status: 500 }, { status: 401, code: 'PROVIDER_AUTH' },
    new Error('Network failure')]) assert.equal(first.recovery.recoverSessionError(error), false);
  assert.equal(first.recovery.recoverSessionError(unauthorized), true);
  first.recovery.sessionValidated(); // A late old request must not erase the guard during navigation.
  const next = fixture({ store: first.store });
  assert.equal(next.recovery.recoverSessionError(unauthorized), false);
  next.recovery.sessionValidated();
  assert.equal(next.recovery.recoverSessionError(unauthorized), true);
  assert.equal(next.reloads(), 1);
});

test('offline, missing module entry, disabled or non-persistent storage never start an automatic reload', () => {
  const cases = [fixture(), fixture(), fixture(), fixture({ entry: '' })];
  cases[0].browser.navigator.onLine = false;
  Object.defineProperty(cases[1].browser, 'sessionStorage', { get() { throw new Error('Disabled'); } });
  cases[2].browser.sessionStorage.setItem = () => {};
  for (const item of cases) {
    assert.equal(item.recovery.reload('chunk'), false);
    assert.equal(item.reloads(), 0);
  }
  assert.equal(createStaleTabRecovery({ browser: null }).reload('session'), false);
  assert.equal(fixture().recovery.reload('unknown'), false);
});

test('returning to an old tab checks fresh same-origin HTML, coalesces requests, and strips pairing URL parameters', async () => {
  let release;
  const response = new Promise((resolve) => { release = resolve; });
  const calls = [];
  const item = fixture({ fetchPage: (url, options) => { calls.push({ url, options }); return response; } });
  const check = item.recovery.checkForUpdate();
  assert.equal(item.recovery.checkForUpdate(), check);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/workspace');
  assert.equal(calls[0].options.cache, 'no-store');
  assert.equal(calls[0].options.referrerPolicy, 'no-referrer');
  assert.equal(calls[0].options.redirect, 'error');
  assert.ok(!JSON.stringify(calls).includes('private'));
  release(new Response('/assets/app-new.js', { headers: { 'Content-Type': 'text/html' } }));
  assert.equal(await check, true);
  assert.equal(item.reloads(), 1);
});

test('same version, external/missing entries, failed checks and hidden tabs do not reload', async () => {
  for (const response of [new Response('/assets/app-old.js', { headers: { 'Content-Type': 'text/html' } }),
    new Response('https://external.example/app.js', { headers: { 'Content-Type': 'text/html' } }),
    new Response('', { headers: { 'Content-Type': 'text/html' } }),
    new Response('/assets/app-new.js', { status: 503, headers: { 'Content-Type': 'text/html' } }),
    Response.json({ ok: true })]) {
    const item = fixture({ fetchPage: async () => response });
    assert.equal(await item.recovery.checkForUpdate(), false);
    assert.equal(item.reloads(), 0);
  }
  const failed = fixture({ fetchPage: async () => { throw new TypeError('Offline'); } });
  assert.equal(await failed.recovery.checkForUpdate(), false);
  let calls = 0;
  const hidden = fixture({ fetchPage: async () => { calls++; } });
  hidden.browser.document.visibilityState = 'hidden';
  assert.equal(await hidden.recovery.checkForUpdate(), false);
  assert.equal(calls, 0);
});

test('wake listeners are installed once and removed, and initial pageshow is not a stale-tab signal', async () => {
  let calls = 0;
  const item = fixture({ fetchPage: async () => { calls++; return Response.json({ ok: true }); } });
  const stop = item.recovery.start();
  assert.equal(item.recovery.start(), stop);
  item.browser.dispatchEvent(new Event('pageshow'));
  assert.equal(calls, 0);
  item.browser.document.dispatchEvent(new Event('visibilitychange'));
  await item.recovery.checkForUpdate();
  assert.equal(calls, 1);
  const restored = new Event('pageshow'); restored.persisted = true;
  item.browser.dispatchEvent(restored);
  await item.recovery.checkForUpdate();
  assert.equal(calls, 2);
  stop();
  item.browser.document.dispatchEvent(new Event('visibilitychange'));
  item.browser.dispatchEvent(restored);
  item.browser.dispatchEvent(new Event('online'));
  assert.equal(calls, 2);
});

test('an update check times out safely and cleanup aborts pending checks without refreshing', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hangingFetch = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  const timed = fixture({ fetchPage: hangingFetch });
  const check = timed.recovery.checkForUpdate();
  t.mock.timers.tick(5000);
  assert.equal(await check, false);
  assert.equal(timed.reloads(), 0);
  const stopped = fixture({ fetchPage: hangingFetch });
  const stop = stopped.recovery.start();
  const pending = stopped.recovery.checkForUpdate();
  stop();
  assert.equal(await pending, false);
  assert.equal(stopped.reloads(), 0);
});