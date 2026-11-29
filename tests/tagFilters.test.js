import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCardSortTimestampMs,
  computeLastMessageTimestampMs,
  computeAddedTimestampMs,
  deriveCardChatSummaryPatch,
  applyCardChatSummaryPatch,
} from '../src/core/cards/cardsApi.js';
import {
  filterCards,
  filterPinnedEntries,
  sortCards,
} from '../src/features/characters/tagFilters.js';
import { resolveCharacterRowChatMeta } from '../src/ui/molecules/CharacterCardRow/characterCardRowUtils.js';

describe('tagFilters & sortTimestampMs — O(N log N) numeric sorting & fast filtering on 800+ cards', () => {
  it('sorts 800+ pre-normalized cards across messages, added, az, and za with zero Date.parse calls inside Array.sort', () => {
    const rawCards = Array.from({ length: 850 }, (_, idx) => {
      const hasMessages = idx % 3 === 0 && idx > 0;
      const iso = hasMessages
        ? new Date(1700000000000 + idx * 60_000).toISOString()
        : null;
      const base = {
        id: `Card_${idx}.png`,
        avatar: `Card_${idx}.png`,
        name: `Character ${String(idx).padStart(4, '0')}`,
        pinned: idx % 10 === 0,
        chatsCount: hasMessages ? 2 : idx % 5 === 0 ? 1 : 0,
        latestChatMessageCount: hasMessages ? 12 : 0,
        latestChatMtime: hasMessages
          ? iso
          : idx % 5 === 0
            ? new Date(1900000000000).toISOString() // fresh mtime on an empty 0-message chat
            : null,
        latestChatLastMessageAt: iso,
        dateAdded: 1800000000000 + idx * 1000, // newer than chat timestamps for 0-message cards
      };
      return {
        ...base,
        lastMessageTimestampMs: computeLastMessageTimestampMs(base),
        addedTimestampMs: computeAddedTimestampMs(base),
        sortTimestampMs: computeCardSortTimestampMs(base),
      };
    });

    const originalDateParse = Date.parse;
    let parseCallsDuringSort = 0;
    Date.parse = (...args) => {
      parseCallsDuringSort += 1;
      return originalDateParse(...args);
    };

    try {
      const messagesSorted = sortCards(rawCards, 'messages');
      assert.equal(parseCallsDuringSort, 0);
      assert.equal(messagesSorted.length, 850);
      // Highest index divisible by 3 <= 849 is 849
      assert.equal(messagesSorted[0].id, 'Card_849.png');
      assert.ok(messagesSorted[0].latestChatMessageCount > 0);
      // Every card with >0 messages strictly precedes every 0-message card
      const firstZeroIdx = messagesSorted.findIndex((c) => c.latestChatMessageCount === 0);
      assert.ok(firstZeroIdx > 0);
      for (let i = 0; i < firstZeroIdx; i += 1) {
        assert.ok(messagesSorted[i].latestChatMessageCount > 0);
      }
      for (let i = firstZeroIdx; i < messagesSorted.length; i += 1) {
        assert.equal(messagesSorted[i].latestChatMessageCount, 0);
      }

      const addedSorted = sortCards(rawCards, 'added');
      assert.equal(parseCallsDuringSort, 0);
      assert.equal(addedSorted[0].id, 'Card_849.png');
      assert.equal(addedSorted[addedSorted.length - 1].id, 'Card_0.png');

      const azSorted = sortCards(rawCards, 'az');
      assert.equal(parseCallsDuringSort, 0);
      assert.equal(azSorted[0].name, 'Character 0000');
      assert.equal(azSorted[azSorted.length - 1].name, 'Character 0849');

      const zaSorted = sortCards(rawCards, 'za');
      assert.equal(parseCallsDuringSort, 0);
      assert.equal(zaSorted[0].name, 'Character 0849');
      assert.equal(zaSorted[zaSorted.length - 1].name, 'Character 0000');
    } finally {
      Date.parse = originalDateParse;
    }
  });

  it('short-circuits filterCards in O(1) when query and chips are empty and honors NOT/AND/OR chips', () => {
    const cards = [
      { id: '1', name: 'Elowen', tagIds: ['t_elf', 't_magic'], tags: [] },
      { id: '2', name: 'Kaelen', tagIds: ['t_knight', 't_dark'], tags: [] },
      { id: '3', name: 'Sylvi', tagIds: ['t_elf', 't_dark'], tags: [] },
    ];
    const tagNameById = new Map([
      ['t_elf', 'Elf'],
      ['t_magic', 'Magic'],
      ['t_knight', 'Knight'],
      ['t_dark', 'Dark Fantasy'],
    ]);

    const untouched = filterCards(cards, { query: '   ', chipState: {}, tagNameById });
    assert.equal(untouched, cards);

    const byTagText = filterCards(cards, { query: 'knight', chipState: {}, tagNameById });
    assert.deepEqual(
      byTagText.map((c) => c.id),
      ['2'],
    );

    const chipFiltered = filterCards(cards, {
      query: '',
      chipState: { t_elf: 'and', t_dark: 'not' },
      tagNameById,
    });
    assert.deepEqual(
      chipFiltered.map((c) => c.id),
      ['1'],
    );
  });

  it('patches a single card chat summary in O(1) reference-preserving fashion across 800 cards', () => {
    const baseCards = Array.from({ length: 800 }, (_, idx) => {
      const dateAdded = 1700000000000 + idx * 1000;
      return {
        id: `Card_${idx}.png`,
        avatar: `Card_${idx}.png`,
        name: `Character ${idx}`,
        chatsCount: 1,
        latestChatPreview: 'Initial greeting',
        latestChatSender: `Character ${idx}`,
        latestChatIsUser: false,
        latestChatMtime: '2026-01-01T00:00:00.000Z',
        dateAdded,
        sortTimestampMs: Date.parse('2026-01-01T00:00:00.000Z'),
      };
    });

    const newIso = '2026-11-17T12:30:00.000Z';
    const patch = deriveCardChatSummaryPatch({
      chatsCount: 2,
      chats: [
        {
          fileName: '2026-11-17 - Branch #1.jsonl',
          lastModifiedMs: Date.parse(newIso),
          lastModifiedIso: newIso,
          messageCount: 3,
          hasUserMessages: true,
        },
      ],
      activeChatFile: '2026-11-17 - Branch #1.jsonl',
      activeMessages: [
        {
          sender: 'User',
          isUser: true,
          text: '<think>internal reasoning</think> Let us take the northern path.',
        },
      ],
    });

    assert.equal(patch.chatsCount, 2);
    assert.equal(patch.latestChatPreview, 'Let us take the northern path.');
    assert.equal(patch.latestChatSender, 'User');
    assert.equal(patch.latestChatIsUser, true);
    assert.equal(patch.latestChatMtime, newIso);
    assert.equal(patch.latestChatMessageCount, 3);
    assert.equal(patch.latestChatLastMessageAt, newIso);

    const updatedCards = applyCardChatSummaryPatch(baseCards, 'Card_42.png', patch);
    assert.notEqual(updatedCards, baseCards);
    assert.equal(updatedCards.length, 800);
    assert.notEqual(updatedCards[42], baseCards[42]);
    assert.equal(updatedCards[42].chatsCount, 2);
    assert.equal(updatedCards[42].latestChatMessageCount, 3);
    assert.equal(updatedCards[42].latestChatLastMessageAt, newIso);
    assert.equal(updatedCards[42].latestChatPreview, 'Let us take the northern path.');
    assert.equal(updatedCards[42].sortTimestampMs, Date.parse(newIso));

    // Every other card keeps strict referential equality for React.memo tiles/rows
    for (let i = 0; i < 800; i += 1) {
      if (i === 42) continue;
      assert.equal(updatedCards[i], baseCards[i]);
    }

    // Re-applying identical values returns the exact same array reference (0 React re-renders)
    const noopResult = applyCardChatSummaryPatch(updatedCards, 'Card_42.png', patch);
    assert.equal(noopResult, updatedCards);

    // Deleting all chats resets count, preview, mtime, message count, and sinks message sort timestamp to 0
    // while keeping addedTimestampMs intact for `Recently Added` sorting
    const emptyPatch = deriveCardChatSummaryPatch({ chatsCount: 0, chats: [] });
    const clearedCards = applyCardChatSummaryPatch(updatedCards, 'Card_42.png', emptyPatch);
    assert.equal(clearedCards[42].chatsCount, 0);
    assert.equal(clearedCards[42].latestChatMessageCount, 0);
    assert.equal(clearedCards[42].latestChatLastMessageAt, null);
    assert.equal(clearedCards[42].latestChatPreview, '');
    assert.equal(clearedCards[42].latestChatMtime, null);
    assert.equal(clearedCards[42].sortTimestampMs, 0);
    assert.equal(clearedCards[42].lastMessageTimestampMs, 0);
    assert.equal(clearedCards[42].addedTimestampMs, baseCards[42].dateAdded);
  });

  it('formats single-line latest chat metadata in CharacterCardRow and hides it when chatsCount is 0', () => {
    assert.equal(resolveCharacterRowChatMeta({ chatsCount: 0 }), null);

    const activeRowMeta = resolveCharacterRowChatMeta(
      {
        chatsCount: 4,
        latestChatMessageCount: 24,
        latestChatLastMessageAt: '2026-11-27T01:40:00.000Z',
      },
      { nowYear: 2026 },
    );
    assert.ok(activeRowMeta);
    assert.equal(activeRowMeta.countLabel, '24 msgs');
    assert.match(activeRowMeta.dateLabel, /^Nov \d{2}, \d{2}:\d{2}$/);

    const singleMsgPastYear = resolveCharacterRowChatMeta(
      {
        chatsCount: 1,
        latestChatMessageCount: 1,
        latestChatLastMessageAt: '2025-10-16T16:31:00.000Z',
      },
      { nowYear: 2026 },
    );
    assert.ok(singleMsgPastYear);
    assert.equal(singleMsgPastYear.countLabel, '1 msg');
    assert.match(singleMsgPastYear.dateLabel, /2025/);
  });

  it('filters Pinned entries across text query, OR/AND/NOT tag chips, and Split All/Groups/Tags modes', () => {
    const tagNameById = new Map([
      ['t_elf', 'Elf'],
      ['t_scifi', 'Sci-Fi'],
    ]);
    const elfCard = { id: 'c1', name: 'Elowen', subtitle: 'Archivist', tagIds: ['t_elf'] };
    const sciCard = { id: 'c2', name: 'Vespera', subtitle: 'Ship AI', tagIds: ['t_scifi'] };
    const grpCard = { id: 'g1', name: 'Tavern Party', isGroup: true, tagIds: ['t_elf'] };

    const entries = [
      { type: 'item', id: 'c1', card: elfCard },
      { type: 'item', id: 'g1', card: grpCard },
      { type: 'folder', id: 'f1', name: 'Favorites', items: [elfCard, sciCard] },
      { type: 'tag-folder', id: 'tag:t_scifi', tagId: 't_scifi', name: 'Sci-Fi', items: [sciCard] },
    ];

    // O(1) pass-through when idle
    assert.equal(filterPinnedEntries(entries, { query: '', chipState: {}, isSplitMode: false }), entries);

    // Search by tag name or subtitle reaches inside pinned cards & folders
    const bySubtitle = filterPinnedEntries(entries, { query: 'ship ai', tagNameById });
    assert.deepEqual(
      bySubtitle.map((e) => e.id),
      ['f1', 'tag:t_scifi'],
    );
    assert.equal(bySubtitle[0].items.length, 1);
    assert.equal(bySubtitle[0].items[0].id, 'c2');

    // Tag chip filtering applies to Pinned items and narrows folder members
    const byElfChip = filterPinnedEntries(entries, {
      chipState: { t_elf: 'and' },
      tagNameById,
    });
    assert.deepEqual(
      byElfChip.map((e) => e.id),
      ['c1', 'g1', 'f1'],
    );
    assert.deepEqual(
      byElfChip[2].items.map((m) => m.id),
      ['c1'],
    );

    // Split mode + Groups chip narrows Pinned to groups
    const splitGroups = filterPinnedEntries(entries, {
      entityFilter: 'groups',
      isSplitMode: true,
      tagNameById,
    });
    assert.deepEqual(
      splitGroups.map((e) => e.id),
      ['g1'],
    );

    // Split mode + Tags chip narrows Pinned to pinned tag folders
    const splitTags = filterPinnedEntries(entries, {
      entityFilter: 'tags',
      isSplitMode: true,
      tagNameById,
    });
    assert.deepEqual(
      splitTags.map((e) => e.id),
      ['tag:t_scifi'],
    );
  });
});
