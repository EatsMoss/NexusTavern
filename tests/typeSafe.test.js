import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';

import { createTypeSafeRouter } from '../server/routes/typeSafe.js';

const input = {
  state: { description: 'A red cup.' },
  questions: {
    cup: { type: 'box', instructions: 'The cup' },
    red: { type: 'noul', instructions: 'Is the cup red?' },
  },
};


async function listen(app, t) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

async function fixture(t) {
  const calls = [];
  const writes = [];
  const service = express();
  service.use(express.json());
  service.use((req, res) => {
    calls.push({
      method: req.method, path: req.path,
      auth: req.headers.authorization, body: req.body,
    });
    res.json(req.method === 'GET' ? { models: [] } : {});
  });

  const baseURL = `${await listen(service, t)}/root`;
  const config = { baseURL, apiKey: 'test-token', defaultModel: 'local-test' };
  const app = express();
  app.use(express.json());
  app.use(createTypeSafeRouter(
    () => writes.at(-1) ?? null, (value) => writes.push(value),
  ));
  const url = await listen(app, t);
  const send = (path, body, method = 'POST') => fetch(url + path, {
    method, body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
  return { calls, writes, config, send };
}

test('discovery leaves settings unchanged and settings hide the key', async (t) => {
  const { calls, config, send, writes } = await fixture(t);
  const { baseURL, apiKey, defaultModel } = config;
  await send('/models', { baseURL, apiKey });
  assert.deepEqual(calls, [{
    method: 'GET', path: '/root/v1/models',
    auth: `Bearer ${apiKey}`, body: undefined,
  }]);
  assert.deepEqual(writes, []);

  const saved = await send('/config', config, 'PUT');
  const status = { baseURL, defaultModel, hasKey: true };
  assert.deepEqual(await saved.json(), status);
  assert.deepEqual(await (await send('/status', undefined, 'GET')).json(), status);
  await send('/config', undefined, 'DELETE');
  assert.deepEqual(writes, [config, null]);
});

test('invalid input cannot change settings or send credentials', async (t) => {
  const { calls, config, send, writes } = await fixture(t);
  assert.equal((await send('/decide', input)).status, 400);
  for (const patch of [
    { baseURL: '' }, { baseURL: 'file:///tmp' }, { apiKey: '' },
    { defaultModel: ' ' }, { baseURL: `${config.baseURL}?key=x` },
  ]) {
    const response = await send('/config', { ...config, ...patch }, 'PUT');
    assert.equal(response.status, 400);
  }

  await send('/config', config, 'PUT');
  const other = { baseURL: `${config.baseURL}/other` };
  assert.equal((await send('/models', other)).status, 400);
  const invalid = await send('/decide', { ...input, questions: {} });
  assert.equal(invalid.status, 400);
  assert.deepEqual(writes, [config]);
  assert.deepEqual(calls, []);
});

test('decisions use the saved model and credentials', async (t) => {
  const { calls, config, send } = await fixture(t);
  await send('/config', config, 'PUT');
  await send('/decide', { ...input, model: 'override' });
  assert.deepEqual(calls, [{
    method: 'POST', path: '/root/v1/systemone',
    auth: `Bearer ${config.apiKey}`,
    body: { ...input, model: config.defaultModel },
  }]);
});
