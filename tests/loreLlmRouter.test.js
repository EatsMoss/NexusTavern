import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLoreRouterCatalog, buildLoreRouterMessages, parseLoreRouterResponse,
  LORE_ROUTER_CATALOG_MAX_TOKENS, LORE_ROUTER_RESPONSE_MAX_CHARS } from '../src/core/lore/llmRouter.js';
import { estimateLoreTokens } from '../src/core/worlds/worldInfoModel.js';
import { chunkWorldBook } from '../src/core/lore/chunker.js';

const entry = (uid, extra = {}) => ({ uid, key: [], comment: `Entry ${uid}`, content: 'Noelle remembers her mother.', ...extra });

test('catalog groups at entry level, retains mapping and never mutates books', () => {
  const books = [{ name: 'Book', entries: [entry(1), entry(2)] }, { name: 'Other', entries: [entry(1)] }];
  const before = JSON.stringify(books);
  const result = buildLoreRouterCatalog(books);
  assert.deepEqual(result.validIds, [0, 1, 2]);
  assert.deepEqual(result.items.map((row) => row.key), ['Book::1', 'Book::2', 'Other::1']);
  assert.match(result.catalogText, /^\[0\] Book \/ Entry 1 — Noelle/);
  assert.equal(result.tokens, estimateLoreTokens(result.catalogText));
  assert.equal(JSON.stringify(books), before);
});

test('catalog preserves disabled, constant, probability, delay, character and phrase gates', () => {
  const books = [{ name: 'Gates', entries: [entry(0), entry(1, { disable: true }),
    entry(2, { content: ' ' }), entry(3, { constant: true }), entry(4, { probability: 0 }),
    entry(5, { delayUntilRecursion: true }), entry(6, { characterFilter: { names: ['Susie'] } }),
    entry(7, { triggers: ['swipe'] }), entry(8, { key: ['piano chalk grave'] })] }];
  assert.deepEqual(buildLoreRouterCatalog(books, { activationContext: { charName: 'Noelle', queryTerms: ['piano'] } })
    .items.map((row) => row.entryUid), [0]);
  const matched = buildLoreRouterCatalog(books, { activationContext: {
    charName: 'Susie', generationType: 'swipe', queryTerms: ['piano', 'chalk', 'grave'],
  } });
  assert.deepEqual(matched.items.map((row) => row.entryUid), [0, 6, 7, 8]);
});

test('chunk catalog requires original activation metadata and deduplicates multiple passages', () => {
  const book = { name: 'Chunks', entries: [entry(1, { content: 'Long lore. '.repeat(100) }), entry(2, { disable: true })] };
  const sets = [{ name: book.name, chunks: chunkWorldBook(book, { targetTokens: 32, maxTokens: 64 }) }];
  assert.deepEqual(buildLoreRouterCatalog(sets).items, []);
  const result = buildLoreRouterCatalog(sets, { entries: [book] });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].entryUid, 1);
  assert.ok(Array.from(result.items[0].preview).length <= 120);
  assert.deepEqual(buildLoreRouterCatalog([{ name: 'Chunks', chunks: [] }], { entries: [book] }).items, []);
});

test('catalog has a strict token ceiling including separators, labels and long Unicode fields', () => {
  const books = [{ name: 'Very long\nbook '.repeat(40), entries: Array.from({ length: 500 }, (_, uid) =>
    entry(uid, { comment: 'Title\n'.repeat(80), content: '😀Ж '.repeat(100) })) }];
  for (const maxTokens of [0, 20, 100, 2500, 100000]) {
    const result = buildLoreRouterCatalog(books, { maxTokens });
    assert.ok(result.tokens <= Math.min(maxTokens, LORE_ROUTER_CATALOG_MAX_TOKENS));
    assert.equal(result.tokens, estimateLoreTokens(result.catalogText));
    assert.equal(result.catalogText.split('\n').length, result.items.length || 1);
    assert.deepEqual(result.validIds, result.items.map((_, index) => index));
  }
  assert.deepEqual(buildLoreRouterCatalog(null).items, []);
});

test('messages demand only bounded JSON selection, with no provider or safety boilerplate', () => {
  const messages = buildLoreRouterMessages({ catalogText: '[0] Book / Noelle', queryText: 'она тихо заплакала', topK: 3 });
  assert.deepEqual(messages.map((row) => row.role), ['system', 'user']);
  assert.match(messages[0].content, /only JSON/);
  assert.match(messages[0].content, /at most 3/);
  assert.match(messages[1].content, /она тихо заплакала/);
  assert.match(messages[1].content, /\[0\] Book/);
  assert.match(buildLoreRouterMessages({ topK: 10000 })[0].content, /at most 100/);
});

test('parser accepts object, array and markdown wrapped JSON and respects relevance order', () => {
  const options = { validIds: new Set([0, 1, 2]), maxPick: 2 };
  for (const text of ['{"ids":[2,0,1]}', '[2,0,1]', '```json\n{"ids":[2,0,1]}\n```',
    'Result follows: {"ids":[2,0,1]} Done.']) assert.deepEqual(parseLoreRouterResponse(text, options), [2, 0]);
});

test('parser drops unknown, duplicate, noninteger and string IDs without coercion', () => {
  assert.deepEqual(parseLoreRouterResponse('{"ids":[0,0,99,"1",1.5,-1,null,true,2,1]}',
    { validIds: [0, 1, 2], maxPick: 10 }), [0, 2, 1]);
  assert.deepEqual(parseLoreRouterResponse('[0]', { validIds: [0], maxPick: 0 }), []);
  assert.deepEqual(parseLoreRouterResponse('[0]'), []);
});

test('garbage, nested IDs, malformed JSON and oversized responses fail closed', () => {
  for (const text of [null, 1, {}, '', 'sorry, no data', '{"ids":[0}', '{"other":{"ids":[0]}}',
    '{"ids":"0"}', '[{"ids":[0]}]', '```json\n{ ids: [0] }\n```', '{"ids":[0],"note":"unterminated}',
    'x'.repeat(LORE_ROUTER_RESPONSE_MAX_CHARS + 1)]) {
    assert.deepEqual(parseLoreRouterResponse(text, { validIds: [0] }), []);
  }
});

test('balanced JSON extraction handles quoted brackets and does not salvage malformed nested selections', () => {
  assert.deepEqual(parseLoreRouterResponse(`Here: ${JSON.stringify({ note: 'brackets ] } and escaped "', ids: [1] })}`,
    { validIds: [1] }), [1]);
  assert.deepEqual(parseLoreRouterResponse('broken {"ids": [1] trailing', { validIds: [1] }), []);
  assert.deepEqual(parseLoreRouterResponse('{bad} then {"ids":[1]}', { validIds: [1] }), [1]);
});