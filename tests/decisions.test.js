import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const questions = {
  red: { type: 'noul', instructions: 'Is the cup red?' },
  material: { type: 'choice', criteria: { wood: 'Wood', glass: 'Glass' } },
  wear: { type: 'score', criteria: ['New', 'Used'] },
};
const image = {
  type: 'image', mimeType: 'image/png',
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk' +
    '+A8AAQUBAScY42YAAAAASUVORK5CYII=',
};
const input = [{ type: 'text', text: 'Private description' }, image];
const paths = {
  typesafe: '/typesafe',
  gemini: '/hub/decisions/gemini',
  openai: '/hub/decisions/openai',
};
const connections = '/hub/decisions/connections';

async function listen(app, t) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

async function fixture(t, { failure, legacy, secrets } = {}) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-decisions-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  await fs.cp(path.join(root, 'server'), path.join(temp, 'server'), {
    recursive: true,
  });
  await Promise.all(['src', 'node_modules'].map((name) => fs.symlink(
    path.join(root, name), path.join(temp, name), 'dir',
  )));
  await fs.copyFile(path.join(root, 'package.json'),
    path.join(temp, 'package.json'));
  const user = path.join(temp, 'data', 'default-user');
  const meta = path.join(user, '.nexustavern');
  await fs.mkdir(meta, { recursive: true });
  const storePath = path.join(meta, 'api-hub.json');
  const secretsPath = path.join(user, 'secrets.json');
  if (legacy) await fs.writeFile(storePath, JSON.stringify(legacy));
  if (secrets) await fs.writeFile(secretsPath, JSON.stringify(secrets));
  const load = (file) => import(pathToFileURL(path.join(temp, 'server', file)));
  const [{ decisionRouter, decisionSettings }, serviceModule, logger, store] =
    await Promise.all([
      load('routes/decisions.js'),
      load('services/decisions.js'),
      load('services/consoleLogger.js'),
      load('services/apiHubStore.js'),
    ]);

  const calls = [];
  const service = express();
  service.use(express.json());
  service.use((req, res) => {
    calls.push({ method: req.method, path: req.path, headers: req.headers,
      body: req.body });
    if (failure) return res.status(failure).send(req.headers.authorization);
    res.json({ models: [], data: [], answers: [] });
  });
  const baseURL = `${await listen(service, t)}/root`;
  const config = { baseURL, apiKey: 'test-token', defaultModel: 'local-test' };
  const app = express();
  app.use(express.json());
  app.use('/typesafe', decisionSettings('typesafe'));
  app.use('/hub', decisionRouter());
  const url = await listen(app, t);
  const send = (route, body, method = 'POST') => fetch(url + route, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
  const create = async (provider, name, overrides = {}) => {
    const response = await send(connections, {
      provider, name, ...config, ...overrides,
    });
    assert.equal(response.status, 200);
    const state = await response.json();
    const connection = state.decisionConnections.find((item) => item.name === name);
    assert.ok(connection);
    return { id: connection.id, state };
  };
  return { calls, config, send, create, store, storePath, secretsPath,
    decide: serviceModule.decide, subscribe: logger.subscribeConsoleLogs };
}

