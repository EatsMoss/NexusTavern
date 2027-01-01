import test from 'node:test';
import assert from 'node:assert/strict';
import { createPluginGenerationBridge } from '../src/app/plugins/generationBridge.js';

const request = (id = 'one') => ({ requestId: id, instruction: 'instruction', messages: [{ role: 'user', content: 'selected' }], maxTokens: 100, stream: true });
function setup(transport) {
  let selection = 1;
  const controller = new AbortController(); const leases = [];
  const bridge = createPluginGenerationBridge({ tokens: new Map([['test.one', 'runtime-token']]),
    chatContext: { getSelection: () => ({ revision: selection }) }, transport });
  const lifecycle = { pluginId: 'test.one', instanceId: 'instance', signal: controller.signal, onDispose(fn) { controller.signal.addEventListener('abort', fn); } };
  const access = { createCapabilityLease() {
    const abort = new AbortController(); let closed = false;
    const lease = { signal: abort.signal, assertCurrent() { if (closed || abort.signal.aborted) throw new Error('Lease closed'); },
      cancel() { abort.abort(); }, close() { closed = true; } };
    controller.signal.addEventListener('abort', () => abort.abort()); leases.push(lease); return lease;
  } };
  return { bridge, api: bridge.bind(lifecycle, access), switchChat() { selection += 1; bridge.invalidate(); }, close() { controller.abort(); }, leases };
}
test('app bridge never gives sandbox approval/tokens, keeps ordered paginated terminal output until drained', async () => {
  let cancelled = false;
  const { bridge, api, close } = setup(async (_plugin, operation, body) => {
    if (operation === 'review') return { task: { id: 'server-id', status: 'awaiting-consent' }, targets: [{ connectionId: 'c', modelId: 'm' }], selected: { connectionId: 'c', modelId: 'm' } };
    if (operation === 'approve') return {};
    if (operation === 'cancel') { cancelled = true; return {}; }
    assert.equal(body.token, 'runtime-token');
    const chunks = Array.from({ length: 12 }, (_, index) => ({ index, text: String(index) })).slice(body.offset, body.offset + 8);
    return { task: { status: 'completed', chunks, nextOffset: body.offset + chunks.length, totalChunks: 12, finishReason: 'stop', tokenUsage: null } };
  });
  assert.equal(api.approve, undefined);
  const id = await api.start(request()); assert.equal(await api.start(request()), id);
  assert.equal(bridge.list()[0].status, 'awaiting-consent');
  await bridge.approve(id, { connectionId: 'c', modelId: 'm' }, false);
  const first = await api.poll(id, 0); const second = await api.poll(id, first.nextOffset);
  assert.equal(first.chunks.length, 8); assert.equal(second.chunks.length, 4); assert.equal(second.id, id);
  assert.deepEqual(bridge.list(), []); assert.equal(cancelled, false); close();
});
test('selection and invocation abort cancel only the linked task and return fixed cancellation', async () => {
  const operations = [];
  const { bridge, api, switchChat, close } = setup(async (_plugin, operation, body) => {
    operations.push([operation, body.id]);
    if (operation === 'review') return { task: { id: body.request.requestId, status: 'awaiting-consent' }, targets: [] };
    return {};
  });
  const invocation = new AbortController();
  const id = await api.start(request(), 'invocation', { assertInvocation: () => invocation.signal });
  const other = await api.start(request('two'));
  invocation.abort(); assert.equal((await api.poll(id, 0)).status, 'cancelled');
  assert.equal(bridge.list().length, 1); assert.equal(bridge.list()[0].id, other);
  switchChat(); assert.deepEqual(bridge.list(), []); assert.equal((await api.poll(other, 0)).status, 'cancelled');
  assert.deepEqual(operations.filter(([op]) => op === 'cancel').map(([, key]) => key), ['one', 'two']); close();
});
test('late review after chat switch is cancelled even when transport ignores abort', async () => {
  let release; let cancelled = false;
  const { api, switchChat, close } = setup(async (_plugin, operation) => {
    if (operation === 'review') return new Promise((resolve) => { release = resolve; });
    if (operation === 'cancel') cancelled = true;
    return {};
  });
  const pending = api.start(request()); switchChat();
  release({ task: { id: 'late', status: 'awaiting-consent' }, targets: [] });
  await assert.rejects(pending); assert.equal(cancelled, true); close();
});