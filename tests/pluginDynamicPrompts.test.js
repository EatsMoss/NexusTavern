import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MessageChannel } from 'node:worker_threads';
import { createPluginContributionHost } from '../src/core/plugins/contributions.js';
import { createPluginZipContributions } from '../server/services/pluginZipContributions.js';
import { createPluginZipContributionsBridge } from '../src/app/plugins/zipContributionsBridge.js';
import { createPluginRpcBroker } from '../src/core/plugins/rpcBroker.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';
import { resolveChatFilePath, readParsedJsonlChat, writeParsedJsonlChat } from '../server/services/chatJsonlCodec.js';
import { pluginHistoryRevision } from '../server/services/pluginHistory.js';
import { prepareChatPrompt } from '../server/services/promptPreparation.js';

const target = { cardId: 'dynamic-fixture', chatFile: 'first.jsonl' };
const value = (content) => ({ content, role: 'system', position: 'before-history', tokenBudget: 100 });
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };

function setup(t, options = {}) {
  let grants = ['history.read', 'prompt.contribute'];
  const contributions = createPluginContributionHost({ timeoutMs: 500 });
  const parsed = { messages: [{ mes: 'Previous answer', is_user: false }] };
  const zip = createPluginZipContributions({ contributions, authorizeRuntime: () => grants,
    resolve: () => ({ filePath: 'fixture' }), read: () => parsed, ...options });
  const controller = new AbortController(); const disposers = [];
  const bridge = createPluginZipContributionsBridge({ tokens: new Map([['fixture.package', 'token']]),
    chatContext: { getSelection: () => target },
    transport: async (id, { token, operation, request }) => ({ value: zip.execute(id, token, operation, request) }) });
  const api = bridge.bind({ pluginId: 'fixture.package', onDispose: (fn) => disposers.push(fn) },
    { createCapabilityLease: () => ({ signal: controller.signal, assertCurrent() { controller.signal.throwIfAborted(); }, close() {} }) });
  const { port1, port2 } = new MessageChannel(); const channel = 'a'.repeat(64);
  const broker = createPluginRpcBroker({ port: port1, channel, context: { signal: controller.signal,
    context: { getSelectedChat() {} }, events: { subscribeSelectedChat() {} }, commands: { stopSelectedChatGeneration() {} }, zipContributions: api } });
  const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); for (const dispose of disposers) dispose(); zip.shutdown(); });
  const prepare = (request = {}, context = {}) => contributions.preparePrompt({ target, contextTokens: 1000,
    model: { modelId: 'synthetic', protocol: 'openai' }, ...context }, { estimateTokens: () => 2, ...request });
  return { zip, client, contributions, parsed, prepare, revoke: () => { grants = []; } };
}

test('dynamic sandbox prompt receives persisted Send context and contributes through the real compiler', async (t) => {
  const { filePath } = resolveChatFilePath(target.cardId, target.chatFile, false);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  await writeParsedJsonlChat(filePath, {}, [{ mes: 'Previous answer', is_user: false }]);
  const { client, contributions } = setup(t, { resolve: () => ({ filePath }), read: readParsedJsonlChat });
  let received;
  await client.api.prompt.registerDynamic({ id: 'turn' }, async (context, { signal }) => {
    signal.throwIfAborted(); received = context;
    return value(`Rule for: ${context.history.messages.at(-1).content}`);
  });
  const parsed = readParsedJsonlChat(filePath);
  await writeParsedJsonlChat(filePath, parsed.header, [...parsed.messages, { mes: 'Roll initiative', is_user: true }]);
  const compiled = await prepareChatPrompt({ characterAvatar: target.cardId, chatFileName: target.chatFile,
    cardOverride: { name: 'Fixture' }, targetModel: { modelId: 'synthetic', protocol: 'openai' },
    presetOverride: { data: { openai_max_context: 2048, openai_max_tokens: 32, squash_system_messages: false },
      orderedPrompts: [{ identifier: 'chatHistory', marker: true, enabled: true }] } }, { contributions });
  assert.ok(compiled.messages.some(({ content }) => content.includes('Rule for: Roll initiative')));
  assert.deepEqual(received.history.messages.at(-1), { role: 'user', content: 'Roll initiative' });
  assert.equal(received.history.revision, pluginHistoryRevision(readParsedJsonlChat(filePath).messages));
  assert.deepEqual(received.target, target); assert.equal(received.model.modelId, 'synthetic');
});

