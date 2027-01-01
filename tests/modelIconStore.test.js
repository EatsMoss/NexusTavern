import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createModelIconStore } from '../server/services/modelIconStore.js';
import { validateModelIconSvg } from '../server/services/modelIconValidation.js';

const svg = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M1 1h22v22H1z"/></svg>';
const nextSvg = svg.replace('M1 1', 'M2 2');
const hash = (raw) => `sha256-${createHash('sha256').update(raw).digest('base64')}`;
const bundled = { version: '1.0.0', icons: { gemini: validateModelIconSvg(svg) }, hashes: { gemini: hash(svg) } };

async function fixture(t, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'model-icons-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const cacheFile = path.join(directory, 'cache.json');
  return { cacheFile, store: createModelIconStore({ cacheFile, bundled, ...options }) };
}

function source({ raw = nextSvg, integrity = hash(raw), fail = false } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (fail) throw new Error('Offline');
    if (url.includes('registry.npmjs.org')) return Response.json({ version: '1.1.0' });
    if (url.endsWith('?meta')) return Response.json({ version: '1.1.0', files: [
      { path: '/icons/gemini.svg', integrity, size: raw.length },
      { path: '/icons/newbrand.svg', integrity: hash(svg), size: svg.length },
      { path: '/icons/gemini-color.svg', integrity: hash(svg), size: svg.length },
    ] });
    return new Response(url.endsWith('/newbrand.svg') || url.endsWith('-color.svg') ? svg : raw);
  };
  return { fetchImpl, calls };
}

test('bundled icons remain available offline; failed checks are throttled and shared by tabs', async (t) => {
  const { fetchImpl, calls } = source({ fail: true });
  const { store, cacheFile } = await fixture(t, { fetchImpl });
  assert.deepEqual(await store.getSnapshot(), bundled);
  const results = await Promise.all([store.refresh(), store.refresh(), store.refresh()]);
  results.forEach((result) => assert.deepEqual(result, bundled));
  assert.equal(calls.length, 1);
  await store.refresh();
  assert.equal(calls.length, 1);
  await assert.rejects(fs.stat(cacheFile), { code: 'ENOENT' });
});

test('successful update adds brands atomically, persists and survives an offline restart', async (t) => {
  const { fetchImpl, calls } = source();
  const { store, cacheFile } = await fixture(t, { fetchImpl });
  const updated = await store.refresh();
  assert.equal(updated.version, '1.1.0');
  assert.equal(updated.icons.gemini, validateModelIconSvg(nextSvg));
  assert.equal(updated.icons.newbrand, validateModelIconSvg(svg));
  assert.equal(calls.some((url) => url.endsWith('-color.svg')), true);
  assert.equal(updated.icons['gemini-color'], validateModelIconSvg(svg));
  assert.deepEqual(JSON.parse(await fs.readFile(cacheFile, 'utf8')), updated);
  const restarted = createModelIconStore({ cacheFile, bundled, fetchImpl: async () => { throw new Error('Offline'); } });
  assert.deepEqual(await restarted.getSnapshot(), updated);
  assert.deepEqual(await restarted.refresh(), updated);
});

test('unchanged hashes skip SVG downloads and unchanged versions skip the manifest', async (t) => {
  const { fetchImpl, calls } = source({ raw: svg });
  let clock = 0;
  const { store } = await fixture(t, { fetchImpl, now: () => clock });
  await store.refresh();
  assert.equal(calls.some((url) => url.endsWith('/gemini.svg')), false);
  assert.equal(calls.some((url) => url.endsWith('/newbrand.svg')), true);
  clock += 60 * 60 * 1000;
  calls.length = 0;
  await store.refresh();
  assert.equal(calls.length, 1);
});

test('bad integrity, unsafe SVG or disk failure never replaces the working catalog', async (t) => {
  for (const options of [{ integrity: hash('incorrect') }, { raw: '<svg viewBox="0 0 24 24"><script>alert(1)</script></svg>' }]) {
    const { store, cacheFile } = await fixture(t, source(options));
    assert.deepEqual(await store.refresh(), bundled);
    await assert.rejects(fs.stat(cacheFile), { code: 'ENOENT' });
  }
  const { store, cacheFile } = await fixture(t, source());
  await fs.mkdir(cacheFile);
  assert.deepEqual(await store.refresh(), bundled);
});

test('corrupt cached data falls back to bundled icons without partial merges', async (t) => {
  for (const data of ['{broken', JSON.stringify({ version: '1.2.0', icons: { gemini: nextSvg, malicious: '<svg/>' } })]) {
    const { store, cacheFile } = await fixture(t, source({ fail: true }));
    await fs.writeFile(cacheFile, data);
    assert.deepEqual(await store.getSnapshot(), bundled);
  }
});

test('SVG validation rejects executable, external, empty, oversized and malformed content', () => {
  assert.match(validateModelIconSvg(svg), /<path/);
  for (const raw of [svg.replace('<path', '<path onload="alert(1)"'),
    '<svg viewBox="0 0 24 24"><use href="https://evil.example/icon.svg"/></svg>',
    '<svg viewBox="0 0 24 24"><foreignObject/></svg>', '<svg viewBox="0 0 24 24"/>',
    '<html><script/></html>', `${svg}${svg}`, svg.repeat(3000),
    '<svg viewBox="0 0 24 24"><path fill="url(https://evil.example/x)" d="M0 0"/></svg>']) {
    assert.throws(() => validateModelIconSvg(raw));
  }
});