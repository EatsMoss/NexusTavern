import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PASSAGE_POOL_FACTOR,
  buildLoreRetrievalQuery,
  collectLorePassageMatches,
  countEntryPassages,
  dedupeLorePassages,
  groupPassagesByEntry,
  normalizeLoreMessageTexts,
  retrieveLoreEntries,
} from '../src/core/lore/retriever.js';
import {
  DEFAULT_LORE_ALIASES,
  buildLoreAliasMap,
} from '../src/core/lore/aliases.js';
import { buildBm25Index } from '../src/core/lore/bm25.js';
import { buildChunkIndexText, chunkWorldBook } from '../src/core/lore/chunker.js';
import { tokenizeLoreText } from '../src/core/lore/tokenizer.js';

const ALIASES = buildLoreAliasMap(DEFAULT_LORE_ALIASES);

test('RRF overlap retains raw cosine even when BM25 owns the passage metadata', () => {
  const entries = [{ uid: 0, key: [], content: 'Noelle lives by the river.' }];
  const set = makeChunkSet('Book', entries);
  const result = retrieveLoreEntries({ chunkSets: [set], entries: [{ name: 'Book', entries }], queryText: 'Noelle',
    embeddingPassages: [{ key: 'Book::0', bookName: 'Book', passageId: String(set.chunks[0].id), score: 0.88 }],
    routerEntries: ['Book::0'], embeddingDiagnostics: { bestEmbeddingScore: 0.88, filteredBelowMinScore: 3 } });
  const passage = result.entries[0].passages[0];
  assert.equal(passage.embeddingScore, 0.88);
  assert.equal(passage.mechanism, 'bm25+router+embedding');
  assert.notEqual(passage.score, passage.embeddingScore);
  assert.equal(result.stats.filteredBelowMinScore, 3);
});

test('R7 Keywords Only blocks every smart source and Keep Whole bypasses compression', () => {
  const entries = [{ uid: 0, key: [], content: 'tower '.repeat(200), keepWhole: true },
    { uid: 1, key: [], content: 'tower '.repeat(200), retrievalMode: 'keywords_only' }];
  const set = makeChunkSet('Book', entries, { targetTokens: 32, maxTokens: 64 });
  const result = retrieveLoreEntries({ chunkSets: [set], entries: [{ name: 'Book', entries }],
    queryText: 'tower', topK: 1, wholeEntryThresholdPercent: 100, facets: { facts: 100 },
    routerEntries: [{ key: 'Book::1' }], embeddingPassages: [{ key: 'Book::1', bookName: 'Book',
      passageId: String(set.chunks.find((chunk) => chunk.entryUid === 1).id), score: 1 }] });
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].key, 'Book::0');
  assert.equal(result.entries[0].wholeEntry, true);
  assert.equal(result.entries[0].compressed, false);
  assert.equal(result.stats.gatedByReason['keywords-only'], 1);
});

function makeChunkSet(name, entries, config = { targetTokens: 60, maxTokens: 120 }) {
  const chunks = chunkWorldBook({ name, entries }, config);
  return { name, chunks, bm25: buildBm25Index(chunks.map(buildChunkIndexText)) };
}

function paragraph(subject, times = 1) {
  return Array.from({ length: times }, (_, i) => `${subject} remembers the quiet hall ${i}.`).join(' ');
}

test('message texts mirror the classic scanner including names', () => {
  assert.deepEqual(
    normalizeLoreMessageTexts([
      'plain string',
      { rawContent: 'raw text' },
      { text: 'fallback text' },
      { text: 'Noelle: already prefixed', speakerName: 'Noelle' },
      { text: 'needs prefix', speakerName: 'Susie' },
      null,
      42,
    ]),
    [
      'plain string',
      'raw text',
      'fallback text',
      'Noelle: already prefixed',
      'Susie: needs prefix',
      '',
      '',
    ],
  );

  assert.deepEqual(normalizeLoreMessageTexts([{ text: 'hi', speakerName: 'Kris' }], { includeNames: false }), [
    'hi',
  ]);
  assert.deepEqual(normalizeLoreMessageTexts(), []);
});

test('retrieval query uses only the last scanDepth messages', () => {
  const messages = ['first', 'second', 'third', 'fourth'];
  const query = buildLoreRetrievalQuery({ messages, scanDepth: 2 });
  assert.equal(query.text, 'third\nfourth');
  assert.equal(query.messageCount, 2);

  assert.equal(buildLoreRetrievalQuery({ messages, scanDepth: 0 }).text, '');
  assert.equal(buildLoreRetrievalQuery({ messages: [], scanDepth: 4 }).text, '');
  assert.equal(buildLoreRetrievalQuery({ messages, scanDepth: 99 }).messageCount, 4);
});

