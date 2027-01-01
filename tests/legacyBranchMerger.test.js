import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import {
  planLegacyBranchMerge,
  mergeLegacyBranchGroup,
} from '../src/core/chats/legacyBranchMerger.js';
import { buildChatMessageTimeline } from '../src/core/chats/chatMessageTimeline.js';
import { createChatSwipeContinuationStore } from '../server/services/chatSwipeContinuationStore.js';
import {
  writeParsedJsonlChat,
  readParsedJsonlChat,
  listCharacterChats,
  invalidateChatFileCache,
} from '../server/services/chatJsonlCodec.js';
import {
  getChatMessageTimeline,
  selectChatCheckpoint,
} from '../server/services/chatMessageTimeline.js';
import {
  mergeCharacterLegacyBranches,
  listLegacyBranchBackups,
  restoreLegacyBranchBackup,
  deleteLegacyBranchBackup,
} from '../server/services/legacyBranchMergeService.js';
import { DEFAULT_USER_DIR } from '../server/utils/paths.js';
import { BACKUPS_DIR, clearChatBackupTimestamp } from '../server/services/chatAttachmentsAndBackups.js';
import { chatsRouter } from '../server/routes/chats.js';

describe('legacyBranchMerger — Rule A, Rule B, Post-Order Trie Merge & Checkpoints', () => {
  it('enforces Rule A: never merges chats that diverge at index = 0 or independent New Chats', () => {
    const entries = [
      {
        fileName: 'Elowen - 2026-03-01@10h00m00s.jsonl',
        header: { chat_metadata: {} },
        messages: [
          { name: 'Elowen', is_user: false, mes: 'Greeting Alpha' },
          { name: 'User', is_user: true, mes: 'Hello Alpha' },
        ],
      },
      {
        fileName: 'Elowen - 2026-03-01@10h00m00s - Branch #1.jsonl',
        header: {
          chat_metadata: {
            main_chat: 'Elowen - 2026-03-01@10h00m00s',
          },
        },
        messages: [
          { name: 'Elowen', is_user: false, mes: 'Alternate Greeting Beta' },
          { name: 'User', is_user: true, mes: 'Hello Beta' },
        ],
      },
      {
        fileName: 'Elowen - 2026-03-05@12h00m00s.jsonl',
        header: { chat_metadata: {} },
        messages: [
          { name: 'Elowen', is_user: false, mes: 'Greeting Alpha' },
          { name: 'User', is_user: true, mes: 'Completely separate new playthrough!' },
        ],
      },
    ];

    const plan = planLegacyBranchMerge(entries);
    assert.equal(plan.canMerge, false);
    assert.equal(plan.mergeGroups.length, 0);
    assert.equal(plan.keptSeparate.length, 3);

    const ruleAEntry = plan.keptSeparate.find(
      (item) => item.fileName === 'Elowen - 2026-03-01@10h00m00s - Branch #1.jsonl',
    );
    assert.equal(ruleAEntry.reason, 'rule-a-root-mismatch');
    assert.equal(ruleAEntry.divergenceIndex, 0);
    assert.equal(ruleAEntry.willDetachMainChat, true);
  });

  it('enforces Rule B: keeps role-mismatched branches separate while merging their own compatible descendants', () => {
    const rootName = 'Seraphina - 2026-04-01@10h00m00s.jsonl';
    const compatBranch = 'Seraphina - 2026-04-01@10h00m00s - Branch #1.jsonl';
    const roleMismatchRoot = 'Seraphina - 2026-04-01@10h00m00s - Branch #2.jsonl';
    const roleMismatchChild = 'Seraphina - 2026-04-01@10h00m00s - Branch #3.jsonl';
    const loneRoleMismatch = 'Seraphina - 2026-04-01@10h00m00s - Branch #4.jsonl';

    const entries = [
      {
        fileName: rootName,
        header: { chat_metadata: {} },
        messages: [
          { name: 'Seraphina', is_user: false, mes: 'Welcome, traveler.' },
          { name: 'User', is_user: true, mes: 'I step inside.' },
          { name: 'Seraphina', is_user: false, mes: 'She offers tea.' },
        ],
      },
      {
        fileName: compatBranch,
        header: { chat_metadata: { main_chat: rootName } },
        messages: [
          { name: 'Seraphina', is_user: false, mes: 'Welcome, traveler.' },
          { name: 'User', is_user: true, mes: 'I step inside.' },
          { name: 'Seraphina', is_user: false, mes: 'She draws her blade.' },
        ],
      },
      {
        fileName: roleMismatchRoot,
        header: { chat_metadata: { main_chat: rootName } },
        messages: [
          { name: 'Seraphina', is_user: false, mes: 'Welcome, traveler.' },
          { name: 'User', is_user: true, mes: 'I step inside.' },
          { name: 'User', is_user: true, mes: 'Actually, I keep speaking before she replies.' },
          { name: 'Seraphina', is_user: false, mes: 'She listens intently.' },
        ],
      },
      {
        fileName: roleMismatchChild,
        header: { chat_metadata: { main_chat: roleMismatchRoot } },
        messages: [
          { name: 'Seraphina', is_user: false, mes: 'Welcome, traveler.' },
          { name: 'User', is_user: true, mes: 'I step inside.' },
          { name: 'User', is_user: true, mes: 'Actually, I keep speaking before she replies.' },
          { name: 'Seraphina', is_user: false, mes: 'She laughs softly.' },
        ],
      },
      {
        fileName: loneRoleMismatch,
        header: { chat_metadata: { main_chat: rootName } },
        messages: [
          { name: 'Seraphina', is_user: false, mes: 'Welcome, traveler.' },
          { name: 'Seraphina', is_user: false, mes: 'Double greeting narrator turn.' },
        ],
      },
    ];

    const plan = planLegacyBranchMerge(entries, { activeChatFile: compatBranch });
    assert.equal(plan.canMerge, true);
    assert.equal(plan.mergeGroups.length, 2);

    const primaryGroup = plan.mergeGroups.find((g) => g.targetFile === rootName);
    assert.ok(primaryGroup);
    assert.deepEqual(primaryGroup.absorbedFiles, [compatBranch]);
    assert.equal(primaryGroup.activeSourceFile, compatBranch);
    assert.equal(plan.replacementActiveFile, rootName);

    const splitSubGroup = plan.mergeGroups.find((g) => g.targetFile === roleMismatchRoot);
    assert.ok(splitSubGroup);
    assert.deepEqual(splitSubGroup.absorbedFiles, [roleMismatchChild]);
    assert.equal(splitSubGroup.splitMeta?.reason, 'rule-b-role-mismatch');
    assert.equal(splitSubGroup.splitMeta?.divergenceIndex, 2);

    assert.equal(plan.keptSeparate.length, 1);
    assert.equal(plan.keptSeparate[0].fileName, loneRoleMismatch);
    assert.equal(plan.keptSeparate[0].reason, 'rule-b-role-mismatch');
    assert.equal(plan.keptSeparate[0].divergenceIndex, 1);
    assert.equal(plan.keptSeparate[0].willDetachMainChat, true);
  });

  it('recursively merges nested branches, absorbs pure prefixes, preserves 50 swipes/reasoning/media, and places fork & endpoint checkpoints', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-legacy-trie-'));
    t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));
    const store = createChatSwipeContinuationStore({ directory: tmpDir });

    const fiftySwipes = Array.from({ length: 50 }, (_, idx) => `Draft #${idx + 1}`);
    const rootFile = 'Aria - 2026-05-01@09h00m00s.jsonl';
    const b1File = 'Aria - 2026-05-01@09h00m00s - Branch #1.jsonl';
    const b2File = 'Aria - 2026-05-01@09h00m00s - Branch #2.jsonl';
    const b3NestedFile = 'Aria - 2026-05-01@09h00m00s - Branch #3.jsonl';

    const entries = [
      {
        fileName: rootFile,
        header: { chat_metadata: { timeline_title: 'Chronicle of Aria' } },
        messages: [
          { name: 'Aria', is_user: false, mes: 'The lantern flickers.' },
          { name: 'User', is_user: true, mes: 'Which road lies ahead?' },
        ],
      },
      {
        fileName: b1File,
        header: {
          chat_metadata: {
            main_chat: rootFile,
            chat_title: 'Northern Ridge Route',
          },
        },
        messages: [
          { name: 'Aria', is_user: false, mes: 'The lantern flickers.' },
          { name: 'User', is_user: true, mes: 'Which road lies ahead?' },
          {
            name: 'Aria',
            is_user: false,
            mes: 'Draft #45',
            swipes: fiftySwipes,
            swipe_id: 44,
            send_date: 'May 1, 2026 9:15am',
            extra: {
              reasoning: 'Thinking about the northern pass',
              model: 'claude-3-7-sonnet',
              image: 'user/images/Aria/ridge.png',
            },
          },
          { name: 'User', is_user: true, mes: 'Climb the icy ridge.' },
        ],
      },
      {
        fileName: b2File,
        header: { chat_metadata: { main_chat: rootFile } },
        messages: [
          { name: 'Aria', is_user: false, mes: 'The lantern flickers.' },
          { name: 'User', is_user: true, mes: 'Which road lies ahead?' },
          {
            name: 'Aria',
            is_user: false,
            mes: 'Draft #42',
            swipes: fiftySwipes,
            swipe_id: 41,
            send_date: 'May 1, 2026 9:30am',
            extra: {
              reasoning: 'Thinking about the sunken cavern',
              model: 'deepseek-r1',
            },
          },
          { name: 'User', is_user: true, mes: 'Enter the cavern.' },
          { name: 'Aria', is_user: false, mes: 'Glowing crystals illuminate the water.' },
        ],
      },
      {
        fileName: b3NestedFile,
        header: { chat_metadata: { main_chat: b2File } },
        messages: [
          { name: 'Aria', is_user: false, mes: 'The lantern flickers.' },
          { name: 'User', is_user: true, mes: 'Which road lies ahead?' },
          {
            name: 'Aria',
            is_user: false,
            mes: 'Draft #42',
            swipes: fiftySwipes,
            swipe_id: 41,
          },
          { name: 'User', is_user: true, mes: 'Enter the cavern.' },
          { name: 'Aria', is_user: false, mes: 'An ancient guardian awakens!' },
        ],
      },
    ];

    const plan = planLegacyBranchMerge(entries, { activeChatFile: b3NestedFile });
    assert.equal(plan.mergeGroups.length, 1);
    const grp = plan.mergeGroups[0];
    assert.equal(grp.targetFile, rootFile);
    assert.equal(grp.activeSourceFile, b3NestedFile);
    assert.equal(grp.absorbedFiles.length, 3);

    const byFile = new Map(entries.map((e) => [e.fileName, e]));
    const merged = await mergeLegacyBranchGroup(grp, byFile, {
      saveContinuation: (tail) => store.save(tail),
      loadContinuation: (ref) => store.load(ref),
      nowMs: 1796656800000,
    });

    assert.equal(merged.header.chat_metadata.main_chat, undefined);
    assert.equal(merged.header.chat_metadata.timeline_title, 'Chronicle of Aria');
    assert.equal(merged.messages[2].swipes.length, 50);
    assert.equal(merged.messages[2].swipe_id, 41);
    assert.equal(merged.messages[2].extra.reasoning, 'Thinking about the sunken cavern');
    assert.equal(merged.messages[2].swipe_info[44].extra.reasoning, 'Thinking about the northern pass');
    assert.equal(merged.messages[2].swipe_info[44].extra.image, 'user/images/Aria/ridge.png');
    assert.equal(merged.messages[4].mes, 'An ancient guardian awakens!');

    const graph = await buildChatMessageTimeline(merged.messages, {
      loadContinuation: (ref) => store.load(ref),
    });
    // `forkCount` counts only swipes that have at least one continued message after them (messages[2]),
    // while both leaf variants at `messages[4]` remain visible via the `merged-endpoint` checkpoint & active head.
    assert.equal(graph.forkCount, 1);
    assert.equal(graph.nodes.filter((n) => n.index === 4 && n.isFork).length, 2);
    const leafNodes = graph.nodes.filter((n) => n.children.length === 0);
    assert.equal(leafNodes.length, 3);

    const kinds = merged.checkpoints.map((cp) => cp.kind);
    assert.equal(kinds.filter((k) => k === 'merged-fork').length, 2);
    assert.equal(kinds.filter((k) => k === 'merged-endpoint').length, 2);
    assert.ok(merged.checkpoints.some((cp) => cp.label === 'Northern Ridge Route'));
    assert.ok(merged.checkpoints.some((cp) => cp.label === 'Branch #2'));
  });

  it('executes dry-run, archive-mode backup/restore/delete, and checkpoint jumping without leftover folders', async (t) => {
    const folder = `nt_legacy_merge_${crypto.randomUUID()}`;
    const chatDir = path.join(DEFAULT_USER_DIR, 'chats', folder);
    const tmpContDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-legacy-cont-'));
    const tmpBackupsRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-legacy-bkp-'));
    const store = createChatSwipeContinuationStore({ directory: tmpContDir });

    const rootFile = 'Lyra - 2026-06-01@14h00m00s.jsonl';
    const branch1File = 'Lyra - 2026-06-01@14h00m00s - Branch #1.jsonl';
    const branch2File = 'Lyra - 2026-06-01@14h00m00s - Branch #2.jsonl';
    const separateIntroFile = 'Lyra - 2026-06-02@10h00m00s.jsonl';

    t.after(async () => {
      for (const f of [rootFile, branch1File, branch2File, separateIntroFile]) {
        const fp = path.join(chatDir, f);
        invalidateChatFileCache(fp);
        clearChatBackupTimestamp(fp);
      }
      await fs.rm(chatDir, { recursive: true, force: true });
      await fs.rm(tmpContDir, { recursive: true, force: true });
      await fs.rm(tmpBackupsRoot, { recursive: true, force: true });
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
    await writeParsedJsonlChat(path.join(chatDir, rootFile), { chat_metadata: {} }, [
      { name: 'Lyra', is_user: false, mes: 'Starlight falls over the courtyard.' },
      { name: 'User', is_user: true, mes: 'Stay in the garden.' },
      { name: 'Lyra', is_user: false, mes: 'The nightingales sing.' },
    ]);
    await writeParsedJsonlChat(
      path.join(chatDir, branch1File),
      { chat_metadata: { main_chat: rootFile, chat_title: 'Observatory Ending' } },
      [
        { name: 'Lyra', is_user: false, mes: 'Starlight falls over the courtyard.' },
        { name: 'User', is_user: true, mes: 'Ascend to the observatory.' },
        { name: 'Lyra', is_user: false, mes: 'The telescope points at Orion.' },
      ],
    );
    await writeParsedJsonlChat(
      path.join(chatDir, branch2File),
      { chat_metadata: { main_chat: rootFile } },
      [
        { name: 'Lyra', is_user: false, mes: 'Starlight falls over the courtyard.' },
        { name: 'User', is_user: true, mes: 'Head to the library.' },
        { name: 'Lyra', is_user: false, mes: 'Ancient maps cover the oak table.' },
      ],
    );
    await writeParsedJsonlChat(path.join(chatDir, separateIntroFile), { chat_metadata: {} }, [
      { name: 'Lyra', is_user: false, mes: 'Different intro altogether.' },
    ]);

    const dryRes = await mergeCharacterLegacyBranches(folder, {
      dryRun: true,
      activeChatFile: branch1File,
      continuationStore: store,
      backupsRootDir: tmpBackupsRoot,
    });
    assert.equal(dryRes.dryRun, true);
    assert.equal(dryRes.canMerge, true);
    assert.equal(dryRes.summary.mergeableGroupCount, 1);
    assert.equal(dryRes.summary.absorbedFileCount, 2);
    assert.equal(dryRes.summary.keptSeparateCount, 1);
    assert.equal(dryRes.replacementActiveFile, rootFile);
    assert.equal((await fs.readdir(chatDir)).length, 4);

    const archiveRes = await mergeCharacterLegacyBranches(folder, {
      dryRun: false,
      mode: 'archive',
      activeChatFile: branch1File,
      continuationStore: store,
      backupsRootDir: tmpBackupsRoot,
    });
    assert.equal(archiveRes.dryRun, false);
    assert.equal(archiveRes.absorbedDeletedFiles.length, 2);
    assert.ok(archiveRes.backupBatchId);
    assert.equal(archiveRes.backups.totalBatches, 1);
    assert.equal(archiveRes.backups.totalFiles, 3);

    const remainingAfterArchive = (await fs.readdir(chatDir)).sort();
    assert.deepEqual(remainingAfterArchive, [rootFile, separateIntroFile].sort());

    const listedAfterMerge = listCharacterChats(folder, { offset: 0, limit: null });
    const mergedSummary = listedAfterMerge.chats.find((c) => c.fileName === rootFile);
    assert.ok(mergedSummary.checkpoints.length >= 3);

    const libraryCp = mergedSummary.checkpoints.find((cp) => cp.label === 'Branch #2');
    assert.ok(libraryCp);
    const jumped = await selectChatCheckpoint(folder, rootFile, libraryCp.id, {
      continuationStore: store,
    });
    assert.equal(jumped.messages.at(-1).mes, 'Ancient maps cover the oak table.');

    const timeline = await getChatMessageTimeline(folder, rootFile, {
      continuationStore: store,
    });
    assert.equal(timeline.forkCount, 1);

    const restored = await restoreLegacyBranchBackup(folder, archiveRes.backupBatchId, {
      backupsRootDir: tmpBackupsRoot,
    });
    assert.equal(restored.restoredCount, 3);
    assert.equal((await fs.readdir(chatDir)).length, 4);
    assert.equal(
      readParsedJsonlChat(path.join(chatDir, rootFile)).header.chat_metadata
        .nexustavern_checkpoints,
      undefined,
    );

    const delBackupRes = await deleteLegacyBranchBackup(folder, archiveRes.backupBatchId, {
      backupsRootDir: tmpBackupsRoot,
    });
    assert.equal(delBackupRes.deletedBatches, 1);
    assert.equal(listLegacyBranchBackups(folder, { backupsRootDir: tmpBackupsRoot }).totalBatches, 0);
  });

  it('serves HTTP endpoints for merge-legacy-branches (archive & delete modes) and legacy-backups CRUD', async (t) => {
    const folder = `nt_legacy_http_${crypto.randomUUID()}`;
    const chatDir = path.join(DEFAULT_USER_DIR, 'chats', folder);
    const rootFile = 'HttpChar - 2026-07-01@10h00m00s.jsonl';
    const branchFile = 'HttpChar - 2026-07-01@10h00m00s - Branch #1.jsonl';

    t.after(async () => {
      for (const f of [rootFile, branchFile]) {
        const fp = path.join(chatDir, f);
        invalidateChatFileCache(fp);
        clearChatBackupTimestamp(fp);
      }
      await deleteLegacyBranchBackup(folder, null).catch(() => {});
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
    await writeParsedJsonlChat(path.join(chatDir, rootFile), { chat_metadata: {} }, [
      { name: 'HttpChar', is_user: false, mes: 'Opening line.' },
      { name: 'User', is_user: true, mes: 'First path.' },
    ]);
    await writeParsedJsonlChat(
      path.join(chatDir, branchFile),
      { chat_metadata: { main_chat: rootFile } },
      [
        { name: 'HttpChar', is_user: false, mes: 'Opening line.' },
        { name: 'User', is_user: true, mes: 'Second path.' },
      ],
    );

    const app = express();
    app.use(express.json());
    app.use('/api/chats', chatsRouter);
    const server = app.listen(0, '127.0.0.1');
    t.after(() => new Promise((resolve) => server.close(() => resolve())));
    await new Promise((resolve) => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}/api/chats/${encodeURIComponent(folder)}`;

    const dryRes = await fetch(`${baseUrl}/merge-legacy-branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dryRun: true, activeChatFile: branchFile }),
    });
    assert.equal(dryRes.status, 200);
    const dryJson = await dryRes.json();
    assert.equal(dryJson.ok, true);
    assert.equal(dryJson.summary.absorbedFileCount, 1);

    const archiveRes = await fetch(`${baseUrl}/merge-legacy-branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dryRun: false, mode: 'archive', activeChatFile: branchFile }),
    });
    assert.equal(archiveRes.status, 200);
    const archiveJson = await archiveRes.json();
    assert.equal(archiveJson.ok, true);
    assert.ok(archiveJson.backupBatchId);
    assert.equal((await fs.readdir(chatDir)).length, 1);

    const listBkp = await fetch(`${baseUrl}/legacy-backups`);
    const listBkpJson = await listBkp.json();
    assert.equal(listBkpJson.totalBatches, 1);

    const restoreRes = await fetch(
      `${baseUrl}/legacy-backups/${encodeURIComponent(archiveJson.backupBatchId)}/restore`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ removeBatchAfterRestore: true }),
      },
    );
    assert.equal(restoreRes.status, 200);
    const restoreJson = await restoreRes.json();
    assert.equal(restoreJson.restoredCount, 2);
    assert.equal(restoreJson.backups.totalBatches, 0);
    assert.equal((await fs.readdir(chatDir)).length, 2);

    const deleteModeRes = await fetch(`${baseUrl}/merge-legacy-branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dryRun: false, mode: 'delete', activeChatFile: rootFile }),
    });
    assert.equal(deleteModeRes.status, 200);
    const deleteModeJson = await deleteModeRes.json();
    assert.equal(deleteModeJson.backupBatchId, null);
    assert.equal(deleteModeJson.backups.totalBatches, 0);
    assert.equal((await fs.readdir(chatDir)).length, 1);
  });



});