test('dynamic callbacks are fresh, chat-bound, scoped and can return null without tools.execute', async (t) => {
  const { client, parsed, prepare } = setup(t); const seen = [];
  await client.api.prompt.registerDynamic({ id: 'turn' }, (context) => {
    seen.push(context); return context.mode === 'continue' ? null : value(context.history.messages.at(-1).content);
  });
  assert.equal((await prepare()).contributions[0].content, 'Previous answer');
  parsed.messages.push({ mes: 'New turn', is_user: true, apiKey: 'private', extra: { secret: 'private' } });
  assert.equal((await prepare({}, { apiKey: 'private', samplers: { secret: 'private' } })).contributions[0].content, 'New turn');
  assert.doesNotMatch(JSON.stringify(seen), /private|apiKey|samplers/);
  assert.equal((await prepare({}, { mode: 'continue' })).trace[0].status, 'empty');
  assert.equal((await prepare({}, { target: { ...target, chatFile: 'other.jsonl' } })).contributions.length, 0);
  assert.equal(seen.length, 3);
});

test('dynamic callback errors and invalid output are traced; fail policy stops preparation', async (t) => {
  const { client, prepare } = setup(t);
  const remove = await client.api.prompt.registerDynamic({ id: 'bad' }, () => { throw new Error('private details'); });
  const result = await prepare(); assert.equal(result.contributions.length, 0);
  assert.equal(result.trace[0].code, 'PLUGIN_CONTRIBUTION_FAILED'); assert.doesNotMatch(JSON.stringify(result), /private details/);
  await remove();
  const invalid = await client.api.prompt.registerDynamic({ id: 'invalid' }, () => ({ ...value('x'), role: 'invalid' }));
  assert.equal((await prepare()).contributions.length, 0); await invalid();
  await client.api.prompt.registerDynamic({ id: 'fail', errorPolicy: 'fail' }, () => { throw new Error('fail'); });
  await assert.rejects(prepare(), { code: 'PLUGIN_CONTRIBUTION_FAILED' });
});

test('Stop cancels a running dynamic callback and rejects late results', async (t) => {
  const { client, prepare, zip } = setup(t); const started = deferred(); const stopped = deferred(); const release = deferred();
  await client.api.prompt.registerDynamic({ id: 'slow' }, async (_context, { signal }) => {
    signal.addEventListener('abort', stopped.resolve, { once: true }); started.resolve();
    await release.promise; signal.throwIfAborted(); return value('late');
  });
  const controller = new AbortController(); const pending = prepare({ signal: controller.signal });
  const rejected = assert.rejects(pending); await started.promise; controller.abort(); await rejected; await stopped.promise;
  release.resolve();
  assert.deepEqual(zip.execute('fixture.package', 'token', 'nextPrompt', {}), []);
});

test('timeout cancels dynamic work and marks the skipped contribution', async (t) => {
  const { client, prepare } = setup(t); const stopped = deferred();
  await client.api.prompt.registerDynamic({ id: 'timeout' }, (_context, { signal }) => new Promise((resolve) => {
    signal.addEventListener('abort', () => { stopped.resolve(); resolve(null); }, { once: true });
  }));
  const result = await prepare(); assert.equal(result.trace[0].code, 'PLUGIN_CONTRIBUTION_TIMEOUT');
  await stopped.promise;
});

test('unregister cancels dynamic work; runtime closure leaves no registration', async (t) => {
  const { client, prepare, zip } = setup(t); const started = deferred(); const stopped = deferred();
  const remove = await client.api.prompt.registerDynamic({ id: 'remove' }, (_context, { signal }) => new Promise((resolve) => {
    signal.addEventListener('abort', () => { stopped.resolve(); resolve(null); }, { once: true }); started.resolve();
  }));
  const pending = prepare(); const rejected = assert.rejects(pending, { code: 'PLUGIN_CONTRIBUTION_STALE' });
  await started.promise; await remove(); await stopped.promise; await rejected;
  assert.equal((await prepare()).trace.length, 0);
  await client.api.prompt.registerDynamic({ id: 'close' }, () => value('closed'));
  zip.close('fixture.package', 'token'); assert.equal((await prepare()).trace.length, 0);
});

