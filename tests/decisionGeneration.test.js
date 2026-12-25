import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { defaultDecisionTree } from '../src/core/decisionTree.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const chatRoute = '/chat/completions';
const decisionRoute = '/decision/v1/systemone';
const modelId = 'local-chat';
const candidate = 'The gate remains closed.';
const replacement = 'The keeper opens the gate.';
const user = { name: 'User', is_user: true, mes: 'Ask about the gate.' };
const existing = {
  id: randomUUID(), role: 'system', depth: -1, content: 'Use plain prose', ttl: 3,
};
const injected = {
  role: 'system', depth: -1, content: 'Describe the gate opening', ttl: 4,
};

async function fixture(t) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-decision-generation-'));
  let server;
  t.after(async () => {
    if (server) {
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
    }
    await fs.rm(temp, { recursive: true, force: true });
  });
  const chatDir = path.join(temp, 'data', 'default-user', 'chats', 'Guide');
  await Promise.all([
    fs.cp(path.join(root, 'server'), path.join(temp, 'server'), {
      recursive: true,
    }),
    fs.copyFile(path.join(root, 'package.json'), path.join(temp, 'package.json')),
    fs.mkdir(chatDir, { recursive: true }),
    ...['src', 'node_modules'].map((name) => fs.symlink(
      path.join(root, name), path.join(temp, name), 'dir',
    )),
  ]);

  const config = defaultDecisionTree();
  const [question] = config.root.questions;
  question.then = [{ type: 'inject', ...injected }, { type: 'regenerate' }];
  const calls = [];
  const app = express();
  app.use(express.json());
  app.use((req, res) => {
    calls.push({ path: req.path, body: req.body });
    const count = calls.filter((call) => call.path === req.path).length;
    if (req.method === 'POST' && req.path === chatRoute) {
      const content = [candidate, replacement][count - 1];
      if (!content) return res.sendStatus(400);
      const chunk = { model: modelId, choices: [{ delta: { content } }] };
      return res.type('text/event-stream')
        .send(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`);
    }
    if (req.method === 'POST' && req.path === decisionRoute && count === 1) {
      return res.json({ answers: { [question.id]: { type: 'noul', noul: 1 } } });
    }
    return res.sendStatus(404);
  });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.origin, origin, 'Use only the local mock server');
    return fetch(input, options);
  });

  const load = (file) => import(pathToFileURL(path.join(temp, 'server', file)));
  const [{ streamChatGeneration }, { saveDecisionTree }, store] =
    await Promise.all([
      load('services/llmStreamer.js'),
      load('services/decisionTree.js'),
      load('services/apiHubStore.js'),
    ]);
  await store.createHubConnection({ type: 'oai_proxy', baseUrl: origin });
  await store.saveDecisionTarget(null, {
    provider: 'typesafe', baseURL: `${origin}/decision`,
    defaultModel: 'local-decision', apiKey: 'test-token',
  });

  return async (name, { enabled, persist = true }) => {
    calls.length = 0;
    await saveDecisionTree({ ...config, enabled });
    const chatFileName = `${name}.jsonl`;
    const file = path.join(chatDir, chatFileName);
    const header = {
      chat_metadata: { ephemeralPrompts: [existing] },
      user_name: 'User', character_name: 'Guide',
    };
    const baseline = `${[header, user].map((row) => JSON.stringify(row))
      .join('\n')}\n`;
    await fs.writeFile(file, baseline);

    const events = [];
    const done = await streamChatGeneration({
      characterAvatar: 'Guide.png', chatFileName, modelId, persist,
      cardOverride: { name: 'Guide' },
      presetOverride: {
        data: { squash_system_messages: false },
        orderedPrompts: [{ identifier: 'chatHistory', enabled: true, marker: true }],
      },
      signal: t.signal,
      onEvent: (event) => events.push(event),
    });
    return { done, events, baseline, calls: [...calls],
      saved: await fs.readFile(file, 'utf8') };
  };
}

function deltaText(events) {
  return events.filter(({ type }) => type === 'delta')
    .map(({ textDelta }) => textDelta).join('');
}

test('Decisions during chat generation', { timeout: 30_000 }, async (t) => {
  const run = await fixture(t);

  for (const [name, enabled, persist] of [
    ['disabled', false, true], ['preview', true, false],
  ]) {
    await t.test(`Skip decisions for ${name} generation`, async () => {
      const { done, events, calls, baseline, saved } =
        await run(name, { enabled, persist });
      assert.deepEqual(calls.map((call) => call.path), [chatRoute]);
      assert.equal(done.text, candidate);
      assert.ok(events.every(({ type }) => type !== 'decision_reset'));
      if (!persist) assert.equal(saved, baseline);
    });
  }

  await t.test('Replace the candidate once and save only the final reply',
    async () => {
      const { done, events, calls, saved } = await run('replace', { enabled: true });
      assert.deepEqual(calls.map((call) => call.path), [
        chatRoute, decisionRoute, chatRoute,
      ]);
      const [first, decision, retry] = calls.map(({ body }) => body);
      assert.equal(decision.state, candidate);
      assert.deepEqual([first.model, retry.model], [modelId, modelId]);
      const hasInjection = ({ messages }) => messages.some(({ role, content }) =>
        role === injected.role && content === injected.content);
      assert.equal(hasInjection(first), false);
      assert.equal(hasInjection(retry), true);

      assert.equal(events.filter(({ type }) => type === 'decision_reset').length, 1);
      const reset = events.findIndex(({ type }) => type === 'decision_reset');
      assert.equal(deltaText(events.slice(0, reset)), candidate);
      assert.equal(deltaText(events.slice(reset + 1)), replacement);
      assert.deepEqual(events.filter(({ type }) => type === 'done')
        .map(({ text }) => text), [replacement]);
      assert.equal(events.at(-1).type, 'done');
      assert.equal(done.text, replacement);

      const [header, ...messages] = saved.trimEnd().split('\n').map(JSON.parse);
      assert.deepEqual(messages.map(({ is_user, mes }) => [is_user, mes]), [
        [true, user.mes], [false, replacement],
      ]);
      assert.ok(!saved.includes(candidate));
      const prompts = header.chat_metadata.ephemeralPrompts;
      assert.deepEqual(prompts.map(({ content, ttl }) => [content, ttl]), [
        [existing.content, existing.ttl - 1], [injected.content, injected.ttl],
      ]);
    });
});
