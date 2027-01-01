import assert from 'node:assert/strict';
import test from 'node:test';
import { computePassageFacets, computeFacetMultiplier, FACET_KEYS, FACET_PRESETS, resolveFacetPresetId } from '../src/core/lore/facets.js';
import { ACTION_STATEMENT_VERBS, INTERNAL_STATE_TERMS, SENSORY_DETAIL_TERMS } from '../src/core/lore/facetLexicons.js';
import { normalizeLoreTerm } from '../src/core/lore/tokenizer.js';
import { chunkWorldBook, buildChunkIndexText } from '../src/core/lore/chunker.js';
import { buildBm25Index } from '../src/core/lore/bm25.js';
import { collectLorePassageMatches, retrieveLoreEntries, groupPassagesByEntry } from '../src/core/lore/retriever.js';
import { compressPassage, detectFacetConflict } from '../src/core/lore/facetCompress.js';
import { estimateLoreTokens } from '../src/core/worlds/worldInfoModel.js';
import { selectTwoPassPassages } from '../src/core/lore/passageSelection.js';

test('bilingual lexicons and presets are immutable, compact and normalized', () => {
  for (const lexicon of [ACTION_STATEMENT_VERBS, INTERNAL_STATE_TERMS, SENSORY_DETAIL_TERMS]) {
    assert.ok(Object.isFrozen(lexicon));
    assert.ok(lexicon.length >= 35 && lexicon.length <= 60);
    assert.equal(new Set(lexicon).size, lexicon.length);
    for (const term of lexicon) assert.equal(term, term.toLowerCase());
    assert.ok(lexicon.some((term) => /[а-я]/u.test(term)));
    assert.ok(lexicon.some((term) => /[a-z]/u.test(term)));
  }
  assert.ok(Object.isFrozen(FACET_PRESETS));
  for (const [id, weights] of Object.entries(FACET_PRESETS)) {
    assert.ok(Object.isFrozen(weights));
    assert.equal(resolveFacetPresetId(weights), id);
  }
  assert.equal(resolveFacetPresetId({ facts: 23 }), 'custom');
  assert.equal(resolveFacetPresetId(), 'balanced');
  assert.ok(INTERNAL_STATE_TERMS.includes(normalizeLoreTerm('одинокий')));
  assert.ok(SENSORY_DETAIL_TERMS.includes(normalizeLoreTerm('шёпот')));
});

test('empty and punctuation-only passages produce zero proxies', () => {
  for (const text of ['', null, '  ', '!!! … —']) {
    assert.deepEqual(computePassageFacets(text), { facts: 0, voice: 0, psychology: 0, detail: 0 });
  }
});

test('facts measure statements, internal names and dates but not dialogue or sentence-start capitals', () => {
  assert.equal(computePassageFacets('She lived here. Она работала здесь.').facts, 1);
  assert.equal(computePassageFacets('Meet Noelle. Встречай Ноэль.').facts, 1);
  assert.equal(computePassageFacets('In 1997. В 1997.').facts, 1);
  assert.equal(computePassageFacets('Hello there. Привет тебе.').facts, 0);
  assert.equal(computePassageFacets('"She lived here." — Она работала здесь.').facts, 0);
  assert.equal(computePassageFacets('She said "I lived here and worked every day".').facts, 0);
});

test('voice counts balanced quotes, dash dialogue, emphasis and line rhythm without counting contractions as quotes', () => {
  assert.equal(computePassageFacets('"Hello there"').voice, 0.3333);
  assert.equal(computePassageFacets('“Hello there”').voice, 0.3333);
  assert.equal(computePassageFacets('«Привет тебе»').voice, 0.3333);
  assert.equal(computePassageFacets('— "Hello there"').voice, 0.5);
  assert.equal(computePassageFacets("She couldn't wait.").voice, 0);
  assert.ok(computePassageFacets('STOP!').voice > computePassageFacets('Stop.').voice);
  assert.ok(computePassageFacets(`hi\n${'word '.repeat(50)}`).voice > 0);
});

