import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { assignPluginHistoryIdentity, validatePluginHistoryPage } from '../src/core/plugins/historyContracts.js';
import { createPluginHistoryService } from '../server/services/pluginHistory.js';
import { readParsedJsonlChat, writeParsedJsonlChat } from '../server/services/chatJsonlCodec.js';
import { createPluginChatEventJournal, pluginChatEvents } from '../server/services/pluginChatEvents.js';
import { createPluginHistoryBridge } from '../src/app/plugins/historyBridge.js';
import { createPluginHost } from '../src/core/plugins/host.js';
import { packageManifest } from './pluginPackageHelpers.js';
import { scanWorldInfoForPrompt } from '../server/services/worldInfoScanner.js';

const target = { cardId: 'fixture', chatFile: 'fixture.jsonl' };
test('persistent identities survive edit, delete, append and variant selection without shared duplicate IDs', () => {
  const first = assignPluginHistoryIdentity([{ mes: 'one', swipes: ['one', 'two'] }, { mes: 'last' }], randomUUID);
  const next = assignPluginHistoryIdentity([{ ...first[0], mes: 'edited', swipe_id: 1 }, first[1], first[1]], randomUUID);
  assert.equal(next[0].extra.nexustavern.messageId, first[0].extra.nexustavern.messageId);
  assert.deepEqual(next[0].extra.nexustavern.pluginVariantIds, first[0].extra.nexustavern.pluginVariantIds);
  assert.notEqual(next[1].extra.nexustavern.messageId, next[2].extra.nexustavern.messageId);
  assert.equal(first[0].mes, 'one');
});
test('page options reject authority, invalid cursors and getters without invoking them', () => {
  for (const raw of [{ limit: 501 }, { limit: 10, target }, { limit: 10, revision: 'no' }, { limit: 10, before: -1 }]) {
    assert.throws(() => validatePluginHistoryPage(raw), { code: 'PLUGIN_HISTORY_INVALID' });
  }
  let reads = 0; const raw = { get limit() { reads += 1; return 10; } };
  assert.throws(() => validatePluginHistoryPage(raw)); assert.equal(reads, 0);
});
test('actual JSONL pages preserve identities after reload and reject stale revision; events contain no text', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-history-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, 'fixture.jsonl');
  fs.writeFileSync(filePath, [JSON.stringify({ chat_metadata: {} }), ...Array.from({ length: 15 }, (_, i) => JSON.stringify({ mes: `text-${i}`, is_user: i % 2 === 0 }))].join('\n'));
  let grants = ['history.read', 'events.chat.read'];
  const options = { authorizeRuntime: () => grants, resolve: () => ({ filePath }) };
  const service = createPluginHistoryService(options);
  const page = await service.execute('plugin', 'token', 'page', target, { limit: 10 });
  assert.equal(page.messages.length, 10); assert.equal(page.before, 5); assert.equal(page.messages[0].text, 'text-5');
  const again = await createPluginHistoryService(options).execute('plugin', 'token', 'page', target, { limit: 10 });
  assert.deepEqual(page, again);
  const previous = await service.execute('plugin', 'token', 'page', target, { limit: 10, before: page.before, revision: page.revision });
  assert.equal(previous.messages.length, 5); assert.equal(previous.before, null);
  const parsed = readParsedJsonlChat(filePath); parsed.messages[14].mes = 'changed';
  await writeParsedJsonlChat(filePath, parsed.header, parsed.messages);
  await assert.rejects(service.execute('plugin', 'token', 'page', target, { limit: 10, revision: page.revision }), { code: 'PLUGIN_HISTORY_STALE' });
  const current = await service.execute('plugin', 'token', 'page', target, { limit: 10 });
  assert.equal(page.messages.at(-1).id, current.messages.at(-1).id);
  assert.notEqual(page.messages.at(-1).revision, current.messages.at(-1).revision);
  const eventPage = await service.execute('plugin', 'token', 'events', target, { after: 0 });
  assert.ok(eventPage.events.length); assert.doesNotMatch(JSON.stringify(eventPage), /text-14|changed/);
  grants = [];
  await assert.rejects(service.execute('plugin', 'token', 'page', target, { limit: 1 }), { code: 'PLUGIN_HISTORY_DENIED' });
  assert.ok(pluginChatEvents);
});
test('bounded event journal exposes cursor gaps without replaying unlimited events', () => {
  const journal = createPluginChatEventJournal({ limit: 3 });
  for (let index = 0; index < 8; index += 1) journal.publish('chat', 'message.saved', String(index));
  const result = journal.read('chat', 1); assert.equal(result.gap, true); assert.equal(result.events.length, 3);
  assert.equal(journal.read('other').events.length, 0);
});
test('history bridge guards selection across awaits and never accepts plugin-selected targets', async () => {
  let selection = { revision: 0, ...target }; let release; let closed = 0;
  const bridge = createPluginHistoryBridge({ tokens: new Map([['plugin', 'token']]),
    chatContext: { getSelection: () => selection, readStatus: async () => ({ loading: false }) },
    transport: async (_id, body) => {
      assert.deepEqual(body.target, target); assert.equal(body.token, 'token');
      return new Promise((resolve) => { release = resolve; });
    } });
  const api = bridge.bind({ pluginId: 'plugin' }, { createCapabilityLease() {
    return { signal: new AbortController().signal, assertCurrent() {}, close() { closed += 1; } };
  } });
  const pending = api.page({ limit: 10 }); await new Promise((resolve) => setTimeout(resolve, 0));
  selection = { ...selection, revision: 1 }; release({ messages: [] });
  await assert.rejects(pending, { code: 'PLUGIN_HISTORY_STALE' }); assert.equal(closed, 1);
  assert.ok(api.countTokens('sample').tokens > 0);
});
test('actual host denies each separate history capability and revocation discards in-flight content', async (t) => {
  let release;
  const chatContext = { getSelection: () => ({ revision: 0, ...target }), readStatus: () => ({ loading: false }) };
  const history = createPluginHistoryBridge({ tokens: new Map([['example.history', 'token']]), chatContext,
    transport: () => new Promise((resolve) => { release = resolve; }) });
  const host = createPluginHost({ chatContext, history }); t.after(() => host.shutdown());
  let api;
  host.register(packageManifest({ id: 'example.history', permissions: { required: [], optional: ['history.read', 'context.card.read', 'context.persona.read', 'context.lore.read', 'events.chat.read'] } }),
    { activate(context) { api = context.history; } });
  await host.enable('example.history');
  for (const work of [() => api.page({ limit: 1 }), () => api.card(), () => api.persona(), () => api.lore(), () => api.events(0)]) {
    await assert.rejects(work(), { code: 'PLUGIN_PERMISSION_DENIED' });
  }
  host.setGrants('example.history', ['history.read']);
  await assert.rejects(api.card(), { code: 'PLUGIN_PERMISSION_DENIED' });
  const pending = api.page({ limit: 1 }); await new Promise((resolve) => setTimeout(resolve, 0));
  host.setGrants('example.history', []); release({ messages: [{ text: 'private' }] });
  await assert.rejects(pending, { code: 'PLUGIN_PERMISSION_REVOKED' });
});
test('active lore is separately authorized, scanner-backed, bounded and rechecks revocation', async () => {
  let grants = ['history.read']; let scans = 0;
  const service = createPluginHistoryService({ authorizeRuntime: () => grants,
    resolve: () => ({ filePath: 'fixture.jsonl', card: { name: 'Character' } }),
    lock: async (_key, work) => work(), read: () => ({ header: { chat_metadata: {} }, messages: [{ mes: 'forest' }] }),
    settings: () => ({}), scanLore(options) {
      scans += 1; assert.equal(options.includeContent, true);
      assert.equal(options.messages[0].rawContent, 'forest');
      return { activatedEntries: [{ uid: 1, content: 'Active forest lore' }], totalTokens: 5 };
    } });
  await assert.rejects(service.execute('plugin', 'token', 'lore', target), { code: 'PLUGIN_HISTORY_DENIED' });
  assert.equal(scans, 0); grants = ['context.lore.read'];
  const result = await service.execute('plugin', 'token', 'lore', target);
  assert.equal(result.entries[0].content, 'Active forest lore'); assert.equal(result.tokens, 5);
  await assert.rejects(service.execute('plugin', 'token', 'page', target, { limit: 1 }), { code: 'PLUGIN_HISTORY_DENIED' });
});
test('event epochs detect restart, eviction and ahead cursors without silently starving polling', () => {
  const journal = createPluginChatEventJournal();
  journal.publish('chat', 'message.saved', 'revision');
  const first = journal.read('chat');
  assert.equal(first.gap, false); assert.ok(first.epoch);
  assert.equal(journal.read('chat', 10).gap, true);
  const restarted = createPluginChatEventJournal();
  restarted.publish('chat', 'message.saved', 'new-revision');
  const next = restarted.read('chat', 1, first.epoch);
  assert.equal(next.gap, true); assert.equal(next.events.length, 1);
  assert.notEqual(next.epoch, first.epoch);
  assert.throws(() => createPluginChatEventJournal({ limit: 0 }));
});
test('real lore scanner exposes resolved text only on explicit opt-in', () => {
  const options = { card: { name: 'Hero', character_book: { entries: [{ uid: 1, constant: true, content: 'Hello {{char}}', key: [], enabled: true }] } },
    settings: {}, messages: [{ role: 'user', content: 'Hello' }], macroCtx: { charName: 'Hero' } };
  const normal = scanWorldInfoForPrompt(options);
  assert.equal(normal.activatedEntries.length, 1);
  assert.equal(Object.hasOwn(normal.activatedEntries[0], 'content'), false);
  const exposed = scanWorldInfoForPrompt({ ...options, includeContent: true });
  assert.equal(exposed.activatedEntries[0].content, 'Hello Hero');
});
test('selected history lore activates keywords using the native scanner message shape', async () => {
  const service = createPluginHistoryService({ authorizeRuntime: () => ['context.lore.read'],
    resolve: () => ({ filePath: 'fixture.jsonl', card: { name: 'Hero', character_book: {
      entries: [{ uid: 1, key: ['forest'], content: 'Forest lore', enabled: true },
        { uid: 2, key: ['ocean'], content: 'Inactive ocean lore', enabled: true }],
    } } }), settings: () => ({}), lock: async (_key, work) => work(),
    read: () => ({ header: { chat_metadata: {} }, messages: [{ mes: 'Walking through the forest', is_user: true }] }) });
  const result = await service.execute('example.lore', 'token', 'lore', target);
  assert.deepEqual(result.entries.map((entry) => entry.content), ['Forest lore']);
});
test('identity migration emits no edit; a fork and a plugin write publish correct source', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-history-events-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, 'original.jsonl');
  fs.writeFileSync(filePath, JSON.stringify({ chat_metadata: {} }) + '\n' + JSON.stringify({ mes: 'original' }) + '\n');
  const service = createPluginHistoryService({ authorizeRuntime: () => ['history.read', 'events.chat.read'], resolve: () => ({ filePath }) });
  await service.execute('example.events', 'token', 'page', target, { limit: 1 });
  assert.equal((await service.execute('example.events', 'token', 'events', target, { after: 0 })).events.length, 0);
  const parsed = readParsedJsonlChat(filePath); parsed.messages[0].mes = 'edited';
  await writeParsedJsonlChat(filePath, parsed.header, parsed.messages, { eventSource: { type: 'plugin', pluginId: 'example.events' } });
  const events = (await service.execute('example.events', 'token', 'events', target, { after: 0 })).events;
  assert.equal(events[0].type, 'message.edited'); assert.equal(events[0].source.pluginId, 'example.events');
  const fork = path.join(directory, 'fork.jsonl');
  await writeParsedJsonlChat(fork, { chat_metadata: { bbFork: { parent: 'original', mesId: 0 } } }, parsed.messages);
  const forkService = createPluginHistoryService({ authorizeRuntime: () => ['events.chat.read'], resolve: () => ({ filePath: fork }) });
  assert.equal((await forkService.execute('example.events', 'token', 'events', target, { after: 0 })).events[0].type, 'branch.created');
});