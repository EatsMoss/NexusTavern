import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoreEmbeddingRequestQueue } from '../server/services/loreEmbeddingRequestQueue.js';

const target = { connectionId: 'proxy', endpointMode: 'rp_proxy' };
const check = () => {};
const ok = () => new Response('{}');

test('configured interval overrides proxy default but cannot bypass provider cooldown', async () => {
  const queue = createLoreEmbeddingRequestQueue();
  const signal = new AbortController().signal;
  await queue.run(target, signal, check, async () => ok(), 0);
  await queue.run(target, signal, check, async (timing) => {
    assert.ok(timing.intervalMs < 1000);
    return new Response('{}', { status: 429 });
  }, 0);
  await assert.rejects(queue.run(target, signal, check, async () => assert.fail('cooldown bypass'), 0),
    (error) => error.upstreamRequestBusy);
});

test('configured interval also spaces direct connection starts', async () => {
  const queue = createLoreEmbeddingRequestQueue();
  const signal = new AbortController().signal;
  const direct = { ...target, endpointMode: 'direct' };
  await queue.run(direct, signal, check, async () => ok(), 40);
  await queue.run(direct, signal, check, async (timing) => {
    assert.ok(timing.intervalMs >= 35); return ok();
  }, 40);
});

test('default RP proxy admission spaces actual request starts by two seconds', async () => {
  const queue = createLoreEmbeddingRequestQueue();
  const signal = new AbortController().signal;
  const admissions = [];
  const operation = async (timing) => { admissions.push(timing); return ok(); };
  await queue.run(target, signal, check, operation);
  await queue.run(target, signal, check, operation);
  assert.ok(admissions[1].intervalMs >= 2000);
  assert.ok(admissions[1].startedAt - admissions[0].startedAt >= 2000);
});

test('RPM mode defaults to evenly spaced 30 starts per minute across books and queries', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  const queue = createLoreEmbeddingRequestQueue();
  const signal = new AbortController().signal;
  const times = [];
  const operation = async (timing) => { times.push(timing.startedAt); return ok(); };
  await queue.run(target, signal, check, operation, 0, 30);
  for (let index = 1; index <= 30; index += 1) {
    const pending = queue.run(target, signal, check, operation, 0, 30);
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(1999);
    assert.equal(times.length, index);
    t.mock.timers.tick(1);
    await pending;
  }
  assert.equal(times[30] - times[0], 60000);
});

test('RPM rolling window retains history after switching modes and cancellation sends no request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  const queue = createLoreEmbeddingRequestQueue();
  const signal = new AbortController().signal;
  for (let index = 0; index < 3; index += 1) await queue.run(target, signal, check, async () => ok(), 0);
  let started = false;
  const pending = queue.run(target, signal, check, async () => { started = true; return ok(); }, 0, 2);
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(59999);
  assert.equal(started, false);
  t.mock.timers.tick(1);
  await pending;
  assert.equal(started, true);
  const controller = new AbortController();
  const cancelled = queue.run(target, controller.signal, check, async () => assert.fail('cancelled RPM request'), 0, 2);
  controller.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
});

test('RPM mode cannot bypass 429 Retry-After protection by changing the limit', async () => {
  const queue = createLoreEmbeddingRequestQueue();
  const signal = new AbortController().signal;
  const limited = await queue.run(target, signal, check,
    async () => new Response('{}', { status: 429, headers: { 'Retry-After': '120' } }), 0, 30);
  assert.ok(limited.retryAt >= Date.now() + 119000);
  await assert.rejects(queue.run(target, signal, check, async () => assert.fail('RPM cooldown bypass'), 0, 600),
    (error) => error.upstreamRequestBusy && error.retryAt === limited.retryAt);
});

test('direct connections do not inherit the default RP proxy delay', async () => {
  const queue = createLoreEmbeddingRequestQueue({ now: () => 1000 });
  const signal = new AbortController().signal;
  const direct = { ...target, endpointMode: 'direct' };
  await queue.run(direct, signal, check, async () => ok());
  await queue.run(direct, signal, check, async (timing) => {
    assert.equal(timing.intervalMs, 0); return ok();
  });
});

test('admission timing measures starts across books and queries on the same connection', async () => {
  let time = 1000;
  const queue = createLoreEmbeddingRequestQueue({ now: () => time, proxyIntervalMs: 0 });
  const signal = new AbortController().signal;
  const admissions = [];
  await queue.run(target, signal, check, async (timing) => { admissions.push(timing); return ok(); });
  time = 1250;
  await queue.run(target, signal, check, async (timing) => { admissions.push(timing); return ok(); });
  assert.deepEqual(admissions, [{ startedAt: 1000, intervalMs: null }, { startedAt: 1250, intervalMs: 250 }]);
});

