import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPluginHost } from '../src/core/plugins/host.js';
import { createPluginUiAttachmentHost } from '../src/core/plugins/uiAttachments.js';

async function fixture(t, chatContext) {
  const ui = createPluginUiAttachmentHost({ chatContext }); const apis = new Map();
  const host = createPluginHost({ uiAttachments: ui, chatContext: { getSelection: () => null,
    readStatus: () => ({ loading: false, isGenerating: false }) } });
  t.after(() => host.shutdown());
  const add = async (id, granted = true) => {
    host.register({ manifestVersion: 1, id, name: id, version: '1.0.0', api: { major: 1, minMinor: 0 },
      entry: { client: 'index.js' }, permissions: { required: [], optional: ['ui.panel'] } },
    { activate(api) { apis.set(id, api.uiAttachments); } });
    host.setGrants(id, granted ? ['ui.panel'] : []); await host.enable(id); return apis.get(id);
  };
  return { ui, host, add };
}
const attachment = (id = 'main', slot = 'panel', order = 0) => ({ id, slot, label: 'Open', text: '<script>not HTML</script>', order });

test('two plugins share slots with deterministic ordering and isolated updates', async (t) => {
  const { ui, add } = await fixture(t); const a = await add('test.alpha'); const b = await add('test.beta');
  a.attach(attachment()); b.attach(attachment('main', 'panel', -1));
  assert.deepEqual(ui.list('panel').map((e) => e.pluginId), ['test.beta', 'test.alpha']);
  ui.open('test.alpha:main'); assert.equal(ui.getOpened().text, '<script>not HTML</script>');
  const copy = ui.list()[0]; copy.label = 'changed'; assert.equal(ui.list()[0].label, 'Open');
  b.detach('main'); assert.equal(ui.getOpened().pluginId, 'test.alpha');
  a.attach({ ...attachment(), text: 'Updated' }); ui.open('test.alpha:main'); assert.equal(ui.getOpened().text, 'Updated');
});

const interactive = () => ({ ...attachment('inventory', 'composer'), presentation: 'inline',
  fields: [{ id: 'item', label: 'Item', value: 'Potion' }],
  actions: [{ id: 'use', label: 'Use' }, { id: 'draft', label: 'Draft', draftText: 'Use potion' }] });

test('interactive UI submits only bounded own fields and invalidates duplicate, foreign and stale events', async (t) => {
  let revision = 1; const context = { getSelection: () => ({ cardId: 'card', chatFile: 'chat', revision }) };
  const { ui, add, host } = await fixture(t, context); const api = await add('test.alpha'); const other = await add('test.beta');
  const key = api.attach(interactive()); const entry = ui.list()[0];
  entry.fields[0].value = 'forged'; assert.equal(ui.list()[0].fields[0].value, 'Potion');
  assert.throws(() => ui.invoke(key, entry.version, 'use', { item: 'Potion', draft: 'private' }));
  assert.throws(() => ui.invoke(key, entry.version, 'draft', { item: 'Potion' }));
  assert.throws(() => ui.invoke(key, entry.version, 'use', { item: 'x'.repeat(513) }));
  const id = ui.invoke(key, entry.version, 'use', { item: 'Potion' });
  assert.throws(() => ui.invoke(key, entry.version, 'use', { item: 'Potion' }));
  assert.equal(other.next(), null); assert.deepEqual(other.status(id), { cancelled: true }); other.complete(id);
  assert.deepEqual(api.next(), { id, attachmentId: 'inventory', actionId: 'use', values: { item: 'Potion' } });
  assert.equal(api.next(), null); assert.deepEqual(api.status(id), { cancelled: false });
  revision += 1; assert.deepEqual(api.status(id), { cancelled: true });
  const next = ui.invoke(key, entry.version, 'use', { item: 'Potion' }); api.attach(interactive());
  assert.deepEqual(api.status(next), { cancelled: true }); assert.throws(() => ui.invoke(key, entry.version, 'use', { item: 'Potion' }));
  const current = ui.list()[0]; const revoked = ui.invoke(key, current.version, 'use', { item: 'Potion' });
  host.revoke('test.alpha'); assert.deepEqual(api.status(revoked), { cancelled: true }); assert.deepEqual(ui.list(), []);
});

