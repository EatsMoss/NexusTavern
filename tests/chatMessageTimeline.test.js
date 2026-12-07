import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import { buildChatMessageTimeline } from '../src/core/chats/chatMessageTimeline.js';
import { createChatSwipeContinuationStore } from '../server/services/chatSwipeContinuationStore.js';
import { selectUserSwipeContinuation } from '../server/services/chatSwipeContinuations.js';
import { toCompactClientMessage, invalidateChatFileCache, writeParsedJsonlChat } from '../server/services/chatJsonlCodec.js';
import { DEFAULT_USER_DIR } from '../server/utils/paths.js';
import { chatsRouter } from '../server/routes/chats.js';
import { buildChatMessageTimelineLayout } from '../src/core/chats/chatMessageTimelineLayout.js';
import { getChatMessageTimeline, selectChatMessageTimelineNode } from '../server/services/chatMessageTimeline.js';
import { BACKUPS_DIR, clearChatBackupTimestamp } from '../server/services/chatAttachmentsAndBackups.js';

const emptyLoader = async () => [];
const info = (continuation) => ({ extra: { nexustavern: { continuation } } });

it('shows every active message but no unused swipes as branches', async () => {
  const messages = [{ mes: 'Intro' }, { mes: 'Selected', swipes: ['Selected', 'Unused'] }, { mes: 'Next' }];
  const original = structuredClone(messages);
  const graph = await buildChatMessageTimeline(messages, { loadContinuation: emptyLoader });
  assert.deepEqual(graph.nodes.map((node) => node.message.mes), ['Intro', 'Selected', 'Next']);
  assert.equal(graph.forkCount, 0);
  assert.equal(graph.activeNodeIds.length, 3);
  assert.deepEqual(messages, original);
});

it('turns 50 swipes with only the 45th and 42nd continued into exactly two paths', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-message-timeline-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const store = createChatSwipeContinuationStore({ directory });
  const anchor = {
    mes: 'Swipe 45',
    swipes: Array.from({ length: 50 }, (_, index) => `Swipe ${index + 1}`),
    swipe_id: 44,
  };
  const messages = [{ mes: 'Intro' }, anchor, { mes: 'After 45' }, { mes: 'Further after 45' }];
  await selectUserSwipeContinuation(messages, 1, 41, store);
  anchor.swipe_id = 41;
  anchor.mes = anchor.swipes[41];
  messages.push({ mes: 'After 42' });
  const before = structuredClone(messages);
  store.clearCache();
  const graph = await buildChatMessageTimeline(messages, {
    loadContinuation: (reference) => store.load(reference),
  });
  assert.equal(graph.forkCount, 1);
  assert.equal(graph.nodes.length, 6);
  assert.equal(graph.nodes.filter((node) => node.children.length === 0).length, 2);
  assert.deepEqual(graph.nodes.filter((node) => node.index === 1).map((node) => node.swipeId), [41, 44]);
  assert.deepEqual(graph.activeNodeIds.map((id) => graph.nodes.find((node) => node.id === id).message.mes),
    ['Intro', 'Swipe 42', 'After 42']);
  assert.deepEqual(messages, before);
  assert.equal(store.getSaveStats().writes, 1);
});

it('recursively includes all messages and nested forks in an inactive continuation', async () => {
  const snapshots = {
    outer: [{ mes: 'Nested A', swipes: ['Nested A', 'Nested B'], swipe_info: [null, info('nested')] }, { mes: 'After A' }],
    nested: [{ mes: 'After B' }, { mes: 'Final B' }],
  };
  const graph = await buildChatMessageTimeline([
    { mes: 'Intro' },
    { mes: 'Main', swipes: ['Main', 'Other'], swipe_info: [null, info('outer')] },
    { mes: 'Main end' },
  ], { loadContinuation: async (reference) => snapshots[reference] });
  assert.equal(graph.forkCount, 2);
  assert.equal(graph.nodes.filter((node) => node.children.length === 0).length, 3);
  assert.ok(graph.nodes.some((node) => node.message.mes === 'Final B' && node.index === 4));
  const root = graph.nodes.find((node) => node.id === graph.roots[0]);
  assert.equal(root.children.length, 2);
  for (const node of graph.nodes) {
    for (const childId of node.children) {
      const child = graph.nodes.find((candidate) => candidate.id === childId);
      assert.equal(child.parentId, node.id);
      assert.equal(child.index, node.index + 1);
    }
  }
});