test('prompt queue refuses late results, revoked grants and cross-session access', async (t) => {
  const { zip, prepare, revoke } = setup(t);
  zip.execute('fixture.package', 'token', 'promptDynamic', { id: 'turn', target });
  const pending = prepare();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(zip.execute('fixture.package', 'other-token', 'nextPrompt', {}), []);
  const [call] = zip.execute('fixture.package', 'token', 'nextPrompt', {});
  assert.throws(() => zip.execute('fixture.package', 'other-token', 'resultPrompt', { id: call.id, value: value('x') }),
    { code: 'PLUGIN_CONTRIBUTION_INVALID' });
  zip.execute('fixture.package', 'token', 'resultPrompt', { id: call.id, value: null });
  assert.equal((await pending).trace[0].status, 'empty');
  assert.throws(() => zip.execute('fixture.package', 'token', 'resultPrompt', { id: call.id, value: null }));
  revoke(); assert.throws(() => zip.execute('fixture.package', 'token', 'nextPrompt', {}), { code: 'PLUGIN_PERMISSION_DENIED' });
});

test('prompt queue requires both grants and never accepts an undelivered result', async (t) => {
  for (const grants of [['tools.execute'], ['prompt.contribute'], ['history.read']]) {
    const { zip } = setup(t, { authorizeRuntime: () => grants });
    assert.throws(() => zip.execute('fixture.package', 'token', 'promptDynamic', { id: 'turn', target }),
      { code: 'PLUGIN_PERMISSION_DENIED' });
    assert.throws(() => zip.execute('fixture.package', 'token', 'nextPrompt', {}), { code: 'PLUGIN_PERMISSION_DENIED' });
  }
  const { zip, prepare } = setup(t);
  zip.execute('fixture.package', 'token', 'promptDynamic', { id: 'turn', target });
  const pending = prepare(); await new Promise((resolve) => setImmediate(resolve));
  assert.throws(() => zip.execute('fixture.package', 'token', 'resultPrompt', { id: 'unknown', value: null }),
    { code: 'PLUGIN_CONTRIBUTION_INVALID' });
  const [call] = zip.execute('fixture.package', 'token', 'nextPrompt', {});
  zip.close('fixture.package', 'token');
  await assert.rejects(pending, { code: 'PLUGIN_CONTRIBUTION_STALE' });
  assert.throws(() => zip.execute('fixture.package', 'token', 'resultPrompt', { id: call.id, value: null }),
    { code: 'PLUGIN_CONTRIBUTION_INVALID' });
});

test('history mutation during a dynamic callback invalidates canonical preparation', async (t) => {
  const { filePath } = resolveChatFilePath(target.cardId, target.chatFile, false);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  await writeParsedJsonlChat(filePath, {}, [{ mes: 'Current question', is_user: true }]);
  const { client, contributions } = setup(t, { resolve: () => ({ filePath }), read: readParsedJsonlChat });
  await client.api.prompt.registerDynamic({ id: 'edit' }, async () => {
    const parsed = readParsedJsonlChat(filePath);
    await writeParsedJsonlChat(filePath, parsed.header, [...parsed.messages, { mes: 'Foreign edit', is_user: true }]);
    return value('outdated');
  });
  await assert.rejects(prepareChatPrompt({ characterAvatar: target.cardId, chatFileName: target.chatFile,
    cardOverride: { name: 'Fixture' }, targetModel: { modelId: 'synthetic', protocol: 'openai' },
    presetOverride: { data: { openai_max_context: 2048, openai_max_tokens: 32 },
      orderedPrompts: [{ identifier: 'chatHistory', marker: true, enabled: true }] } }, { contributions }),
  { code: 'PLUGIN_PROMPT_STALE' });
});