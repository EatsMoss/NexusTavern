import test from 'node:test';
import assert from 'node:assert/strict';
import {
  serializeCanonicalChatMessages,
  planDuplicateBranchRemoval,
  countSharedMessagePrefix,
  inspectDeadEndCandidates,
  filterDeadEndCandidates,
  DAY_MS,
} from '../src/core/chats/timelineOperations.js';

test('timelineOperations — duplicate branch detection & tree-safe reparenting', async (t) => {
  await t.test('treats identical message histories as equal and detects single-character or swipe diffs', () => {
    const baseMsgs = [
      {
        name: 'Elowen',
        is_user: false,
        send_date: 'November 12, 2026 10:00am',
        mes: 'Welcome to the observatory.',
        swipes: ['Welcome to the observatory.'],
        swipe_id: 0,
      },
      {
        name: 'Aki',
        is_user: true,
        send_date: 'November 12, 2026 10:02am',
        mes: 'I step inside.',
      },
    ];

    const branchedCopyWithDifferentSendDate = [
      {
        name: 'Elowen',
        is_user: false,
        send_date: 'November 14, 2026 09:45pm',
        mes: 'Welcome to the observatory.',
        swipes: ['Welcome to the observatory.'],
        swipe_id: 0,
      },
      {
        name: 'Aki',
        is_user: true,
        send_date: 'November 14, 2026 09:46pm',
        mes: 'I step inside.',
      },
    ];

    assert.equal(
      serializeCanonicalChatMessages(baseMsgs),
      serializeCanonicalChatMessages(branchedCopyWithDifferentSendDate),
    );

    const extraSwipeVariant = [
      {
        ...baseMsgs[0],
        swipes: ['Welcome to the observatory.', 'Alternate greeting swipe.'],
      },
      baseMsgs[1],
    ];
    assert.notEqual(
      serializeCanonicalChatMessages(baseMsgs),
      serializeCanonicalChatMessages(extraSwipeVariant),
    );
  });

  await t.test('keeps timeline root, deletes identical child fork, reparents grandchildren, and remaps activeChatFile', () => {
    const sigRoot = serializeCanonicalChatMessages([
      { name: 'Elowen', is_user: false, mes: 'Intro' },
    ]);
    const sigContinued = serializeCanonicalChatMessages([
      { name: 'Elowen', is_user: false, mes: 'Intro' },
      { name: 'Aki', is_user: true, mes: 'Hello there!' },
    ]);

    const entries = [
      {
        fileName: '2026-11-12@10h00m00s.jsonl',
        parentChat: null,
        messageCount: 1,
        sortTimestampMs: 1000,
        signature: sigRoot,
      },
      {
        fileName: '2026-11-12@10h00m00s - Branch #1.jsonl',
        parentChat: '2026-11-12@10h00m00s.jsonl',
        messageCount: 1,
        sortTimestampMs: 2000,
        signature: sigRoot, // 100% identical fork
      },
      {
        fileName: '2026-11-12@10h00m00s - Branch #2.jsonl',
        parentChat: '2026-11-12@10h00m00s - Branch #1.jsonl', // child of the duplicate!
        messageCount: 2,
        sortTimestampMs: 3000,
        signature: sigContinued,
      },
    ];

    const plan = planDuplicateBranchRemoval(entries, {
      activeChatFile: '2026-11-12@10h00m00s - Branch #1.jsonl',
    });

    assert.deepEqual(plan.filesToDelete, ['2026-11-12@10h00m00s - Branch #1.jsonl']);
    assert.equal(plan.replacementActiveFile, '2026-11-12@10h00m00s.jsonl');
    assert.deepEqual(plan.reparents, [
      {
        fileName: '2026-11-12@10h00m00s - Branch #2.jsonl',
        oldParentFile: '2026-11-12@10h00m00s - Branch #1.jsonl',
        newParentFile: '2026-11-12@10h00m00s.jsonl',
      },
    ]);
  });

  await t.test('respects scopeRootFile when deduplicating only a single timeline family', () => {
    const sigSame = serializeCanonicalChatMessages([
      { name: 'Elowen', is_user: false, mes: 'Same start' },
    ]);

    const entries = [
      {
        fileName: 'TimelineA.jsonl',
        parentChat: null,
        messageCount: 1,
        signature: sigSame,
      },
      {
        fileName: 'TimelineA - Branch #1.jsonl',
        parentChat: 'TimelineA.jsonl',
        messageCount: 1,
        signature: sigSame,
      },
      {
        fileName: 'TimelineB.jsonl',
        parentChat: null,
        messageCount: 1,
        signature: sigSame,
      },
      {
        fileName: 'TimelineB - Branch #1.jsonl',
        parentChat: 'TimelineB.jsonl',
        messageCount: 1,
        signature: sigSame,
      },
    ];

    const scopedPlan = planDuplicateBranchRemoval(entries, {
      scopeRootFile: 'TimelineA.jsonl',
    });
    assert.deepEqual(scopedPlan.filesToDelete, ['TimelineA - Branch #1.jsonl']);
  });

  await t.test('identifies old low-message dead-end leaf branches while protecting forks, active chat, and long branches', () => {
    const nowMs = 1_800_000_000_000;
    const tenDaysAgo = nowMs - 10 * DAY_MS;
    const twoHoursAgo = nowMs - 2 * 3600_000;

    const entries = [
      {
        fileName: 'Main.jsonl',
        parentChat: null,
        messageCount: 12,
        hasUserMessages: true,
        lastModifiedMs: tenDaysAgo,
      },
      {
        // Interior fork node (has children) -> NEVER a dead-end leaf
        fileName: 'Main - Branch #1.jsonl',
        parentChat: 'Main.jsonl',
        forkMesId: 5,
        messageCount: 6,
        hasUserMessages: true,
        lastModifiedMs: tenDaysAgo,
      },
      {
        // Active long continuation from Branch #1 -> 18 new messages -> NOT dead-end
        fileName: 'Main - Branch #2.jsonl',
        parentChat: 'Main - Branch #1.jsonl',
        forkMesId: 5,
        messageCount: 24,
        hasUserMessages: true,
        lastModifiedMs: tenDaysAgo,
      },
      {
        // Old abandoned fork with only 1 new message -> DEAD-END match
        fileName: 'Main - Branch #3.jsonl',
        parentChat: 'Main.jsonl',
        forkMesId: 11,
        messageCount: 13,
        hasUserMessages: true,
        lastModifiedMs: tenDaysAgo,
      },
      {
        // Fresh fork created 2 hours ago with 0 new messages -> excluded by >= 7d default, included at Any age
        fileName: 'Main - Branch #4.jsonl',
        parentChat: 'Main.jsonl',
        forkMesId: 11,
        messageCount: 12,
        hasUserMessages: true,
        lastModifiedMs: twoHoursAgo,
      },
      {
        // Old fork but currently open in activeChatFile -> NEVER deleted
        fileName: 'Main - Branch #5.jsonl',
        parentChat: 'Main.jsonl',
        forkMesId: 11,
        messageCount: 12,
        hasUserMessages: true,
        lastModifiedMs: tenDaysAgo,
      },
    ];

    const candidates = inspectDeadEndCandidates(entries, {
      activeChatFile: 'Main - Branch #5.jsonl',
      nowMs,
    });

    // Default filter: <= 2 new messages AND >= 7 days old
    const defaultMatches = filterDeadEndCandidates(candidates, {
      maxNewMessages: 2,
      minAgeDays: 7,
    });
    assert.deepEqual(
      defaultMatches.map((m) => m.fileName),
      ['Main - Branch #3.jsonl'],
    );
    assert.equal(defaultMatches[0].newMessagesCount, 1);

    // Relaxing age to 0 days includes the 2-hour-old empty fork, still excluding the 18-msg branch & active chat
    const anyAgeMatches = filterDeadEndCandidates(candidates, {
      maxNewMessages: 2,
      minAgeDays: 0,
    });
    assert.deepEqual(
      anyAgeMatches.map((m) => m.fileName),
      ['Main - Branch #4.jsonl', 'Main - Branch #3.jsonl'],
    );

    // countSharedMessagePrefix accurately handles legacy ST forks where parent later grew longer
    const parentGrown = [
      { name: 'Char', is_user: false, mes: 'M1' },
      { name: 'User', is_user: true, mes: 'M2' },
      { name: 'Char', is_user: false, mes: 'M3-parent-continued' },
      { name: 'User', is_user: true, mes: 'M4-parent-continued' },
    ];
    const legacyFork = [
      { name: 'Char', is_user: false, mes: 'M1' },
      { name: 'User', is_user: true, mes: 'M2' },
      { name: 'Char', is_user: false, mes: 'M3-fork-reply' },
    ];
    assert.equal(countSharedMessagePrefix(parentGrown, legacyFork), 2);
  });
});
