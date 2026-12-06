import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { estimateHistorySliceTokenBreakdown, clearTokenEstimateCaches, getTokenEstimateCacheStats } from '../../src/core/presets/tokenEstimator.js';
import { summarize } from './scenario.js';

const messages = Array.from({ length: 300 }, (_, index) => ({
  is_user: index % 2 === 0,
  mes: `<story>Message ${index}: ${'Narrative {{char}} greets {{user}}. '.repeat(60)}</story><recap>Brief ${index}</recap>`,
}));
const context = { charName: 'Character', userName: 'Persona' };
const results = [];
for (const recapConfig of [null, { enabled: true, keepFullDepth: 6 }]) {
  const samples = { uncached: [], cached: [] };
  clearTokenEstimateCaches();
  for (let index = 0; index < 100; index += 1) {
    const tailCountAfterSlice = index % 2;
    const options = { recapConfig, tailCountAfterSlice };
    const start = performance.now();
    const expected = estimateHistorySliceTokenBreakdown(messages, context, { ...options, useCache: false });
    samples.uncached.push(performance.now() - start);
    const cachedStart = performance.now();
    const actual = estimateHistorySliceTokenBreakdown(messages, context, options);
    samples.cached.push(performance.now() - cachedStart);
    assert.deepEqual(actual, expected);
  }
  results.push({ recap: Boolean(recapConfig), phases: Object.fromEntries(Object.entries(samples).map(([key, values]) => [key, summarize(values)])), cache: getTokenEstimateCacheStats() });
}
console.log(JSON.stringify({ scope: 'Pure Node estimator, repeated 300-message history with alternating tail offsets. Not browser FPS or full swipe timing.', results }, null, 2));