test('psychology and sensory proxies recognize English, Russian and contiguous negative phrases', () => {
  for (const text of ['She felt afraid.', 'Ей было стыдно.', "She couldn't wait.", 'Она не могла уйти.']) {
    assert.ok(computePassageFacets(text).psychology > 0, text);
  }
  for (const text of ['Cold velvet skin.', 'Теплый шепот и запах.']) {
    assert.ok(computePassageFacets(text).detail > 0, text);
  }
  assert.equal(computePassageFacets('не рядом могла').psychology, 0);
});

test('proxies are bounded, rounded, deterministic and CRLF-equivalent', () => {
  const text = 'She lived here.\n— HELLO!\nОна не могла уйти. Холодный шепот.';
  const result = computePassageFacets(text);
  assert.deepEqual(computePassageFacets(text.replaceAll('\n', '\r\n')), result);
  assert.deepEqual(computePassageFacets(text), result);
  for (const value of Object.values(result)) {
    assert.ok(value >= 0 && value <= 1);
    assert.equal(Number(value.toFixed(4)), value);
  }
});

test('neutral weights are exactly one and even maximal preferences never gate a passage', () => {
  assert.equal(computeFacetMultiplier(null, null), 1);
  const zeros = Object.fromEntries(FACET_KEYS.map((key) => [key, 0]));
  const hundreds = Object.fromEntries(FACET_KEYS.map((key) => [key, 100]));
  assert.equal(computeFacetMultiplier(zeros, FACET_PRESETS.balanced), 1);
  assert.ok(Math.abs(computeFacetMultiplier(zeros, hundreds) - 0.05 ** 4) < 1e-18);
  assert.equal(computeFacetMultiplier({ facts: 0.5 }, { facts: 50 }), 0.75);
  assert.equal(computeFacetMultiplier({ facts: 9 }, { facts: 900 }), 1);
  assert.equal(computeFacetMultiplier({ facts: NaN }, { facts: NaN }), 1);
});

test('chunk facets describe the passage without changing its text or BM25 document', () => {
  const book = { name: 'Book', entries: [{ uid: 1, content: 'Noelle felt afraid.', key: [] }] };
  const chunks = chunkWorldBook(book);
  assert.deepEqual(chunks[0].facets, computePassageFacets(chunks[0].text));
  assert.equal(buildChunkIndexText(chunks[0]), 'Noelle felt afraid.');
  const chunkSets = [{ name: book.name, chunks, bm25: buildBm25Index(chunks.map(buildChunkIndexText)) }];
  const base = retrieveLoreEntries({ chunkSets, entries: [book], queryText: 'Noelle' });
  const neutral = retrieveLoreEntries({ chunkSets, entries: [book], queryText: 'Noelle', facets: FACET_PRESETS.balanced });
  assert.deepEqual(neutral, base);
  assert.equal(neutral.entries[0].passages[0].facetMultiplier, 1);
  assert.deepEqual(neutral.entries[0].passages[0].facets, chunks[0].facets);
});

test('facet ranking is applied before the candidate cutoff and retains raw scores', () => {
  const chunks = Array.from({ length: 8 }, (_, uid) => ({
    id: `c${uid}`, entryUid: uid, position: 0, text: `Noelle section ${uid}`, tokens: 5,
    facets: { facts: uid === 7 ? 1 : 0, voice: 0, psychology: 0, detail: 0 },
  }));
  const chunkSets = [{ name: 'Book', chunks, bm25: buildBm25Index(chunks.map(buildChunkIndexText)) }];
  const matches = collectLorePassageMatches({ chunkSets, terms: ['noelle'], topK: 1, facets: { facts: 100 } });
  assert.equal(matches[0].entryUid, 7);
  assert.equal(matches[0].score, matches[0].rawScore);
  assert.ok(matches.every((match) => match.score > 0));
  assert.equal(matches[1].facetMultiplier, 0.05);
});

