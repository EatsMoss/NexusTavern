import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { Router } from 'express';
import { decisionLogView } from '../src/core/api/decisionContract.js';
import {
  formatEntryForClipboard, matchesConsoleQuery,
} from '../src/ui/organisms/ConsoleDrawer/consoleFormatters.js';
import { isolateServer, listen, mountApi } from './serverFixture.js';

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
  typesafe: '/typesafe', gemini: '/hub/decisions/gemini', openai: '/hub/decisions/openai',
};
const connections = '/hub/decisions/connections';
const models = '/hub/decisions/models';
const select = '/hub/decisions/select';
const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));

async function fixture(t, { failure, legacy, secrets, routes } = {}) {
  const { temp, load } = await isolateServer(t);
  const user = path.join(temp, 'data/default-user');
  const meta = path.join(user, '.nexustavern');
  await fs.mkdir(meta, { recursive: true });
  const storePath = path.join(meta, 'api-hub.json');
  const secretsPath = path.join(user, 'secrets.json');
  if (legacy) await fs.writeFile(storePath, JSON.stringify(legacy));
  if (secrets) await fs.writeFile(secretsPath, JSON.stringify(secrets));

  const [api, service, logger, store, session] = await load(
    'routes/decisions.js', 'services/decisions.js',
    'services/consoleLogger.js', 'services/apiHubStore.js',
    'services/sessionStore.js',
  );
  const calls = [];
  function upstream({ method, path, headers, body }, res) {
    calls.push({ method, path, headers, body });
    if (failure) return res.status(failure).send(headers.authorization);
    res.json({ models: [], data: [], answers: [] });
  }
  const origin = await listen(t, routes ? { '/root': routes } : { '/': upstream });
  const baseURL = `${origin}/root`;
  const config = { baseURL, apiKey: 'test-token', defaultModel: 'local-test' };
  const send = await mountApi(t, {
    '/typesafe': api.decisionSettings('typesafe'), '/hub': api.decisionRouter(),
  });
  const submit = (body, status) => send('POST', '/hub/decide', { input, questions, ...body }, status);
  async function create(provider, name, overrides) {
    const state = await send('POST', connections, { provider, name, ...config, ...overrides });
    const connection = state.decisionConnections.find((item) => item.name === name);
    assert.ok(connection);
    return { id: connection.id, state };
  }
  return { calls, config, send, create, submit, store, storePath, secretsPath,
    decide: service.decide, subscribe: logger.subscribeConsoleLogs, session };
}

for (const [provider, route] of Object.entries(paths)) {
  test(`${provider}: legacy settings retain their status format`, async (t) => {
    const { calls, config, send } = await fixture(t);
    const { baseURL, apiKey, defaultModel } = config;
    await send('POST', `${route}/models`, { baseURL, apiKey });
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].path, provider === 'gemini' ? '/root/v1beta/models' : '/root/v1/models');
    const status = { baseURL, defaultModel, hasKey: true };
    assert.deepEqual(await send('PUT', `${route}/config`, config), status);
    assert.deepEqual(await send('GET', `${route}/status`), status);
    assert.deepEqual(await send('DELETE', `${route}/config`), {
      baseURL: '', defaultModel: '', hasKey: false,
    });
  });

  test(`${provider}: use only the saved target for outbound requests`, async (t) => {
    const { calls, create, submit } = await fixture(t);
    const apiKey = `secret-${provider}`;
    const { id } = await create(provider, provider, { apiKey, defaultModel: provider });
    await submit({ connectionId: id, provider, model: 'override',
      apiKey: 'override', baseURL: 'http://invalid.invalid' });
    assert.equal(calls.length, 1);
    const [{ method, path, headers, body }] = calls;
    assert.equal(method, 'POST');
    assert.equal(body.model, provider);
    const gemini = provider === 'gemini';
    assert.equal(headers['x-goog-api-key'], gemini ? apiKey : undefined);
    assert.equal(headers.authorization, gemini ? undefined : `Bearer ${apiKey}`);
    if (provider !== 'openai') assert.deepEqual(body.questions, questions);
    if (gemini) {
      assert.equal(path, '/root/v1beta/decisions');
      assert.deepEqual(body.input, [input[0], {
        type: 'image', mime_type: image.mimeType, data: image.data,
      }]);
    } else if (provider === 'typesafe') {
      assert.equal(path, '/root/v1/systemone');
      assert.equal(headers['typesafe-danger-zone-images'], 'true');
      assert.equal(body.state[0], input[0].text);
      assert.equal(body.assets[body.state[1]].data_base64, image.data);
    } else {
      assert.equal(path, '/root/v1/decisions');
      assert.equal(body.input[0].content[1].image_url, `data:image/png;base64,${image.data}`);
      assert.equal(body.questions[0].type, 'predicate');
      assert.equal(body.questions[1].choices[0].value, 'wood');
      assert.equal(body.questions[2].levels[1].description, 'Used');
    }
  });
}