for (const [provider, route] of Object.entries(paths)) {
  test(`${provider}: legacy settings retain their status format`, async (t) => {
    const { calls, config, send } = await fixture(t);
    const { baseURL, apiKey, defaultModel } = config;
    assert.equal((await send(`${route}/models`, { baseURL, apiKey })).status, 200);
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].path, provider === 'gemini'
      ? '/root/v1beta/models' : '/root/v1/models');
    const status = { baseURL, defaultModel, hasKey: true };
    const saved = await send(`${route}/config`, config, 'PUT');
    assert.deepEqual(await saved.json(), status);
    const current = await send(`${route}/status`, undefined, 'GET');
    assert.deepEqual(await current.json(), status);
    const deleted = await send(`${route}/config`, undefined, 'DELETE');
    assert.deepEqual(await deleted.json(), {
      baseURL: '', defaultModel: '', hasKey: false,
    });
  });

  test(`${provider}: use only the saved target for outbound requests`, async (t) => {
    const { calls, create, send } = await fixture(t);
    const { id } = await create(provider, provider, {
      apiKey: `secret-${provider}`, defaultModel: provider,
    });
    const response = await send('/hub/decide', {
      connectionId: id, provider, input, questions, model: 'override',
      apiKey: 'override', baseURL: 'http://invalid.invalid',
    });
    assert.equal(response.status, 200);
    assert.equal(calls.length, 1);
    const [{ method, path: target, headers, body }] = calls;
    assert.equal(method, 'POST');
    assert.equal(body.model, provider);
    if (provider === 'gemini') {
      assert.equal(headers['x-goog-api-key'], 'secret-gemini');
      assert.equal(headers.authorization, undefined);
      assert.equal(target, '/root/v1beta/decisions');
      assert.deepEqual(body.input, [input[0], {
        type: 'image', mime_type: image.mimeType, data: image.data,
      }]);
      assert.deepEqual(body.questions, questions);
    } else {
      assert.equal(headers.authorization, `Bearer secret-${provider}`);
      assert.equal(headers['x-goog-api-key'], undefined);
      if (provider === 'typesafe') {
        assert.equal(target, '/root/v1/systemone');
        assert.equal(headers['typesafe-danger-zone-images'], 'true');
        assert.equal(body.state[0], input[0].text);
        assert.equal(body.assets[body.state[1]].data_base64, image.data);
        assert.deepEqual(body.questions, questions);
      } else {
        assert.equal(target, '/root/v1/decisions');
        assert.equal(body.input[0].content[1].image_url,
          `data:image/png;base64,${image.data}`);
        assert.equal(body.questions[0].type, 'predicate');
        assert.equal(body.questions[1].choices[0].value, 'wood');
        assert.equal(body.questions[2].levels[1].description, 'Used');
      }
    }
  });
}

