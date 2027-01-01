import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import {
  createCheckpointRecord,
  readSwipeCheckpoint,
  writeSwipeCheckpoint,
  collectChatCheckpointsIndex,
  computeActiveHeadPoint,
} from '../src/core/chats/chatCheckpoints.js';
import { buildChatMessageTimeline } from '../src/core/chats/chatMessageTimeline.js';
import { buildChatMessageTimelineLayout } from '../src/core/chats/chatMessageTimelineLayout.js';
import { createChatSwipeContinuationStore } from '../server/services/chatSwipeContinuationStore.js';
import { selectUserSwipeContinuation } from '../server/services/chatSwipeContinuations.js';
import {
  listCharacterChats,
  toCompactClientMessage,
  invalidateChatFileCache,
  writeParsedJsonlChat,
  readParsedJsonlChat,
} from '../server/services/chatJsonlCodec.js';
import {
  getChatMessageTimeline,
  manageChatCheckpoint,
  selectChatCheckpoint,
} from '../server/services/chatMessageTimeline.js';
import {
  patchChatMessage,
  deleteMessageSwipe,
  deleteChatMessage,
} from '../server/services/chatMutations.js';
import { DEFAULT_USER_DIR } from '../server/utils/paths.js';
import { BACKUPS_DIR, clearChatBackupTimestamp } from '../server/services/chatAttachmentsAndBackups.js';
import { chatsRouter } from '../server/routes/chats.js';

describe('chatCheckpoints — pure core model & graph layout landmarks', () => {
  it('reads, writes, renames, and clears swipe checkpoints without losing continuation or ST fields', () => {
    const msg = {
      name: 'Elowen',
      is_user: false,
      send_date: 'December 7, 2026 3:20pm',
      mes: 'Swipe B',
      swipes: ['Swipe A', 'Swipe B'],
      swipe_id: 1,
      swipe_info: [
        {
          send_date: 'December 7, 2026 3:10pm',
          extra: {
            reasoning: 'First thought',
            nexustavern: { continuation: 'a'.repeat(64) },
          },
        },
        {
          send_date: 'December 7, 2026 3:20pm',
          extra: { reasoning: 'Second thought', model: 'claude-sonnet' },
        },
      ],
    };

    const cp0 = createCheckpointRecord({
      id: 'cp_branch_a',
      label: 'Branch #1',
      kind: 'merged-endpoint',
      createdAt: 1796656800000,
    });
    writeSwipeCheckpoint(msg, 0, cp0);
    assert.deepEqual(readSwipeCheckpoint(msg, 0), cp0);
    assert.equal(msg.swipe_info[0].extra.nexustavern.continuation, 'a'.repeat(64));
    assert.equal(msg.swipe_info[0].extra.reasoning, 'First thought');
    assert.equal(readSwipeCheckpoint(msg, 1), null);

    writeSwipeCheckpoint(msg, 0, null);
    assert.equal(readSwipeCheckpoint(msg, 0), null);
    assert.equal(msg.swipe_info[0].extra.nexustavern.continuation, 'a'.repeat(64));

    const cp1 = createCheckpointRecord({ id: 'cp_active', label: 'Important scene' });
    writeSwipeCheckpoint(msg, 1, cp1);
    assert.equal(readSwipeCheckpoint(msg)?.id, 'cp_active');
    assert.equal(toCompactClientMessage(msg, 4).checkpoint?.label, 'Important scene');
    writeSwipeCheckpoint(msg, 1, null);
    assert.equal(readSwipeCheckpoint(msg, 1), null);
    assert.equal(msg.swipe_info[1].extra.nexustavern, undefined);
    assert.equal(msg.swipe_info[1].extra.model, 'claude-sonnet');
  });

  it('never collapses checkpoint nodes inside collapsed linear chains while collapsing long spans around them', async () => {
    const messages = Array.from({ length: 11 }, (_, idx) => ({
      name: idx % 2 === 0 ? 'Elowen' : 'User',
      is_user: idx % 2 === 1,
      mes: `Step ${idx}`,
      swipes: [`Step ${idx}`],
      swipe_id: 0,
    }));
    writeSwipeCheckpoint(
      messages[5],
      0,
      createCheckpointRecord({ id: 'cp_mid', label: 'Midpoint Landmark' }),
    );

    const graph = await buildChatMessageTimeline(messages, {
      loadContinuation: async () => [],
      projectMessage: toCompactClientMessage,
    });
    const layout = buildChatMessageTimelineLayout(graph);

    const checkpointNode = layout.nodes.find((n) => n.checkpoint?.id === 'cp_mid');
    assert.ok(checkpointNode);
    assert.equal(checkpointNode.index, 5);

    const collapsedSummaries = layout.nodes.filter((n) => n.isCollapsedChain);
    assert.equal(collapsedSummaries.length, 2);
    assert.deepEqual(
      collapsedSummaries.map((n) => [n.startIndex, n.endIndex, n.collapsedCount]),
      [
        [1, 4, 4],
        [6, 9, 4],
      ],
    );
    for (const summary of collapsedSummaries) {
      assert.ok(!summary.hiddenNodeIds.includes(checkpointNode.id));
    }

    const expanded = buildChatMessageTimelineLayout(graph, {
      expandedChainIds: layout.collapsibleChainIds,
    });
    assert.equal(expanded.nodes.length, 11);
    assert.equal(expanded.nodes.filter((n) => n.isCollapsedChain).length, 0);
  });
});