const values = { q1: 0.75, q2: 'glass', q3: 0 };
const toolName = 'submit_decisions';
const toolCall = (args) => ({
  type: 'function', function: { name: toolName, arguments: JSON.stringify(args) },
});
const completion = (...calls) => ({
  choices: [{ message: { tool_calls: calls } }],
});

async function chatFixture(t, respond) {
  const routes = Router().use(respond);
  const env = await fixture(t, { routes, secrets: { chatKey: 'chat-secret' } });
  const chats = ['openai', 'anthropic', 'gemini'].map((protocol) => ({
    id: protocol, type: 'custom_endpoint', name: protocol, endpointMode: 'direct',
    baseUrl: env.config.baseURL, keys: [{ id: 'key', secretKey: 'chatKey' }],
    catalogModels: [{ id: `${protocol}-model`, protocol }],
  }));
  await fs.writeFile(env.storePath, JSON.stringify({
    version: 2, connections: chats,
    activeConnectionId: 'openai', activeModelId: 'openai-model',
  }));
  await env.session.saveSession({ presetDraft: {
    category: 'openai', presetName: 'Default',
    data: { custom_include_headers: 'X-Test-Header: private-draft' },
  } });
  const state = await env.send('POST', connections, { provider: 'chat' });
  return { ...env, id: state.activeDecisionConnectionId };
}