const compressionText = 'She lived here. Soft shadows filled the quiet room. She worked there. Warm velvet covered the walls.';

test('compression defaults, short passages and 100 percent preserve exact source whitespace', () => {
  for (const text of ['', null, '  One sentence.\r\n Two sentences.  ', compressionText]) {
    const source = String(text ?? '');
    for (const facetsCfg of [null, { facts: 49 }, { facts: 100, compressKeepPercent: 100 }]) {
      assert.deepEqual(compressPassage(text, { facetsCfg }), {
        text: source, compressed: false, facetConflict: '', originalTokens: estimateLoreTokens(source), tokens: estimateLoreTokens(source),
      });
    }
  }
  assert.equal(compressPassage('  One sentence.\r\n Two sentences.  ', { facetsCfg: { facts: 100 } }).compressed, false);
});

test('conflict threshold is exact and no-trim preserves text even for short passages', () => {
  for (const [cfg, expected] of [[null, ''], [{ facts: 49, detail: 100 }, ''],
    [{ facts: 50, detail: 50 }, 'no-trim'], [{ facts: 80, detail: 79 }, ''], [{ facts: 80, detail: 100 }, 'no-trim']]) {
    assert.equal(detectFacetConflict(cfg), expected);
  }
  for (const text of [compressionText, 'Short.']) {
    const result = compressPassage(text, { facetsCfg: { facts: 80, detail: 80 } });
    assert.equal(result.text, text);
    assert.equal(result.compressed, false);
    assert.equal(result.facetConflict, 'no-trim');
    assert.equal(result.tokens, result.originalTokens);
  }
});

test('facts compression selects complete EN/RU statements and restores source sentence order', () => {
  for (const text of [compressionText,
    'Она жила здесь. Тихий свет наполнял длинную комнату. Она работала там. Теплый бархат покрывал стены.']) {
    const result = compressPassage(text, { facetsCfg: { facts: 100, compressKeepPercent: 50 } });
    assert.equal(result.compressed, true);
    assert.match(result.text, /(?:She lived here\. She worked there\.|Она жила здесь\. Она работала там\.)/u);
    assert.equal(result.tokens, estimateLoreTokens(result.text));
    assert.ok(result.tokens <= Math.ceil(result.originalTokens / 2));
    assert.equal(result.facetConflict, '');
  }
});

test('compression keeps at least one sentence and deterministically breaks equal-score ties', () => {
  const text = `${'She lived here '.repeat(40)}. Tiny. Small.`;
  const cfg = { facts: 100, compressKeepPercent: 20 };
  const result = compressPassage(text, { facetsCfg: cfg });
  assert.equal(result.text, `${'She lived here '.repeat(40)}.`);
  assert.ok(result.tokens > Math.ceil(result.originalTokens * 0.2));
  const tied = 'She lived here. She worked here. She moved here. She died here.';
  assert.equal(compressPassage(tied, { facetsCfg: cfg }).text, 'She lived here.');
  assert.deepEqual(compressPassage(tied, { facetsCfg: cfg }), compressPassage(tied, { facetsCfg: cfg }));
});

test('grouping compresses each partial passage independently but never trims whole entries', () => {
  const rows = [0, 1].map((position) => ({ key: 'Book::1', bookName: 'Book', entryUid: 1,
    passageId: `c${position}`, position, score: 2 - position, tokens: estimateLoreTokens(compressionText), text: compressionText }));
  const before = JSON.stringify(rows);
  const options = { totalPassages: new Map([['Book::1', 10]]), facets: { facts: 100 } };
  const partial = groupPassagesByEntry(rows, options)[0];
  assert.equal(partial.text, 'She lived here. She worked there.\n\nShe lived here. She worked there.');
  assert.equal(partial.compressed, true);
  assert.ok(partial.passages.every((passage) => passage.compressed && passage.tokens < passage.originalTokens));
  const whole = groupPassagesByEntry(rows, { ...options, wholeEntryThresholdPercent: 0 })[0];
  assert.equal(whole.wholeEntry, true);
  assert.equal(whole.compressed, false);
  assert.equal(whole.facetConflict, '');
  assert.equal(whole.text, '');
  const conflict = groupPassagesByEntry(rows, { ...options, facets: { facts: 80, detail: 80 } })[0];
  assert.equal(conflict.facetConflict, 'no-trim');
  assert.equal(conflict.compressed, false);
  assert.equal(conflict.text, `${compressionText}\n\n${compressionText}`);
  assert.equal(JSON.stringify(rows), before);
});

