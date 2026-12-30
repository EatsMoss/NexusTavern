import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { createPluginBeforeSendHost } from '../src/core/plugins/beforeSend.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginContributionHost } from '../src/core/plugins/contributions.js';
import { createPluginZipContributionsBridge } from '../src/app/plugins/zipContributionsBridge.js';
import { createPluginZipContributions } from '../server/services/pluginZipContributions.js';
import { createPluginPromptInjections } from '../server/services/pluginPromptInjections.js';
import { prepareChatPrompt } from '../server/services/promptPreparation.js';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';
import { packageManifest } from './pluginPackageHelpers.js';

const target = { cardId: 'Fixture.png', chatFile: 'first.jsonl' };
const value = { content: 'One-shot inventory: potion', role: 'system', position: 'before-history', tokenBudget: 64 };
const input = { text: 'hello', mode: 'reply', attachments: [] };
const tick = () => new Promise((resolve) => setImmediate(resolve));

async function setup(t, afterIssue) {
  let selection = { ...target, revision: 1 };
  const chatContext = { getSelection: () => selection, readStatus: () => ({}), subscribe: () => () => {} };
  const injections = createPluginPromptInjections(); const contributions = createPluginContributionHost();
  const zip = createPluginZipContributions({ contributions, promptInjections: injections,
    authorizeRuntime: () => ['messages.send.intercept', 'prompt.contribute'], resolve: () => ({ filePath: 'fixture' }) });
  const tokens = new Map(); const issued = [];
  const bridge = createPluginZipContributionsBridge({ tokens, chatContext, transport: async (id, args) => {
    const result = zip.execute(id, args.token, args.operation, args.request);
    if (args.operation === 'promptOnce') issued.push(result);
    if (args.operation === 'promptOnce') await afterIssue?.();
    return { value: result };
  } });
  const beforeSend = createPluginBeforeSendHost({ chatContext }); const contexts = new Map();
  const host = createPluginHost({ chatContext, beforeSend, zipContributions: bridge });
  t.after(async () => { await host.shutdown(); zip.shutdown(); });
  const add = async (id, grants = ['messages.send.intercept', 'prompt.contribute']) => {
    tokens.set(id, `token-${id}`);
    host.register(packageManifest({ id, permissions: { required: [], optional: ['messages.send.intercept', 'prompt.contribute'] } }),
      { activate(context) { contexts.set(id, context); } });
    host.setGrants(id, grants); await host.enable(id); return contexts.get(id).chat;
  };
  return { beforeSend, injections, contributions, host, contexts, issued, add, zip,
    switchChat() { selection = { ...selection, revision: 2 }; } };
}

test('real RPC → bridge → server permits → compiler applies injections to only one turn', async (t) => {
  const f = await setup(t); await f.add('fixture.sender');
  const { port1, port2 } = new MessageChannel(); const channel = 'd'.repeat(64);
  const broker = createPluginRpcBroker({ port: port1, channel, context: f.contexts.get('fixture.sender') });
  const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); });
  await client.api.chat.onBeforeSend(() => ({ text: 'modified', promptInjections: [value] }));
  const result = await f.beforeSend.intercept(input); const turn = result.injectionTurn;
  assert.equal(result.text, 'modified'); turn.assertCurrent();
  const admitted = f.injections.consume(turn.ids, { target, requestId: turn.requestId, mode: 'reply', retainAuthorization: true });
  const options = { characterAvatar: target.cardId, chatFileName: target.chatFile, cardOverride: { name: 'Fixture' },
    messagesOverride: [{ mes: 'modified', is_user: true }], targetModel: { modelId: 'synthetic', protocol: 'openai' },
    presetOverride: { data: { openai_max_context: 2048, openai_max_tokens: 32, squash_system_messages: false },
      orderedPrompts: [{ identifier: 'chatHistory', marker: true, enabled: true }] } };
  const compiled = await prepareChatPrompt(options, { contributions: f.contributions,
    oneShotContributions: admitted.contributions, assertOneShotCurrent: admitted.assertCurrent });
  assert.ok(compiled.messages.some((message) => message.content.includes(value.content)));
  assert.equal(compiled.pluginContributions[0].pluginId, 'fixture.sender');
  const later = await prepareChatPrompt(options, { contributions: f.contributions });
  assert.equal(later.messages.some((message) => message.content.includes(value.content)), false);
  // A model fallback of the same admitted generation reuses the server-owned values, not permits.
  assert.equal((await prepareChatPrompt(options, { contributions: f.contributions,
    oneShotContributions: admitted.contributions })).pluginContributions.length, 1);
  assert.throws(() => f.injections.consume(turn.ids, { target, requestId: turn.requestId, mode: 'reply' }));
  await turn.release();
});