test('log decision content and link normalized answers to the request', async (t) => {
  const routes = Router().post('/v1/systemone', (_req, res) => res.json({
    answers: {
      red: { type: 'noul', noul: 0.8 },
      material: { type: 'choice', choice: 'glass', confidence: 0.9 },
      wear: { type: 'score', score: 0 },
    },
  }));
  const { create, submit, subscribe, config } = await fixture(t, { routes });
  const { id } = await create('typesafe', 'Review');
  const terminal = t.mock.method(console, 'log', () => {});
  const events = [];
  t.after(subscribe((event) => events.push(event)));
  const json = { type: 'json', value: { count: 1, apiKey: 'secret-field' } };
  const result = await submit({ connectionId: id, input: [...input, json] });

  assert.deepEqual(events.map(({ type }) => type), ['entry', 'update', 'entry']);
  const [request, update, output] = events.map(({ entry }) => entry);
  assert.equal(request.category, 'prompt');
  assert.equal(request.details.status, 'in_progress');
  assert.equal(request.details.connectionName, 'Review');
  assert.equal(request.details.requestedModel, 'local-test');
  assert.equal(update.id, request.id);
  assert.equal(update.details.status, 'finished');
  assert.equal(output.category, 'output');
  assert.equal(output.details.requestId, request.id);
  assert.ok(output.details.durationMs >= 0);
  assert.deepEqual(output.details.decision, result);
  assert.ok(matchesConsoleQuery(request, 'is the cup red'));
  assert.ok(matchesConsoleQuery(output, 'glass'));

  const printed = terminal.mock.calls.map(({ arguments: [line] }) =>
    stripVTControlCharacters(line));
  const prompt = printed.find((line) => line.includes('[DECISION]'));
  const response = printed.find((line) => line.includes('[OUTPUT]'));
  const endpoint = `Endpoint: POST ${config.baseURL}/v1/systemone (typesafe)`;
  assert.ok(prompt.includes(endpoint));
  assert.match(prompt, /┌── #0 \[STATE\].*\n {2}│ Private description/);
  assert.match(prompt, /┌── #1 \[QUESTION red \(noul\)\].*\n {2}│ Is the cup red/);
  assert.match(prompt, /Requested model: local-test/);
  assert.match(prompt, /Responded model: \(pending\.\.\.\)/);
  assert.match(response, /Metrics : Status=finished • Duration=\d+ms • Answers=3/);
  assert.match(response, /┌── \[DECISION ANSWERS\]\n {2}│ red \(noul\): 0.8/);
  assert.match(response, /material \(choice\): glass\n {2}│ {3}Confidence: 0.9/);
  assert.match(response, /wear \(score\): 0/);
  assert.doesNotMatch(printed.join('\n'), /test-token|secret-field|iVBORw0KGgo|undefined/);
  assert.deepEqual(decisionLogView(request.details).messages.map((m) => m.wireRole),
    ['state', 'question', 'question', 'question']);
  assert.equal(request.details.messages, undefined);

  const copy = formatEntryForClipboard(update);
  assert.ok(copy.includes(endpoint));
  assert.match(copy, /decision request finished/);
  assert.match(copy, /State\nPrivate description\n\[image\/png\]/);
  assert.match(copy, /"count": 1/);
  assert.match(copy, /Questions\nred \(noul\)\nIs the cup red/);
  assert.ok(copy.includes('Criteria:\n  wood: Wood\n  glass: Glass'));
  assert.ok(copy.includes('0: New\n  1: Used'));
  assert.match(formatEntryForClipboard(output), /Answers\n[\s\S]*"confidence": 0.9/);
  assert.doesNotMatch(JSON.stringify(events), /test-token|secret-field|iVBORw0KGgo/);
});

test('follow the selected chat and validate one tool call per request', async (t) => {
  const calls = [];
  const parts = [{ functionCall: { name: toolName, args: values } }];
  const content = [{ type: 'tool_use', name: toolName, input: values }];
  const env = await chatFixture(t, ({ path, headers, body }, res) => {
    calls.push({ path, headers, body });
    if (body.contents) return res.json({ candidates: [{ content: { parts } }] });
    if (body.model === 'anthropic-model') return res.json({ content });
    res.json(completion(toolCall(values)));
  });
  const { send, submit, store, secretsPath, id, subscribe } = env;
  const logs = [];
  t.after(subscribe(({ entry }) => {
    if (entry.details?.mode === 'decision') logs.push(entry);
  }));
  const status = await send('GET', `${connections}/${id}`);
  assert.equal(status.chatConnectionId, '');
  assert.equal(status.defaultModel, '');
  assert.deepEqual(await readJson(secretsPath), { chatKey: 'chat-secret' });
  for (const [provider, path] of [
    ['openai', '/chat/completions'], ['anthropic', '/v1/messages'],
    ['gemini', '/v1beta/models/gemini-model:generateContent'],
  ]) {
    await store.selectActiveHubModel(provider, `${provider}-model`);
    const { answers } = await submit({
      provider: 'chat', input: [...input, { type: 'json', value: { count: 1 } }],
    });
    assert.deepEqual(answers, {
      red: { type: 'noul', value: 0.75 }, material: { type: 'choice', value: 'glass' },
      wear: { type: 'score', value: 0 },
    });
    const [request, update, output] = logs.slice(-3);
    assert.equal(request.details.protocol, provider);
    assert.equal(request.details.requestedModel, `${provider}-model`);
    assert.equal(update.details.status, 'finished');
    assert.deepEqual(output.details.decision.answers, answers);
    assert.doesNotMatch(JSON.stringify(logs), /chat-secret|iVBORw0KGgo|private-draft/);
    const call = calls.at(-1);
    assert.equal(call.path, path);
    assert.equal(call.headers.authorization, 'Bearer chat-secret');
    assert.equal(call.headers['x-test-header'], 'private-draft');
    const { body } = call;
    const [tool] = body.tools;
    const schema = tool.function?.parameters ?? tool.input_schema ??
      tool.functionDeclarations?.[0].parametersJsonSchema;
    assert.deepEqual(schema.required, Object.keys(values));
    assert.deepEqual(schema.properties.q2.enum, ['wood', 'glass']);
    assert.match(schema.properties.q1.description, /Is the cup red/);
    assert.deepEqual(body.tool_choice?.function?.name ?? body.tool_choice?.name ??
      body.toolConfig.functionCallingConfig.allowedFunctionNames[0], toolName);
    const system = provider === 'gemini' ? body.systemInstruction.parts[0].text
      : provider === 'anthropic' ? body.system : body.messages[0].content;
    assert.match(system, /call submit_decisions exactly once/i);
    assert.match(system, /do not send a text reply/i);
    const parts = body.messages?.at(-1).content ?? body.contents[0].parts;
    assert.equal(parts[0].text, input[0].text);
    assert.ok(JSON.stringify(parts[1]).includes(image.data));
    assert.equal(parts[2].text, '{"count":1}');
    assert.equal(body._upstreamStream, undefined);
    assert.equal(body.stream, provider === 'gemini' ? undefined : false);
  }
  assert.equal(calls.length, 3);
});

test('pin a chat model without copying secrets or falling back', async (t) => {
  const calls = [];
  const { id, store, send, submit, secretsPath, storePath } = await chatFixture(t,
    (req, res) => {
      calls.push([req.body.model, req.headers['x-test-header']]);
      res.json(completion(toolCall(values)));
    });
  const path = `${connections}/${id}`;
  const fixed = { chatConnectionId: 'openai', defaultModel: 'openai-model' };
  await send('PUT', path, { ...fixed, defaultModel: 'missing' }, 400);
  await send('PUT', path, { ...fixed, chatConnectionId: '' }, 400);
  await send('PUT', path, { ...fixed, apiKey: 'ignore', baseURL: 'https://invalid.invalid' });
  assert.deepEqual(await send('POST', models, { connectionId: id, ...fixed }),
    { models: [fixed.defaultModel] });
  const [saved] = (await readJson(storePath)).decisionConnections;
  assert.deepEqual(saved, { id, provider: 'chat', name: 'Chat model (tool call)', ...fixed });
  await store.selectActiveHubModel('anthropic', 'anthropic-model');
  const before = await readJson(secretsPath);
  await send('PUT', path, { name: 'Pinned' });
  await submit({ connectionId: id, chatConnectionId: 'gemini' });
  assert.deepEqual(await readJson(secretsPath), before);
  assert.equal(store.readApiHubStore().activeConnectionId, 'anthropic');
  await store.saveFetchedConnectionCatalog('openai', [{ id: 'another-model' }]);
  await submit({ connectionId: id }, 400);
  await store.deleteHubConnection('openai');
  await submit({ connectionId: id }, 400);
  assert.deepEqual(calls, [['openai-model', 'private-draft']]);
  assert.equal((await send('GET', path)).chatConnectionId, 'openai');
  const remaining = await readJson(secretsPath);
  await send('PUT', path, { chatConnectionId: '', defaultModel: '' });
  await send('DELETE', path);
  assert.deepEqual(await readJson(secretsPath), remaining);
});

test('cancel a chat decision during the response', { timeout: 5000 }, async (t) => {
  const started = Promise.withResolvers();
  const { decide, subscribe } = await chatFixture(t, (_req, res) => {
    res.type('json').write('{');
    started.resolve({ closed: once(res, 'close') });
  });
  const entries = [];
  t.after(subscribe(({ entry }) => entries.push(entry)));
  const controller = new AbortController();
  const result = decide({ input, questions }, controller.signal);
  const { closed } = await started.promise;
  assert.equal(entries[0].details.status, 'in_progress');
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  await closed;
  assert.equal(entries[1].details.status, 'stopped');
  assert.equal(entries[2].level, 'warn');
  assert.equal(entries[2].details.requestId, entries[0].id);
});

test('reject incomplete, ambiguous, or invalid chat decisions', async (t) => {
  let response;
  const { submit, subscribe } = await chatFixture(t, (req, res) =>
    response || req.method !== 'POST' ? res.json(response ?? {})
      : res.status(400).send(req.get('x-test-header')));
  const entries = [];
  t.after(subscribe(({ entry }) => entries.push(entry)));
  for (const invalid of [
    null,
    { choices: [{ message: { content: JSON.stringify(values) } }] },
    completion(toolCall(values), toolCall(values)),
    completion({ ...toolCall(values), type: 'other' }),
    completion({ type: 'function', function: { name: 'other', arguments: '{}' } }),
    completion({ type: 'function', function: { name: toolName, arguments: 'private text' } }),
    ...[{ q1: 1.1 }, { q2: 'other' }, { q3: 0.5 }, { q3: 2 }, { q3: '0' },
      { q3: undefined }, { extra: true }].map((patch) =>
      completion(toolCall({ ...values, ...patch }))),
  ]) {
    response = invalid;
    const result = await submit({}, 502);
    assert.match(result.error, invalid ? /response/i : /HTTP 400/);
    const [request, update, failure] = entries.splice(0);
    assert.equal(update.details.status, 'error');
    assert.equal(failure.category, 'error');
    assert.equal(failure.details.requestId, request.id);
    assert.doesNotMatch(JSON.stringify({ result, failure }),
      /private text|chat-secret|private-draft/);
  }
});

test('isolate duplicate connections, selection, credentials, and chat state', async (t) => {
  const { calls, config, create, send, submit, store, secretsPath } = await fixture(t);
  const chat = await store.createHubConnection({
    type: 'custom_endpoint', name: 'Chat', baseUrl: config.baseURL,
    apiKey: 'chat-secret', autoFetch: false,
  });
  const before = store.readApiHubStore();
  const credentials = (name) => ({ apiKey: `${name}-secret`, defaultModel: `${name}-model` });
  const first = await create('typesafe', 'First', credentials('first'));
  const second = await create('typesafe', 'Second', credentials('second'));
  assert.notEqual(first.id, second.id);
  assert.equal(first.state.activeDecisionConnectionId, first.id);
  assert.equal(second.state.activeDecisionConnectionId, first.id);
  assert.equal(second.state.decisionConnections.length, 2);
  assert.doesNotMatch(JSON.stringify(second.state), /secret/);
  const selected = await send('POST', select, { connectionId: second.id });
  assert.equal(selected.activeDecisionConnectionId, second.id);
  const status = await send('GET', `${connections}/${second.id}`);
  assert.equal(status.hasKey, true);
  assert.doesNotMatch(JSON.stringify(status), /second-secret/);

  async function checkTarget(name, connectionId) {
    await submit({ connectionId });
    const { headers, body } = calls.at(-1);
    assert.equal(headers.authorization, `Bearer ${name}-secret`);
    assert.equal(body.model, `${name}-model`);
  }
  await checkTarget('second');
  await checkTarget('first', first.id);
  for (const apiKey of [undefined, 'discovery-secret']) {
    await send('POST', models, {
      connectionId: first.id, provider: 'typesafe', baseURL: config.baseURL, apiKey,
    });
    assert.equal(calls.at(-1).headers.authorization, `Bearer ${apiKey ?? 'first-secret'}`);
  }
  await checkTarget('first', first.id);

  const updated = await send('PUT', `${connections}/${first.id}`, {
    provider: 'typesafe', name: 'Renamed', ...config, ...credentials('replacement'),
  });
  assert.equal(updated.activeDecisionConnectionId, second.id);
  assert.equal(updated.decisionConnections.find(({ id }) => id === first.id).name, 'Renamed');
  const rawSecrets = Object.values(await readJson(secretsPath));
  assert.ok(!rawSecrets.includes('first-secret'));
  assert.ok(rawSecrets.includes('second-secret'));
  await checkTarget('replacement', first.id);
  const remaining = await send('DELETE', `${connections}/${second.id}`);
  assert.equal(remaining.activeDecisionConnectionId, '');
  assert.deepEqual(remaining.decisionConnections.map(({ id }) => id), [first.id]);
  const afterSecrets = Object.values(await readJson(secretsPath));
  assert.ok(!afterSecrets.includes('second-secret'));
  assert.ok(afterSecrets.includes('replacement-secret'));
  assert.ok(afterSecrets.includes('chat-secret'));

  const after = store.readApiHubStore();
  assert.equal(after.activeConnectionId, before.activeConnectionId);
  assert.equal(after.activeModelId, before.activeModelId);
  assert.deepEqual(after.connections, before.connections);
  assert.ok(after.connections.some((item) => item.id === chat.createdId));
  await store.updateHubConnection(chat.createdId, { name: 'Renamed Chat' });
  const edited = store.readApiHubStore();
  assert.deepEqual(edited.decisionConnections, after.decisionConnections);
  assert.equal(edited.activeDecisionConnectionId, after.activeDecisionConnectionId);
});

test('reject ambiguous legacy access, unknown IDs, and provider mismatches', async (t) => {
  const { calls, config, create, send, submit } = await fixture(t);
  const { id } = await create('typesafe', 'First');
  await create('typesafe', 'Second', { apiKey: 'second-secret' });
  const missing = { connectionId: 'missing' };
  const mismatch = { connectionId: id, provider: 'openai' };
  for (const [status, method, route, body] of [
    [409, 'GET', '/typesafe/status'],
    [409, 'PUT', '/typesafe/config', config],
    [409, 'DELETE', '/typesafe/config'],
    [409, 'POST', '/typesafe/models', config],
    [404, 'GET', `${connections}/missing`],
    [404, 'PUT', `${connections}/missing`, config],
    [404, 'DELETE', `${connections}/missing`],
    [404, 'POST', select, missing],
    [404, 'POST', models, { ...missing, provider: 'typesafe', ...config }],
    [400, 'PUT', `${connections}/${id}`, { ...config, provider: 'openai', name: 'First' }],
    [400, 'POST', models, { ...config, ...mismatch }],
  ]) await send(method, route, body, status);
  await submit({ provider: 'typesafe' }, 409);
  await submit(missing, 404);
  await submit(mismatch, 400);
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
    legacy, secrets: { api_key_typesafe_old: 'old-secret', api_key_decision_openai_old: 'openai-secret' },
  });
  const migrated = store.readApiHubStore();
  assert.equal(migrated.decisionConnections.length, 2);
  assert.equal(migrated.activeDecisionConnectionId, '');
  const target = migrated.decisionConnections.find((item) => item.provider === 'typesafe');
  assert.deepEqual(store.readDecisionTarget(target.id), {
    id: target.id, provider: 'typesafe', name: target.name,
    baseURL: 'https://decision.example/', apiKey: 'old-secret', defaultModel: 'old-model',
  });
  assert.equal(store.readApiHubStore().decisionConnections[0].id, migrated.decisionConnections[0].id);
  await send('POST', select, { connectionId: target.id });
  const persisted = await readJson(storePath);
  for (const state of [migrated, persisted]) {
    assert.equal(state.activeConnectionId, 'chat');
    assert.equal(state.activeModelId, 'chat-model');
  }
  assert.equal(persisted.activeDecisionConnectionId, target.id);
  assert.equal(persisted.typeSafe, undefined);
  assert.equal(persisted.decisionTargets, undefined);
  assert.doesNotMatch(JSON.stringify(persisted), /old-secret/);
});