test('retriever reports actual compressed entries and conflicts, not merely requested settings', () => {
  const chunks = [compressionText.replace('She lived', 'Noelle lived'), 'Unrelated history.'].map((text, position) => ({
    id: `c${position}`, entryUid: 1, position, text, tokens: estimateLoreTokens(text), facets: computePassageFacets(text),
  }));
  const chunkSets = [{ name: 'Book', chunks, bm25: buildBm25Index(chunks.map(buildChunkIndexText)) }];
  const options = { chunkSets, queryText: 'Noelle', topK: 1, wholeEntryThresholdPercent: 100 };
  const compressed = retrieveLoreEntries({ ...options, facets: { facts: 100 } });
  assert.equal(compressed.stats.compressed, 1);
  assert.equal(compressed.entries[0].compressed, true);
  const conflict = retrieveLoreEntries({ ...options, facets: { facts: 80, detail: 80 } });
  assert.equal(conflict.stats.compressed, 0);
  assert.equal(conflict.stats.facetConflict, 'no-trim');
  const whole = retrieveLoreEntries({ ...options, wholeEntryThresholdPercent: 0, facets: { facts: 80, detail: 80 } });
  assert.equal(whole.stats.facetConflict, '');
  const empty = retrieveLoreEntries({ ...options, queryText: '', facets: { facts: 100 } });
  assert.equal(empty.stats.compressed, 0);
  assert.equal(empty.stats.facetConflict, '');
});

test('narrow pass uses raw BM25 and dominant facet while remaining slots follow broad rank', () => {
  const pool = [
    { passageId: 'a', score: 9, rawScore: 10, facets: { voice: 0 } },
    { passageId: 'b', score: 8, rawScore: 9, facets: { voice: 0 } },
    { passageId: 'c', score: 1, rawScore: 8, facets: { voice: 1 } },
    { passageId: 'd', score: 0.5, rawScore: 7, facets: { voice: 1 } },
  ];
  const before = JSON.stringify(pool);
  const result = selectTwoPassPassages(pool, { topK: 3, facets: { voice: 85, psychology: 35, twoPassTopK: 1 } });
  assert.deepEqual(result.passages.map((row) => row.passageId), ['c', 'a', 'b']);
  assert.equal(result.dominantFacet, 'voice');
  assert.equal(result.narrowPassages, 1);
  assert.equal(result.passages[0], pool[2]);
  assert.equal(JSON.stringify(pool), before);
});

test('narrow quotas are bounded, sparse pools stay unique and ties follow broad order', () => {
  const pool = [0, 1, 2].map((index) => ({ passageId: `c${index}`, score: 3 - index,
    rawScore: 2, facets: { facts: 0.5, voice: 1 } }));
  for (const twoPassTopK of [1, 6, 50, 100, -1, 'bad']) {
    const result = selectTwoPassPassages(pool, { topK: 2, facets: { facts: 80, voice: 80, twoPassTopK } });
    assert.equal(result.dominantFacet, 'facts');
    assert.deepEqual(result.passages.map((row) => row.passageId), ['c0', 'c1']);
    assert.equal(new Set(result.passages).size, 2);
    assert.ok(result.narrowPassages >= 1 && result.narrowPassages <= 2);
  }
  assert.equal(selectTwoPassPassages(pool.slice(0, 1), { topK: 5, facets: { voice: 80 } }).passages.length, 1);
  assert.deepEqual(selectTwoPassPassages([], { topK: 5, facets: { voice: 80 } }).passages, []);
});

