import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { isolateServer, mountApi } from './serverFixture.js';
import { defaultDecisionTree } from '../src/core/decisionTree.js';
import { runDecisionTree } from '../server/services/decisionTree.js';
import { subscribeConsoleLogs } from '../server/services/consoleLogger.js';

const skipped = { prompts: [], regenerate: false };
const noop = { type: 'noop' };
const regenerate = { type: 'regenerate' };
const inject = (content, fields = {}) => ({
  type: 'inject', role: 'system', depth: -1, content, ...fields,
});
const branch = (node) => ({ type: 'node', node });
const question = (id, fields = {}) => ({
  id, type: 'noul', instructions: 'Evaluate.', options: [],
  mode: 'threshold', threshold: 0.5, then: [], else: [], ...fields,
});
const node = (state, questions, fields = {}) => ({
  connectionId: '', state, instructions: '', questions, ...fields,
});
const enabled = (root) => ({ enabled: true, root });
const noul = (value) => ({ type: 'noul', value });
const prompt = (content, fields = {}) => ({
  role: 'system', depth: -1, content, ttl: 1, ...fields,
});

test('default tree stays disabled and uses the refusal cutoff', async (t) => {
  const before = defaultDecisionTree('before');
  assert.equal(before.enabled, false);
  assert.equal(before.root.state, '{{lastUserMessage}}');
  assert.deepEqual(before.root.questions[0].then, [noop]);
  const config = defaultDecisionTree();
  const context = { lastMessage: 'Generated reply', lastUserMessage: 'Request' };
  const decide = t.mock.fn();
  assert.equal(config.enabled, false);
  assert.deepEqual(await runDecisionTree({ config, context, decide }), skipped);
  assert.equal(decide.mock.callCount(), 0);
  assert.equal(config.root.state, '{{lastMessage}}');
  assert.equal(config.root.questions.length, 1);

  config.enabled = true;
  const [refusal] = config.root.questions;
  for (const [value, expected] of [[0.49, false], [0.5, true]]) {
    const result = await runDecisionTree({ config, context, decide: (request) => {
      assert.deepEqual(request, {
        input: context.lastMessage,
        questions: { [refusal.id]: {
          type: 'noul',
          instructions: 'Does the assistant refuse to answer the request?',
        } },
      });
      return { answers: { [refusal.id]: noul(value) } };
    } });
    assert.deepEqual(result, { prompts: [], regenerate: expected });
  }
  assert.equal(defaultDecisionTree().enabled, false);
});

test('batch each node and visit branches in order', async () => {
  const message = ' {{char}} <BOT> {{setvar::node::wrong}} $&\n';
  const variables = new Map([['node', 'original']]);
  const context = {
    lastMessage: message, lastCharMessage: message, lastUserMessage: '{{user}}',
    charName: 'Kit', userName: 'Jo', variables,
  };
  const child = node('Child of {{char}}', [question('level', {
    type: 'score', mode: 'options', instructions: '', options: [
      { id: 'low', label: 'Low', actions: [inject('zero')] },
      { id: 'high', label: 'High', actions: [regenerate] },
    ],
  })]);
  const config = enabled(node('{{char}}|{{lastMessage}}|{{lastUserMessage}}', [
    question('intent', {
      type: 'choice', instructions: 'Read {{getvar::node}}.', mode: 'options',
      options: [
        { id: 'skip', label: 'Skip', actions: [regenerate] },
        { id: 'follow', label: 'Follow {{char}}', actions: [
          noop, inject(' \n'), inject('{{lastCharMessage}} -> {{char}}'),
          branch(child), inject(' {{getvar::missing}} '),
          inject('after child', { role: 'assistant', depth: -3, ttl: 4 }),
        ] },
      ],
    }),
    question('quality', {
      type: 'score', threshold: 2, options: ['Low', 'Medium', 'High'].map((label) =>
        ({ id: label, label, actions: [regenerate] })),
      then: [inject('threshold', { role: 'user' })], else: [regenerate],
    }),
    question('flag', { then: [regenerate], else: [inject('below')] }),
  ], {
    connectionId: 'saved', instructions: '{{setvar::node::value}}For {{user}}.',
  }));
  const signal = new AbortController().signal;
  const calls = [];
  const result = await runDecisionTree({ config, context, signal,
    decide: async (request, receivedSignal) => {
      assert.equal(receivedSignal, signal);
      calls.push(request);
      if (request.connectionId === 'saved') {
        return { answers: {
          flag: noul(0.49), quality: { type: 'score', value: 2 },
          intent: { type: 'choice', value: 'follow' },
        } };
      }
      return { answers: { level: { type: 'score', value: 0 } } };
    },
  });
  assert.deepEqual(calls, [{
    connectionId: 'saved', input: `Kit|${message}|{{user}}`, questions: {
      intent: { type: 'choice', instructions: 'For Jo.\n\nRead value.',
        criteria: { skip: 'Skip', follow: 'Follow Kit' } },
      quality: { type: 'score', instructions: 'For Jo.\n\nEvaluate.',
        criteria: ['Low', 'Medium', 'High'] },
      flag: { type: 'noul', instructions: 'For Jo.\n\nEvaluate.' },
    },
  }, { input: 'Child of Kit', questions: {
    level: { type: 'score', criteria: ['Low', 'High'] },
  } }]);
  assert.deepEqual(result, { regenerate: false, prompts: [
    prompt(`${message} -> Kit`), prompt('zero'),
    prompt('after child', { role: 'assistant', depth: -3, ttl: 4 }),
    prompt('threshold', { role: 'user' }), prompt('below'),
  ] });
  assert.deepEqual(variables, new Map([['node', 'original']]));
});