test('cancel the saved upstream request on abort', { timeout: 5000 }, async (t) => {
  const started = Promise.withResolvers();
  const routes = Router().post('/v1/systemone', (_req, res) => {
    started.resolve({ closed: once(res, 'close') });
  });
  const { create, decide } = await fixture(t, { routes });
  const { id } = await create('typesafe', 'Abort');
  const controller = new AbortController();
  const result = decide({ connectionId: id, input, questions }, controller.signal);
  const { closed } = await started.promise;
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  await closed;
});

test('list arbitrary model IDs and follow provider pagination', async (t) => {
  const queries = [];
  const token = 'next+page&key=value';
  const routes = Router();
  routes.get('/v1beta/models', (req, res) => {
    queries.push({ ...req.query });
    res.json(queries.length === 1
      ? { models: [{ name: 'models/alpha' }], nextPageToken: token }
      : { models: [{ name: 'models/beta' }] });
  });
  routes.get('/v1/models', (_req, res) => res.json({ data: [{ id: 'local' }] }));
  const { send, config: { baseURL } } = await fixture(t, { routes });
  for (const [provider, expected] of [['gemini', ['alpha', 'beta']], ['openai', ['local']]]) {
    const result = await send('POST', models, { provider, baseURL, apiKey: 'test' });
    assert.deepEqual(result, { models: expected });
  }
  assert.deepEqual(queries, [{}, { pageToken: token }]);
});

