import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createTokenEstimateCache } from '../src/core/presets/tokenEstimateCache.js';
import {
  estimateTextTokens, estimateHistorySliceTokenBreakdown,
  clearTokenEstimateCaches, getTokenEstimateCacheStats, stripReasoningBlocksForTokens,
} from '../src/core/presets/tokenEstimator.js';
import { applyRegexPipeline } from '../src/core/regex/regexEngine.js';
import { buildRecapSyntheticRegexScript } from '../src/core/recap/recapEngine.js';

import { renderTemplate } from '../src/core/templates/engine.js';

const countLiteral = (text) => estimateTextTokens('{{variables.value}}', {
  variables: new Map([['value', text]]),
}, { useCache: false });

it('reports invalid templates without charging for source or errors', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(estimateTextTokens('{{missing}}'), 0);
  assert.match(warn.mock.calls[0].arguments.join(' '), /missing/);
});

// Independent pre-cache history algorithm: compare against all rules at exact depth.
function referenceBreakdown(messages, context, options) {
  const recap = options.recapConfig ? buildRecapSyntheticRegexScript(options.recapConfig) : null;
  const scripts = recap ? [recap, ...options.regexScripts] : options.regexScripts;
  let rawTokens = 0;
  let activeTokens = 0;
  for (const [index, message] of messages.entries()) {
    if (!message || message.is_system) continue;
    const isUser = Boolean(message.isUser ?? message.is_user);
    const raw = typeof message.text === 'string' ? message.text :
      Array.isArray(message.swipes) && typeof message.swipe_id === 'number' && message.swipes[message.swipe_id] !== undefined
        ? String(message.swipes[message.swipe_id]) : String(message.mes ?? '');
    const rendered = renderTemplate(raw, context ?? {});
    const clean = isUser ? rendered : stripReasoningBlocksForTokens(rendered);
    if (!clean.trim()) continue;
    const rawCount = countLiteral(clean);
    rawTokens += rawCount;
    if (scripts.length === 0) { activeTokens += rawCount; continue; }
    const transformed = applyRegexPipeline(clean, scripts, {
      placement: isUser ? 1 : 2, isPrompt: true,
      depth: messages.length - 1 - index + Math.max(0, Math.floor(Number(options.tailCountAfterSlice) || 0)),
      charName: context?.charName || 'Character', userName: context?.userName || 'User',
    }).trim();
    activeTokens += countLiteral(transformed);
  }
  return { rawTokens, activeTokens, savedTokens: Math.max(0, rawTokens - activeTokens) };
}

it('bounds token cache entries and key storage, refreshes LRU and caches zero', () => {
  const cache = createTokenEstimateCache({ maxEntries: 2, maxBytes: 300 });
  cache.set('a', 0);
  cache.set('b', 2);
  assert.equal(cache.get('a'), 0);
  cache.set('c', 3);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 0);
  cache.set('x'.repeat(200), 100);
  assert.equal(cache.get('x'.repeat(200)), undefined);
  assert.ok(cache.getStats().entries <= 2 && cache.getStats().bytes <= 300);
  cache.clear();
  assert.deepEqual(cache.getStats(), { entries: 0, bytes: 0, hits: 0, misses: 0 });
  assert.throws(() => createTokenEstimateCache({ maxBytes: -1 }));
});

it('matches uncached multilingual estimates and reuses numeric results', () => {
  clearTokenEstimateCaches();
  for (const text of [
    '', '   ', '{{char}} {{user}}', 'Привет мир! 你好 ✨',
    '{% comment %}hidden{% endcomment %}hello',
  ]) {
    for (const context of [null, {}, { charName: 'A very long character name', userName: 'Persona' }]) {
      const expected = estimateTextTokens(text, context, { useCache: false });
      assert.equal(estimateTextTokens(text, context), expected);
      assert.equal(estimateTextTokens(text, context), expected);
    }
  }
  assert.ok(getTokenEstimateCacheStats().text.hits > 0);
});

it('counts rendered history once and refreshes both caches when Liquid values change', () => {
  clearTokenEstimateCaches();
  const variables = new Map([['count', 'short']]);
  const globalVariables = { shared: 'shared' };
  const context = { variables, globalVariables };
  const source = '{% if variables.count %}<think>hidden</think>{{variables.count}}{% endif %}'
    + '{% comment %}hidden{% endcomment %} {{globalVariables.shared}}';
  const messages = [{ text: source }];
  const options = { regexScripts: [{
    findRegex: '/shared/g', replaceString: '', placement: [2], promptOnly: true,
  }] };
  for (const value of ['short', 'Longer text with literal {{user}} delimiters']) {
    variables.set('count', value);
    const rawTokens = countLiteral(`${value} shared`);
    const activeTokens = countLiteral(value);
    assert.deepEqual(estimateHistorySliceTokenBreakdown(messages, context, options), {
      rawTokens, activeTokens, savedTokens: rawTokens - activeTokens,
    });
  }
  assert.doesNotThrow(() => estimateTextTokens('{% if user %}', context));
});