test('isolate duplicate connections, selection, credentials, and chat state', async (t) => {
  const { calls, config, create, send, store, secretsPath } = await fixture(t);
  const chat = await store.createHubConnection({
    type: 'custom_endpoint', name: 'Chat', baseUrl: config.baseURL,
    apiKey: 'chat-secret', autoFetch: false,
  });
  const before = store.readApiHubStore();
  const first = await create('typesafe', 'First', {
    apiKey: 'first-secret', defaultModel: 'first-model',
  });
  const second = await create('typesafe', 'Second', {
    apiKey: 'second-secret', defaultModel: 'second-model',
  });
  assert.notEqual(first.id, second.id);
  assert.equal(first.state.activeDecisionConnectionId, first.id);
  assert.equal(second.state.activeDecisionConnectionId, first.id);
  assert.equal(second.state.decisionConnections.length, 2);
  assert.ok(!JSON.stringify(second.state).includes('secret'));
  const selected = await send('/hub/decisions/select', {
    connectionId: second.id,
  });
  assert.equal(selected.status, 200);
  assert.equal((await selected.json()).activeDecisionConnectionId, second.id);
  const current = await send(`${connections}/${second.id}`, undefined, 'GET');
  assert.equal(current.status, 200);
  const status = await current.json();
  assert.equal(status.hasKey, true);
  assert.ok(!JSON.stringify(status).includes('second-secret'));
  const submit = (body = {}) => send('/hub/decide', {
    input, questions, ...body,
  });
  assert.equal((await submit()).status, 200);
  assert.equal(calls.at(-1).headers.authorization, 'Bearer second-secret');
  assert.equal(calls.at(-1).body.model, 'second-model');
  assert.equal((await submit({ connectionId: first.id })).status, 200);
  assert.equal(calls.at(-1).headers.authorization, 'Bearer first-secret');
  assert.equal(calls.at(-1).body.model, 'first-model');
  const discovery = await send('/hub/decisions/models', {
    connectionId: first.id, provider: 'typesafe', baseURL: config.baseURL,
  });
  assert.equal(discovery.status, 200);
  assert.equal(calls.at(-1).headers.authorization, 'Bearer first-secret');
  const override = await send('/hub/decisions/models', {
    connectionId: first.id, provider: 'typesafe', baseURL: config.baseURL,
    apiKey: 'discovery-secret',
  });
  assert.equal(override.status, 200);
  assert.equal(calls.at(-1).headers.authorization, 'Bearer discovery-secret');
  assert.equal((await submit({ connectionId: first.id })).status, 200);
  assert.equal(calls.at(-1).headers.authorization, 'Bearer first-secret');
  const updated = await send(`${connections}/${first.id}`, {
    provider: 'typesafe', name: 'Renamed', ...config,
    apiKey: 'replacement-secret', defaultModel: 'replacement-model',
  }, 'PUT');
  assert.equal(updated.status, 200);
  const updatedState = await updated.json();
  assert.equal(updatedState.activeDecisionConnectionId, second.id);
  assert.equal(updatedState.decisionConnections.find((item) => item.id === first.id).name,
    'Renamed');
  const rawSecrets = JSON.parse(await fs.readFile(secretsPath, 'utf8'));
  assert.ok(!Object.values(rawSecrets).includes('first-secret'));
  assert.ok(Object.values(rawSecrets).includes('second-secret'));
  assert.equal((await submit({ connectionId: first.id })).status, 200);
  assert.equal(calls.at(-1).headers.authorization, 'Bearer replacement-secret');
  const removed = await send(`${connections}/${second.id}`, undefined, 'DELETE');
  assert.equal(removed.status, 200);
  const remaining = await removed.json();
  assert.equal(remaining.activeDecisionConnectionId, '');
  assert.deepEqual(remaining.decisionConnections.map((item) => item.id), [first.id]);
  const afterSecrets = JSON.parse(await fs.readFile(secretsPath, 'utf8'));
  assert.ok(!Object.values(afterSecrets).includes('second-secret'));
  assert.ok(Object.values(afterSecrets).includes('replacement-secret'));
  assert.ok(Object.values(afterSecrets).includes('chat-secret'));
  const after = store.readApiHubStore();
  assert.equal(after.activeConnectionId, before.activeConnectionId);
  assert.equal(after.activeModelId, before.activeModelId);
  assert.deepEqual(after.connections, before.connections);
  assert.ok(after.connections.some((item) => item.id === chat.createdId));
  await store.updateHubConnection(chat.createdId, { name: 'Renamed Chat' });
  const afterChatEdit = store.readApiHubStore();
  assert.deepEqual(afterChatEdit.decisionConnections, after.decisionConnections);
  assert.equal(afterChatEdit.activeDecisionConnectionId,
    after.activeDecisionConnectionId);
});

test('reject ambiguous legacy access, unknown IDs, and provider mismatches', async (t) => {
  const { calls, config, create, send } = await fixture(t);
  const first = await create('typesafe', 'First');
  await create('typesafe', 'Second', { apiKey: 'second-secret' });
  for (const [route, body, method] of [
    ['/typesafe/status', undefined, 'GET'],
    ['/typesafe/config', config, 'PUT'],
    ['/typesafe/config', undefined, 'DELETE'],
    ['/typesafe/models', config, 'POST'],
    ['/hub/decide', { provider: 'typesafe', input, questions }, 'POST'],
  ]) {
    assert.equal((await send(route, body, method)).status, 409, route);
  }
  for (const [route, body, method] of [
    [`${connections}/missing`, undefined, 'GET'],
    [`${connections}/missing`, config, 'PUT'],
    [`${connections}/missing`, undefined, 'DELETE'],
    ['/hub/decisions/select', { connectionId: 'missing' }, 'POST'],
    ['/hub/decisions/models', {
      connectionId: 'missing', provider: 'typesafe', ...config,
    }, 'POST'],
    ['/hub/decide', { connectionId: 'missing', input, questions }, 'POST'],
  ]) {
    assert.equal((await send(route, body, method)).status, 404, route);
  }
  for (const [route, body, method] of [
    [`${connections}/${first.id}`, {
      ...config, provider: 'openai', name: 'First',
    }, 'PUT'],
    ['/hub/decisions/models', {
      ...config, connectionId: first.id, provider: 'openai',
    }, 'POST'],
    ['/hub/decide', {
      connectionId: first.id, provider: 'openai', input, questions,
    }, 'POST'],
  ]) {
    assert.equal((await send(route, body, method)).status, 400, route);
  }
  assert.deepEqual(calls, []);
});