test('card fields join the query only when their match flag is on', () => {
  const extraContext = {
    personaDescription: 'a wandering scholar',
    charDescription: 'Noelle Holiday',
    scenario: 'snowed in',
    creatorNotes: 'private note',
    depthPrompt: 'stay in character',
  };
  const messages = ['she cried'];

  const plain = buildLoreRetrievalQuery({ messages, scanDepth: 1, extraContext });
  assert.equal(plain.text, 'she cried');

  const flagged = buildLoreRetrievalQuery({
    messages,
    scanDepth: 1,
    extraContext,
    include: { charDescription: true, scenario: true, creatorNotes: false },
  });
  assert.equal(flagged.text, 'she cried\nNoelle Holiday\nsnowed in');
});

test('entry passage counts aggregate every chunk set', () => {
  const totals = countEntryPassages([
    { name: 'Alpha', chunks: [{ entryUid: 1 }, { entryUid: 1 }, { entryUid: 2 }] },
    { name: 'Beta', chunks: [{ entryUid: 1 }] },
    { name: 'Alpha', chunks: [{ entryUid: 1 }] },
    { name: 'Broken' },
  ]);
  assert.equal(totals.get('Alpha::1'), 3);
  assert.equal(totals.get('Alpha::2'), 1);
  assert.equal(totals.get('Beta::1'), 1);
  assert.equal(countEntryPassages().size, 0);
});

test('passage matching ranks the passages that repeat the query terms', () => {
  const set = makeChunkSet('Delta', [
    { uid: 0, comment: 'Noelle', content: paragraph('Noelle Noelle Noelle', 3) },
    { uid: 1, comment: 'Susie', content: paragraph('Susie') },
    { uid: 2, comment: 'Muted', content: paragraph('Nothing'), disable: true },
  ]);
  assert.equal(set.chunks.length, 2, 'the disabled entry is not indexed');

  const matches = collectLorePassageMatches({
    chunkSets: [set],
    terms: tokenizeLoreText('Noelle'),
  });
  assert.ok(matches.length > 0);
  assert.equal(matches[0].entryUid, 0);
  assert.equal(matches[0].bookName, 'Delta');
  assert.ok(matches[0].tokens > 0);
  assert.deepEqual(matches[0].matchedTerms, ['noelle']);

  assert.deepEqual(collectLorePassageMatches({ chunkSets: [set], terms: [] }), []);
  assert.deepEqual(
    collectLorePassageMatches({ chunkSets: [{ name: 'NoIndex', chunks: [] }], terms: ['x'] }),
    [],
  );
});

test('duplicate passages collapse to the single strongest copy', () => {
  const rows = [
    { key: 'Delta::0', passageId: 'c1', position: 1, text: 'Noelle wept.', score: 3 },
    { key: 'Delta::0', passageId: 'c2', position: 2, text: ' Noelle   wept. ', score: 9 },
    { key: 'Delta::0', passageId: 'c3', position: 3, text: 'Noelle wept. Susie left.', score: 4 },
    { key: 'Delta::1', passageId: 'c4', position: 0, text: 'Susie laughed.', score: 5 },
  ];

  const kept = dedupeLorePassages(rows);
  const byId = kept.map((row) => row.passageId).sort();
  // c2 wins over c1 (same text, higher score), then c3 supersedes c2 because it fully
  // contains it; the unrelated passage of another entry is untouched.
  assert.deepEqual(byId, ['c3', 'c4']);
  assert.deepEqual(dedupeLorePassages([]), []);
});

test('grouping keeps entries whole only above the matched-share threshold', () => {
  const rows = [
    { key: 'Delta::0', bookName: 'Delta', entryUid: 0, title: 'Huge', passageId: 'c0', position: 0, text: 'Part one.', tokens: 3, score: 5, matchedTerms: ['noelle'] },
    { key: 'Delta::1', bookName: 'Delta', entryUid: 1, title: 'Small', passageId: 'c1', position: 0, text: 'Only part.', tokens: 3, score: 4, matchedTerms: ['susie'] },
  ];

  const entries = groupPassagesByEntry(rows, {
    totalPassages: new Map([
      ['Delta::0', 10],
      ['Delta::1', 1],
    ]),
    wholeEntryThresholdPercent: 50,
  });

  assert.deepEqual(entries.map((entry) => entry.entryUid), [0, 1]);
  const huge = entries[0];
  assert.equal(huge.wholeEntry, false);
  assert.equal(huge.text, '[Huge]\nPart one.');
  assert.ok(huge.tokens > 0);
  assert.equal(huge.matchedShare, 10);
  assert.deepEqual(huge.matchedTerms, ['noelle']);

  const small = entries[1];
  assert.equal(small.wholeEntry, true, 'a single-passage entry is injected whole');
  assert.equal(small.text, '');
  assert.equal(small.tokens, 0);

  assert.deepEqual(groupPassagesByEntry([], {}), []);
});

