import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseChatTitleAndBranch,
  resolveChatDisplayTitle,
  resolvePreferredCharacterChatFile,
  buildTimelineForest,
  buildTimelineLayout,
  getTimelineNodeNeighbors,
} from '../src/core/chats/timelineForest.js';

describe('timelineForest — SillyTavern branch naming, tree topology & navigation', () => {
  it('parses both suffix and prefix SillyTavern branch naming conventions', () => {
    const suffix = parseChatTitleAndBranch('Aria - 2026-11-16 @14h 20m 10s - Branch #3.jsonl');
    assert.equal(suffix.baseTitle, 'Aria - 2026-11-16 @14h 20m 10s');
    assert.equal(suffix.branchNumber, 3);
    assert.equal(suffix.branchLabel, 'Branch #3');

    const prefix = parseChatTitleAndBranch('Branch #12 - Aria - 2026-11-16 @14h 20m 10s.jsonl');
    assert.equal(prefix.baseTitle, 'Aria - 2026-11-16 @14h 20m 10s');
    assert.equal(prefix.branchNumber, 12);
    assert.equal(prefix.branchLabel, 'Branch #12');
  });

  it('builds multi-generation timeline trees, prevents cycles, and resolves directional neighbors', () => {
    const chats = [
      {
        fileName: 'Main Story.jsonl',
        messageCount: 10,
        hasUserMessages: true,
        sortTimestampMs: 1000,
      },
      {
        fileName: 'Main Story - Branch #1.jsonl',
        messageCount: 14,
        hasUserMessages: true,
        sortTimestampMs: 2000,
      },
      {
        fileName: 'Branch #2 - Main Story.jsonl',
        messageCount: 18,
        hasUserMessages: true,
        sortTimestampMs: 3000,
      },
      {
        fileName: 'Deep Subbranch.jsonl',
        parentChat: 'Main Story - Branch #1.jsonl',
        messageCount: 22,
        hasUserMessages: true,
        sortTimestampMs: 4000,
      },
      {
        fileName: 'Cycle A.jsonl',
        parentChat: 'Cycle B.jsonl',
        messageCount: 2,
        sortTimestampMs: 500,
      },
      {
        fileName: 'Cycle B.jsonl',
        parentChat: 'Cycle A.jsonl',
        messageCount: 2,
        sortTimestampMs: 600,
      },
    ];

    const forest = buildTimelineForest(chats);
    const mainGroup = forest.groups.find((g) => g.rootFile === 'Main Story.jsonl');
    assert.ok(mainGroup);
    assert.equal(mainGroup.totalChats, 4);
    assert.equal(mainGroup.totalLeafBranches, 2);
    assert.equal(mainGroup.latestTimestampMs, 4000);

    const branch1 = forest.byFile.get('Main Story - Branch #1.jsonl');
    const branch2 = forest.byFile.get('Branch #2 - Main Story.jsonl');
    const deep = forest.byFile.get('Deep Subbranch.jsonl');
    assert.equal(branch1.parentFile, 'Main Story.jsonl');
    assert.equal(branch2.parentFile, 'Main Story.jsonl');
    assert.equal(deep.parentFile, 'Main Story - Branch #1.jsonl');
    assert.equal(deep.depth, 2);

    const neighbors = getTimelineNodeNeighbors(branch1, forest, {
      activeChatFile: 'Deep Subbranch.jsonl',
    });
    assert.equal(neighbors.left?.fileName, 'Main Story.jsonl');
    assert.equal(neighbors.right?.fileName, 'Deep Subbranch.jsonl');
    assert.equal(neighbors.down?.fileName, 'Branch #2 - Main Story.jsonl');
  });

  it('honors remembered chat pointer and prefers substantive timelines over stale greeting-only chats', () => {
    const chats = [
      { fileName: 'Fresh Greeting Only.jsonl', messageCount: 1, hasUserMessages: false },
      { fileName: 'Active Story.jsonl', messageCount: 24, hasUserMessages: true },
      { fileName: 'Old Card Chat.jsonl', messageCount: 1, hasUserMessages: false },
    ];

    assert.equal(
      resolvePreferredCharacterChatFile(chats, {
        rememberedFile: 'Fresh Greeting Only',
        cardChat: 'Old Card Chat.jsonl',
      }),
      'Fresh Greeting Only.jsonl',
    );

    assert.equal(
      resolvePreferredCharacterChatFile(chats, {
        rememberedFile: '',
        cardChat: 'Old Card Chat.jsonl',
      }),
      'Active Story.jsonl',
    );
  });

  it('lays out mobile vertical timeline trees top-to-bottom without overlapping siblings', () => {
    const chats = [
      { fileName: 'Root.jsonl', messageCount: 6, sortTimestampMs: 1000 },
      { fileName: 'Root - Branch #1.jsonl', messageCount: 10, sortTimestampMs: 2000 },
      { fileName: 'Root - Branch #2.jsonl', messageCount: 12, sortTimestampMs: 3000 },
      {
        fileName: 'Sub 1A.jsonl',
        parentChat: 'Root - Branch #1.jsonl',
        messageCount: 15,
        sortTimestampMs: 4000,
      },
      {
        fileName: 'Sub 1B.jsonl',
        parentChat: 'Root - Branch #1.jsonl',
        messageCount: 16,
        sortTimestampMs: 5000,
      },
    ];

    const vLayout = buildTimelineLayout(chats, {
      orientation: 'vertical',
      nodeWidth: 264,
      nodeHeight: 84,
      verticalGapX: 24,
      verticalGapY: 64,
    });

    assert.equal(vLayout.orientation, 'vertical');
    const root = vLayout.byFile.get('Root.jsonl');
    const b1 = vLayout.byFile.get('Root - Branch #1.jsonl');
    const b2 = vLayout.byFile.get('Root - Branch #2.jsonl');
    const s1a = vLayout.byFile.get('Sub 1A.jsonl');
    const s1b = vLayout.byFile.get('Sub 1B.jsonl');

    // Depth grows strictly Top -> Bottom
    assert.ok(root.y < b1.y && b1.y === b2.y && b1.y < s1a.y && s1a.y === s1b.y);
    // Siblings never overlap horizontally (264px width + 24px gap)
    assert.ok(s1a.x + 264 <= s1b.x);
    assert.ok(b1.x + 264 <= b2.x);
    // Parent sits centered horizontally above its children
    assert.equal(b1.x, (s1a.x + s1b.x) / 2);
    assert.equal(root.x, (b1.x + b2.x) / 2);

    // Directional neighbors map naturally to vertical orientation (up=parent, down=child, right=sibling)
    const vNeighbors = getTimelineNodeNeighbors(b1, vLayout, {
      activeChatFile: 'Sub 1B.jsonl',
    });
    assert.equal(vNeighbors.up?.fileName, 'Root.jsonl');
    assert.equal(vNeighbors.down?.fileName, 'Sub 1B.jsonl');
    assert.equal(vNeighbors.right?.fileName, 'Root - Branch #2.jsonl');
  });

  it('propagates custom timeline & branch titles across forest groups and display helpers', () => {
    const chats = [
      {
        fileName: '2026-11-12@10h00m00s.jsonl',
        customTimelineTitle: 'Moonlit Observatory',
        customTitle: 'Opening Scene',
        messageCount: 4,
      },
      {
        fileName: '2026-11-12@10h00m00s - Branch #1.jsonl',
        parentChat: '2026-11-12@10h00m00s.jsonl',
        customTitle: '',
        messageCount: 9,
      },
      {
        fileName: '2026-11-12@10h00m00s - Branch #2.jsonl',
        parentChat: '2026-11-12@10h00m00s.jsonl',
        customTitle: 'Crimson Pact',
        messageCount: 14,
      },
    ];

    const forest = buildTimelineForest(chats);
    assert.equal(forest.groups[0].title, 'Moonlit Observatory');
    const b1 = forest.byFile.get('2026-11-12@10h00m00s - Branch #1.jsonl');
    const b2 = forest.byFile.get('2026-11-12@10h00m00s - Branch #2.jsonl');
    assert.equal(b1.timelineTitle, 'Moonlit Observatory');
    assert.equal(resolveChatDisplayTitle(b1), 'Moonlit Observatory — Branch #1');
    assert.equal(resolveChatDisplayTitle(b2), 'Crimson Pact');
  });
});
