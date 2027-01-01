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
import { pluginHistoryRevision } from '../server/services/pluginHistory.js';
import { resolveChatFilePath, readParsedJsonlChat, writeParsedJsonlChat } from '../server/services/chatJsonlCodec.js';
import { prepareChatPrompt } from '../server/services/promptPreparation.js';

const target = { cardId: 'zip-prompt-fixture', chatFile: 'first.jsonl' };
const value = { content: 'Party inventory: two healing potions', role: 'system', position: 'before-history', tokenBudget: 40 };
const preset = { data: { openai_max_context: 2048, openai_max_tokens: 32, squash_system_messages: false },
  orderedPrompts: [{ identifier: 'chatHistory', marker: true, enabled: true }] };

function setup(t, options = {}) {
  const contributions = createPluginContributionHost();
  let grants = ['history.read', 'prompt.contribute'];
  const parsed = { messages: [] };
  const zip = createPluginZipContributions({ contributions, authorizeRuntime: () => grants,
    resolve: () => ({ filePath: 'fixture' }), read: () => parsed, ...options });
  t.after(() => zip.shutdown());
  return { contributions, zip, parsed, revoke: () => { grants = []; } };
}

for (const withRevision of [false, true]) {
  test(`ZIP static prompt survives persisted Send with ${withRevision ? 'a prior' : 'no'} revision and no messagesOverride`, async (t) => {
    const { filePath } = resolveChatFilePath(target.cardId, target.chatFile, false);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    await writeParsedJsonlChat(filePath, {}, [{ mes: 'Previous answer', is_user: false }]);
    const revision = pluginHistoryRevision(readParsedJsonlChat(filePath).messages);
    const { contributions, zip } = setup(t, { resolve: () => ({ filePath }), read: readParsedJsonlChat });
    zip.execute('fixture.package', 'token', 'prompt', { id: 'inventory', target, value,
      ...(withRevision ? { revision } : {}) });
    const parsed = readParsedJsonlChat(filePath);
    await writeParsedJsonlChat(filePath, parsed.header, [...parsed.messages, { mes: 'Use a potion', is_user: true }]);
    assert.notEqual(pluginHistoryRevision(readParsedJsonlChat(filePath).messages), revision);
    const compiled = await prepareChatPrompt({ characterAvatar: target.cardId, chatFileName: target.chatFile,
      cardOverride: { name: 'Fixture' }, presetOverride: preset,
      targetModel: { modelId: 'synthetic', protocol: 'openai' } }, { contributions });
    assert.ok(compiled.messages.some(({ content }) => content.includes(value.content)));
    assert.ok(compiled.messages.some(({ content }) => content.includes('Use a potion')));
    assert.equal(compiled.pluginContributions.length, 1);
  });
}

test('ZIP static prompt remains chat-bound and disappears on removal, revocation and runtime closure', async (t) => {
  const { contributions, zip, revoke } = setup(t);
  const prepare = (selected = target) => contributions.preparePrompt({ target: selected, contextTokens: 100 }, { estimateTokens: () => 2 });
  zip.execute('fixture.package', 'token', 'prompt', { id: 'inventory', target, value });
  for (const other of [{ ...target, cardId: 'other' }, { ...target, chatFile: 'other.jsonl' }]) {
    assert.equal((await prepare(other)).contributions.length, 0);
  }
  assert.equal((await prepare()).contributions.length, 1);
  zip.execute('fixture.package', 'token', 'remove', { id: 'inventory' });
  assert.equal((await prepare()).contributions.length, 0);
  zip.execute('fixture.package', 'token', 'prompt', { id: 'inventory', target, value });
  revoke();
  assert.equal((await prepare()).contributions.length, 0);
  zip.close('fixture.package', 'token');
  assert.equal((await prepare()).trace.length, 0);
});

test('ZIP prompt rejects malformed revisions and strict mode without a revision', (t) => {
  const { zip } = setup(t);
  for (const patch of [{ strictRevision: true }, { strictRevision: 'true' }, { revision: '' }, { revision: 42 }, { revision: 'bad' }]) {
    assert.throws(() => zip.execute('fixture.package', 'token', 'prompt', { id: 'inventory', target, value, ...patch }),
      { code: 'PLUGIN_CONTRIBUTION_INVALID' });
  }
});

test('ZIP static prompt skips a missing chat', async (t) => {
  const { zip, contributions } = setup(t, { read: () => null });
  zip.execute('fixture.package', 'token', 'prompt', { id: 'inventory', target, value });
  const result = await contributions.preparePrompt({ target, contextTokens: 100 }, { estimateTokens: () => 2 });
  assert.equal(result.contributions.length, 0);
  assert.equal(result.trace[0].status, 'skipped');
});

test('real RPC and bridge carry optional and strict revisions to server registrations', async (t) => {
  const { zip, contributions, parsed } = setup(t);
  const controller = new AbortController(); const disposers = [];
  const bridge = createPluginZipContributionsBridge({ tokens: new Map([['fixture.package', 'token']]),
    chatContext: { getSelection: () => target },
    transport: async (id, { token, operation, request }) => ({ value: zip.execute(id, token, operation, request) }) });
  const api = bridge.bind({ pluginId: 'fixture.package', onDispose: (fn) => disposers.push(fn) },
    { createCapabilityLease: () => ({ signal: controller.signal, assertCurrent() { controller.signal.throwIfAborted(); }, close() {} }) });
  const { port1, port2 } = new MessageChannel(); const channel = 'a'.repeat(64);
  const broker = createPluginRpcBroker({ port: port1, channel, context: { signal: controller.signal,
    context: { getSelectedChat() {} }, events: { subscribeSelectedChat() {} }, commands: { stopSelectedChatGeneration() {} },
    zipContributions: api } });
  const client = createPluginRpcClient({ port: port2, channel, parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); broker.close(); for (const dispose of disposers) dispose(); });
  const revision = pluginHistoryRevision(parsed.messages);
  const remove = await client.api.prompt.register({ id: 'static' }, value);
  await client.api.prompt.register({ id: 'strict', strictRevision: true }, value, revision);
  const prepare = () => contributions.preparePrompt({ target, contextTokens: 100 }, { estimateTokens: () => 2 });
  assert.equal((await prepare()).contributions.length, 2);
  parsed.messages.push({ mes: 'New user message', is_user: true });
  const changed = await prepare();
  assert.equal(changed.contributions.length, 1);
  assert.equal(changed.contributions[0].id, 'static');
  assert.ok(changed.trace.some(({ status }) => status === 'skipped'));
  await remove();
  assert.equal((await prepare()).contributions.length, 0);
});