test('draft action is host-only, selection-bound and unavailable on revoked or replaced surfaces', async (t) => {
  let revision = 1; const writes = []; const context = { getSelection: () => ({ cardId: 'card', chatFile: 'chat', revision }),
    readStatus: ({ selection, signal }) => { assert.equal(selection.revision, revision); assert.equal(signal.aborted, false); return { loading: false }; },
    insertDraft: (text) => writes.push(text) };
  const { ui, add, host } = await fixture(t, context); const api = await add('test.alpha'); const key = api.attach(interactive());
  const entry = ui.list()[0]; const token = ui.getSelectionToken();
  assert.equal(ui.insertDraft(key, entry.version, 'draft', token), null); assert.deepEqual(writes, ['Use potion']); assert.equal(api.next(), null);
  assert.throws(() => ui.insertDraft(key, entry.version, 'use', token)); revision += 1;
  assert.throws(() => ui.insertDraft(key, entry.version, 'draft', token));
  api.attach(interactive()); assert.throws(() => ui.insertDraft(key, entry.version, 'draft', ui.getSelectionToken()));
  const current = ui.list()[0]; host.revoke('test.alpha');
  assert.throws(() => ui.insertDraft(key, current.version, 'draft', ui.getSelectionToken())); assert.equal(writes.length, 1);
});

test('UI declarations reject executable shapes, duplicate controls, excessive fields and interactive notifications', async (t) => {
  const { add } = await fixture(t); const api = await add('test.alpha');
  for (const raw of [{ ...interactive(), presentation: 'html' }, { ...interactive(), slot: 'message' },
    { ...interactive(), fields: [{ id: 'item', label: 'Item', type: 'password' }] },
    { ...interactive(), actions: [{ id: 'item', label: 'Duplicate' }] },
    { ...interactive(), actions: [{ id: 'use', label: 'Use', url: 'https://example.invalid' }] },
    { ...interactive(), fields: Array.from({ length: 9 }, (_, i) => ({ id: `item-${i}`, label: 'Item' })) }]) assert.throws(() => api.attach(raw));
  assert.throws(() => api.notify({ ...interactive(), presentation: 'dialog' }));
});

test('denial, revoke, safe mode and stale APIs remove all UI resources', async (t) => {
  const { ui, host, add } = await fixture(t); const denied = await add('test.denied', false);
  assert.throws(() => denied.attach(attachment()), { code: 'PLUGIN_PERMISSION_DENIED' });
  const a = await add('test.alpha'); const b = await add('test.beta');
  a.attach(attachment()); a.notify({ id: 'notice', label: 'Notice', text: 'Saved' });
  b.attach(attachment()); ui.open('test.alpha:main'); host.revoke('test.alpha');
  assert.equal(ui.getOpened(), null); assert.equal(ui.notifications().length, 0);
  assert.deepEqual(ui.list().map((e) => e.pluginId), ['test.beta']);
  assert.throws(() => a.attach(attachment()));
  await host.setSafeMode(true); assert.deepEqual(ui.list(), []);
  assert.throws(() => b.dialog({ id: 'late', label: 'Late', text: 'Late' }));
});

test('all slots, limits, bounded text and dismissible dialogs/notifications', async (t) => {
  const { ui, add } = await fixture(t); const api = await add('test.alpha');
  for (const slot of ['panel', 'message', 'composer', 'settings']) api.attach(attachment(slot, slot));
  for (const raw of [{ ...attachment(), slot: 'body' }, { ...attachment(), text: 'x'.repeat(8193) },
    { ...attachment(), html: '<b>bad</b>' }, { ...attachment(), order: 1001 }, { ...attachment(), id: {} }]) {
    assert.throws(() => api.attach(raw), TypeError);
  }
  api.dialog({ id: 'dialog', label: 'Dialog', text: 'Body' }); assert.equal(ui.getOpened().label, 'Dialog');
  ui.close(); assert.equal(ui.getOpened(), null);
  api.notify({ id: 'notice', label: 'Notice', text: 'Body' }); ui.dismiss('test.alpha:notice'); assert.deepEqual(ui.notifications(), []);
  for (const id of ['one', 'two', 'three']) api.attach(attachment(id));
  assert.throws(() => api.attach(attachment('nine')), TypeError);
});

test('unregister and replacement cannot inherit UI or revive the old binding', async (t) => {
  const { ui, host, add } = await fixture(t); const old = await add('test.alpha');
  old.attach(attachment()); old.dialog({ id: 'review', label: 'Review', text: 'Old version' });
  old.notify({ id: 'notice', label: 'Notice', text: 'Old version' });
  await host.disable('test.alpha'); host.unregister('test.alpha');
  assert.deepEqual(ui.list(), []); assert.deepEqual(ui.notifications(), []); assert.equal(ui.getOpened(), null);
  const next = await add('test.alpha'); assert.throws(() => old.attach(attachment()));
  next.attach(attachment()); assert.equal(ui.list().length, 1);
  old.detach('main'); assert.equal(ui.list().length, 1);
});