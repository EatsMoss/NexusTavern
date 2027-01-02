import assert from 'node:assert/strict';
import test from 'node:test';
import { runWorldInfoEngine } from '../src/core/worlds/worldInfoEngine.js';
import { estimateLoreTokens } from '../src/core/worlds/worldInfoModel.js';
import { chunkWorldBook, buildChunkIndexText } from '../src/core/lore/chunker.js';
import { buildBm25Index } from '../src/core/lore/bm25.js';
import { retrieveLoreEntries, groupPassagesByEntry } from '../src/core/lore/retriever.js';

test('recursive lore scans match rendered text and skip comments', () => {
  const source = '{% # hidden %}{{2 | plus: 3}} {{user}}';
  const result = runWorldInfoEngine({
    macroCtx: { userName: '{{char}}', charName: 'absent' },
    messages: ['{% comment %}secret{% endcomment %}{{char}}'],
    books: [{ name: 'Book', entries: [
      { uid: 1, key: ['absent'], content: source },
      { uid: 2, key: ['secret', 'hidden'], content: 'wrong' },
      { uid: 3, key: ['5'], content: 'visible' },
    ] }],
  });
  assert.deepEqual(result.activated.map((e) => e.entry.content).sort(),
    ['5 {{char}}', 'visible']);
});

function retrieve(books, queryText, options = {}) {
  const chunkSets = books.map((book) => {
    const chunks = chunkWorldBook(book, { targetTokens: 32, maxTokens: 64 });
    return { name: book.name, chunks, bm25: buildBm25Index(chunks.map(buildChunkIndexText)) };
  });
  return retrieveLoreEntries({ chunkSets, entries: books, queryText, topK: 1, ...options });
}

function hit(uid, extra = {}) {
  return { key: `Book::${uid}`, score: 2, text: 'Selected passage.', wholeEntry: false,
    passages: [{ passageId: 'c0' }], matchedTerms: ['noelle'], ...extra };
}

test('retrieved passage replaces a classic keyword hit without charging the entire entry', () => {
  const content = ['Noelle visits {{char}} in the snowy town.',
    ...Array.from({ length: 30 }, (_, i) => `Other section ${i}. ${'Unrelated history. '.repeat(15)}`)].join('\n\n');
  const books = [{ name: 'Book', entries: [{ uid: 1, key: ['Noelle'], content }] }];
  const retrieval = retrieve(books, 'Noelle');
  const result = runWorldInfoEngine({ books, messages: ['Noelle'], retrieval });
  assert.ok(result.activated[0].retrievalPassages.length === 1);
  assert.ok(result.activated[0].injectedText.length < content.length / 10);
  assert.equal(result.totalTokens, estimateLoreTokens(result.activated[0].injectedText));
  assert.equal(result.activated[0].triggerReason, 'keyword');
  assert.equal(result.activated[0].mechanism, 'keyword+bm25');
  assert.equal(result.budgetTokens, 11468);
});

test('whole-entry threshold retains the full source and source fields remain unchanged', () => {
  const books = [{ name: 'Book', entries: [{ uid: 1, key: [], content: 'Noelle remembers her family.' }] }];
  const before = JSON.stringify(books);
  const retrieval = retrieve(books, 'Ноэль', { wholeEntryThresholdPercent: 0 });
  const result = runWorldInfoEngine({ books, messages: ['Ноэль'], retrieval });
  assert.equal(result.activated[0].injectedText, books[0].entries[0].content);
  assert.equal(result.activated[0].wholeEntry, true);
  assert.equal(result.activated[0].triggerReason, 'bm25');
  assert.equal(JSON.stringify(books), before);
});

test('constant matches keep their full content, reserve and hard budget', () => {
  const books = [{ name: 'Book', entries: [
    { uid: 1, constant: true, content: 'Small constant.' },
    { uid: 2, constant: true, content: 'x'.repeat(8000) },
  ] }];
  const result = runWorldInfoEngine({ books, retrieval: { entries: [hit(1), hit(2)] }, maxContextTokens: 2000 });
  assert.equal(result.activated.length, 1);
  assert.equal(result.activated[0].injectedText, 'Small constant.');
  assert.equal(result.activated[0].triggerReason, 'constant');
  assert.equal(result.activated[0].admittedBy, 'constant-reserve');
  assert.equal(result.constantReserveTokens, 490);
  assert.equal(result.constantDropped, 1);
  assert.ok(result.totalTokens <= result.budgetTokens);
});

