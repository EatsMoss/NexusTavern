import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_BM25_PARAMS,
  buildBm25Index,
  searchBm25,
  summarizeBm25Index,
} from '../src/core/lore/bm25.js';
import {
  DEFAULT_LORE_ALIASES,
  buildLoreAliasMap,
  expandLoreQueryTokens,
  normalizeAliasGroups,
} from '../src/core/lore/aliases.js';
import { tokenizeLoreText } from '../src/core/lore/tokenizer.js';

function queryTokens(text, aliasMap) {
  return expandLoreQueryTokens(tokenizeLoreText(text), aliasMap).terms;
}

const DOCUMENTS = [
  'Noelle Holiday is the reindeer girl of Hometown. Noelle is quiet and studious.',
  'Susie is a purple dinosaur who eats chalk and fights for fun.',
  'Kris is the silent human protagonist of Deltarune.',
  'The Dark World is a realm of darkness created by fountains.',
];

test('bm25 ranks the passage that repeats the query term first', () => {
  const index = buildBm25Index(DOCUMENTS);
  const results = searchBm25(index, tokenizeLoreText('Noelle'));

  assert.equal(index.docCount, DOCUMENTS.length);
  assert.equal(results[0].index, 0);
  assert.ok(results[0].score > 0);
  assert.deepEqual(results[0].matchedTerms, ['noelle']);
  assert.equal(results.length, 1);
});

test('bm25 is case, diacritic and punctuation insensitive', () => {
  const index = buildBm25Index(['Noëlle sobbed quietly at the grave.']);
  for (const query of ['noelle', 'NOËLLE', 'Noelle,', 'noelle!']) {
    const results = searchBm25(index, tokenizeLoreText(query));
    assert.equal(results.length, 1, `query ${query} should match`);
  }
});

test('meaningless query returns no results and empty index stays safe', () => {
  const index = buildBm25Index(DOCUMENTS);
  assert.deepEqual(searchBm25(index, tokenizeLoreText('zzzzqqqq')), []);
  assert.deepEqual(searchBm25(index, []), []);
  assert.deepEqual(searchBm25(buildBm25Index([]), ['noelle']), []);
  assert.deepEqual(searchBm25(null, ['noelle']), []);
});

test('topK and minScore limit the ranked output', () => {
  const index = buildBm25Index(DOCUMENTS);
  const terms = tokenizeLoreText('Noelle Susie Kris');
  assert.equal(searchBm25(index, terms, { topK: 2 }).length, 2);
  assert.deepEqual(searchBm25(index, terms, { minScore: 1000 }), []);
});

test('alias dictionary expands russian names to english lorebook terms', () => {
  const aliasMap = buildLoreAliasMap(DEFAULT_LORE_ALIASES);
  const expanded = expandLoreQueryTokens(tokenizeLoreText('она вспомнила Ноэль'), aliasMap);

  // Alias groups are stored as canonical index terms (`Ноэль` → `ноэл`), so the
  // expansion speaks exactly the language of the BM25 index.
  assert.ok(expanded.terms.includes('ноэл'));
  assert.ok(expanded.terms.includes('noelle'));
  assert.equal(expanded.expansions.length, 1);
  assert.equal(expanded.expansions[0].token, 'ноэл');
  assert.deepEqual(new Set(expanded.expansions[0].variants), new Set(['noelle', 'ноэл']));

  const index = buildBm25Index(DOCUMENTS);
  const results = searchBm25(index, queryTokens('она тихо заплакала, вспомнив Ноэль', aliasMap));
  assert.equal(results[0].index, 0);
});

test('alias groups drop unusable entries and merge duplicates', () => {
  assert.deepEqual(normalizeAliasGroups([['noelle'], ['Noelle', 'НОЭЛЬ'], []]), [
    ['noelle', 'ноэл'],
  ]);
  const map = buildLoreAliasMap([['kris', 'крис'], ['крис', 'крис2']]);
  assert.deepEqual(new Set(map.get('kris')), new Set(['kris', 'крис', 'крис2']));
  assert.deepEqual(new Set(map.get('крис2')), new Set(['kris', 'крис', 'крис2']));
});

test('alias expansion keeps original order and never duplicates terms', () => {
  const aliasMap = buildLoreAliasMap(DEFAULT_LORE_ALIASES);
  const { terms } = expandLoreQueryTokens(
    ['noelle', 'noelle', 'susie', 'ноэл'],
    aliasMap,
  );
  assert.deepEqual(terms, ['noelle', 'ноэл', 'susie', 'сьюз', 'сюз']);
  assert.deepEqual(expandLoreQueryTokens(['noelle'], null).terms, ['noelle']);
});

test('summarized index carries document frequency metadata only', () => {
  const summary = summarizeBm25Index(buildBm25Index(DOCUMENTS));
  assert.equal(summary.docCount, DOCUMENTS.length);
  assert.ok(summary.avgdl > 0);
  assert.equal(summary.df.noelle, 1);
  assert.equal(summary.df.deltarune, 1);
  assert.equal('postings' in summary, false);
  assert.equal(summarizeBm25Index(null).docCount, 0);
  assert.deepEqual(DEFAULT_BM25_PARAMS, { k1: 1.2, b: 0.75 });
});