it('uses the live active tail rather than a stale saved snapshot', async () => {
  const loaded = [];
  const graph = await buildChatMessageTimeline([
    { mes: 'Selected', swipes: ['Selected', 'Other'], swipe_info: [info('stale'), info('other')] },
    { mes: 'Live edited tail' },
  ], { loadContinuation: async (reference) => { loaded.push(reference); return [{ mes: 'Other tail' }]; } });
  assert.deepEqual(loaded, ['other']);
  assert.ok(graph.nodes.some((node) => node.message.mes === 'Live edited tail' && node.active));
});

it('keeps an uncontinued active swipe visible without counting it as a fork while labeling visible sibling swipes', async () => {
  const graph = await buildChatMessageTimeline([
    { mes: 'Intro' },
    { mes: 'Uncontinued', swipes: ['Uncontinued', 'Continued', 'Empty'], swipe_info: [null, info('saved'), info('empty')] },
  ], { loadContinuation: async (reference) => reference === 'saved' ? [{ mes: 'Saved tail' }] : [] });
  assert.equal(graph.forkCount, 0);
  assert.equal(graph.nodes.length, 4);
  const splitNodes = graph.nodes.filter((node) => node.index === 1);
  assert.equal(splitNodes.length, 2);
  assert.ok(splitNodes.every((node) => node.isFork));
  assert.ok(graph.nodes.some((node) => node.active && !node.hasContinuation && node.message.mes === 'Uncontinued'));
  assert.ok(!graph.nodes.some((node) => node.message.mes === 'Empty'));
});

it('preserves swipe-specific reasoning and generation metadata in compact message previews', async () => {
  const graph = await buildChatMessageTimeline([{
    mes: 'Active', swipes: ['Active', 'Other'], swipe_id: 0,
    extra: { reasoning: 'Active thought', model: 'active-model' },
    swipe_info: [null, { send_date: 'Other date', extra: {
      reasoning: 'Other thought', model: 'other-model', nexustavern: { continuation: 'other' },
    } }],
  }, { mes: 'Active tail' }], {
    loadContinuation: async () => [{ mes: 'Other tail' }],
    projectMessage: toCompactClientMessage,
  });
  const other = graph.nodes.find((node) => node.swipeId === 1);
  assert.equal(other.message.mes, 'Other');
  assert.equal(other.message.reasoning, 'Other thought');
  assert.equal(other.message.extra.model, 'other-model');
  assert.equal(other.message.send_date, 'Other date');
});

it('does not hide missing, corrupt or cyclic continuation data as empty branches', async () => {
  const messages = [{ mes: 'A', swipes: ['A', 'B'], swipe_info: [null, info('missing')] }];
  await assert.rejects(buildChatMessageTimeline(messages, {
    loadContinuation: async () => { throw new Error('Missing snapshot'); },
  }), /Missing snapshot/);
  await assert.rejects(buildChatMessageTimeline(messages, { loadContinuation: async () => ({}) }), /must be an array/);
  await assert.rejects(buildChatMessageTimeline(messages, { loadContinuation: async () => messages }), /Cyclic/);
});

it('handles long histories iteratively and rejects oversized graphs without truncation', async () => {
  const messages = Array.from({ length: 12000 }, (_, index) => ({ mes: `Message ${index}` }));
  const graph = await buildChatMessageTimeline(messages, { loadContinuation: emptyLoader });
  assert.equal(graph.nodes.length, 12000);
  assert.equal(graph.nodes.at(-1).index, 11999);
  await assert.rejects(buildChatMessageTimeline(messages, { loadContinuation: emptyLoader, maxNodes: 10 }), /node limit/);
  assert.deepEqual(await buildChatMessageTimeline([], { loadContinuation: emptyLoader }), {
    nodes: [], roots: [], activeNodeIds: [], forkCount: 0,
  });
});

