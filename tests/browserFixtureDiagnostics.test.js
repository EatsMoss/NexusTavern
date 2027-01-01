import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { observeFixture, attachFixtureFailure } from './browser/fixtureDiagnostics.js';

test('fixture diagnostics preserve transport failures without retrying or changing the page', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bookbound-fixture-diagnostics-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const page = new EventEmitter();
  const frame = { url: () => 'http://127.0.0.1:4317/?fixture=plugin-manager' };
  page.mainFrame = () => frame;
  page.evaluate = async () => ({ url: frame.url(), readyState: 'complete', html: '<div id="root"></div>', resources: [] });
  observeFixture(page);
  page.emit('framenavigated', frame);
  page.emit('requestfailed', { url: () => 'http://127.0.0.1:4317/tests/browser/harness.jsx',
    failure: () => ({ errorText: 'net::ERR_NETWORK_CHANGED' }) });
  let attachment;
  const info = { status: 'failed', expectedStatus: 'passed', outputDir: directory, outputPath: (name) => path.join(directory, name),
    attach: async (name, value) => { attachment = { name, ...value }; } };
  await attachFixtureFailure(page, info);
  assert.equal(attachment.name, 'fixture-load-text');
  const result = JSON.parse(await fs.readFile(attachment.path, 'utf8'));
  assert.equal(result.html, '<div id="root"></div>');
  assert.ok(result.events.every(({ time }) => Number.isFinite(time)));
  assert.deepEqual(result.events.map(({ type, detail }) => ({ type, detail })), [{ type: 'navigation', detail: frame.url() }, { type: 'requestfailed', detail: {
    url: 'http://127.0.0.1:4317/tests/browser/harness.jsx', error: 'net::ERR_NETWORK_CHANGED' } }]);
});

test('fixture diagnostics are failure-only and retain recent errors in a bounded buffer', async () => {
  const page = new EventEmitter();
  let evaluated = false;
  page.evaluate = async () => { evaluated = true; throw new Error('Page closed'); };
  observeFixture(page);
  for (let index = 0; index < 160; index += 1) page.emit('pageerror', new Error(String(index)));
  await attachFixtureFailure(page, { status: 'passed', expectedStatus: 'passed' });
  assert.equal(evaluated, false);
  let body;
  // No browser, network or real owner data is needed to verify the bounded diagnostic projection.
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bookbound-fixture-ring-'));
  try {
    await attachFixtureFailure(page, { status: 'failed', expectedStatus: 'passed', outputDir: directory, outputPath: (name) => path.join(directory, name),
      attach: async (_name, attachment) => { body = JSON.parse(await fs.readFile(attachment.path, 'utf8')); } });
    assert.equal(body.unavailable, true);
    assert.equal(body.events.length, 150);
    assert.equal(body.events[0].detail, '10');
    assert.equal(body.events.at(-1).detail, '159');
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});
