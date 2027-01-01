import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createDocumentBrowserFixture } from './browser/documentFixture.js';

test('document browser fixture builds production code without changing the following dev server environment', async () => {
  const original = process.env.NODE_ENV;
  try {
    for (const value of [undefined, 'development']) {
      if (value === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = value;
      const fixture = await createDocumentBrowserFixture();
      try {
        assert.equal(process.env.NODE_ENV, value);
        let body;
        const response = { setHeader() {}, end(text) { body = text; } };
        await fixture.middleware({ url: '/fixture/package', method: 'GET', headers: { host: '127.0.0.1:4317' } }, response, () => assert.fail('Fixture request escaped'));
        const pack = JSON.parse(body);
        assert.equal(response.statusCode, 200);
        assert.match(pack.source, /createElement/);
        assert.ok(pack.css.length > 0);
        assert.doesNotMatch(pack.source, /react\.development|react-dom-client\.development/);
      } finally { await fixture.close(); }
    }
  } finally {
    if (original === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original;
  }
});

test('document browser fixture restores environment and removes its private data after a failed build', async (t) => {
  const original = process.env.NODE_ENV;
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'bookbound-fixture-failed-build-'));
  t.mock.method(fs, 'mkdtemp', async () => directory);
  t.mock.method(fs, 'readFile', async () => { throw new Error('Synthetic fixture build failure'); });
  try {
    delete process.env.NODE_ENV;
    await assert.rejects(createDocumentBrowserFixture(), /Synthetic fixture build failure/);
    assert.equal(process.env.NODE_ENV, undefined);
    await assert.rejects(fs.stat(directory), { code: 'ENOENT' });
  } finally {
    if (original === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original;
    await fs.rm(directory, { recursive: true, force: true });
  }
});