test('forward questions and criteria without provider count caps', async (t) => {
  const { calls, create, submit } = await fixture(t);
  const criteria = Array.from({ length: 11 }, (_, i) => String(i));
  const batch = {
    score: { type: 'score', criteria },
    ...Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`item${i}`, questions.red])),
  };
  const { id } = await create('openai', 'Local');
  await submit({ connectionId: id, input: 'test', questions: batch });
  assert.equal(calls[0].body.questions.length, Object.keys(batch).length);
  assert.equal(calls[0].body.questions[0].levels.length, criteria.length);
});

test('preserve media order and reject unsupported blocks before I/O', async (t) => {
  const { calls, create, submit } = await fixture(t);
  const json = { type: 'json', value: { color: 'red' } };
  const media = [
    { type: 'audio', mimeType: 'audio/wav', data: 'UklGRgAAAABXQVZF' },
    { type: 'video', mimeType: 'video/mp4', data: 'AAAAGGZ0eXBpc29tAAAAAGlzb21tcDQy' },
    { type: 'document', mimeType: 'application/pdf', data: 'JVBERi0=' },
  ];
  for (const provider of Object.keys(paths)) {
    const { id } = await create(provider, provider);
    const gemini = provider === 'gemini';
    const blocks = (items) => ({ connectionId: id, input: [input[0], ...items] });
    await submit(blocks(gemini ? [json] : media), 400);
    await submit(blocks(gemini ? media : [json]));
  }
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0].body.state, [input[0].text, json.value]);
  assert.equal(calls[0].headers['typesafe-danger-zone-images'], undefined);
  assert.deepEqual(calls[1].body.input.slice(1), media.map(({ type, mimeType, data }) => ({
    type, mime_type: mimeType, data,
  })));
  assert.deepEqual(calls[2].body.input[0].content[1], { type: 'input_json', data: json.value });
});

