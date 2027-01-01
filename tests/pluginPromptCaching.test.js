import assert from 'node:assert/strict';
import test from 'node:test';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginContributionHost } from '../src/core/plugins/contributions.js';
import { compileChatPrompt } from '../server/services/promptCompiler.js';
import { prepareChatPrompt } from '../server/services/promptPreparation.js';
import { buildProviderRequestPayload, applyPromptCachingBreakpoints } from '../server/services/llmProviderAdapters.js';
import { resolveModelCapabilities } from '../server/services/modelCapabilities.js';
import { manifest } from '../tools/plugin-examples/memory-contribution/index.js';

test('async prompt boundary evaluates native macros once and cache breakpoints contain final contribution text', async (t) => {
  const contributions = createPluginContributionHost();
  const host = createPluginHost({ contributions, chatContext: {
    getSelection: () => ({ revision: 1, cardId: null, chatFile: null }), readStatus: () => ({ loading: false, isGenerating: false }),
  } });
  t.after(() => host.shutdown());
  let content = 'MEMORY ONE';
  host.register({ ...manifest, permissions: { required: ['prompt.contribute'] } }, { activate(api) {
    api.prompt.register({ id: 'memory' }, () => ({ content, role: 'system', position: 'before-history', tokenBudget: 40 }));
  } });
  host.setGrants(manifest.id, ['prompt.contribute']); await host.enable(manifest.id);
  let compilationCalls = 0;
  const options = { cardOverride: { name: 'Fixture' }, messagesOverride: [{ is_user: true, mes: 'Question' }],
    presetOverride: { data: { squash_system_messages: false }, orderedPrompts: [
      { identifier: 'main', content: 'Instructions {{random::A::B}}', role: 'system', enabled: true },
      { identifier: 'chatHistory', marker: true, enabled: true }] },
    targetModel: { protocol: 'anthropic', upstreamModelId: 'claude-sonnet-4-5', modelId: 'claude-sonnet-4-5' } };
  const compile = (args) => { compilationCalls += 1; return compileChatPrompt(args); };
  let randomCalls = 0;
  const nativeRandom = Math.random;
  Math.random = () => { randomCalls += 1; return nativeRandom(); };
  t.after(() => { Math.random = nativeRandom; });
  const first = await prepareChatPrompt(options, { contributions, compile });
  assert.equal(compilationCalls, 1);
  assert.equal(randomCalls, 1);
  const cacheConfig = { enabled: true, cacheSystemPrompt: true, cacheHistoryAtDepth: true, historyDepth: 1, ttl: '5m', enableOnProxies: true };
  const payload = buildProviderRequestPayload(options.targetModel, first,
    resolveModelCapabilities({ modelId: 'claude-sonnet-4-5', protocol: 'anthropic' }), false);
  applyPromptCachingBreakpoints(payload, options.targetModel, cacheConfig);
  assert.match(JSON.stringify(payload.system), /MEMORY ONE/); assert.match(JSON.stringify(payload.system), /cache_control/);
  content = 'MEMORY TWO';
  const second = await prepareChatPrompt(options, { contributions, compile });
  assert.equal(randomCalls, 2);
  assert.equal(compilationCalls, 2); assert.match(JSON.stringify(second.messages), /MEMORY TWO/);
  assert.doesNotMatch(JSON.stringify(second.messages), /MEMORY ONE/);
  assert.match(JSON.stringify(first.messages), /MEMORY ONE/);
});
