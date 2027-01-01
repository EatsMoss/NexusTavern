import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import { createPluginDevSimulator } from '../tools/plugin-sdk/dev/simulator.js';
import { pluginAuthorDiagnostic } from '../tools/plugin-sdk/dev/diagnostics.js';
import { PluginContractError } from '../src/core/plugins/errors.js';

function fixture() {
  const selection = { revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' };
  const message = { id: 'synthetic-message', text: 'Hello', role: 'assistant', revision: 1, variantId: 'one' };
  const runtime = createPluginDevSimulator({ chatContext: { getSelection: () => selection, readMessage: () => message,
    editMessage: (text) => { message.text = text; message.revision += 1; } }, storage: async () => ({ revision: 0, value: null }) });
  return { runtime, selection, message };
}
test('synthetic scenes enforce CAS, isolate chat/plugin namespaces and close runtime tokens', async () => {
  const { runtime, selection } = fixture();
  const { token } = await runtime.open({ id: 'example.full', runtime: 'document', pack: {}, grants: [] }, new AbortController().signal);
  const call = (request, target = selection) => runtime.transports.scenes('example.full', { token, target, request });
  assert.deepEqual(await call({ operation: 'write', key: 'note', value: 'Saved', revision: 0 }), { revision: 1, value: 'Saved' });
  await assert.rejects(call({ operation: 'write', key: 'note', value: 'Stale', revision: 0 }), { code: 'PLUGIN_STORAGE_CONFLICT' });
  assert.equal((await call({ operation: 'read', key: 'note' }, { ...selection, chatFile: 'second.jsonl' })).value, null);
  await runtime.close('example.full', token);
  await assert.rejects(call({ operation: 'read', key: 'note' }), { code: 'PLUGIN_PERMISSION_DENIED' });
});
test('synthetic tools validate both sides, execute through polling and reject pending calls on close', async () => {
  const { runtime, selection } = fixture();
  const { token } = await runtime.open({ id: 'example.full', pack: {} }, new AbortController().signal);
  const schema = { type: 'object', properties: { note: { type: 'string' } }, required: ['note'], additionalProperties: false };
  const transport = (operation, request) => runtime.transports.contributions('example.full', { token, operation, request });
  await transport('tool', { id: 'note', target: selection, definition: { parameters: schema }, resultSchema: schema });
  await assert.rejects(runtime.invokeTool('example.full', 'note', { bad: true }));
  const result = runtime.invokeTool('example.full', 'note', { note: 'Test' });
  const [call] = (await transport('next', {})).value;
  assert.equal(call.toolId, 'note');
  await transport('result', { id: call.id, value: { note: 'Result' } });
  assert.deepEqual(await result, { note: 'Result' });
  const pending = runtime.invokeTool('example.full', 'note', { note: 'Wait' });
  const rejected = assert.rejects(pending, { code: 'PLUGIN_CONTRIBUTION_CANCELLED' });
  await runtime.close('example.full', token); await rejected;
  assert.deepEqual(runtime.listTools(), []);
});
test('synthetic prompt callbacks use polling and abort with the owner signal', async () => {
  const { runtime, selection } = fixture();
  const { token } = await runtime.open({ id: 'example.full', pack: {} }, new AbortController().signal);
  const transport = (operation, request) => runtime.transports.contributions('example.full', { token, operation, request });
  await transport('promptDynamic', { id: 'note', target: selection });
  const controller = new AbortController(); const compiled = runtime.compilePrompt(controller.signal);
  const [call] = (await transport('nextPrompt', {})).value;
  assert.equal(call.context.history.messages[0].content, 'Hello');
  const value = { content: 'Note', role: 'system', position: 'before-history', tokenBudget: 32 };
  await transport('resultPrompt', { id: call.id, value });
  assert.deepEqual(await compiled, [value]);
  const pending = runtime.compilePrompt(controller.signal); const rejected = assert.rejects(pending);
  controller.abort(); await rejected;
});
test('author diagnostics retain indexed capability, importer and import without changing HTTP contracts', () => {
  const result = pluginAuthorDiagnostic(new PluginContractError('PLUGIN_MANIFEST_INVALID', 'permissions.required'), { permissions: { required: ['ui.panel', 'chat.read'] } });
  assert.equal(result.field, 'permissions.required[1]'); assert.match(result.hint, /history.read/);
  const unresolved = pluginAuthorDiagnostic({ code: 'UNRESOLVED_IMPORT', importer: 'src/handler.ts', exporter: './missing', message: 'Could not resolve' });
  assert.equal(unresolved.file, 'src/handler.ts'); assert.equal(unresolved.import, './missing');
});
test('single-file author guide contains the complete current API and UI declarations', async () => {
  const root = new URL('../tools/plugin-sdk/', import.meta.url);
  const [guide, types, ui] = await Promise.all(['LLMS.txt', 'types/index.d.ts', 'types/ui.d.ts'].map((file) => fs.readFile(new URL(file, root), 'utf8')));
  assert.ok(guide.includes(types)); assert.ok(guide.includes(ui));
});

test('synthetic generation and endpoint transports require owner approval and return correct chunk protocols', async () => {
  const { runtime } = fixture();
  const { token } = await runtime.open({ id: 'example.full', pack: {} }, new AbortController().signal);
  const generation = (operation, request) => runtime.transports.generation('example.full', operation, { token, ...request });
  const review = await generation('review', { request: { instruction: 'Test' } });
  assert.equal((await generation('poll', { id: review.task.id, offset: 0 })).task.status, 'awaiting-consent');
  await generation('approve', { id: review.task.id });
  assert.deepEqual((await generation('poll', { id: review.task.id, offset: 0 })).task.chunks, [{ index: 0, text: 'Synthetic response' }]);
  const endpoint = (operation, request) => runtime.transports.connections('example.full', 'connections', operation, { token, ...request });
  const request = await endpoint('review', { request: {} });
  await endpoint('approve', { id: request.task.id });
  const result = (await endpoint('poll', { id: request.task.id, offset: 0 })).task;
  assert.deepEqual(JSON.parse(result.chunks.join('')), { synthetic: true });
  assert.equal(result.response.responseType, 'json');
  await runtime.close('example.full', token);
  await assert.rejects(endpoint('targets', {}), { code: 'PLUGIN_PERMISSION_DENIED' });
});

test('synthetic prompt compilation honors models, modes, conflicts and token budgets', async () => {
  const { runtime, selection } = fixture();
  const { token } = await runtime.open({ id: 'example.full', pack: {} }, new AbortController().signal);
  const register = (id, priority, value) => runtime.transports.contributions('example.full', { token, operation: 'prompt', request: { id, priority, value, target: selection } });
  const base = { content: 'Note', role: 'system', position: 'before-history', tokenBudget: 32 };
  await register('first', 10, { ...base, conflictKey: 'note' });
  await register('second', 0, { ...base, conflictKey: 'note' });
  await register('other-model', 0, { ...base, models: ['not-synthetic'] });
  await register('other-mode', 0, { ...base, modes: ['swipe'] });
  assert.equal((await runtime.compilePrompt()).length, 1);
  await assert.rejects(register('oversize', 0, { ...base, content: 'Long note '.repeat(1000), tokenBudget: 1 }), { code: 'PLUGIN_CONTRIBUTION_BUDGET' });
});