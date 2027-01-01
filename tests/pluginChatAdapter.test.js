import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSelectedChatAdapter } from '../src/core/plugins/chatAdapter.js';

const setup = () => {
  const state = { selectedCardId: 'Fixture.json', session: { cardId: 'Fixture.json', chatFile: 'first.jsonl' },
    windowRevision: 1, cardRevision: 1, loading: false, isGenerating: false };
  const adapter = createSelectedChatAdapter({ getState: () => state });
  const status = (selection = adapter.getSelection(), signal = new AbortController().signal) => adapter.readStatus({ selection, signal });
  return { state, adapter, status };
};

test('selected chat owner adapter returns detached identity and live status only', () => {
  const { state, adapter, status } = setup();
  state.messages = ['private']; state.secrets = 'private'; state.session.prompt = 'private';
  assert.deepEqual(Object.keys(adapter), ['getSelection', 'readStatus']);
  assert.equal(Object.isFrozen(adapter), true);
  const selection = adapter.getSelection();
  assert.deepEqual(selection, { revision: 0, cardId: 'Fixture.json', chatFile: 'first.jsonl' });
  assert.deepEqual(status(selection), { loading: false, isGenerating: false });
  selection.cardId = 'changed'; status().loading = true;
  assert.equal(adapter.getSelection().cardId, 'Fixture.json');
  assert.equal(state.loading, false);
  assert.doesNotMatch(JSON.stringify(adapter.getSelection()), /private|prompt|messages|secrets/);
});

test('owner status changes and message pagination do not change the selection epoch', () => {
  const { state, adapter, status } = setup();
  const selected = adapter.getSelection();
  state.loading = true; state.isGenerating = true; state.messages = ['prepended']; state.prefetchRevision = 99;
  assert.deepEqual(adapter.getSelection(), selected);
  assert.deepEqual(status(selected), { loading: true, isGenerating: true });
});

test('empty, uncommitted and different character selections produce explicit null identity', () => {
  for (const patch of [{ selectedCardId: '' }, { selectedCardId: 'Other.json' },
    { session: { cardId: null, chatFile: null } }, { session: { cardId: 'Fixture.json', chatFile: '' } }]) {
    const { state, adapter, status } = setup();
    Object.assign(state, patch);
    assert.deepEqual(adapter.getSelection(), { revision: 0, cardId: null, chatFile: null });
    assert.throws(() => status(), { code: 'PLUGIN_CONTEXT_STALE' });
  }
});

test('window and character admission invalidate old reads before identity commits', () => {
  for (const key of ['windowRevision', 'cardRevision']) {
    const { state, adapter, status } = setup();
    const old = adapter.getSelection();
    state[key] += 1;
    assert.throws(() => status(old), { code: 'PLUGIN_CONTEXT_STALE' });
    assert.equal(adapter.getSelection().revision, old.revision + 1);
    assert.deepEqual(status(), { loading: false, isGenerating: false });
  }
});

test('A to B to A is stale even when only the final session is observed', () => {
  const { state, adapter, status } = setup();
  const old = adapter.getSelection();
  state.session = { cardId: 'Fixture.json', chatFile: 'second.jsonl' };
  state.session = { cardId: 'Fixture.json', chatFile: 'first.jsonl' };
  assert.throws(() => status(old), { code: 'PLUGIN_CONTEXT_STALE' });
  assert.equal(adapter.getSelection().chatFile, old.chatFile);
});

test('clear and replacement of the same native identity invalidate the previous snapshot', () => {
  const { state, adapter, status } = setup();
  const old = adapter.getSelection();
  state.session = { cardId: null, chatFile: '' };
  assert.equal(adapter.getSelection().chatFile, null);
  state.session = { cardId: old.cardId, chatFile: old.chatFile };
  assert.throws(() => status(old), { code: 'PLUGIN_CONTEXT_STALE' });
});

test('in-place identity changes and selected character changes invalidate snapshots', () => {
  const { state, adapter, status } = setup();
  const old = adapter.getSelection();
  state.session.chatFile = 'second.jsonl';
  assert.throws(() => status(old), { code: 'PLUGIN_CONTEXT_STALE' });
  const current = adapter.getSelection();
  state.selectedCardId = 'Other.json';
  assert.throws(() => status(current), { code: 'PLUGIN_CONTEXT_STALE' });
  assert.equal(adapter.getSelection().cardId, null);
});

test('status refuses a different target, copied revision, missing signal and an aborted request', () => {
  const { adapter, status } = setup();
  const selected = adapter.getSelection();
  for (const patch of [{ cardId: 'Other.json' }, { chatFile: 'other.jsonl' }, { revision: selected.revision + 1 }]) {
    assert.throws(() => status({ ...selected, ...patch }), { code: 'PLUGIN_CONTEXT_STALE' });
  }
  assert.throws(() => adapter.readStatus({ selection: selected }), { code: 'PLUGIN_CONTEXT_INVALID' });
  const controller = new AbortController(); controller.abort();
  assert.throws(() => status(selected, controller.signal), { code: 'PLUGIN_CONTEXT_CANCELLED' });
});

test('invalid owner state fails closed without coercion or private diagnostics', () => {
  for (const patch of [{ selectedCardId: null }, { session: null }, { session: [] },
    { session: { cardId: 1, chatFile: 'first.jsonl' } }, { windowRevision: -1 }, { cardRevision: '1' },
    { cardRevision: Number.MAX_SAFE_INTEGER + 1 }, { loading: 1 }, { isGenerating: 'false' }]) {
    const { state, adapter } = setup(); Object.assign(state, patch);
    assert.throws(() => adapter.getSelection(), { code: 'PLUGIN_CONTEXT_INVALID' });
  }
  assert.throws(() => createSelectedChatAdapter(), TypeError);
  const closed = createSelectedChatAdapter({ getState() { throw new Error('private-provider-key'); } });
  assert.throws(() => closed.getSelection(), (error) => error.code === 'PLUGIN_CONTEXT_INVALID'
    && !JSON.stringify(error).includes('private-provider-key'));
});
