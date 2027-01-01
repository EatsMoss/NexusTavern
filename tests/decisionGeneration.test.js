import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { isolateServer, listen } from './serverFixture.js';
import { defaultDecisionTree } from '../src/core/chats/decisionContract.js';
import { generateChat } from '../src/features/chat/decisionGeneration.js';
import { chatPrompts } from '../src/features/chat/ephemeral-prompts/ephemeralPromptsStore.js';

const chatRoute = '/chat/completions';
const decisionRoute = '/decision/v1/systemone';
const modelId = 'local-chat';
const candidate = 'The gate remains closed.';
const replacement = 'The keeper opens the gate.';
const user = { name: 'User', is_user: true, mes: 'Ask about the gate.' };
const existing = {
  role: 'system', depth: -1, content: 'Use plain prose', ttl: 3,
};
const injected = {
  role: 'system', depth: -1, content: 'Describe the gate opening', ttl: 4,
};

async function fixture(t, provider = 'typesafe') {
  const { chat, load } = await isolateServer(t);

  const calls = [];
  let replies;
  let scores;

  function respond(req, res) {
    calls.push({ path: req.path, body: req.body, session: req.get('x-session') });
    if (req.path === chatRoute && req.body.tools) {
      const call = { type: 'function', function: {
        name: 'submit_decisions', arguments: JSON.stringify({ q1: scores.shift() }),
      } };
      return res.json({ choices: [{ message: { tool_calls: [call] } }] });
    }
    if (req.method === 'POST' && req.path === chatRoute) {
      const content = replies.shift();
      if (!content) return res.sendStatus(400);
      const chunk = { model: modelId, choices: [{ delta: { content } }] };
      return res.type('text/event-stream')
        .send(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`);
    }
    if (req.method === 'POST' && req.path === decisionRoute) {
      const noul = scores.shift();
      if (noul === null) return res.sendStatus(400);
      const [id] = Object.keys(req.body.questions);
      return res.json({ answers: { [id]: { type: 'noul', noul } } });
    }
    return res.sendStatus(404);
  }
  const [api, plugin, chats, hub, decisions, logger] = await load(
    'routes/apiHub.js', 'routes/decisions.js', 'routes/chats.js',
    'services/apiHubStore.js', 'services/decisionsStore.js', 'services/consoleLogger.js',
  );
  const [sessions, settings] = await load(
    'services/generationSessionHub.js', 'services/generationSettingsStore.js',
  );
  await settings.patchGlobalGenerationSettings({
    custom_include_headers: 'X-Session: live-override',
  });
  const origin = await listen(t, {
    '/api/hub': api.apiHubRouter,
    '/api/decisions-plugin': plugin.decisionsRouter,
    '/api/chats': chats.chatsRouter,
    '/': respond,
  });
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input, origin);
    assert.equal(url.origin, origin, 'Use only the local mock server');
    return fetch(url, options);
  });

  await hub.createHubConnection({ type: 'oai_proxy', baseUrl: origin });
  if (provider) {
    await decisions.saveDecisionTarget(null, provider === 'chat' ? { provider } : {
      provider, baseURL: `${origin}/decision`,
      defaultModel: 'local-decision', apiKey: 'test-token',
    });
  }

  return async (name, {
    enabled = true, persist = true, candidates = [candidate, replacement],
    answers = [1, 0], retry = { type: 'regenerate' }, otherwise = [],
    extra = [], cancelAt, mode = 'reply', before,
  }) => {
    calls.length = 0;
    replies = [...candidates];
    scores = [...answers];
    const config = defaultDecisionTree();
    if (before) {
      config.before = { ...defaultDecisionTree('before'), enabled: true };
      config.before.root.questions[0].then = before;
    }
    const [question] = config.root.questions;
    question.then = [{ type: 'inject', ...injected }, ...extra, retry];
    question.else = otherwise;
    config.enabled = enabled;
    const assistant = { name: 'Guide', is_user: false, mes: 'The gate.' };
    const history = mode === 'reply' ? [user] : [user, assistant];
    const { key, baseline, read } = await chat(
      `${name}.jsonl`, {}, history,
    );

    const events = [];
    const controller = new AbortController();
    const { latestSeq } = logger.getConsoleLogsSnapshot();
    const store = chatPrompts(key.characterAvatar, key.chatFileName);
    store.save(existing);
    let previewCount = 0;
    const unsubscribe = store.subscribe(() => {
      const preview = store.snapshot().preview?.prompts ?? [];
      for (const prompt of preview.slice(previewCount)) {
        events.push({ type: 'decision_prompt', prompt });
      }
      previewCount = preview.length;
    });
    await generateChat({
      ...key, modelId, persist, mode, requestId: randomUUID(),
      cardOverride: { name: 'Guide' },
      presetOverride: {
        data: { squash_system_messages: false },
        orderedPrompts: [{ identifier: 'chatHistory', enabled: true, marker: true }],
      },
    }, {
      context: { lastUserMessage: user.mes }, tree: config,
      onRequest: (id) => t.after(() => sessions.cleanupGenerationSession(id)),
      signal: AbortSignal.any([t.signal, controller.signal]),
      onEvent: (event) => {
        events.push(event);
        if (cancelAt && event.textDelta === cancelAt) controller.abort();
      },
    });
    unsubscribe();
    const done = events.findLast((event) => event.type === 'done');
    const { prompts, expiredPrompts } = store.snapshot();
    const logs = logger.getConsoleLogsSnapshot({ afterSeq: latestSeq }).entries
      .filter(({ details }) => details?.mode === 'decision');
    const saved = await read();
    assert.ok(!saved.includes('ephemeralPrompts'));
    const [, ...messages] = saved.trimEnd().split('\n').map(JSON.parse);
    return { done, events, logs, baseline, calls: [...calls], saved,
      prompts, expiredPrompts, messages };
  };
}

const callPaths = (calls) => calls.map(({ path }) => path);
const eventsOf = (events, kind) => events.filter(({ type }) => type === kind);
const messagesText = ({ messages }) => messages.map(({ content }) => content);
const promptPairs = (prompts) => prompts.map(({ content, ttl }) => [content, ttl]);

function deltaText(events) {
  return eventsOf(events, 'delta').map(({ textDelta }) => textDelta).join('');
}

test('use the selected generation model without sending chat history', async (t) => {
  const run = await fixture(t, 'chat');
  const answers = [1, 1, 0];
  const { done, calls, saved, logs } = await run('tool', { before: [], answers });
  assert.deepEqual(calls.map(c => c.session), Array(5).fill('live-override'));
  assert.ok(calls.every(c => c.path === chatRoute));
  assert.doesNotMatch(JSON.stringify(logs), /live-override/);
  assert.equal(logs.length, 6);
  for (const [i, text] of [user.mes, candidate, replacement].entries()) {
    const [request, output] = logs.slice(i * 2);
    assert.equal(request.category, 'prompt');
    assert.equal(request.details.requestedModel, modelId);
    assert.equal(request.details.decision.state, text);
    assert.equal(output.category, 'output');
    const values = Object.values(output.details.decision.answers);
    assert.deepEqual(values, [{ type: 'noul', value: answers[i] }]);
    const { body } = calls[i * 2];
    assert.equal(body.model, modelId);
    assert.equal(body.stream, false);
    const [system, ...messages] = body.messages;
    assert.equal(system.role, 'system');
    assert.match(system.content, /submit_decisions/);
    assert.deepEqual(messages, [{ role: 'user', content: text }]);
  }
  assert.equal(done.text, replacement);
  assert.ok(!saved.includes('submit_decisions'));
});

test('Warn once and save the reply without a decision connection', async (t) => {
  const run = await fixture(t, null);
  const { events, messages } = await run('no-connection', { before: [] });
  const warnings = eventsOf(events, 'decision_warning');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /select a decision connection/i);
  const start = events.findIndex(({ type }) => type === 'start');
  assert.ok(events.indexOf(warnings[0]) < start);
  assert.deepEqual(messages.map(({ mes }) => mes), [user.mes, candidate]);
});

test('Decisions during chat generation', { timeout: 30_000 }, async (t) => {
  const run = await fixture(t);

  for (const [name, enabled, persist] of [
    ['disabled', false, true], ['preview', true, false],
  ]) {
    await t.test(`Skip decisions for ${name} generation`, async () => {
      const { done, events, calls, baseline, saved, logs } =
        await run(name, { enabled, persist });
      assert.deepEqual(logs, []);
      assert.deepEqual(callPaths(calls), [chatRoute]);
      assert.equal(done.text, candidate);
      assert.deepEqual(eventsOf(events, 'decision_warning'), []);
      assert.deepEqual(eventsOf(events, 'decision_reset'), []);
      if (!persist) assert.equal(saved, baseline);
    });
  }

  await t.test('Replace the candidate once and save only the final reply',
    async () => {
      const { done, events, calls, saved, logs, messages, prompts } = await run('replace', {});
      assert.equal(logs.length, 4);
      assert.equal(logs[0].details.decision.state, candidate);
      assert.equal(logs[2].details.decision.state, replacement);
      assert.deepEqual(callPaths(calls), [
        chatRoute, decisionRoute, chatRoute, decisionRoute,
      ]);
      const [first, decision, retry] = calls.map(({ body }) => body);
      assert.equal(calls[1].session, undefined);
      assert.equal(decision.state, candidate);
      assert.deepEqual([first.model, retry.model], [modelId, modelId]);
      const hasInjection = ({ messages }) => messages.some(({ role, content }) =>
        role === injected.role && content === injected.content);
      assert.equal(hasInjection(first), false);
      assert.equal(hasInjection(retry), true);

      assert.equal(eventsOf(events, 'decision_reset').length, 1);
      const reset = events.findIndex(({ type }) => type === 'decision_reset');
      assert.equal(deltaText(events.slice(0, reset)), candidate);
      assert.equal(deltaText(events.slice(reset + 1)), replacement);
      assert.deepEqual(eventsOf(events, 'done').map(({ text }) => text), [replacement]);
      assert.equal(events.at(-1).type, 'done');
      assert.equal(done.text, replacement);

      assert.deepEqual(messages.map(({ is_user, mes }) => [is_user, mes]), [
        [true, user.mes], [false, replacement],
      ]);
      assert.ok(!saved.includes(candidate));
      assert.deepEqual(promptPairs(prompts), [
        [existing.content, existing.ttl - 1], [injected.content, injected.ttl - 1],
      ]);
    });

  const once = { role: 'system', depth: -1, content: 'Mention the key.' };
  const injectOnce = { type: 'inject', ...once };
  for (const enabled of [false, true]) {
    await t.test(`Inject before the first request with after=${enabled}`, async () => {
      const { calls, events, expiredPrompts, prompts, saved } = await run(`before-${enabled}`, {
        enabled, answers: enabled ? [1, 1, 0] : [1],
        before: [injectOnce, {
          ...injectOnce, content: 'Request: {{lastUserMessage}}', ttl: 2,
        }],
        extra: [injectOnce],
      });
      assert.deepEqual(callPaths(calls), enabled
        ? [decisionRoute, chatRoute, decisionRoute, chatRoute, decisionRoute]
        : [decisionRoute, chatRoute]);
      assert.equal(calls[0].body.state, user.mes);
      const instruction = `Request: ${user.mes}`;
      for (const { body } of calls.filter(({ path }) => path === chatRoute)) {
        const texts = messagesText(body);
        assert.equal(texts.filter((text) => text === once.content).length, 1);
        assert.ok(texts.includes(instruction));
      }
      const first = events.findIndex(({ type }) => type === 'start');
      const previews = eventsOf(events, 'decision_prompt');
      assert.ok(events.indexOf(previews[0]) < first);
      assert.equal(previews.length, enabled ? 3 : 2);
      assert.deepEqual(expiredPrompts, [previews[0].prompt]);
      assert.ok(!saved.includes(once.content));
      assert.equal(prompts.find((p) => p.content === instruction).ttl, 1);
    });
  }

  await t.test('Continue after a failed pre-reply decision', async () => {
    const { calls, done, saved, events } = await run('before-failure', {
      enabled: false, answers: [null], before: [injectOnce],
    });
    assert.deepEqual(callPaths(calls), [decisionRoute, chatRoute]);
    assert.match(eventsOf(events, 'decision_warning')[0].message, /HTTP 400/);
    assert.equal(done.text, candidate);
    assert.ok(!saved.includes(once.content));
  });

  await t.test('Expire a default injection once after two retries', async () => {
    const { events, calls, saved, prompts, expiredPrompts } = await run('expiry', {
      candidates: [candidate, replacement, 'The key turns.'],
      answers: [1, 1, 0],
      extra: [injectOnce, { ...injectOnce, content: 'Mention brass.', ttl: 2 }],
      otherwise: [{ ...injectOnce, content: 'For later.' }],
    });
    for (const index of [2, 4]) {
      const texts = messagesText(calls[index].body);
      assert.equal(texts.filter((text) => text === once.content).length, 1);
    }
    const previews = eventsOf(events, 'decision_prompt');
    assert.deepEqual(previews.map(({ prompt }) => prompt.content), [
      injected.content, once.content, 'Mention brass.', 'For later.',
    ]);
    const reset = events.findIndex(({ type }) => type === 'decision_reset');
    assert.ok(events.indexOf(previews[2]) < reset);
    assert.ok(events.indexOf(previews[3]) < events.length - 1);
    const { prompt } = previews[1];
    assert.ok(prompt.id);
    assert.deepEqual(prompt, { ...once, id: prompt.id, ttl: 1 });
    assert.deepEqual(expiredPrompts, [prompt]);
    assert.ok(!saved.includes(once.content));
    assert.deepEqual(promptPairs(prompts), [
      [existing.content, 2], [injected.content, 3],
      ['Mention brass.', 1], ['For later.', 1],
    ]);
  });

  for (const mode of ['swipe', 'continue']) {
    await t.test(`Preserve TTL on ${mode} retries`, async () => {
      const { done, messages, prompts, calls, expiredPrompts } = await run(mode, {
        mode, extra: [injectOnce], before: [injectOnce],
      });
      assert.equal(calls[0].path, chatRoute);
      assert.equal(done.appendedText.trimStart(), replacement);
      assert.deepEqual(expiredPrompts, []);
      assert.equal(messages.length, 2);
      assert.deepEqual(prompts.map(({ ttl }) => ttl), [existing.ttl, injected.ttl, 1]);
    });
  }

  await t.test('Keep the full TTL after a failed first retry', async () => {
    const { done, prompts, expiredPrompts } = await run('first-failure', {
      candidates: [candidate], answers: [1], extra: [injectOnce],
    });
    assert.equal(done.text, candidate);
    assert.deepEqual(expiredPrompts, []);
    assert.deepEqual(prompts.map(({ ttl }) => ttl),
      [existing.ttl - 1, injected.ttl, 1]);
  });

  const yolo = { type: 'regenerate', yolo: true };
  for (const [name, answers, retry, otherwise] of [
    ['accept after two retries', [1, 1, 0]],
    ['limit normal retries', [1, 1, 1, 1]],
    ['accept beyond the limit', [1, 1, 1, 1, 1, 0], yolo],
    ['respect a later normal action', [1, 1, 1, 1, 0], yolo,
      [{ type: 'regenerate' }]],
  ]) {
    await t.test(name, async () => {
      const candidates = answers.map((_, i) => `Reply ${i}.`);
      const { done, events, calls, messages, prompts, logs } = await run(name, {
        candidates, answers, retry, otherwise,
        extra: [{ type: 'inject', ...injected, content: 'Avoid {{lastMessage}}' }],
      });
      assert.equal(done.text, candidates.at(-1));
      assert.deepEqual(callPaths(calls), candidates.flatMap(() => [chatRoute, decisionRoute]));
      assert.deepEqual(logs.map(({ category }) => category),
        candidates.flatMap(() => ['prompt', 'output']));
      assert.deepEqual(logs.filter(({ category }) => category === 'prompt')
        .map(({ details }) => details.decision.state), candidates);
      assert.equal(eventsOf(events, 'decision_reset').length, candidates.length - 1);
      for (const [i, reply] of candidates.entries()) {
        assert.equal(calls[i * 2 + 1].body.state, reply);
        const texts = messagesText(calls[i * 2].body);
        assert.equal(texts.filter((s) => s === injected.content).length, i ? 1 : 0);
        for (const prior of candidates.slice(0, i)) {
          assert.ok(texts.includes(`Avoid ${prior}`));
        }
      }
      assert.deepEqual(messages.map(({ mes }) => mes), [user.mes, done.text]);
      assert.deepEqual(promptPairs(prompts), [
        [existing.content, existing.ttl - 1], [injected.content, injected.ttl - 1],
        ...candidates.filter((_, i) => answers[i])
          .map((reply) => [
            `Avoid ${reply}`, reply === done.text ? injected.ttl : injected.ttl - 1,
          ]),
      ]);
    });
  }

  for (const cancel of [false, true]) {
    const name = cancel ? 'cancel' : 'failure';
    await t.test(`Restore the last complete reply on ${name}`, async () => {
      const partial = 'Interrupted.';
      const { done, events, messages, prompts, logs } = await run(name, {
        answers: [1, 1], retry: yolo,
        candidates: cancel ? [candidate, replacement, partial] : [candidate, replacement],
        cancelAt: cancel ? partial : undefined,
      });
      assert.equal(logs.length, 4);
      assert.equal(done.text, replacement);
      assert.equal(done.stopped, cancel);
      const warnings = eventsOf(events, 'decision_warning');
      if (cancel) assert.deepEqual(warnings, []);
      else assert.match(warnings[0].message, /retry failed/i);
      const reset = events.findLastIndex(({ type }) => type === 'decision_reset');
      assert.equal(deltaText(events.slice(reset + 1)), replacement);
      assert.deepEqual(messages.map(({ mes }) => mes), [user.mes, replacement]);
      assert.deepEqual(prompts.map(({ ttl }) => ttl),
        cancel ? [existing.ttl - 1] : [existing.ttl - 1, injected.ttl - 1]);
    });
  }
});
