import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { isolateServer, listen } from './serverFixture.js';
import { defaultDecisionTree } from '../src/core/decisionTree.js';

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

async function fixture(t, useChat = false) {
  const { chat, load } = await isolateServer(t);

  const config = defaultDecisionTree();
  const [question] = config.root.questions;
  question.then = [{ type: 'inject', ...injected }, { type: 'regenerate' }];
  const calls = [];
  function respond(req, res) {
    calls.push({ path: req.path, body: req.body });
    if (req.path === chatRoute && req.body.tools) {
      const call = { type: 'function', function: {
        name: 'submit_decisions', arguments: JSON.stringify({ q1: 1 }),
      } };
      return res.json({ choices: [{ message: { tool_calls: [call] } }] });
    }
    const count = calls.filter((call) => call.path === req.path && !call.body.tools).length;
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
  }
  const origin = await listen(t, { '/': respond });
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.origin, origin, 'Use only the local mock server');
    return fetch(input, options);
  });

  const [{ streamChatGeneration }, { saveDecisionTree }, store] = await load(
    'services/llmStreamer.js', 'services/decisionTree.js', 'services/apiHubStore.js',
  );
  await store.createHubConnection({ type: 'oai_proxy', baseUrl: origin });
  await store.saveDecisionTarget(null, useChat ? { provider: 'chat' } : {
    provider: 'typesafe', baseURL: `${origin}/decision`,
    defaultModel: 'local-decision', apiKey: 'test-token',
  });

  return async (name, { enabled, persist = true }) => {
    calls.length = 0;
    await saveDecisionTree({ ...config, enabled });
    const { key, baseline, read } = await chat(
      `${name}.jsonl`, { ephemeralPrompts: [existing] }, [user],
    );

    const events = [];
    const done = await streamChatGeneration({
      ...key, modelId, persist,
      cardOverride: { name: 'Guide' },
      presetOverride: {
        data: { squash_system_messages: false },
        orderedPrompts: [{ identifier: 'chatHistory', enabled: true, marker: true }],
      },
      signal: t.signal,
      onEvent: (event) => events.push(event),
    });
    return { done, events, baseline, calls: [...calls], saved: await read() };
  };
}

function deltaText(events) {
  return events.filter(({ type }) => type === 'delta')
    .map(({ textDelta }) => textDelta).join('');
}

test('use the selected generation model without sending chat history', async (t) => {
  const run = await fixture(t, true);
  const { done, calls, saved } = await run('tool', { enabled: true });
  assert.deepEqual(calls.map(({ path }) => path), [chatRoute, chatRoute, chatRoute]);
  const { body } = calls[1];
  assert.equal(body.model, modelId);
  assert.equal(body.stream, false);
  assert.deepEqual(body.messages, [
    { role: 'user', content: [{ type: 'text', text: candidate }] },
  ]);
  assert.equal(done.text, replacement);
  assert.ok(!saved.includes('submit_decisions'));
});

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