test('later cancellation discards permits already issued by earlier interceptors', async (t) => {
  const f = await setup(t); const first = await f.add('fixture.a'); const second = await f.add('fixture.z');
  first.register(); second.register();
  const work = f.beforeSend.intercept(input); const call = first.next();
  first.result(call.id, { promptInjections: [value] });
  let next; while (!(next = second.next())) await tick();
  second.result(next.id, { cancel: true });
  assert.equal((await work).cancel, true);
  assert.equal(f.issued.length, 1);
  assert.throws(() => f.injections.consume(f.issued, { target, requestId: 'gen_other', mode: 'reply' }));
});

for (const cause of ['selection', 'unregister', 'revoke']) test(`transferred injection turn rejects ${cause} before append/generation`, async (t) => {
  const f = await setup(t); const api = await f.add('fixture.sender'); api.register();
  const work = f.beforeSend.intercept(input); const call = api.next(); api.result(call.id, { promptInjections: [value] });
  const { injectionTurn: turn } = await work;
  if (cause === 'selection') f.switchChat();
  if (cause === 'unregister') api.unregister();
  if (cause === 'revoke') f.host.setGrants('fixture.sender', ['messages.send.intercept']);
  assert.throws(() => turn.assertCurrent()); await turn.release();
});

test('prompt injections require prompt permission and reject plugin-forged attribution', async (t) => {
  for (const forged of [false, true]) {
    const f = await setup(t); const api = await f.add('fixture.sender', forged
      ? ['messages.send.intercept', 'prompt.contribute'] : ['messages.send.intercept']); api.register();
    const work = f.beforeSend.intercept(input); const rejected = assert.rejects(work);
    const call = api.next(); api.result(call.id, { promptInjections: [{ ...value, ...(forged ? { pluginId: 'forged.package' } : {}) }] });
    await rejected; assert.equal(f.issued.length, 0);
  }
});

test('chat change while server authorization is in flight discards the late permit', async (t) => {
  let ready; let resume;
  const issuing = new Promise((resolve) => { ready = resolve; });
  const pending = new Promise((resolve) => { resume = resolve; });
  const f = await setup(t, async () => { ready(); await pending; });
  const api = await f.add('fixture.sender'); api.register();
  const work = f.beforeSend.intercept(input); const rejected = assert.rejects(work);
  const call = api.next(); api.result(call.id, { promptInjections: [value] });
  await issuing; f.switchChat(); resume(); await rejected;
  assert.throws(() => f.injections.consume(f.issued, { target, requestId: 'gen_later', mode: 'reply' }));
});

test('runtime closure while server authorization is in flight discards the late permit', async (t) => {
  let ready; let resume;
  const issuing = new Promise((resolve) => { ready = resolve; });
  const pending = new Promise((resolve) => { resume = resolve; });
  const f = await setup(t, async () => { ready(); await pending; });
  const api = await f.add('fixture.sender'); api.register();
  const work = f.beforeSend.intercept(input); const rejected = assert.rejects(work);
  const call = api.next(); api.result(call.id, { promptInjections: [value] });
  await issuing; await f.host.disable('fixture.sender'); resume(); await rejected;
  assert.throws(() => f.injections.consume(f.issued, { target, requestId: 'gen_later', mode: 'reply' }));
});

test('compiler rejects a consumed injection after server runtime closure', async (t) => {
  const f = await setup(t); const api = await f.add('fixture.sender'); api.register();
  const work = f.beforeSend.intercept(input); const call = api.next(); api.result(call.id, { promptInjections: [value] });
  const { injectionTurn: turn } = await work;
  const admission = f.injections.consume(turn.ids, { target, requestId: turn.requestId, mode: 'reply', retainAuthorization: true });
  f.zip.close('fixture.sender', 'token-fixture.sender');
  await assert.rejects(prepareChatPrompt({}, { contributions: f.contributions,
    oneShotContributions: admission.contributions, assertOneShotCurrent: admission.assertCurrent }), { name: 'AbortError' });
  await turn.release();
});