test('whole-entry threshold is configurable and bounded', () => {
  const rows = [
    { key: 'D::0', bookName: 'D', entryUid: 0, passageId: 'c0', text: 'a', position: 0, score: 1, tokens: 1 },
    { key: 'D::0', bookName: 'D', entryUid: 0, passageId: 'c1', text: 'b', position: 1, score: 1, tokens: 1 },
  ];
  const totals = new Map([['D::0', 4]]); // 2/4 = 50%

  assert.equal(groupPassagesByEntry(rows, { totalPassages: totals, wholeEntryThresholdPercent: 50 })[0].wholeEntry, true);
  assert.equal(groupPassagesByEntry(rows, { totalPassages: totals, wholeEntryThresholdPercent: 51 })[0].wholeEntry, false);
  assert.equal(groupPassagesByEntry(rows, { totalPassages: totals, wholeEntryThresholdPercent: 0 })[0].wholeEntry, true);
  assert.equal(groupPassagesByEntry(rows, { totalPassages: totals, wholeEntryThresholdPercent: 900 })[0].wholeEntry, false);
});

test('retrieval ranks entries, expands aliases and reports stats', () => {
  const set = makeChunkSet('Delta', [
    { uid: 0, comment: 'Noelle', content: paragraph('Noelle sobbed', 4) },
    { uid: 1, comment: 'Susie', content: paragraph('Susie ate chalk', 4) },
  ]);

  const result = retrieveLoreEntries({
    chunkSets: [set],
    queryText: 'она вспомнила Ноэль',
    topK: 4,
    aliasMap: ALIASES,
  });

  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].entryUid, 0);
  assert.ok(result.entries[0].score > 0);
  assert.ok(result.terms.includes('noelle'), 'the russian alias is expanded to english');
  assert.equal(result.expansions.length, 1);
  assert.equal(result.stats.books, 1);
  assert.ok(result.stats.passages > 0);
  assert.ok(result.stats.keptPassages > 0);
  assert.equal(result.stats.entries, 1);

  const pool = 4 * PASSAGE_POOL_FACTOR;
  const matches = collectLorePassageMatches({ chunkSets: [set], terms: ALIASES ? tokenizeLoreText('Noelle') : [], topK: 4 });
  assert.ok(matches.length <= pool);
});

test('meaningless queries and missing indexes return an empty retrieval', () => {
  const set = makeChunkSet('Delta', [{ uid: 0, comment: 'Noelle', content: paragraph('Noelle') }]);

  for (const queryText of ['', '   ', '……', 'zzzzqwerty']) {
    const result = retrieveLoreEntries({ chunkSets: [set], queryText });
    assert.deepEqual(result.entries, [], `query "${queryText}" must stay empty`);
    assert.equal(result.stats.entries, 0);
  }

  const noSets = retrieveLoreEntries({ chunkSets: [], queryText: 'Noelle' });
  assert.deepEqual(noSets.entries, []);
  assert.equal(noSets.stats.books, 0);

  const brokenSets = retrieveLoreEntries({
    chunkSets: [{ name: 'NoChunks', chunks: [] }, null, { name: 'NoBm25', chunks: [{ text: 'x' }] }],
    queryText: 'Noelle',
  });
  assert.deepEqual(brokenSets.entries, []);
});

test('topK bounds the number of injected passages', () => {
  const entries = Array.from({ length: 20 }, (_, index) => ({
    uid: index,
    comment: `Entry ${index}`,
    content: `${paragraph('Noelle', 6)} entry ${index}`,
  }));
  const set = makeChunkSet('Delta', entries);

  const narrow = retrieveLoreEntries({ chunkSets: [set], queryText: 'Noelle', topK: 3 });
  const wide = retrieveLoreEntries({ chunkSets: [set], queryText: 'Noelle', topK: 40 });

  assert.ok(narrow.stats.keptPassages <= 3);
  assert.ok(wide.stats.keptPassages > narrow.stats.keptPassages);
  assert.ok(retrieveLoreEntries({ chunkSets: [set], queryText: 'Noelle', topK: 0 }).stats.keptPassages <= 1);
});