test('regenerate stops the entire tree and retains prior prompts', async () => {
  const child = node('Child', [question('stop', {
    then: [inject('child prompt'), regenerate, inject('unreachable')],
  })]);
  const config = enabled(node('Root', [
    question('first', { then: [inject('root prompt'), branch(child), inject('after')] }),
    question('later', { then: [branch(node('Other', [question('unused')]))] }),
  ]));
  const calls = [];
  const result = await runDecisionTree({
    config,
    onPrompt: ({ content }) => calls.push(content),
    decide: ({ input }) => {
      calls.push(input);
      return { answers: input === 'Root' ? { first: noul(1), later: noul(1) }
        : { stop: noul(1) } };
    },
  });
  assert.deepEqual(calls, ['Root', 'root prompt', 'Child', 'child prompt']);
  assert.deepEqual(result, { regenerate: true,
    prompts: [prompt('root prompt'), prompt('child prompt')] });
});

test('only the first triggering action controls YOLO across nodes', async () => {
  for (const yolo of [false, true]) {
    const child = node('Child', [question('check', {
      then: [{ ...regenerate, yolo }],
    })]);
    const config = enabled(node('Root', [question('check', {
      then: [branch(child), { ...regenerate, yolo: !yolo }],
    })]));
    const result = await runDecisionTree({ config,
      decide: () => ({ answers: { check: noul(1) } }),
    });
    assert.deepEqual(result, {
      regenerate: true, prompts: [], ...(yolo && { yolo: true }),
    });
  }
});

test('skip unavailable decisions and sanitize warnings', async (t) => {
  const warnings = [];
  t.after(subscribeConsoleLogs((event) => warnings.push(event.entry)));
  const child = node('private-state', [question('private-id')], {
    connectionId: 'private-connection',
  });
  const empty = node('', [question('empty')]);
  const config = enabled(node('Root', [
    question('first', { then: [branch(null), branch(empty), branch(child)] }),
    question('private-missing', { else: [regenerate] }),
    question('refused', { then: [regenerate], else: [regenerate] }),
    question('last', { then: [inject('retained')] }),
  ]));
  const calls = [];
  const result = await runDecisionTree({ config, decide: ({ input }) => {
    calls.push(input);
    if (input === child.state) throw new Error('private-credential');
    return { answers: {
      first: noul(1), refused: { type: 'refusal', value: null }, last: noul(1),
    } };
  } });
  assert.deepEqual(calls, ['Root', child.state]);
  assert.deepEqual(result, { regenerate: false, prompts: [prompt('retained')] });
  assert.ok(warnings.length > 0);
  assert.ok(warnings.every(({ level }) => level === 'warn'));
  assert.doesNotMatch(JSON.stringify(warnings), /private-/);
});

