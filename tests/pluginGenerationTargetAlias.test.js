import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePluginGenerationRequest } from '../src/core/plugins/generationContracts.js';
import { createPluginGenerationService } from '../server/services/pluginGeneration.js';

const request = (requestId = 'alias', patch = {}) => ({ requestId, instruction: 'Summarize',
  messages: [{ role: 'user', content: 'Source' }], maxTokens: 100, stream: true, ...patch });
const pair = { connectionId: 'second', modelId: 'shared' };
const first = { connectionId: 'first', modelId: 'shared', current: true };
const second = { ...pair, current: false };
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('target aliases normalize to canonical request fields without mutating input', () => {
  const raw = request('pair', { target: pair });
  assert.deepEqual(validatePluginGenerationRequest(raw), request('pair', pair));
  assert.deepEqual(raw, request('pair', { target: pair }));
  assert.deepEqual(validatePluginGenerationRequest(request('active', { target: 'active' })), request('active'));
  const normalized = validatePluginGenerationRequest(raw);
  assert.deepEqual(validatePluginGenerationRequest(normalized), normalized);
  pair.connectionId = 'changed'; assert.equal(normalized.connectionId, 'second'); pair.connectionId = 'second';
});

test('target alias rejects ambiguous, incomplete, non-plain and oversized values without reading accessors', () => {
  for (const target of [undefined, null, '', 'current', [], Object.create(pair), {}, { connectionId: 'c' }, { modelId: 'm' },
    { ...pair, url: 'private' }, { ...pair, [Symbol('extra')]: true }, { ...pair, connectionId: '' },
    { ...pair, modelId: ' ' }, { ...pair, modelId: 'm'.repeat(257) }, { ...pair, connectionId: 42 }]) {
    assert.throws(() => validatePluginGenerationRequest(request('invalid', { target })), { code: 'PLUGIN_GENERATION_INVALID' });
  }
  for (const target of ['active', pair]) for (const legacy of [{ connectionId: 'second' }, { modelId: 'shared' }, { connectionId: undefined }]) {
    assert.throws(() => validatePluginGenerationRequest(request('conflict', { target, ...legacy })), { code: 'PLUGIN_GENERATION_INVALID' });
  }
  let reads = 0;
  const accessor = { modelId: 'm' };
  Object.defineProperty(accessor, 'connectionId', { enumerable: true, get() { reads += 1; return 'c'; } });
  assert.throws(() => validatePluginGenerationRequest(request('getter', { target: accessor })), { code: 'PLUGIN_GENERATION_INVALID' });
  const raw = request('getter'); Object.defineProperty(raw, 'target', { enumerable: true, get() { reads += 1; return pair; } });
  assert.throws(() => validatePluginGenerationRequest(raw), { code: 'PLUGIN_GENERATION_INVALID' }); assert.equal(reads, 0);
  assert.equal(validatePluginGenerationRequest(request('boundary', { target: { connectionId: 'c'.repeat(256), modelId: 'm'.repeat(256) } })).modelId.length, 256);
});

function service(t, options = {}) {
  const host = createPluginGenerationService({ authorizeRuntime: () => ['generation.request', 'generation.automatic'],
    targets: () => [first, second], run: async () => ({ finishReason: 'stop' }), ...options });
  t.after(() => host.shutdown()); return host;
}

test('explicit alias selects the exact connection/model and remains consent-bound and idempotent', async (t) => {
  const sent = [];
  const host = service(t, { run: async (raw) => { sent.push(raw); return { finishReason: 'stop' }; } });
  const reviewed = host.review('plugin', 'token', request('pair', { target: pair }));
  assert.deepEqual(reviewed.selected, second); assert.equal(reviewed.task.status, 'awaiting-consent'); assert.equal(sent.length, 0);
  assert.equal(host.review('plugin', 'token', request('pair', pair)).task.id, reviewed.task.id);
  assert.throws(() => host.review('plugin', 'token', request('pair', { target: { connectionId: 'first', modelId: 'shared' } })), { code: 'PLUGIN_GENERATION_INVALID' });
  host.approve('plugin', 'token', reviewed.task.id, pair); await tick();
  assert.equal(sent.length, 1); assert.equal(sent[0].connectionId, 'second'); assert.equal(sent[0].modelId, 'shared');
  assert.equal(Object.hasOwn(sent[0], 'target'), false);
});

test('active alias resolves on first server review and never retargets repeated IDs', (t) => {
  let choices = [first, second]; const host = service(t, { targets: () => choices });
  const reviewed = host.review('plugin', 'token', request('active', { target: 'active' }));
  assert.deepEqual(reviewed.selected, first);
  choices = [{ ...first, current: false }, { ...second, current: true }];
  assert.equal(host.review('plugin', 'token', request('active', { target: 'active' })).task.id, reviewed.task.id);
  assert.equal(host.review('plugin', 'token', request('active')).task.id, reviewed.task.id);
  assert.deepEqual(host.review('plugin', 'token', request('new-active', { target: 'active' })).selected, choices[1]);
});

test('missing and removed alias targets fail before dispatch and approval rechecks the catalog', (t) => {
  let choices = [first, second]; const host = service(t, { targets: () => choices, run() { assert.fail('No dispatch'); } });
  assert.throws(() => host.review('plugin', 'token', request('missing', { target: { ...pair, connectionId: 'missing' } })), { code: 'PLUGIN_GENERATION_NO_CONNECTION' });
  const reviewed = host.review('plugin', 'token', request('removed', { target: pair }));
  choices = [first]; assert.throws(() => host.approve('plugin', 'token', reviewed.task.id, pair), { code: 'PLUGIN_GENERATION_DENIED' });
  choices = [{ ...first, current: false }];
  assert.throws(() => host.review('plugin', 'token', request('no-active', { target: 'active' })), { code: 'PLUGIN_GENERATION_NO_CONNECTION' });
});

test('target aliases do not bypass automatic grants or exact destination approval', async (t) => {
  let grants = ['generation.request', 'generation.automatic']; let calls = 0;
  const host = service(t, { authorizeRuntime: () => grants, run: async () => { calls += 1; return { finishReason: 'stop' }; } });
  assert.throws(() => host.review('plugin', 'token', request('unapproved', { target: pair }), true), { code: 'PLUGIN_GENERATION_DENIED' });
  const reviewed = host.review('plugin', 'token', request('approve', { target: pair }));
  host.approve('plugin', 'token', reviewed.task.id, pair, true); await tick();
  host.review('plugin', 'token', request('automatic', { target: pair }), true); await tick(); assert.equal(calls, 2);
  assert.throws(() => host.review('plugin', 'token', request('wrong-active', { target: 'active' }), true), { code: 'PLUGIN_GENERATION_DENIED' });
  grants = ['generation.request'];
  assert.throws(() => host.review('plugin', 'token', request('revoked', { target: pair }), true), { code: 'PLUGIN_GENERATION_DENIED' });
  assert.equal(calls, 2);
});