import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { DEFAULT_USER_DIR, NEXUSTAVERN_SESSION_FILE, NEXUSTAVERN_CUSTOMIZATION_FILE } from '../server/utils/paths.js';
import { systemRouter } from '../server/routes/system.js';
import { chatsRouter } from '../server/routes/chats.js';
import { apiHubRouter } from '../server/routes/apiHub.js';
import { worldsRouter } from '../server/routes/worlds.js';
import { customizationRouter } from '../server/routes/customization.js';
import { createComfyRouter } from '../server/routes/comfyui.js';
import { API_HUB_FILE_PATH } from '../server/services/apiHubStore.js';
import { cancelScheduledPersistentIndexSave } from '../server/services/cardStore.js';
import { cleanupGenerationSession } from '../server/services/generationSessionHub.js';

after(() => cancelScheduledPersistentIndexSave());

test('real storage routes return sanitized 409 diagnostics and never overwrite damaged files', { timeout: 15000 }, async (t) => {
  const app = express();
  app.use(express.json());
  app.use('/system', systemRouter);
  app.use('/chats', chatsRouter);
  app.use('/hub', apiHubRouter);
  app.use('/worlds', worldsRouter);
  app.use('/customization', customizationRouter);
  app.use('/comfyui', createComfyRouter());
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  const root = `http://127.0.0.1:${server.address().port}`;
  const broken = '{private-storage-canary';
  const file = path.join(DEFAULT_USER_DIR, 'chats/HttpBroken/chat.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const brokenChat = '{"chat_metadata":{}}\n{"mes":"valid"}\nprivate-storage-canary\n';
  fs.writeFileSync(file, brokenChat);
  for (const [filename, url, method, body, original, line] of [
    [NEXUSTAVERN_SESSION_FILE, '/system/session', 'GET', null, broken],
    [NEXUSTAVERN_SESSION_FILE, '/system/session', 'PUT', { onboardingDismissed: true }, broken],
    [API_HUB_FILE_PATH, '/hub/settings', 'PATCH', { autoSwitchKeys: false }, broken],
    [NEXUSTAVERN_CUSTOMIZATION_FILE, '/customization', 'PUT', {}, broken],
    [path.join(DEFAULT_USER_DIR, '.nexustavern/comfyui.json'), '/comfyui', 'PUT', { enabled: true }, broken],
    [path.join(DEFAULT_USER_DIR, 'worlds/HttpBroken.json'), '/worlds/HttpBroken', 'GET', null, broken],
    [file, '/chats/HttpBroken/metadata', 'PATCH', { file: 'chat.jsonl', metadata: { title: 'New' } }, brokenChat, 3],
    [file, '/chats/HttpBroken/messages/0', 'PATCH', { file: 'chat.jsonl', mes: 'New' }, brokenChat, 3],
  ]) {
    fs.writeFileSync(filename, original);
    const response = await fetch(root + url, { method, ...(body ? {
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    } : {}) });
    assert.equal(response.status, 409, url);
    assert.match(response.headers.get('content-type'), /application\/json/);
    const result = await response.json();
    assert.equal(result.ok, false);
    assert.equal(result.code, 'STORED_DATA_INVALID');
    assert.equal(result.line, line);
    assert.equal(JSON.stringify(result).includes('private-storage-canary'), false);
    assert.equal(fs.readFileSync(filename, 'utf8'), original);
  }
  fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify({ version: 3, activeConnectionId: 'synthetic',
    activeModelId: 'fixture-model', connections: [{ id: 'synthetic', name: 'Synthetic', type: 'custom_endpoint',
      endpointMode: 'direct', baseUrl: 'http://127.0.0.1:1/v1', keys: [],
      customModels: [{ id: 'fixture-model', name: 'Fixture' }] }] }));
  fs.writeFileSync(NEXUSTAVERN_SESSION_FILE, '{"version":3}');
  fs.writeFileSync(NEXUSTAVERN_CUSTOMIZATION_FILE, '{}');
  fs.writeFileSync(path.join(DEFAULT_USER_DIR, '.nexustavern/comfyui.json'), '{}');
  for (const mode of ['swipe', 'reply']) {
    t.after(() => cleanupGenerationSession(`synthetic-corrupt-chat-${mode}`));
    const stream = await fetch(root + '/hub/generate', { method: 'POST', headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ requestId: `synthetic-corrupt-chat-${mode}`, characterAvatar: 'HttpBroken', chatFileName: 'chat.jsonl', mode }) });
    assert.match(stream.headers.get('content-type'), /text\/event-stream/);
    const events = await stream.text();
    assert.match(events, /"type":"error"/);
    assert.match(events, /"code":"STORED_DATA_INVALID"/);
    assert.match(events, /"line":3/);
    assert.equal(events.includes('private-storage-canary'), false);
    assert.equal(fs.readFileSync(file, 'utf8'), brokenChat);
  }
});