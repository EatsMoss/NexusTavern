import test from 'node:test';
import assert from 'node:assert/strict';
import { createPluginPromptInjections } from '../server/services/pluginPromptInjections.js';
import { createPluginZipContributions } from '../server/services/pluginZipContributions.js';
import { createPluginContributionHost } from '../src/core/plugins/contributions.js';
import { streamChatGeneration } from '../server/services/llmStreamer.js';

const target = { cardId: 'Fixture.png', chatFile: 'first.jsonl' };
const value = { content: 'Inventory: one potion', role: 'system', position: 'before-history', tokenBudget: 64 };
const context = { target, requestId: 'gen_first', mode: 'reply' };
const request = { target, requestId: context.requestId, values: [value] };

function setup(t, options = {}) {
  let grants = ['messages.send.intercept', 'prompt.contribute'];
  const injections = createPluginPromptInjections(options);
  const zip = createPluginZipContributions({ promptInjections: injections, contributions: createPluginContributionHost(),
    authorizeRuntime: (id, token) => {
      if (id !== 'fixture.package' || token !== 'runtime') throw new Error('Unknown runtime');
      return grants;
    }, resolve: () => ({ filePath: 'fixture' }) });
  t.after(() => zip.shutdown());
  return { zip, injections, issue: (raw = request) => zip.execute('fixture.package', 'runtime', 'promptOnce', raw),
    setGrants: (next) => { grants = next; } };
}

test('server-authorized one-shot injections carry package attribution and cannot be replayed', (t) => {
  const { injections, issue } = setup(t);
  const id = issue();
  assert.equal(typeof id, 'string');
  const result = injections.consume([id], context);
  assert.equal(result.length, 1);
  assert.equal(result[0].content, value.content);
  assert.equal(result[0].pluginId, 'fixture.package');
  assert.equal(result[0].source, 'plugin:fixture.package/send-0');
  assert.throws(() => injections.consume([id], context), { code: 'PLUGIN_CONTRIBUTION_INVALID' });
});

test('issuing one-shot injections requires both interception and prompt permissions', (t) => {
  const { issue, setGrants } = setup(t);
  for (const grants of [[], ['messages.send.intercept'], ['prompt.contribute']]) {
    setGrants(grants);
    assert.throws(() => issue(), { code: 'PLUGIN_PERMISSION_DENIED' });
  }
});

test('server rechecks permission at consumption and burns revoked permits', (t) => {
  const { issue, injections, setGrants } = setup(t);
  const id = issue(); setGrants(['messages.send.intercept']);
  assert.throws(() => injections.consume([id], context), { code: 'PLUGIN_PERMISSION_DENIED' });
  setGrants(['messages.send.intercept', 'prompt.contribute']);
  assert.throws(() => injections.consume([id], context), { code: 'PLUGIN_CONTRIBUTION_INVALID' });
});

test('runtime closure invalidates every pending one-shot permit', (t) => {
  const { issue, injections, zip } = setup(t);
  const id = issue(); zip.close('fixture.package', 'runtime');
  assert.throws(() => injections.consume([id], context), { code: 'PLUGIN_CONTRIBUTION_INVALID' });
});

test('a mismatched plugin cannot close another runtime injection permits', (t) => {
  const { issue, injections, zip } = setup(t);
  const id = issue(); zip.close('other.package', 'runtime');
  assert.equal(injections.consume([id], context).length, 1);
});

test('one-shot permits reject chat/card changes, later turns and swipes without leaving a reusable permit', (t) => {
  const { issue, injections } = setup(t);
  for (const patch of [{ target: { ...target, cardId: 'Other.png' } },
    { target: { ...target, chatFile: 'second.jsonl' } }, { requestId: 'gen_later' }, { mode: 'swipe' }]) {
    const id = issue();
    assert.throws(() => injections.consume([id], { ...context, ...patch }), { code: 'PLUGIN_CONTRIBUTION_INVALID' });
    assert.throws(() => injections.consume([id], context), { code: 'PLUGIN_CONTRIBUTION_INVALID' });
  }
});

test('aborted admission burns the pending permit', (t) => {
  const { issue, injections } = setup(t);
  const id = issue(); const controller = new AbortController(); controller.abort();
  assert.throws(() => injections.consume([id], { ...context, signal: controller.signal }), { name: 'AbortError' });
  assert.throws(() => injections.consume([id], context), { code: 'PLUGIN_CONTRIBUTION_INVALID' });
});

test('forged batch IDs invalidate the entire batch atomically', (t) => {
  const { issue, injections } = setup(t);
  const id = issue();
  assert.throws(() => injections.consume([id, 'forged'], context), { code: 'PLUGIN_CONTRIBUTION_INVALID' });
  assert.throws(() => injections.consume([id], context), { code: 'PLUGIN_CONTRIBUTION_INVALID' });
});

test('one-shot injection request rejects client attribution and malformed contributions', (t) => {
  const { issue } = setup(t);
  for (const raw of [{ ...request, pluginId: 'forged.package' }, { ...request, requestId: '' },
    { ...request, target: { ...target, revision: 1 } }, { ...request, values: [] },
    { ...request, values: [{ ...value, pluginId: 'forged.package' }] },
    { ...request, values: [{ ...value, source: 'plugin:forged.package/id' }] },
    { ...request, values: [{ ...value, tokenBudget: 0 }] }]) {
    assert.throws(() => issue(raw), { code: 'PLUGIN_CONTRIBUTION_INVALID' });
  }
});

test('permits expire and bounded pending capacity is reclaimed', (t) => {
  let clock = 100;
  const { issue, injections } = setup(t, { now: () => clock, ttlMs: 10, maxPending: 1 });
  const first = issue();
  assert.throws(() => issue(), { code: 'PLUGIN_CONTRIBUTION_LIMIT' });
  clock += 10;
  const second = issue();
  assert.throws(() => injections.consume([first], context), { code: 'PLUGIN_CONTRIBUTION_INVALID' });
  assert.equal(injections.consume([second], { ...context, mode: 'continue' }).length, 1);
});

test('discard is runtime-bound, idempotent and prevents consumption', (t) => {
  const { issue, injections, zip } = setup(t);
  const id = issue();
  injections.discard('other-runtime', [id]);
  assert.equal(injections.consume([id], context).length, 1);
  const cancelled = issue();
  zip.execute('fixture.package', 'runtime', 'discardPromptOnce', { ids: [cancelled] });
  zip.execute('fixture.package', 'runtime', 'discardPromptOnce', { ids: [cancelled] });
  assert.throws(() => injections.consume([cancelled], context), { code: 'PLUGIN_CONTRIBUTION_INVALID' });
});

test('server canonical token estimator enforces injection budgets before issuing a permit', (t) => {
  const { issue } = setup(t);
  assert.throws(() => issue({ ...request, values: [{ ...value, tokenBudget: 1 }] }),
    { code: 'PLUGIN_CONTRIBUTION_BUDGET' });
});

test('actual generation entry rejects forged IDs and raw prompt objects before provider dispatch', async () => {
  for (const ephemeralPluginContributions of [['forged'], [value]]) {
    await assert.rejects(streamChatGeneration({ requestId: 'gen_forged', characterAvatar: target.cardId,
      chatFileName: target.chatFile, ephemeralPluginContributions }), { code: 'PLUGIN_CONTRIBUTION_INVALID' });
  }
});