test('policy B gates block muted, constant, filtered and phrase-trap entries without starving topK', () => {
  const entries = [
    { uid: 0, comment: 'Constant lore', key: [], constant: true, content: paragraph('Noelle', 5) },
    { uid: 1, comment: 'Muted chapter', key: ['noelle'], probability: 0, content: paragraph('Noelle', 5) },
    { uid: 2, comment: 'Delayed note', key: ['noelle'], delayUntilRecursion: true, content: paragraph('Noelle', 4) },
    {
      uid: 3,
      comment: 'Hidden ritual',
      key: ['piano chalk grave'],
      content: `${paragraph('Noelle', 4)} piano chalk grave`,
    },
    {
      uid: 4,
      comment: 'Other character',
      key: ['noelle'],
      characterFilter: { isExclude: false, names: ['Susie'], tags: [] },
      content: paragraph('Noelle', 4),
    },
    { uid: 5, comment: 'Open Noelle lore', key: ['noelle'], content: paragraph('Noelle', 2) },
  ];
  const set = makeChunkSet('Delta', entries);

  // Without `entries`, behaviour stays unchanged and every indexed passage is eligible.
  const ungated = retrieveLoreEntries({ chunkSets: [set], queryText: 'Noelle piano', topK: 2 });
  assert.equal(ungated.stats.gated, 0);

  const gated = retrieveLoreEntries({
    chunkSets: [set],
    entries,
    activationContext: { charName: 'Noelle' },
    queryText: 'Noelle stood by the piano',
    topK: 2,
  });

  assert.deepEqual(gated.entries.map((entry) => entry.entryUid), [5]);
  assert.equal(gated.stats.gated, 5);
  assert.equal(gated.stats.phraseBlocked, 1);
  assert.deepEqual(gated.stats.gatedByReason, {
    constant: 1,
    'probability-gate': 1,
    'delay-until-recursion': 1,
    'phrase-required': 1,
    filtered: 1,
  });

  // Saying the full trap phrase unlocks entry 3 while keeping the other gates closed.
  const unlocked = retrieveLoreEntries({
    chunkSets: [set],
    entries,
    activationContext: { charName: 'Noelle' },
    queryText: 'Noelle whispered piano chalk grave',
    topK: 6,
  });
  assert.deepEqual(
    unlocked.entries.map((entry) => entry.entryUid).sort((a, b) => a - b),
    [3, 5],
  );
  assert.equal(unlocked.stats.phraseBlocked, 0);
});

test('partial excerpts preserve source order, mark non-adjacent gaps, and avoid additive score inflation', () => {
  const rows = [
    { key: 'Book::0', bookName: 'Book', entryUid: 0, title: '<CHAPTER_4>', passageId: 'c9', position: 9, text: 'Later scene.', tokens: 3, score: 10 },
    { key: 'Book::0', bookName: 'Book', entryUid: 0, title: '<CHAPTER_4>', passageId: 'c2', position: 2, text: 'Early scene.', tokens: 3, score: 6 },
    { key: 'Book::0', bookName: 'Book', entryUid: 0, title: '<CHAPTER_4>', passageId: 'c3', position: 3, text: 'Immediate next scene.', tokens: 4, score: 5 },
    { key: 'Book::1', bookName: 'Book', entryUid: 1, title: 'Focused', passageId: 'c10', position: 0, text: 'Exact lore.', tokens: 3, score: 15 },
  ];
  const entries = groupPassagesByEntry(rows, {
    totalPassages: new Map([['Book::0', 20], ['Book::1', 1]]),
    wholeEntryThresholdPercent: 50,
  });
  assert.equal(entries[0].entryUid, 1, 'focused high-score entry beats multi-chunk entry with lower best score');
  const ch4 = entries[1];
  assert.deepEqual(ch4.passages.map((p) => p.position), [2, 3, 9]);
  assert.equal(ch4.text, '<CHAPTER_4>\nEarly scene.\n\nImmediate next scene.\n\n[...]\n\nLater scene.');
});

test('BM25 filters conversational stopwords when meaningful terms exist', () => {
  const set = makeChunkSet('Delta', [
    { uid: 0, comment: 'Noise', content: 'She said hey from my home let me go first.' },
    { uid: 1, comment: 'Target', content: 'The observatory telescope watches the comet.' },
  ]);
  const result = retrieveLoreEntries({
    chunkSets: [set],
    queryText: 'Hey she said from my home, check the telescope!',
    topK: 4,
  });
  assert.equal(result.entries[0].entryUid, 1);
  assert.deepEqual(result.entries[0].matchedTerms, ['telescope']);
});