test('books and queries share one connection lane while other connections can proceed', async () => {
  const queue = createLoreEmbeddingRequestQueue({ proxyIntervalMs: 0 });
  const signal = new AbortController().signal;
  let release; let started;
  const gate = new Promise((resolve) => { started = resolve; });
  const first = queue.run(target, signal, check, async () => { started(); await new Promise((resolve) => { release = resolve; }); return ok(); });
  await gate;
  let secondStarted = false;
  const second = queue.run(target, signal, check, async () => { secondStarted = true; return ok(); });
  await queue.run({ ...target, connectionId: 'other' }, signal, check, async () => ok());
  assert.equal(secondStarted, false);
  release(); await Promise.all([first, second]); assert.equal(secondStarted, true);
});

test('429 honors Retry-After, suppresses queued requests and backs off across retries', async () => {
  let time = 1000;
  const queue = createLoreEmbeddingRequestQueue({ now: () => time, proxyIntervalMs: 0, cooldownMs: 100 });
  const signal = new AbortController().signal;
  const first = await queue.run(target, signal, check, async () => new Response('{}', { status: 429, headers: { 'Retry-After': '2' } }));
  assert.equal(first.retryAt, 3000);
  await assert.rejects(queue.run(target, signal, check, async () => { assert.fail('no request in cooldown'); }),
    (error) => error.upstreamRequestBusy && error.retryAt === 3000 && !error.httpStatus);
  time = 3000;
  const second = await queue.run(target, signal, check, async () => new Response('{}', { status: 429 }));
  assert.equal(second.retryAt, 3200);
  time = 3200; await queue.run(target, signal, check, async () => ok());
  const reset = await queue.run(target, signal, check, async () => new Response('{}', { status: 429 }));
  assert.equal(reset.retryAt, 3300);
});

test('cancelled waiter neither calls transport nor releases another active request', async () => {
  const queue = createLoreEmbeddingRequestQueue({ proxyIntervalMs: 0 });
  const signal = new AbortController().signal;
  let release; let started;
  const gate = new Promise((resolve) => { started = resolve; });
  const first = queue.run(target, signal, check, async () => { started(); await new Promise((resolve) => { release = resolve; }); return ok(); });
  await gate;
  const controller = new AbortController();
  const cancelled = queue.run(target, controller.signal, check, async () => assert.fail('cancelled transport'));
  controller.abort(); await assert.rejects(cancelled, { name: 'AbortError' });
  let lastStarted = false;
  const last = queue.run(target, signal, check, async () => { lastStarted = true; return ok(); });
  await new Promise((resolve) => setTimeout(resolve, 5)); assert.equal(lastStarted, false);
  release(); await Promise.all([first, last]);
});

test('Retry-After HTTP dates and queued cooldown do not send more HTTP requests', async () => {
  const time = Date.parse('2026-12-30T12:00:00Z');
  const queue = createLoreEmbeddingRequestQueue({ now: () => time, proxyIntervalMs: 0 });
  const signal = new AbortController().signal;
  let release; let started;
  const gate = new Promise((resolve) => { started = resolve; });
  const first = queue.run(target, signal, check, async () => {
    started(); await new Promise((resolve) => { release = resolve; });
    return new Response('{}', { status: 429, headers: { 'Retry-After': 'Wed, 30 Dec 2026 12:05:00 GMT' } });
  });
  await gate;
  const second = queue.run(target, signal, check, async () => assert.fail('queued HTTP must be suppressed'));
  const rejected = assert.rejects(second, (error) => error.upstreamRequestBusy && error.retryAt === time + 300000);
  release(); assert.equal((await first).retryAt, time + 300000); await rejected;
});

test('proxy requests are spaced and aborting a spacing wait does not call transport', async () => {
  const queue = createLoreEmbeddingRequestQueue({ proxyIntervalMs: 30 });
  const signal = new AbortController().signal;
  const times = [];
  await queue.run(target, signal, check, async () => { times.push(Date.now()); return ok(); });
  await queue.run(target, signal, check, async () => { times.push(Date.now()); return ok(); });
  assert.ok(times[1] - times[0] >= 25);
  const controller = new AbortController();
  const pending = queue.run(target, controller.signal, check, async () => assert.fail('cancelled spacing'));
  controller.abort(); await assert.rejects(pending, { name: 'AbortError' });
});