test('migrate legacy targets and retain their credentials and chat state', async (t) => {
  const legacy = {
    version: 2, activeConnectionId: 'chat', activeModelId: 'chat-model',
    connections: [{ id: 'chat', type: 'custom_endpoint', name: 'Chat',
      baseUrl: 'https://chat.example', keys: [] }],
    typeSafe: { baseURL: 'https://decision.example/', defaultModel: 'old-model',
      secretKey: 'api_key_typesafe_old' },
    decisionTargets: { openai: {
      baseURL: 'https://openai.example/', defaultModel: 'openai-model',
      secretKey: 'api_key_decision_openai_old',
    } },
  };
  const { send, store, storePath } = await fixture(t, {
    legacy,
    secrets: { api_key_typesafe_old: 'old-secret',
      api_key_decision_openai_old: 'openai-secret' },
  });
  const migrated = store.readApiHubStore();
  assert.equal(migrated.activeConnectionId, 'chat');
  assert.equal(migrated.activeModelId, 'chat-model');
  assert.equal(migrated.decisionConnections.length, 2);
  assert.equal(migrated.activeDecisionConnectionId, '');
  const target = migrated.decisionConnections.find((item) => item.provider === 'typesafe');
  assert.deepEqual(store.readDecisionTarget(target.id), {
    id: target.id, provider: 'typesafe', name: target.name,
    baseURL: 'https://decision.example/', apiKey: 'old-secret',
    defaultModel: 'old-model',
  });
  assert.equal(store.readApiHubStore().decisionConnections[0].id,
    migrated.decisionConnections[0].id);
  const selected = await send('/hub/decisions/select', { connectionId: target.id });
  assert.equal(selected.status, 200);
  const persisted = JSON.parse(await fs.readFile(storePath, 'utf8'));
  assert.equal(persisted.activeConnectionId, 'chat');
  assert.equal(persisted.activeModelId, 'chat-model');
  assert.equal(persisted.activeDecisionConnectionId, target.id);
  assert.equal(persisted.typeSafe, undefined);
  assert.equal(persisted.decisionTargets, undefined);
  assert.ok(!JSON.stringify(persisted).includes('old-secret'));
});

test('cancel the saved upstream request on abort', { timeout: 5000 }, async (t) => {
  const { create, decide } = await fixture(t);
  const service = express();
  const started = Promise.withResolvers();
  service.post('/v1/systemone', (_req, res) => {
    started.resolve({ closed: once(res, 'close') });
  });
  const baseURL = await listen(service, t);
  const { id } = await create('typesafe', 'Abort', { baseURL });
  const controller = new AbortController();
  const result = decide({ connectionId: id, input, questions }, controller.signal);
  const { closed } = await started.promise;
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  await closed;
});

test('list arbitrary model IDs and follow provider pagination', async (t) => {
  const { send } = await fixture(t);
  const service = express();
  const queries = [];
  const token = 'next+page&key=value';
  service.get('/v1beta/models', (req, res) => {
    queries.push({ ...req.query });
    res.json(queries.length === 1
      ? { models: [{ name: 'models/alpha' }], nextPageToken: token }
      : { models: [{ name: 'models/beta' }] });
  });
  service.get('/v1/models', (_req, res) => res.json({ data: [{ id: 'local' }] }));
  const baseURL = await listen(service, t);
  for (const [provider, models] of [
    ['gemini', ['alpha', 'beta']], ['openai', ['local']],
  ]) {
    const result = await send('/hub/decisions/models', {
      provider, baseURL, apiKey: 'test',
    });
    assert.deepEqual(await result.json(), { models });
  }
  assert.deepEqual(queries, [{}, { pageToken: token }]);
});

test('forward questions and criteria without provider count caps', async (t) => {
  const { calls, create, send } = await fixture(t);
  const criteria = Array.from({ length: 11 }, (_, i) => String(i));
  const batch = {
    score: { type: 'score', criteria },
    ...Object.fromEntries(Array.from({ length: 400 }, (_, i) =>
      [`item${i}`, questions.red])),
  };
  const { id } = await create('openai', 'Local');
  const result = await send('/hub/decide', {
    connectionId: id, input: 'test', questions: batch,
  });
  assert.equal(result.status, 200);
  assert.equal(calls[0].body.questions.length, Object.keys(batch).length);
  assert.equal(calls[0].body.questions[0].levels.length, criteria.length);
});