describe('chatCheckpoints — server operations, HTTP routes, and mutation sync', () => {
  it('sets, renames, jumps to, and removes checkpoints across active and inactive continuation branches', async (t) => {
    const folder = `nt_cp_test_${crypto.randomUUID()}`;
    const chatDir = path.join(DEFAULT_USER_DIR, 'chats', folder);
    const filePath = path.join(chatDir, 'story.jsonl');
    const tailDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-cp-tails-'));
    const store = createChatSwipeContinuationStore({ directory: tailDir });

    t.after(async () => {
      invalidateChatFileCache(filePath);
      clearChatBackupTimestamp(filePath);
      await fs.rm(chatDir, { recursive: true, force: true });
      await fs.rm(tailDir, { recursive: true, force: true });
      try {
        const backups = await fs.readdir(BACKUPS_DIR);
        for (const name of backups.filter((n) => n.startsWith(`chat_${folder}_`))) {
          await fs.unlink(path.join(BACKUPS_DIR, name));
        }
      } catch {
        // ignore
      }
    });

    await fs.mkdir(chatDir, { recursive: true });

    const initialMessages = [
      { name: 'Elowen', is_user: false, mes: 'Welcome, traveler.', send_date: 'Dec 7, 1:00pm' },
      {
        name: 'User',
        is_user: true,
        mes: 'Go to river',
        swipes: ['Go to river', 'Climb mountain'],
        swipe_id: 0,
        send_date: 'Dec 7, 1:05pm',
      },
      { name: 'Elowen', is_user: false, mes: 'River bank glows.', send_date: 'Dec 7, 1:10pm' },
      { name: 'User', is_user: true, mes: 'Cross the bridge.', send_date: 'Dec 7, 1:15pm' },
    ];
    await selectUserSwipeContinuation(initialMessages, 1, 1, store);
    initialMessages[1].swipe_id = 1;
    initialMessages[1].mes = 'Climb mountain';
    initialMessages.push(
      { name: 'Elowen', is_user: false, mes: 'Snowy peak rises.', send_date: 'Dec 7, 2:00pm' },
      { name: 'Elowen', is_user: false, mes: 'Ancient temple.', send_date: 'Dec 7, 2:05pm' },
    );

    await writeParsedJsonlChat(filePath, { chat_metadata: {} }, initialMessages);

    const setActiveRes = await manageChatCheckpoint(folder, 'story.jsonl', {
      action: 'set',
      messageIndex: 2,
      label: 'Snowy Peak',
      continuationStore: store,
    });
    assert.equal(setActiveRes.checkpoint.label, 'Snowy Peak');
    assert.equal(setActiveRes.checkpoints.length, 1);
    assert.equal(setActiveRes.checkpoints[0].isActivePath, true);

    const graph1 = await getChatMessageTimeline(folder, 'story.jsonl', { continuationStore: store });
    const inactiveBridgeNode = graph1.nodes.find((n) => n.message.mes === 'Cross the bridge.');
    assert.ok(inactiveBridgeNode);
    assert.equal(inactiveBridgeNode.active, false);

    const setInactiveRes = await manageChatCheckpoint(folder, 'story.jsonl', {
      action: 'set',
      nodeId: inactiveBridgeNode.id,
      label: 'River Bridge',
      kind: 'merged-endpoint',
      continuationStore: store,
    });
    assert.equal(setInactiveRes.checkpoint.label, 'River Bridge');
    assert.equal(setInactiveRes.checkpoints.length, 2);

    const parsedAfterInactiveSet = readParsedJsonlChat(filePath);
    assert.equal(parsedAfterInactiveSet.messages[1].mes, 'Climb mountain');

    const listed = listCharacterChats(folder);
    assert.equal(listed.chats.length, 1);
    assert.equal(listed.chats[0].checkpoints.length, 2);
    assert.equal(listed.chats[0].activeHead.messageIndex, 3);
    assert.equal(listed.chats[0].activeHead.preview, 'Ancient temple.');
    assert.equal(listed.chats[0].activeHead.matchingCheckpointId, null);

    const renamedRes = await manageChatCheckpoint(folder, 'story.jsonl', {
      action: 'rename',
      checkpointId: setInactiveRes.checkpoint.id,
      label: 'Old Stone Bridge',
      continuationStore: store,
    });
    assert.equal(renamedRes.checkpoint.label, 'Old Stone Bridge');

    const jumped = await selectChatCheckpoint(
      folder,
      'story.jsonl',
      setInactiveRes.checkpoint.id,
      { continuationStore: store, limit: 20 },
    );
    assert.equal(jumped.targetMessageIndex, 3);
    assert.deepEqual(
      jumped.messages.map((m) => m.mes),
      ['Welcome, traveler.', 'Go to river', 'River bank glows.', 'Cross the bridge.'],
    );
    assert.equal(
      jumped.checkpoints.find((cp) => cp.id === setInactiveRes.checkpoint.id).isActivePath,
      true,
    );
    assert.equal(
      jumped.checkpoints.find((cp) => cp.id === setActiveRes.checkpoint.id).isActivePath,
      false,
    );

    await patchChatMessage(
      folder,
      'story.jsonl',
      3,
      { mes: 'Cross the moonlit bridge.' },
      false,
      { continuationStore: store },
    );
    const listedAfterEdit = listCharacterChats(folder);
    const editedCp = listedAfterEdit.chats[0].checkpoints.find(
      (cp) => cp.id === setInactiveRes.checkpoint.id,
    );
    assert.equal(editedCp.preview, 'Cross the moonlit bridge.');

    const delRes = await deleteChatMessage(folder, 'story.jsonl', 3, {
      continuationStore: store,
    });
    assert.equal(delRes.checkpoints.length, 1);
    assert.equal(delRes.checkpoints[0].id, setActiveRes.checkpoint.id);

    const removedLast = await manageChatCheckpoint(folder, 'story.jsonl', {
      action: 'remove',
      checkpointId: setActiveRes.checkpoint.id,
      continuationStore: store,
    });
    assert.equal(removedLast.checkpoints.length, 0);
    const finalParsed = readParsedJsonlChat(filePath);
    assert.equal(finalParsed.header.chat_metadata.nexustavern_checkpoints, undefined);
  });

  it('serves HTTP POST /:avatar/checkpoints and POST /:avatar/checkpoints/select and syncs on swipe deletion', async (t) => {
    const folder = `nt_cp_http_${crypto.randomUUID()}`;
    const chatDir = path.join(DEFAULT_USER_DIR, 'chats', folder);
    const filePath = path.join(chatDir, 'http.jsonl');

    t.after(async () => {
      invalidateChatFileCache(filePath);
      clearChatBackupTimestamp(filePath);
      await fs.rm(chatDir, { recursive: true, force: true });
      try {
        const backups = await fs.readdir(BACKUPS_DIR);
        for (const name of backups.filter((n) => n.startsWith(`chat_${folder}_`))) {
          await fs.unlink(path.join(BACKUPS_DIR, name));
        }
      } catch {
        // ignore
      }
    });

    await fs.mkdir(chatDir, { recursive: true });
    await writeParsedJsonlChat(filePath, { chat_metadata: {} }, [
      { name: 'Char', is_user: false, mes: 'Intro' },
      {
        name: 'Char',
        is_user: false,
        mes: 'Variant 2',
        swipes: ['Variant 1', 'Variant 2'],
        swipe_id: 1,
      },
    ]);

    const app = express();
    app.use(express.json());
    app.use('/api/chats', chatsRouter);
    const server = app.listen(0, '127.0.0.1');
    t.after(() => new Promise((resolve) => server.close(() => resolve())));
    await new Promise((resolve) => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}/api/chats/${encodeURIComponent(folder)}`;

    const setRes = await fetch(`${baseUrl}/checkpoints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        file: 'http.jsonl',
        action: 'set',
        messageIndex: 1,
        swipeId: 0,
        label: 'First Variant Landmark',
      }),
    });
    assert.equal(setRes.status, 200);
    const setJson = await setRes.json();
    assert.equal(setJson.ok, true);
    assert.equal(setJson.checkpoint.label, 'First Variant Landmark');

    const selectRes = await fetch(`${baseUrl}/checkpoints/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        file: 'http.jsonl',
        checkpointId: setJson.checkpoint.id,
      }),
    });
    assert.equal(selectRes.status, 200);
    const selectJson = await selectRes.json();
    assert.equal(selectJson.messages[1].mes, 'Variant 1');

    const afterSwipeDel = await deleteMessageSwipe(folder, 'http.jsonl', 1, 0);
    assert.equal(afterSwipeDel.checkpoints.length, 0);

    const indexed = await collectChatCheckpointsIndex(readParsedJsonlChat(filePath).messages);
    assert.equal(indexed.length, 0);
    assert.equal(computeActiveHeadPoint(readParsedJsonlChat(filePath).messages).preview, 'Variant 2');
  });
});