test('reject invalid settings and requests before network access', async (t) => {
  const { calls, config, create, send, submit } = await fixture(t);
  await submit({}, 400);
  for (const patch of [
    { baseURL: '' }, { baseURL: 'file:///tmp' }, { apiKey: '' },
    { defaultModel: ' ' }, { baseURL: `${config.baseURL}?key=x` },
  ]) {
    await send('POST', connections, { provider: 'typesafe', name: 'Invalid', ...config, ...patch }, 400);
  }
  const { id } = await create('typesafe', 'Valid');
  await send('POST', models, {
    connectionId: id, provider: 'typesafe', baseURL: `${config.baseURL}/other`,
  }, 400);
  for (const patch of [
    { questions: {} }, { questions: { cup: { type: 'box' } } },
    { provider: 'constructor' }, { input: [] },
    { input: [{ type: 'image', uri: 'https://example.org' }] },
    { input: [{ ...image, mimeType: 'image/jpeg' }] },
    { input: [{ ...image, data: 'bm90IGFuIGltYWdl', name: 'photo.png' }] },
    { input: [{ type: 'document', mimeType: 'application/pdf', data: 'JVBERi0=' }] },
  ]) await submit({ connectionId: id, ...patch }, 400);
  assert.deepEqual(calls, []);
});

test('log failures once without credentials or private input', async (t) => {
  const { calls, config, create, send, submit, subscribe } = await fixture(t, { failure: 401 });
  const entries = [];
  t.after(subscribe(({ entry }) => {
    if (entry?.scope === 'TypeSafe') entries.push(entry);
  }));
  const { id } = await create('typesafe', 'Logging');
  await send('POST', models, { connectionId: id, provider: 'typesafe', baseURL: config.baseURL }, 502);
  await submit({ connectionId: id }, 502);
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