test('policy B gates remain closed when connected to the engine', () => {
  const books = [{ name: 'Book', entries: [
    { uid: 1, key: ['Noelle'], content: 'Noelle muted.', useProbability: true, probability: 0 },
    { uid: 2, key: ['Noelle'], content: 'Noelle recursion.', delayUntilRecursion: true },
    { uid: 3, key: ['Noelle'], content: 'Noelle other.', characterFilter: { names: ['Other'] } },
    { uid: 4, key: ['piano chalk grave'], content: 'Noelle piano ritual.' },
    { uid: 5, key: [], content: 'Noelle disabled.', disable: true },
  ] }];
  const retrieval = retrieve(books, 'Ноэль piano', { topK: 12 });
  assert.equal(retrieval.entries.length, 0);
  const result = runWorldInfoEngine({ books, messages: ['Ноэль piano'], retrieval });
  assert.equal(result.activated.length, 0);
});

test('retrieval cannot bypass delay or active cooldown and preserves sticky reasons', () => {
  const books = [{ name: 'Book', entries: [
    { uid: 1, key: ['berserk'], content: 'Noelle aura.', sticky: 2, cooldown: 1, delay: 2 },
  ] }];
  const retrieval = { entries: [hit(1)] };
  assert.equal(runWorldInfoEngine({ books, messages: ['Ноэль'], retrieval }).activated.length, 0);
  const sticky = runWorldInfoEngine({ books, messages: ['hello', 'berserk', 'calm', 'Ноэль'], retrieval });
  assert.equal(sticky.activated[0].triggerReason, 'sticky');
  assert.equal(sticky.activated[0].injectedText, 'Selected passage.');
  assert.equal(runWorldInfoEngine({ books, messages: ['hello', 'berserk', 'calm', 'wait', 'Ноэль'], retrieval }).activated.length, 0);
});

test('disabled retrieval is identical to direct classic scanning and ignores retrieval caps', () => {
  const books = [{ name: 'Book', entries: [{ uid: 1, key: ['Noelle'], content: 'Noelle lore.' }] }];
  const options = { books, messages: ['Noelle'], maxContextTokens: 2000,
    scanSettings: { contextBudgetPercent: 25, retrieval: { enabled: false, loreBudgetCapTokens: 1 } } };
  const classic = runWorldInfoEngine(options);
  assert.deepEqual(runWorldInfoEngine({ ...options, retrieval: { entries: [hit(1)] } }), classic);
  assert.equal(classic.budgetTokens, 500);
  assert.equal(Object.hasOwn(classic.activated[0], 'injectedText'), false);
});

test('both legacy and retrieval caps remain ceilings on the auto budget', () => {
  for (const [budgetCapTokens, loreBudgetCapTokens, expected] of [[100, 200, 100], [200, 100, 100], [0, 0, 12000]]) {
    const result = runWorldInfoEngine({ books: [{ name: 'Book', entries: [{ uid: 1, content: 'Note.', constant: true }] }],
      maxContextTokens: 111616, retrieval: { entries: [] }, scanSettings: { budgetCapTokens, retrieval: { loreBudgetCapTokens } } });
    assert.equal(result.budgetTokens, expected);
  }
});

test('classic inclusion-group winners are retained and new groups choose the highest score', () => {
  const books = [{ name: 'Book', entries: [
    { uid: 1, key: ['classic'], content: 'Classic.', group: 'a' },
    { uid: 2, key: [], content: 'Other.', group: 'a' },
    { uid: 3, key: [], content: 'Lower.', group: 'b' },
    { uid: 4, key: [], content: 'Higher.', group: 'b' },
  ] }];
  const result = runWorldInfoEngine({ books, messages: ['classic'], retrieval: { entries: [hit(2), hit(3), hit(4, { score: 3 })] } });
  assert.deepEqual(result.activated.map((item) => item.entry.uid), [1, 4]);
});

