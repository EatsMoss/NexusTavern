import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { test } from 'node:test';
import { createPluginPolicyStore } from '../server/services/pluginPolicyStore.js';
import { createPluginsRouter } from '../server/routes/plugins.js';
import { createApp } from '../server/app.js';
import { getDerivedAuthId } from '../server/utils/auth.js';

function setup(t, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-plugin-policy-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const filename = path.join(directory, 'plugins', 'policy.json');
  return { filename, store: createPluginPolicyStore({ filename, ...options }) };
}
test('policy reads are inert, detached and survive recreation', async (t) => {
  const { store, filename } = setup(t);
  assert.equal(fs.existsSync(filename), false); assert.equal(store.read().safeMode, false);
  await store.update({ revision: 0, safeMode: true });
  const result = createPluginPolicyStore({ filename }).read(); assert.equal(result.safeMode, true); assert.equal(result.revision, 1);
  result.safeMode = false; assert.equal(store.read().safeMode, true);
});
test('policy CAS serializes concurrent tabs and preserves the successful change', async (t) => {
  const { store } = setup(t);
  const results = await Promise.allSettled([store.update({ revision: 0, safeMode: true }), store.update({ revision: 0, safeMode: false })]);
  assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].reason.code, 'PLUGIN_POLICY_CONFLICT');
  assert.equal(store.read().safeMode, true);
});

test('malformed/corrupt policy is never replaced with defaults', async (t) => {
  const { store, filename } = setup(t); fs.mkdirSync(path.dirname(filename)); fs.writeFileSync(filename, '{broken');
  assert.throws(() => store.read(), { code: 'STORED_DATA_INVALID' });
  await assert.rejects(store.update({ revision: 0, safeMode: true }), { code: 'STORED_DATA_INVALID' });
  assert.equal(fs.readFileSync(filename, 'utf8'), '{broken');
  for (const invalid of [{ safeMode: 'true', revision: 0 }, { safeMode: true, revision: 0, extra: 1 }, { safeMode: true, revision: -1 }]) {
    assert.throws(() => store.update(invalid), { code: 'PLUGIN_POLICY_INVALID' });
  }
});
test('denied authorization and atomic writer failure leave old policy intact', async (t) => {
  const { store, filename } = setup(t); await store.update({ revision: 0, safeMode: true });
  const original = fs.readFileSync(filename, 'utf8');
  await assert.rejects(store.update({ revision: 1, safeMode: false }, () => false), { code: 'PLUGIN_MANAGER_OWNER_ONLY' });
  const broken = createPluginPolicyStore({ filename, write: async () => { throw new Error('synthetic failure'); } });
  await assert.rejects(broken.update({ revision: 1, safeMode: false })); assert.equal(fs.readFileSync(filename, 'utf8'), original);
});
test('real HTTP policy is owner-only; paired/LAN/tunnel/null-origin clients cannot administer', async (t) => {
  const { store } = setup(t);
  const app = createApp({ configureRoutes: (application) => application.use('/api/plugins', createPluginsRouter({ store })) });
  const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/plugins/policy`;
  const request = (headers = {}, body) => new Promise((resolve, reject) => {
    const req = http.request(url, { method: body ? 'PATCH' : 'GET',
      headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let text = ''; res.setEncoding('utf8'); res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, json: async () => JSON.parse(text) }));
    });
    req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
  });
  assert.equal((await (await request()).json()).canManage, true);
  for (const headers of [{ host: '192.168.1.5:8088', 'x-bb-auth': getDerivedAuthId() },
    { 'x-forwarded-host': 'remote.example', 'x-bb-auth': getDerivedAuthId() },
    { 'x-forwarded-for': '192.168.1.9', 'x-bb-auth': getDerivedAuthId() }]) {
    assert.equal((await (await request(headers)).json()).canManage, false);
    const response = await request(headers, { revision: 0, safeMode: true }); assert.equal(response.status, 403);
    assert.equal((await response.json()).code, 'PLUGIN_MANAGER_OWNER_ONLY');
  }
  assert.equal((await request({ origin: 'null' }, { revision: 0, safeMode: true })).status, 403);
  assert.equal((await request({}, { revision: 0, safeMode: true })).status, 200);
  assert.equal((await request({}, { revision: 0, safeMode: false })).status, 409);
  assert.equal(store.read().safeMode, true);
});
