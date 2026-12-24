import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { decisionRouter, decisionSettings } from '../server/routes/decisions.js';
import { subscribeConsoleLogs } from '../server/services/consoleLogger.js';
import { decide } from '../server/services/decisions.js';

const questions = {
  red: { type: 'noul', instructions: 'Is the cup red?' },
  material: { type: 'choice', criteria: { wood: 'Wood', glass: 'Glass' } },
  wear: { type: 'score', criteria: ['New', 'Used'] },
};
const image = { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' };
const input = [{ type: 'text', text: 'Private description' }, image];
const paths = {
  typesafe: '/typesafe', gemini: '/hub/decisions/gemini',
  openai: '/hub/decisions/openai',
};

async function listen(app, t) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

test('cancel the upstream request on abort', { timeout: 5000 }, async (t) => {
  const service = express();
  const started = Promise.withResolvers();
  service.post('/v1/systemone', (_req, res) => {
    started.resolve({ closed: once(res, 'close') });
  });
  const baseURL = await listen(service, t);
  const controller = new AbortController();
  const result = decide({ provider: 'typesafe', input, questions },
    controller.signal, () => ({ baseURL, apiKey: 'test', defaultModel: 'id' }));
  const { closed } = await started.promise;
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  await closed;
});

async function fixture(t, failure) {
  const calls = [];
  const writes = new Map();
  const service = express();
  service.use(express.json());
  service.use((req, res) => {
    calls.push(req);
    if (failure) return res.status(failure).send(req.headers.authorization);
    res.json({ models: [], data: [], answers: [] });
  });
  const baseURL = `${await listen(service, t)}/root`;
  const config = { baseURL, apiKey: 'test-token', defaultModel: 'local-test' };
  const app = express();
  app.use(express.json());
  const read = (provider) => writes.get(provider);
  const save = (provider, value) => writes.set(provider, value);
  app.use('/typesafe', decisionSettings('typesafe', read, save));
  app.use('/hub', decisionRouter(read, save));
  const url = await listen(app, t);
  const send = (path, body, method = 'POST') => fetch(url + path, {
    method, body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
  return { calls, writes, config, send };
}

for (const [provider, path] of Object.entries(paths)) {
  test(`${provider}: settings isolate credentials and discovery`, async (t) => {
    const { calls, config, send, writes } = await fixture(t);
    const { baseURL, apiKey, defaultModel } = config;
    await send(`${path}/models`, { baseURL, apiKey });
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].path, provider === 'gemini'
      ? '/root/v1beta/models' : '/root/v1/models');
    assert.equal(writes.size, 0);
    const saved = await send(`${path}/config`, config, 'PUT');
    const status = { baseURL, defaultModel, hasKey: true };
    assert.deepEqual(await saved.json(), status);
    const current = await send(`${path}/status`, undefined, 'GET');
    assert.deepEqual(await current.json(), status);
    assert.deepEqual(writes.get(provider), config);
    await send(`${path}/config`, undefined, 'DELETE');
    assert.equal(writes.get(provider), null);
  });

  test(`${provider}: send only the selected target and native payload`, async (t) => {
    const { calls, config, send } = await fixture(t);
    for (const [id, root] of Object.entries(paths)) {
      await send(`${root}/config`, {
        ...config, apiKey: `secret-${id}`, defaultModel: id,
      }, 'PUT');
    }
    const response = await send('/hub/decide', {
      provider, input, questions, model: 'override', apiKey: 'override',
      baseURL: 'http://invalid.invalid',
    });
    assert.equal(response.status, 200);
    assert.equal(calls.length, 1);
    const [{ method, path: route, headers, body }] = calls;
    assert.equal(method, 'POST');
    assert.equal(body.model, provider);
    if (provider === 'gemini') {
      assert.equal(headers['x-goog-api-key'], 'secret-gemini');
      assert.equal(headers.authorization, undefined);
      assert.equal(route, '/root/v1beta/decisions');
      assert.deepEqual(body.input, [input[0], {
        type: 'image', mime_type: image.mimeType, data: image.data,
      }]);
      assert.deepEqual(body.questions, questions);
    } else {
      assert.equal(headers.authorization, `Bearer secret-${provider}`);
      assert.equal(headers['x-goog-api-key'], undefined);
      if (provider === 'typesafe') {
        assert.equal(route, '/root/v1/systemone');
        assert.equal(headers['typesafe-danger-zone-images'], 'true');
        assert.equal(body.state[0], input[0].text);
        assert.equal(body.assets[body.state[1]].data_base64, image.data);
        assert.deepEqual(body.questions, questions);
      } else {
        assert.equal(route, '/root/v1/decisions');
        assert.equal(body.input[0].content[1].image_url,
          `data:image/png;base64,${image.data}`);
        assert.equal(body.questions[0].type, 'predicate');
        assert.equal(body.questions[1].choices[0].value, 'wood');
        assert.equal(body.questions[2].levels[1].description, 'Used');
      }
    }
  });
}

test('preserve media order and reject unsupported blocks before I/O', async (t) => {
  const { calls, config, send } = await fixture(t);
  const json = { type: 'json', value: { color: 'red' } };
  const media = [
    { type: 'audio', mimeType: 'audio/wav', data: 'UklGRgAAAABXQVZF' },
    { type: 'video', mimeType: 'video/mp4', data: 'AAAAGGZ0eXA=' },
    { type: 'document', mimeType: 'application/pdf', data: 'JVBERi0=' },
  ];
  for (const [provider, path] of Object.entries(paths)) {
    await send(`${path}/config`, config, 'PUT');
    const gemini = provider === 'gemini';
    const submit = (blocks) => send('/hub/decide', {
      provider, questions, input: [input[0], ...blocks],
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
  const { calls, config, send, writes } = await fixture(t);
  const valid = { provider: 'typesafe', input, questions };
  assert.equal((await send('/hub/decide', valid)).status, 400);
  for (const patch of [
    { baseURL: '' }, { baseURL: 'file:///tmp' }, { apiKey: '' },
    { defaultModel: ' ' }, { baseURL: `${config.baseURL}?key=x` },
  ]) {
    const res = await send('/typesafe/config', { ...config, ...patch }, 'PUT');
    assert.equal(res.status, 400);
  }
  assert.equal(writes.size, 0);
  await send('/typesafe/config', config, 'PUT');
  const other = { baseURL: `${config.baseURL}/other` };
  assert.equal((await send('/typesafe/models', other)).status, 400);
  for (const patch of [
    { questions: {} }, { questions: { cup: { type: 'box' } } },
    { provider: 'constructor' }, { provider: 'openai' }, { input: [] },
    { input: [{ type: 'image', uri: 'https://example.org' }] },
    { input: [{ ...image, mimeType: 'image/jpeg' }] },
    { input: [{ type: 'document', mimeType: 'application/pdf', data: 'JVBERi0=' }] },
  ]) {
    assert.equal((await send('/hub/decide', { ...valid, ...patch })).status, 400);
  }
  assert.deepEqual(calls, []);
});

test('log failures once without credentials or private input', async (t) => {
  const { calls, config, send } = await fixture(t, 401);
  const entries = [];
  t.after(subscribeConsoleLogs(({ entry }) => {
    if (entry?.scope === 'TypeSafe') entries.push(entry);
  }));
  await send('/typesafe/config', config, 'PUT');
  await send('/typesafe/models', config);
  await send('/hub/decide', { provider: 'typesafe', input, questions });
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