it('keeps cached histories equivalent through swipe, role, names, depth, regex and recap mutations', () => {
  clearTokenEstimateCaches();
  const messages = [
    { is_user: false, mes: '<think>hidden</think><story>Full narrative {{char}}</story><recap>Brief</recap>' },
    { is_user: true, swipes: ['First {{user}}', 'Second longer user variant'], swipe_id: 0 },
    { isUser: false, text: 'Hello {{char}}! Extra narrative.' },
    { is_system: true, mes: 'Excluded' },
  ];
  const context = { charName: 'Character', userName: 'User' };
  const script = {
    id: 'test', findRegex: '/Hello/g', replaceString: '{{user}}', placement: [2],
    promptOnly: true, trimStrings: [], minDepth: 0, maxDepth: 5,
  };
  const options = { regexScripts: [script], recapConfig: { enabled: true, keepFullDepth: 2 }, tailCountAfterSlice: 0 };
  const check = () => {
    const expected = referenceBreakdown(messages, context, options);
    assert.deepEqual(estimateHistorySliceTokenBreakdown(messages, context, { ...options, useCache: false }), expected);
    assert.deepEqual(estimateHistorySliceTokenBreakdown(messages, context, options), expected);
    assert.deepEqual(estimateHistorySliceTokenBreakdown(structuredClone(messages), { ...context }, structuredClone(options)), expected);
  };
  check();
  const mutations = [
    () => { messages[1].swipe_id = 1; },
    () => { messages[2].text = 'Hello {{char}}! Edited narrative.'; },
    () => { messages[0].is_user = true; },
    () => { context.charName = 'Very long renamed Character'; },
    () => { context.userName = 'Very long renamed Persona'; },
    () => { options.tailCountAfterSlice = 10; },
    () => { script.maxDepth = 50; },
    () => { script.replaceString = 'Replacement text'; },
    () => { script.findRegex = '/narrative/g'; },
    () => { script.trimStrings.push('Replacement'); },
    () => { script.placement = [1]; },
    () => { script.disabled = true; },
    () => { script.disabled = false; script.promptOnly = false; },
    () => { script.promptOnly = true; script.substituteRegex = 2; script.findRegex = '/{{user}}/g'; },
    () => { options.recapConfig.keepFullDepth = 0; },
    () => { options.recapConfig.stripEnabled = false; },
    () => { options.recapConfig.stripEnabled = true; options.recapConfig.stripFindRegex = '/Brief/g'; },
    () => { options.recapConfig.enabled = false; },
    () => { messages.push({ is_user: false, mes: 'New tail' }); },
    () => { messages[3].is_system = false; },
    () => { options.regexScripts.push({ ...script, disabled: false, findRegex: '/text/g', replaceString: '' }); },
    () => { options.regexScripts.reverse(); },
  ];
  for (const mutate of mutations) { mutate(); check(); }
  const stats = getTokenEstimateCacheStats();
  assert.ok(stats.processed.hits > 0 && stats.text.hits > 0);
  assert.ok(stats.text.bytes <= 2 * 1024 * 1024 && stats.processed.bytes <= 2 * 1024 * 1024);
});

it('changes recap totals across depth boundaries without reusing an obsolete estimate', () => {
  const messages = [{ is_user: false, mes: `<story>${'Long story '.repeat(30)}</story><recap>Brief</recap>` }];
  const options = { recapConfig: { enabled: true, keepFullDepth: 2 } };
  const near = estimateHistorySliceTokenBreakdown(messages, {}, options);
  const far = estimateHistorySliceTokenBreakdown(messages, {}, { ...options, tailCountAfterSlice: 5 });
  assert.ok(far.activeTokens < near.activeTokens);
  assert.deepEqual(estimateHistorySliceTokenBreakdown(messages, {}, options), near);
});

it('bounds production caches during many unique messages and bypasses oversized texts', () => {
  clearTokenEstimateCaches();
  for (let index = 0; index < 2200; index += 1) estimateTextTokens(`Unique message ${index}`);
  assert.equal(getTokenEstimateCacheStats().text.entries, 2048);
  const before = getTokenEstimateCacheStats().text.entries;
  estimateTextTokens('x'.repeat(1024 * 1024 + 1));
  assert.equal(getTokenEstimateCacheStats().text.entries, before);
  assert.ok(getTokenEstimateCacheStats().text.bytes <= 2 * 1024 * 1024);
  clearTokenEstimateCaches();
});