test('compression metadata follows partial hits while whole entries and constants veto trimming', () => {
  const books = [{ name: 'Book', entries: [
    { uid: 1, key: ['Noelle'], content: 'Noelle full history.' },
    { uid: 2, constant: true, content: 'Constant full history.' },
    { uid: 3, key: [], content: 'Whole full history.' },
  ] }];
  const result = runWorldInfoEngine({ books, messages: ['Noelle'], retrieval: { entries: [
    hit(1, { compressed: true }), hit(2, { compressed: true, facetConflict: 'no-trim' }),
    hit(3, { wholeEntry: true, compressed: true, facetConflict: 'no-trim' }),
  ] } });
  const byUid = new Map(result.activated.map((item) => [item.entry.uid, item]));
  assert.equal(byUid.get(1).compressed, true);
  assert.equal(byUid.get(1).injectedText, 'Selected passage.');
  for (const uid of [2, 3]) {
    assert.equal(byUid.get(uid).compressed, false);
    assert.equal(byUid.get(uid).facetConflict, '');
    assert.equal(byUid.get(uid).injectedText, books[0].entries[uid - 1].content);
  }
  const conflict = runWorldInfoEngine({ books, messages: ['Noelle'], retrieval: { entries: [hit(1, { facetConflict: 'no-trim' })] } });
  assert.equal(conflict.activated.find((item) => item.entry.uid === 1).facetConflict, 'no-trim');
});

test('hard budget charges compressed text and still drops it when it exceeds the cap', () => {
  const content = 'She lived here. Soft shadows filled the quiet room. She worked there. Warm velvet covered the walls.';
  const books = [{ name: 'Book', entries: [{ uid: 1, key: [], content }] }];
  const rows = [{ key: 'Book::1', bookName: 'Book', entryUid: 1, passageId: 'c0', position: 0,
    score: 2, text: content, tokens: estimateLoreTokens(content) }];
  const totalPassages = new Map([['Book::1', 10]]);
  const retrieval = { entries: groupPassagesByEntry(rows, { totalPassages, facets: { facts: 100 } }) };
  const compressedTokens = estimateLoreTokens(retrieval.entries[0].text);
  const options = { books, retrieval, scanSettings: { retrieval: { loreBudgetCapTokens: compressedTokens } } };
  const admitted = runWorldInfoEngine(options);
  assert.equal(admitted.activated.length, 1);
  assert.equal(admitted.totalTokens, compressedTokens);
  const uncompressed = runWorldInfoEngine({ ...options, retrieval: { entries: groupPassagesByEntry(rows, { totalPassages }) } });
  assert.equal(uncompressed.activated.length, 0);
  const tooSmall = runWorldInfoEngine({ ...options, scanSettings: { retrieval: { loreBudgetCapTokens: compressedTokens - 1 } } });
  assert.equal(tooSmall.activated.length, 0);
  assert.equal(tooSmall.skippedByBudget[0].compressed, true);
});

test('classic keyword hits take budget priority over pure BM25 hits and oversized constants fall back to excerpts', () => {
  const hugeConstant = [
    'Noelle keeps a silver bell in her desk drawer.',
    ...Array.from({ length: 40 }, (_, i) => `Archive entry ${i}. ${'Unrelated background chronicle. '.repeat(20)}`),
  ].join('\n\n');
  const books = [{ name: 'Book', entries: [
    { uid: 1, comment: 'Noelle Notes', constant: true, content: hugeConstant },
    { uid: 2, comment: 'Bell Keyword', key: ['bell'], content: 'The silver bell chimes softly in winter.' },
    { uid: 3, comment: 'BM25 Noise', key: [], content: 'Noelle walked past the plaza. '.repeat(25) },
  ] }];
  const retrieval = retrieve(books, 'Noelle silver bell', { topK: 6 });
  const result = runWorldInfoEngine({
    books,
    messages: ['Noelle silver bell'],
    retrieval,
    scanSettings: { retrieval: { loreBudgetCapTokens: 120, constantReservePercent: 35 } },
  });
  const byUid = new Map(result.activated.map((item) => [item.entry.uid, item]));
  assert.ok(byUid.has(2), 'exact keyword match beats pure BM25 noise under a tight cap');
  assert.ok(byUid.has(1), 'oversized constant falls back to its scene-relevant excerpt');
  assert.equal(byUid.get(1).wholeEntry, false);
  assert.equal(byUid.get(1).mechanism, 'constant+bm25');
  assert.match(byUid.get(1).injectedText, /\[Noelle Notes\]/);
  assert.match(byUid.get(1).injectedText, /silver bell/);
});