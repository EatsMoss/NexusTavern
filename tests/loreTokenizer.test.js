import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MIN_LORE_STEM_LENGTH,
  normalizeLoreTerm,
  normalizeLoreToken,
  normalizeLoreTokens,
  stemLoreToken,
  tokenizeLoreText,
} from '../src/core/lore/tokenizer.js';
import {
  DEFAULT_LORE_ALIASES,
  buildLoreAliasMap,
  expandLoreQueryTokens,
} from '../src/core/lore/aliases.js';
import { buildBm25Index, searchBm25 } from '../src/core/lore/bm25.js';

test('latin suffix stemming closes the Hometowns / Hometownian recall gap', () => {
  assert.equal(normalizeLoreTerm('Hometown'), 'hometown');
  assert.equal(normalizeLoreTerm('Hometowns'), 'hometown');
  assert.equal(normalizeLoreTerm('Hometownian'), 'hometown');
  assert.equal(normalizeLoreTerm('Hometownians'), 'hometown');

  const index = buildBm25Index(['Noelle Holiday grew up in Hometown near the woods.']);
  for (const query of ['Hometown', 'hometown', 'Hometowns', 'Hometownian']) {
    const hits = searchBm25(index, tokenizeLoreText(query));
    assert.equal(hits.length, 1, `expected "${query}" to match Hometown`);
  }
});

test('latin stemming preserves short stems, sibilants and non-plural final s', () => {
  assert.equal(MIN_LORE_STEM_LENGTH, 3);
  assert.equal(normalizeLoreTerm('Kris'), 'kris');
  assert.equal(normalizeLoreTerm('glass'), 'glass');
  assert.equal(normalizeLoreTerm('nervous'), 'nervous');
  assert.equal(normalizeLoreTerm('bonus'), 'bonus');
  assert.equal(normalizeLoreTerm('only'), 'only', 'stem would fall below 3 chars');
  assert.equal(normalizeLoreTerm('Noelles'), 'noelle', 'non-sibilant -es only drops -s');
  assert.equal(normalizeLoreTerm('wishes'), 'wish');
  assert.equal(normalizeLoreTerm('boxes'), 'box');
  assert.equal(normalizeLoreTerm('stories'), 'story');
  assert.equal(normalizeLoreTerm('story'), 'story');
  assert.equal(normalizeLoreTerm('sobbed'), 'sobb');
  assert.equal(normalizeLoreTerm('quietly'), 'quiet');
});

test('cyrillic stemming aligns case endings without truncating short pronouns', () => {
  const noelleForms = ['Ноэль', 'Ноэли', 'Ноэлью'].map(normalizeLoreTerm);
  assert.deepEqual(new Set(noelleForms), new Set(['ноэл']));

  const townForms = ['Хоумтаун', 'Хоумтауна', 'Хоумтауне', 'Хоумтауном'].map((w) =>
    normalizeLoreTerm(w),
  );
  assert.deepEqual(new Set(townForms), new Set(['хоумтаун']));

  assert.equal(normalizeLoreTerm('она'), 'она', 'single-letter vowel requires length >= 4');
  assert.equal(normalizeLoreTerm('её'), 'ее');
  assert.equal(normalizeLoreToken('Noëlle'), 'noelle');
  assert.equal(normalizeLoreToken('НОЭЛЬ'), 'ноэль', 'raw token helper does not stem');
});

test('stemming is idempotent and aliases expand inflected Russian forms to English', () => {
  for (const sample of ['Hometowns', 'stories', 'wishes', 'Ноэли', 'Сьюзи', 'Хоумтауна']) {
    const once = normalizeLoreTerm(sample);
    assert.equal(stemLoreToken(once), once, `stem for ${sample} must be stable`);
  }

  const aliasMap = buildLoreAliasMap(DEFAULT_LORE_ALIASES);
  const { terms } = expandLoreQueryTokens(tokenizeLoreText('она подошла к Ноэли в Хоумтауне'), aliasMap);
  assert.ok(terms.includes('noelle'));
  assert.ok(terms.includes('hometown'));
  assert.deepEqual(normalizeLoreTokens(['Noëlle', 'Hometowns', '']), ['noelle', 'hometown']);
});