it('serves only the requested chat over HTTP without changing JSONL or loading sibling Branch files', async (t) => {
  const folder = `nt_timeline_test_${crypto.randomUUID()}`;
  const directory = path.join(DEFAULT_USER_DIR, 'chats', folder);
  const filePath = path.join(directory, 'main.jsonl');
  const siblingPath = path.join(directory, 'main - Branch #1.jsonl');
  t.after(async () => {
    invalidateChatFileCache(filePath);
    invalidateChatFileCache(siblingPath);
    await fs.rm(directory, { recursive: true, force: true });
  });
  await fs.mkdir(directory, { recursive: true });
  await writeParsedJsonlChat(filePath, { chat_metadata: {} }, [{ mes: 'Requested intro' }, { mes: 'Requested reply' }]);
  await writeParsedJsonlChat(siblingPath, { chat_metadata: { main_chat: 'main' } }, [{ mes: 'Sibling excluded' }]);
  const before = await fs.readFile(filePath, 'utf8');
  const app = express();
  app.use(express.json());
  app.use('/api/chats', chatsRouter);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/chats/${folder}/message-timeline`;
  const response = await fetch(`${base}?file=main.jsonl`);
  assert.equal(response.status, 200);
  const graph = await response.json();
  assert.equal(graph.ok, true);
  assert.equal(graph.fileName, 'main.jsonl');
  assert.deepEqual(graph.nodes.map((node) => node.message.mes), ['Requested intro', 'Requested reply']);
  assert.equal(await fs.readFile(filePath, 'utf8'), before);
  const missing = await fetch(`${base}?file=missing.jsonl`);
  assert.equal(missing.status, 500);
  assert.match((await missing.json()).error, /not found/);
  const invalid = await fetch(base);
  assert.equal(invalid.status, 500);
  assert.match((await invalid.json()).error, /Invalid.*filename/);
  const selected = await fetch(`${base}/select`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file: 'main.jsonl', nodeId: graph.activeNodeIds.at(-1), revision: graph.revision }),
  });
  assert.equal(selected.status, 200);
  assert.equal((await selected.json()).totalMessages, 2);
  assert.equal(await fs.readFile(filePath, 'utf8'), before);
});

it('lays out every message in both orientations without overlapping sibling paths or recursive stack growth', async () => {
  const graph = await buildChatMessageTimeline([
    { mes: 'Intro' }, { mes: 'A', swipes: ['A', 'B'], swipe_info: [null, info('b')] }, { mes: 'Tail A' },
  ], { loadContinuation: async () => [{ mes: 'Tail B' }] });
  for (const orientation of ['horizontal', 'vertical']) {
    const layout = buildChatMessageTimelineLayout(graph, { orientation });
    assert.equal(layout.nodes.length, 5);
    assert.equal(layout.edges.length, 4);
    const variants = layout.nodes.filter((node) => node.index === 1);
    assert.ok(orientation === 'vertical' ? Math.abs(variants[0].x - variants[1].x) >= 264 : Math.abs(variants[0].y - variants[1].y) >= 84);
    assert.ok(layout.edges.every((edge) => orientation === 'vertical' ? edge.to.y > edge.from.y : edge.to.x > edge.from.x));
  }
  const long = await buildChatMessageTimeline(Array.from({ length: 12000 }, () => ({ mes: 'Message' })), { loadContinuation: emptyLoader });
  const collapsedLong = buildChatMessageTimelineLayout(long);
  assert.equal(collapsedLong.nodes.length, 3);
  assert.equal(collapsedLong.nodes[1].isCollapsedChain, true);
  assert.equal(collapsedLong.nodes[1].collapsedCount, 11998);
  assert.equal(collapsedLong.totalGraphMessages, 12000);
  assert.equal(
    buildChatMessageTimelineLayout(long, { expandedChainIds: collapsedLong.collapsibleChainIds }).nodes.length,
    12000,
  );
});

it('collapses fork-free chains between forks into [first after fork, summary node, last before fork] and expands individually', async () => {
  const graph = await buildChatMessageTimeline(
    [
      { mes: 'Root 1' },
      { mes: 'Mid 2' },
      { mes: 'Mid 3' },
      { mes: 'Mid 4' },
      { mes: 'Pre-fork 5' },
      {
        mes: 'Branch A1',
        swipes: ['Branch A1', 'Branch B1'],
        swipe_info: [null, info('branch-b')],
      },
      { mes: 'Branch A2' },
      { mes: 'Branch A3' },
      { mes: 'Branch A4' },
      { mes: 'Branch A5' },
    ],
    {
      loadContinuation: async () => [{ mes: 'Branch B2' }],
    },
  );

  const collapsed = buildChatMessageTimelineLayout(graph);
  assert.equal(collapsed.collapsibleChainCount, 2);

  // Prefix chain (#1..#5) -> Root 1 -> [3 collapsed (#2-#4)] -> Pre-fork 5
  const rootNode = collapsed.roots[0];
  assert.equal(rootNode.lastPreview, 'Root 1');
  const prefixSummary = rootNode.children[0];
  assert.equal(prefixSummary.isCollapsedChain, true);
  assert.equal(prefixSummary.collapsedCount, 3);
  assert.equal(prefixSummary.startIndex, 1);
  assert.equal(prefixSummary.endIndex, 3);
  const preForkNode = prefixSummary.children[0];
  assert.equal(preForkNode.lastPreview, 'Pre-fork 5');
  assert.equal(preForkNode.children.length, 2);

  // Branch A (#6..#10, 5 nodes) collapses to Branch A1 -> [3 collapsed] -> Branch A5
  const branchAStart = preForkNode.children.find((n) => n.lastPreview === 'Branch A1');
  assert.ok(branchAStart);
  const branchASummary = branchAStart.children[0];
  assert.equal(branchASummary.isCollapsedChain, true);
  assert.equal(branchASummary.collapsedCount, 3);
  assert.equal(branchASummary.children[0].lastPreview, 'Branch A5');

  // Branch B (#6..#7, 2 nodes) stays uncollapsed
  const branchBStart = preForkNode.children.find((n) => n.lastPreview === 'Branch B1');
  assert.ok(branchBStart);
  assert.equal(branchBStart.children[0].isCollapsedChain, undefined);
  assert.equal(branchBStart.children[0].lastPreview, 'Branch B2');

  // Expanding only the prefix chain keeps Branch A collapsed
  const partiallyExpanded = buildChatMessageTimelineLayout(graph, {
    expandedChainIds: [prefixSummary.chainId],
  });
  assert.equal(
    partiallyExpanded.nodes.filter((n) => n.isCollapsedChain).length,
    1,
  );
  assert.ok(partiallyExpanded.nodes.some((n) => n.lastPreview === 'Mid 3' && n.expandedChainId === prefixSummary.chainId));
});

it('selects an inactive nested continuation atomically, preserves the outgoing path and rejects stale revisions', async (t) => {
  const folder = `nt_timeline_select_${crypto.randomUUID()}`;
  const directory = path.join(DEFAULT_USER_DIR, 'chats', folder);
  const filePath = path.join(directory, 'main.jsonl');
  const tailDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-timeline-select-'));
  const store = createChatSwipeContinuationStore({ directory: tailDirectory });
  t.after(async () => {
    invalidateChatFileCache(filePath);
    clearChatBackupTimestamp(filePath);
    await fs.rm(directory, { recursive: true, force: true });
    await fs.rm(tailDirectory, { recursive: true, force: true });
    const backups = await fs.readdir(BACKUPS_DIR);
    for (const name of backups.filter((name) => name.startsWith(`chat_${folder}_`))) await fs.unlink(path.join(BACKUPS_DIR, name));
  });
  const nestedRef = await store.save([{ mes: 'Nested B end' }]);
  const outerRef = await store.save([
    { mes: 'Nested A', swipes: ['Nested A', 'Nested B'], swipe_info: [null, info(nestedRef)] },
    { mes: 'Nested A end' },
  ]);
  await fs.mkdir(directory, { recursive: true });
  await writeParsedJsonlChat(filePath, { chat_metadata: {} }, [
    { mes: 'Intro' },
    { mes: 'Main', swipes: ['Main', 'Other'], swipe_info: [null, info(outerRef)] },
    { mes: 'Main end' },
  ]);
  const options = { continuationStore: store };
  const graph = await getChatMessageTimeline(folder, 'main.jsonl', options);
  const target = graph.nodes.find((node) => node.message.mes === 'Nested B end');
  const selected = await selectChatMessageTimelineNode(folder, 'main.jsonl', target.id, { ...options, revision: graph.revision });
  assert.deepEqual(selected.messages.map((message) => message.mes), ['Intro', 'Other', 'Nested B', 'Nested B end']);
  const beforeStale = await fs.readFile(filePath, 'utf8');
  await assert.rejects(selectChatMessageTimelineNode(folder, 'main.jsonl', target.id, { ...options, revision: graph.revision }), /Timeline has changed/);
  assert.equal(await fs.readFile(filePath, 'utf8'), beforeStale);
  const next = await getChatMessageTimeline(folder, 'main.jsonl', options);
  assert.ok(next.nodes.some((node) => node.message.mes === 'Main end'));
  assert.ok(next.nodes.some((node) => node.message.mes === 'Nested A end'));
});

it('returns an anchored window around an earlier selected message in a long chat and supports group chats', async (t) => {
  const folder = `nt_timeline_jump_${crypto.randomUUID()}`;
  const directory = path.join(DEFAULT_USER_DIR, 'chats', folder);
  const filePath = path.join(directory, 'long.jsonl');
  const groupDir = path.join(DEFAULT_USER_DIR, 'group chats');
  const groupFile = `nt_group_timeline_${crypto.randomUUID()}.jsonl`;
  const groupPath = path.join(groupDir, groupFile);
  t.after(async () => {
    invalidateChatFileCache(filePath);
    invalidateChatFileCache(groupPath);
    await fs.rm(directory, { recursive: true, force: true });
    await fs.rm(groupPath, { force: true });
  });

  await fs.mkdir(directory, { recursive: true });
  await fs.mkdir(groupDir, { recursive: true });
  const longMessages = Array.from({ length: 45 }, (_, idx) => ({ mes: `Msg #${idx}` }));
  await writeParsedJsonlChat(filePath, { chat_metadata: {} }, longMessages);
  await writeParsedJsonlChat(groupPath, { chat_metadata: {} }, [{ mes: 'Group intro' }, { mes: 'Group reply' }]);

  const graph = await getChatMessageTimeline(folder, 'long.jsonl');
  const earlyNode = graph.nodes.find((node) => node.index === 10);
  const jumped = await selectChatMessageTimelineNode(folder, 'long.jsonl', earlyNode.id, {
    limit: 12,
    revision: graph.revision,
  });
  assert.equal(jumped.targetMessageIndex, 10);
  assert.equal(jumped.hasMoreOlder, true);
  assert.equal(jumped.hasMoreNewer, true);
  assert.ok(jumped.messages.some((msg) => msg.index === 10 && msg.mes === 'Msg #10'));

  const app = express();
  app.use(express.json());
  app.use('/api/chats', chatsRouter);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))));
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/chats/group_test/message-timeline`;

  const groupRes = await fetch(`${base}?file=${encodeURIComponent(groupFile)}&group=true`);
  assert.equal(groupRes.status, 200);
  const groupGraph = await groupRes.json();
  assert.deepEqual(groupGraph.nodes.map((node) => node.message.mes), ['Group intro', 'Group reply']);

  const groupSelectRes = await fetch(`${base}/select`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      file: groupFile,
      nodeId: groupGraph.nodes[0].id,
      revision: groupGraph.revision,
      isGroup: true,
    }),
  });
  assert.equal(groupSelectRes.status, 200);
  const groupSelected = await groupSelectRes.json();
  assert.equal(groupSelected.targetMessageIndex, 0);
  assert.equal(groupSelected.totalMessages, 2);
});