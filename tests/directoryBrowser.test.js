import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import http from 'node:http';
import { canUseNativeDirectoryDialog, listLocalDirectories } from '../server/services/directoryBrowser.js';
import { stImportRouter } from '../server/routes/stImport.js';

function requestWithHeaders(url, method, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('directory dialog capabilities distinguish Termux and headless Linux from desktop hosts', () => {
  assert.equal(canUseNativeDirectoryDialog('android', {}), false);
  assert.equal(canUseNativeDirectoryDialog('linux', { TERMUX_VERSION: '0.118', DISPLAY: ':0' }), false);
  assert.equal(canUseNativeDirectoryDialog('linux', { PREFIX: '/data/data/com.termux/files/usr' }), false);
  assert.equal(canUseNativeDirectoryDialog('linux', {}), false);
  assert.equal(canUseNativeDirectoryDialog('linux', { DISPLAY: ':0' }), true);
  assert.equal(canUseNativeDirectoryDialog('linux', { WAYLAND_DISPLAY: 'wayland-0' }), true);
  assert.equal(canUseNativeDirectoryDialog('win32', {}), true);
  assert.equal(canUseNativeDirectoryDialog('darwin', {}), true);
});

test('directory listing supports navigation, hidden folders, Unicode and explicit path errors', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-directory-test-'));
  try {
    for (const name of ['Folder10', 'Folder2', '.hidden', 'Старая таверна']) {
      await fs.mkdir(path.join(root, name));
    }
    await fs.writeFile(path.join(root, 'settings.json'), '{}');
    const result = await listLocalDirectories(`"${root}"`);
    assert.equal(result.path, root);
    assert.equal(result.parentPath, path.dirname(root));
    assert.deepEqual(result.directories.map((entry) => entry.name), ['.hidden', 'Folder2', 'Folder10', 'Старая таверна']);
    assert.ok(result.directories.every((entry) => entry.path === path.join(root, entry.name)));
    const child = await listLocalDirectories(path.join(root, '.hidden'));
    assert.equal(child.parentPath, root);
    assert.deepEqual(child.directories, []);
    await assert.rejects(listLocalDirectories(path.join(root, 'missing')), /Directory not found/);
    await assert.rejects(listLocalDirectories(path.join(root, 'settings.json')), /not a directory/);
    await assert.rejects(listLocalDirectories('\0'), /Invalid directory/);
    await assert.rejects(listLocalDirectories({}), /Invalid directory/);
    assert.equal((await listLocalDirectories('~')).path, os.homedir());
    const filesystemRoot = path.parse(root).root;
    assert.equal((await listLocalDirectories(filesystemRoot)).parentPath, null);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('directory API serves local browsing and rejects LAN and forwarded clients', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/st-import', stImportRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/st-import`;
  try {
    const local = await fetch(`${base}/directories`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: os.homedir() }),
    });
    assert.equal(local.status, 200);
    assert.equal((await local.json()).directory.path, os.homedir());
    const state = await (await fetch(`${base}/state`)).json();
    assert.equal(state.canBrowseDirectory, true);
    assert.equal(state.canBrowseNative, canUseNativeDirectoryDialog());
    for (const headers of [{ Host: '192.168.1.50:8088' }, { 'X-Forwarded-For': '192.168.1.50' }]) {
      const remote = await requestWithHeaders(`${base}/directories`, 'POST', headers);
      assert.equal(remote.status, 403);
      const remoteState = (await requestWithHeaders(`${base}/state`, 'GET', headers)).body;
      assert.equal(remoteState.canBrowseDirectory, false);
      assert.equal(remoteState.persisted, null);
    }
    const invalid = await fetch(`${base}/directories`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"path":42}',
    });
    assert.equal(invalid.status, 400);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});