import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultDecisionTree } from '../src/core/chats/decisionContract.js';
import { runDecisionTree } from '../src/core/chats/decisionTree.js';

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
  connectionId: '', state, questions, ...fields,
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
  const levels = ['Low', 'Medium', 'High'].map((label, i) => ({
    id: label, label, actions: [inject(`level ${i}`)],
  }));
  const scores = {
    exact: { type: 'score', value: 0 },
    rounded: { type: 'score', value: 1.0097 },
    roundUp: { type: 'score', value: 0.8, probabilities: [0.6, 0, 0.4] },
  };
  const child = node('Child of {{char}}', Object.keys(scores).map((id) =>
    question(id, { type: 'score', mode: 'options', instructions: '', options: levels })));
  const config = enabled(node('{{char}}|{{lastMessage}}|{{lastUserMessage}}', [
    question('intent', {
      type: 'choice', mode: 'options',
      instructions: '{{setvar::node::value}}Read {{getvar::node}} for {{user}}.',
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
      type: 'score', threshold: 1.005, options: levels,
      then: [inject('threshold', { role: 'user' })], else: [regenerate],
    }),
    question('flag', { then: [regenerate], else: [inject('below')] }),
  ], { connectionId: 'saved' }));
  const signal = new AbortController().signal;
  const calls = [];
  const result = await runDecisionTree({ config, context, signal,
    decide: async (request, receivedSignal) => {
      assert.equal(receivedSignal, signal);
      calls.push(request);
      if (request.connectionId === 'saved') {
        return { answers: {
          flag: noul(0.49), quality: { type: 'score', value: 1.0097 },
          intent: { type: 'choice', value: 'follow' },
        } };
      }
      return { answers: scores };
    },
  });
  assert.deepEqual(calls, [{
    connectionId: 'saved', input: `Kit|${message}|{{user}}`, questions: {
      intent: { type: 'choice', instructions: 'Read value for Jo.',
        criteria: { skip: 'Skip', follow: 'Follow Kit' } },
      quality: { type: 'score', instructions: 'Evaluate.',
        criteria: ['Low', 'Medium', 'High'] },
      flag: { type: 'noul', instructions: 'Evaluate.' },
    },
  }, { input: 'Child of Kit', questions: Object.fromEntries(Object.keys(scores)
    .map((id) => [id, { type: 'score', criteria: ['Low', 'Medium', 'High'] }])) }]);
  assert.deepEqual(result, { regenerate: false, prompts: [
    prompt(`${message} -> Kit`),
    prompt('level 0'), prompt('level 1'), prompt('level 1'),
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

test('skip unavailable decisions and sanitize warnings', async () => {
  const warnings = [];
  const onWarning = (message) => warnings.push(message);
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
  const result = await runDecisionTree({ config, onWarning, decide: ({ input }) => {
    calls.push(input);
    if (input === child.state) throw new Error('private-credential');
    return { answers: {
      first: noul(1), refused: { type: 'refusal', value: null }, last: noul(1),
    } };
  } });
  assert.deepEqual(calls, ['Root', child.state]);
  assert.deepEqual(result, { regenerate: false, prompts: [prompt('retained')] });
  for (const reason of [/questions/, /State/, /connection/, /no usable/, /declined/]) {
    assert.ok(warnings.some((message) => reason.test(message)), String(reason));
  }
  assert.doesNotMatch(JSON.stringify(warnings), /private-/);
});

test('preserve cancellation before and during a decision', async (t) => {
  const config = enabled(node('Root', [question('first')]));
  const warnings = [];
  t.mock.method(console, 'warn', (warning) => warnings.push(warning));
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
