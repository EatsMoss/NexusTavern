import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePluginGenerationRequest, validatePluginStructuredResult } from '../src/core/plugins/generationContracts.js';
import { createPluginGenerationService } from '../server/services/pluginGeneration.js';

const schema = { type: 'object', properties: { count: { type: 'integer', minimum: 0, maximum: 100 } }, required: ['count'], additionalProperties: false };
const request = (mode = 'validate-text') => ({ requestId: 'schema', instruction: 'Return JSON', messages: [{ role: 'user', content: 'count' }],
  stream: false, maxTokens: 100, structured: { mode, schema } });
test('structured text validation rejects invalid, truncated and nonterminal data without coercion', () => {
  const value = validatePluginGenerationRequest(request());
  assert.deepEqual(validatePluginStructuredResult(value, '{"count":2}', 'stop'), { count: 2 });
  for (const text of ['{"count":', '{"count":-1}', '{"count":"2"}', '{"count":2,"extra":1}', '```json\n{"count":2}\n```']) {
    assert.throws(() => validatePluginStructuredResult(value, text, 'stop'), { code: 'PLUGIN_GENERATION_SCHEMA_INVALID' });
  }
  assert.throws(() => validatePluginStructuredResult(value, '{"count":2}', 'length'), { code: 'PLUGIN_GENERATION_SCHEMA_INVALID' });
});
test('native mode is rejected before provider dispatch, explicit text validation never retries a paid request', async () => {
  let calls = 0;
  const target = { connectionId: 'c', modelId: 'm', current: true };
  const service = createPluginGenerationService({ authorizeRuntime: () => ['generation.request'], targets: () => [target],
    run: async (_r, _s, emit) => { calls += 1; emit('{"count":-1}'); return { finishReason: 'stop' }; } });
  assert.throws(() => service.review('plugin', 'token', request('native')), { code: 'PLUGIN_GENERATION_UNSUPPORTED' });
  assert.equal(calls, 0);
  const review = service.review('plugin', 'token', request()); service.approve('plugin', 'token', review.task.id, target);
  await new Promise((resolve) => setTimeout(resolve, 10));
  const result = service.poll('plugin', 'token', review.task.id);
  assert.equal(result.status, 'failed'); assert.equal(result.code, 'PLUGIN_GENERATION_SCHEMA_INVALID'); assert.equal(calls, 1);
  service.shutdown();
});