test('preserve media order and reject unsupported blocks before I/O', async (t) => {
  const { calls, create, send } = await fixture(t);
  const json = { type: 'json', value: { color: 'red' } };
  const media = [
    { type: 'audio', mimeType: 'audio/wav', data: 'UklGRgAAAABXQVZF' },
    { type: 'video', mimeType: 'video/mp4', data: 'AAAAGGZ0eXBpc29tAAAAAGlzb21tcDQy' },
    { type: 'document', mimeType: 'application/pdf', data: 'JVBERi0=' },
  ];
  for (const provider of Object.keys(paths)) {
    const { id } = await create(provider, provider);
    const gemini = provider === 'gemini';
    const submit = (blocks) => send('/hub/decide', {
      connectionId: id, questions, input: [input[0], ...blocks],
    });
    assert.equal((await submit(gemini ? [json] : media)).status, 400);
    assert.equal((await submit(gemini ? media : [json])).status, 200);
  }
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0].body.state, [input[0].text, json.value]);
  assert.equal(calls[0].headers['typesafe-danger-zone-images'], undefined);
  assert.deepEqual(calls[1].body.input.slice(1), media.map((block) => ({
    type: block.type, mime_type: block.mimeType, data: block.data,
  })));
  assert.deepEqual(calls[2].body.input[0].content[1], {
    type: 'input_json', data: json.value,
  });
});

test('reject invalid settings and requests before network access', async (t) => {
  const { calls, config, create, send } = await fixture(t);
  assert.equal((await send('/hub/decide', { input, questions })).status, 400);
  for (const patch of [
    { baseURL: '' }, { baseURL: 'file:///tmp' }, { apiKey: '' },
    { defaultModel: ' ' }, { baseURL: `${config.baseURL}?key=x` },
  ]) {
    const res = await send(connections, {
      provider: 'typesafe', name: 'Invalid', ...config, ...patch,
    });
    assert.equal(res.status, 400);
  }
  const { id } = await create('typesafe', 'Valid');
  assert.equal((await send('/hub/decisions/models', {
    connectionId: id, provider: 'typesafe', baseURL: `${config.baseURL}/other`,
  })).status, 400);
  for (const patch of [
    { questions: {} }, { questions: { cup: { type: 'box' } } },
    { provider: 'constructor' }, { input: [] },
    { input: [{ type: 'image', uri: 'https://example.org' }] },
    { input: [{ ...image, mimeType: 'image/jpeg' }] },
    { input: [{ ...image, data: 'bm90IGFuIGltYWdl', name: 'photo.png' }] },
    { input: [{ type: 'document', mimeType: 'application/pdf', data: 'JVBERi0=' }] },
  ]) {
    const response = await send('/hub/decide', {
      connectionId: id, input, questions, ...patch,
    });
    assert.equal(response.status, 400);
  }
  assert.deepEqual(calls, []);
});

test('log failures once without credentials or private input', async (t) => {
  const { calls, config, create, send, subscribe } = await fixture(t, {
    failure: 401,
  });
  const entries = [];
  t.after(subscribe(({ entry }) => {
    if (entry?.scope === 'TypeSafe') entries.push(entry);
  }));
  const { id } = await create('typesafe', 'Logging');
  await send('/hub/decisions/models', {
    connectionId: id, provider: 'typesafe', baseURL: config.baseURL,
  });
  await send('/hub/decide', { connectionId: id, input, questions });
  assert.equal(calls.length, 2);
  assert.equal(entries.length, 2);
  assert.match(entries[0].title, /model discovery/i);
  assert.match(entries[1].title, /SystemOne/);
  for (const entry of entries) {
    assert.equal(entry.level, 'error');
    assert.match(entry.summary, /HTTP 401/);
    assert.ok(!JSON.stringify(entry).includes(config.apiKey));
    assert.ok(!JSON.stringify(entry).includes(input[0].text));
  }
});
