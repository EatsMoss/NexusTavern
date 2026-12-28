import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { parsePluginGithubSource, validatePluginGithubDestination, createPluginGithubSource } from '../server/services/pluginGithubSource.js';
import { createPluginPackageStore } from '../server/services/pluginPackageStore.js';
import { createPluginsRouter } from '../server/routes/plugins.js';
import { createApp } from '../server/app.js';
import { getDerivedAuthId } from '../server/utils/auth.js';
import { packageZip, packageManifest } from './pluginPackageHelpers.js';
import { PluginPackageError } from '../src/core/plugins/packageContracts.js';

const digest = (buffer) => createHash('sha256').update(buffer).digest('hex');
const release = (buffer, options = {}) => ({ id: 42, tag_name: 'v1.0.0', draft: false, prerelease: false,
  assets: [{ id: 7, name: 'plugin.zip', state: 'uploaded', size: buffer.length,
    browser_download_url: 'https://github.com/owner/plugin/releases/download/v1.0.0/plugin.zip', digest: `sha256:${digest(buffer)}` }], ...options });
function setup(t, transport) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-github-package-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const github = createPluginGithubSource({ transport });
  return { directory, github, store: createPluginPackageStore({ directory, github }) };
}
test('GitHub repository/release/asset links normalize to one public source', () => {
  for (const url of ['https://github.com/Owner/Plugin', 'https://github.com/Owner/Plugin.git', 'https://github.com/Owner/Plugin/releases/latest']) {
    assert.equal(parsePluginGithubSource(url).repository, 'owner/plugin');
  }
  assert.equal(parsePluginGithubSource('https://github.com/owner/plugin/releases/tag/v1.0.0').tag, 'v1.0.0');
  assert.equal(parsePluginGithubSource('https://github.com/owner/plugin/releases/download/v1.0.0/plugin.zip').asset, 'plugin.zip');
});
for (const url of ['http://github.com/owner/plugin', 'https://user:secret@github.com/owner/plugin', 'https://github.com.evil/owner/plugin',
  'https://github.com/owner/plugin?token=secret', 'https://github.com/owner/plugin#secret', 'https://github.com/owner/../plugin',
  'https://github.com/owner/plugin/archive/main.zip', 'https://github.com/owner/plugin/releases/tag/a%2fb', 'https://localhost/owner/plugin']) {
  test('invalid GitHub link is rejected: ' + url.replace('secret', '[redacted]'), () => assert.throws(() => parsePluginGithubSource(url), { code: 'PLUGIN_GITHUB_URL' }));
}
for (const [url, addresses] of [['https://evil.example/file.zip', ['8.8.8.8']], ['https://release-assets.githubusercontent.com/file', ['127.0.0.1']],
  ['https://api.github.com/repos/x', ['8.8.8.8', '192.168.1.1']], ['https://api.github.com/repos/x', ['::1']],
  ['https://api.github.com/repos/x', ['::ffff:127.0.0.1']], ['https://api.github.com:8443/repos/x', ['8.8.8.8']],
  ['https://secret@api.github.com/repos/x', ['8.8.8.8']], ['https://api.github.com/repos/x', []]]) {
  test('unsafe redirect or DNS destination fails before socket request: ' + url, () => assert.throws(() => validatePluginGithubDestination(url, addresses), { code: 'PLUGIN_GITHUB_DESTINATION' }));
}
test('public signed asset redirects accept query only on allowlisted HTTPS hosts with public DNS', () => {
  assert.equal(validatePluginGithubDestination('https://release-assets.githubusercontent.com/asset?signature=opaque', ['8.8.8.8']).hostname, 'release-assets.githubusercontent.com');
});
test('synthetic GitHub install preserves source; update retains ID and previews new permissions', async (t) => {
  let buffer = packageZip();
  const { store } = setup(t, { async request(url) { return url.includes('api.github.com') ? Buffer.from(JSON.stringify(release(buffer))) : buffer; } });
  const resolved = await store.resolveGithub('https://github.com/owner/plugin');
  const candidate = await store.reviewGithub(resolved.token, 7);
  const installed = await store.commit({ token: candidate.token, grants: [] });
  assert.equal(installed.origin.repository, 'owner/plugin'); assert.equal(installed.origin.releaseId, 42); assert.equal(installed.origin.assetId, 7);
  buffer = packageZip({ manifest: packageManifest({ version: '1.1.0', permissions: { required: [], optional: ['context.chat.read'] } }) });
  const updateSource = await store.resolveGithub(null, installed.id);
  const update = await store.reviewGithub(updateSource.token, 7);
  assert.equal(update.installedVersion, '1.0.0'); assert.equal(update.manifest.version, '1.1.0'); assert.deepEqual(update.newPermissions, ['context.chat.read']);
  assert.equal(store.list()[0].manifest.version, '1.0.0');
  await store.commit({ token: update.token, grants: [] }); assert.equal(store.list()[0].manifest.version, '1.1.0');
});
test('ambiguous/missing assets, wrong asset selection and corrupt digest fail without installation', async (t) => {
  const buffer = packageZip(); let metadata = release(buffer);
  const { store } = setup(t, { async request(url) { return url.includes('api.github.com') ? Buffer.from(JSON.stringify(metadata)) : buffer; } });
  metadata.assets.push({ ...metadata.assets[0], id: 8, name: 'another.zip', browser_download_url: 'https://github.com/owner/plugin/releases/download/v1.0.0/another.zip' });
  const resolved = await store.resolveGithub('https://github.com/owner/plugin'); assert.equal(resolved.assets.length, 2);
  await assert.rejects(store.reviewGithub(resolved.token, 100), { code: 'PLUGIN_GITHUB_AMBIGUOUS' });
  metadata = release(buffer, { assets: [] }); await assert.rejects(store.resolveGithub('https://github.com/owner/plugin'), { code: 'PLUGIN_GITHUB_MISSING' });
  metadata = release(buffer); metadata.assets[0].digest = `sha256:${'0'.repeat(64)}`;
  const corrupt = await store.resolveGithub('https://github.com/owner/plugin');
  await assert.rejects(store.reviewGithub(corrupt.token, 7), { code: 'PLUGIN_PACKAGE_INVALID' }); assert.equal(store.list().length, 0);
});
test('failed Github update preserves prior package and data across incompatibility/changed ID/rate limit/cancellation', async (t) => {
  let buffer = packageZip(); let error = null;
  const { store } = setup(t, { async request(url) { if (error) throw new PluginPackageError(error);
    return url.includes('api.github.com') ? Buffer.from(JSON.stringify(release(buffer))) : buffer; } });
  const source = await store.resolveGithub('https://github.com/owner/plugin'); const candidate = await store.reviewGithub(source.token, 7);
  const installed = await store.commit({ token: candidate.token, grants: [] });
  for (const [manifest, code] of [[packageManifest({ id: 'fixture.changed', version: '2.0.0' }), 'PLUGIN_PACKAGE_IDENTITY'],
    [packageManifest({ version: '2.0.0', permissions: { required: ['text.permanent'], optional: [] } }), 'PLUGIN_PACKAGE_UNSUPPORTED']]) {
    buffer = packageZip({ manifest }); const resolved = await store.resolveGithub(null, installed.id);
    await assert.rejects(store.reviewGithub(resolved.token, 7), { code });
  }
  for (const code of ['PLUGIN_GITHUB_RATE_LIMIT', 'PLUGIN_PACKAGE_CANCELLED', 'PLUGIN_PACKAGE_LIMIT', 'PLUGIN_GITHUB_DESTINATION']) {
    error = code; await assert.rejects(store.resolveGithub(null, installed.id), { code });
  }
  assert.equal(store.list()[0].manifest.version, '1.0.0'); assert.deepEqual(store.exportData(installed.id).data.values, {});
});
test('real HTTP installs locally; paired clients can list but cannot install/update/export/remove; static execution denied', async (t) => {
  const { store } = setup(t, { request() { throw new Error('No network'); } });
  const app = createApp({ configureRoutes: (application) => application.use('/api/plugins', createPluginsRouter({ packages: store })) });
  const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const request = (route, body, headers = {}, method = body ? 'POST' : 'GET') => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: server.address().port, path: route, method, agent: false,
      headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let text = ''; res.setEncoding('utf8'); res.on('data', (chunk) => { text += chunk; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
    }); req.on('error', (error) => reject(new Error(`${method} ${route}: ${error.code}`, { cause: error }))); req.end(body ? JSON.stringify(body) : undefined);
  });
  const paired = { host: '192.168.1.5:8088', 'x-bb-auth': getDerivedAuthId() };
  for (const route of ['/packages/review-local', '/packages/resolve-github', '/packages/review-github', '/packages/commit']) {
    assert.equal((await request('/api/plugins' + route, {}, paired)).status, 403);
  }
  const review = await request('/api/plugins/packages/review-local', { archive: packageZip().toString('base64') }); assert.equal(review.status, 200);
  const commit = await request('/api/plugins/packages/commit', { token: review.body.review.token, grants: [] }); assert.equal(commit.status, 200);
  assert.equal((await request('/api/plugins/packages', null, paired)).body.packages.length, 1);
  assert.equal((await request('/api/plugins/packages/fixture.package/data', null, paired)).status, 403);
  assert.equal((await request('/api/plugins/packages/fixture.package', { revision: 1, data: 'delete' }, paired, 'DELETE')).status, 403);
  assert.equal((await request('/api/plugins/packages/fixture.package/permissions', { revision: 1, grants: [] }, paired, 'PATCH')).status, 403);
  for (const [route, body] of [['runtime', { digest: commit.body.package.digest }], ['runtime/close', { token: 'unknown' }],
    ['storage', { token: 'unknown', operation: 'read', key: 'notes' }]]) {
    assert.equal((await request(`/api/plugins/packages/fixture.package/${route}`, body, paired)).status, 403);
  }
  const runtime = await request('/api/plugins/packages/fixture.package/runtime', { digest: commit.body.package.digest });
  assert.equal(runtime.status, 200);
  assert.equal((await request('/api/plugins/packages/fixture.package/runtime/close', { token: runtime.body.token })).status, 200);
  assert.equal((await request('/user-data/.nexustavern/plugins/packages/fixture.package.json')).status, 403);
});