function twoPassSet() {
  const chunks = Array.from({ length: 10 }, (_, index) => ({
    id: `c${index}`, entryUid: index, position: 0, text: `Noelle section ${index}`, tokens: 5,
    facets: { facts: 0, voice: index === 3 || index === 9 ? 0.5 : 0,
      psychology: index === 3 || index === 9 ? 0 : index < 3 ? 1 : 0.5, detail: 0 },
  }));
  return { name: 'Book', chunks, bm25: buildBm25Index(chunks.map(buildChunkIndexText)) };
}

test('two-pass retrieval promotes a narrow winner only from the topK-times-two broad pool', () => {
  const set = twoPassSet();
  const before = JSON.stringify(set.chunks);
  const options = { chunkSets: [set], queryText: 'Noelle', topK: 2,
    facets: { voice: 60, psychology: 59, twoPassTopK: 1 } };
  const single = retrieveLoreEntries(options);
  assert.deepEqual(single.entries.map((entry) => entry.entryUid), [0, 1]);
  const result = retrieveLoreEntries({ ...options, facets: { ...options.facets, twoPass: true } });
  assert.deepEqual(result.entries.map((entry) => entry.entryUid).sort(), [0, 3]);
  assert.equal(result.stats.twoPass, true);
  assert.equal(result.stats.widePassages, 4);
  assert.equal(result.stats.narrowPassages, 1);
  assert.equal(result.stats.dominantFacet, 'voice');
  assert.equal(result.stats.keptPassages, 2);
  assert.equal(JSON.stringify(set.chunks), before);
  const neutral = { ...options, facets: FACET_PRESETS.balanced };
  assert.deepEqual(retrieveLoreEntries({ ...neutral, facets: { ...neutral.facets, twoPass: true } }), retrieveLoreEntries(neutral));
  assert.deepEqual(retrieveLoreEntries({ ...options, facets: { ...options.facets, twoPass: false } }), single);
});

test('two-pass retrieval keeps activation gates closed and handles empty queries', () => {
  const set = twoPassSet();
  const entries = [{ name: 'Book', entries: set.chunks.map((chunk) => ({
    uid: chunk.entryUid, key: [], content: chunk.text, disable: chunk.entryUid === 3,
    useProbability: true, probability: chunk.entryUid === 9 ? 0 : 100,
  })) }];
  const options = { chunkSets: [set], entries, queryText: 'Noelle', topK: 2,
    facets: { twoPass: true, voice: 60, psychology: 59, twoPassTopK: 1 } };
  const result = retrieveLoreEntries(options);
  assert.deepEqual(result.entries.map((entry) => entry.entryUid), [0, 1]);
  assert.equal(result.stats.gated, 2);
  assert.equal(result.stats.keptPassages, 2);
  const empty = retrieveLoreEntries({ ...options, queryText: '' });
  assert.deepEqual(empty.entries, []);
  assert.equal(empty.stats.twoPass, false);
  assert.equal(empty.stats.widePassages, 0);
});

test('two-pass deduplicates before selection and never invents passages for a sparse pool', () => {
  const original = twoPassSet().chunks.slice(0, 4);
  const chunks = [...original, { ...original[0], id: 'duplicate' }];
  const set = { name: 'Book', chunks, bm25: buildBm25Index(chunks.map(buildChunkIndexText)) };
  const result = retrieveLoreEntries({ chunkSets: [set], queryText: 'Noelle', topK: 5,
    facets: { twoPass: true, voice: 60, psychology: 59, twoPassTopK: 50 } });
  assert.equal(result.stats.widePassages, 4);
  assert.equal(result.stats.narrowPassages, 4);
  assert.equal(result.stats.keptPassages, 4);
  assert.equal(new Set(result.entries.map((entry) => entry.entryUid)).size, 4);
  assert.equal(result.entries.reduce((sum, entry) => sum + entry.passages.length, 0), 4);
});