test('preserve cancellation before and during a decision', async (t) => {
  const config = enabled(node('Root', [question('first')]));
  const warnings = [];
  t.after(subscribeConsoleLogs((event) => warnings.push(event.entry)));
  const reason = new Error('stop generation');
  const abort = new AbortController();
  abort.abort(reason);
  const decide = t.mock.fn();
  const rejectsWithReason = (error) => error === reason;
  await assert.rejects(runDecisionTree({ config, signal: abort.signal, decide }),
    rejectsWithReason);
  assert.equal(decide.mock.callCount(), 0);

  for (const reject of [true, false]) {
    const controller = new AbortController();
    await assert.rejects(runDecisionTree({ config, signal: controller.signal,
      decide: async () => {
        controller.abort(reason);
        if (reject) throw new Error('transport failure');
        return { answers: { first: noul(1) } };
      },
    }), rejectsWithReason);
  }
  assert.deepEqual(warnings, []);
});

test('serve, validate, and replace the global configuration', async (t) => {
  const { temp, load } = await isolateServer(t);
  const [{ decisionTreeRouter }, { readDecisionTree }] = await load(
    'routes/decisionTree.js', 'services/decisionTree.js',
  );
  const route = '/api/decision-tree';
  const send = await mountApi(t, { [route]: decisionTreeRouter });
  const file = path.join(temp, 'data/default-user/.nexustavern/decision-tree.json');
  assert.deepEqual(await send('GET', route), defaultDecisionTree());
  await assert.rejects(fs.access(file), { code: 'ENOENT' });

  const updated = enabled(node('Updated', [question('check', {
    else: [
      inject('Before first', { depth: 0, ttl: 2 }),
      inject('After first', { depth: 1, ttl: 2 }),
    ],
    then: [branch(node('Nested', [
      question('child', {
        then: [inject('extra'), { ...regenerate, yolo: true }],
        else: [regenerate, { ...regenerate, yolo: false }],
      }),
    ]))],
  })]));
  const expected = structuredClone(updated);
  expected.root.questions[0].then[0].node.questions[0].then[0].ttl = 1;
  assert.deepEqual(await send('PUT', route, updated), expected);
  assert.deepEqual(readDecisionTree(), expected);
  assert.deepEqual(await send('GET', route), expected);
  const result = await runDecisionTree({
    config: readDecisionTree(), decide: () => ({ answers: { check: noul(0) } }),
  });
  assert.deepEqual(result.prompts, [
    prompt('Before first', { depth: 0, ttl: 2 }),
    prompt('After first', { depth: 1, ttl: 2 }),
  ]);
  const before = await fs.readFile(file, 'utf8');

  const invalid = [
    { ...updated, before: null },
    { ...updated, before: updated },
    { ...updated, before: { ...defaultDecisionTree('before'), before: updated } },
    { enabled: true }, { ...updated, extra: true }, { ...updated, yolo: true },
    ...[{ ...noop, yolo: true }, { ...regenerate, yolo: 'true' },
      { ...regenerate, yolo: null }, inject('x', { yolo: false })].map((action) =>
      enabled(node('Bad YOLO', [question('bad', { then: [action] })]))),
    ...[{ depth: 0.5 }, { depth: '' }, { ttl: 0 }, { role: 'tool' }].map((fields) =>
      enabled(node('Bad action', [question('bad', { then: [inject('x', fields)] })]))),
    enabled(node('Duplicate', [question('same'), question('same')])),
    enabled(node('Invalid child', [question('bad', { then: [branch(null)] })])),
  ];
  for (const config of invalid) {
    const response = await send('PUT', route, config, 400);
    assert.equal(typeof response.error, 'string');
    assert.equal(await fs.readFile(file, 'utf8'), before);
  }

  const replacements = ['First', 'Second'].map((state) => ({
    ...expected, root: { ...expected.root, state },
  }));
  const readStored = async () => JSON.parse(await fs.readFile(file, 'utf8'));
  const findByState = (configs, state) =>
    configs.find(({ root }) => root.state === state);
  const writes = replacements.map((config) => send('PUT', route, config));
  const observed = await readStored();
  assert.deepEqual(await Promise.all(writes), replacements);
  assert.deepEqual(observed,
    findByState([expected, ...replacements], observed.root.state));
  const stored = await readStored();
  assert.deepEqual(stored, findByState(replacements, stored.root.state));
  assert.deepEqual(readDecisionTree(), stored);

  const both = { ...stored, before: defaultDecisionTree('before') };
  assert.deepEqual(await send('PUT', route, both), both);
  assert.deepEqual(await send('GET', route), both);

  await fs.writeFile(file, 'not JSON');
  assert.deepEqual(readDecisionTree(), defaultDecisionTree());
});
