/**
 * Unicode- and Cyrillic-aware tokenizer for the local lore retrieval index.
 *
 * The word-character class `[\p{L}\p{N}_]` matches the boundary rules of
 * `matchWorldInfoKey` in `../worlds/worldInfoMatchers.js`, so passages accepted by
 * the classic keyword scanner produce the same terms here.
 *
 * Normalization is diacritic-insensitive (NFD + combining mark removal + lowercase):
 * `Noëlle` and `Noelle` collapse to `noelle`, and Cyrillic `ё` folds to `е`. That
 * folding is deliberate for cross-transliteration matching, not a loss of text: the
 * original passage text is never rewritten, only the index terms are normalized.
 *
 * Morphology: a full stemmer is out of scope, but the measured recall gap from
 * LORE_RETRIEVAL.md §2.6 (`Hometowns`/`Hometownian` hit in the classic scanner and missed
 * in BM25) is closed by a conservative suffix table. The same table runs on both sides of
 * the match — passages and queries — so agreement is guaranteed even where the table is
 * linguistically rough. A stem never drops below `MIN_LORE_STEM_LENGTH` characters, which
 * is what stops single-letter suffixes (`-s`, `-а`, `-ь`) from turning short names into
 * noise.
 */

const WORD_CHAR_RE = /[\p{L}\p{N}_]+/gu;

// Combining diacritical marks (Latin, Cyrillic) plus Cyrillic breve/diaeresis ranges.
const COMBINING_MARKS_RE = /[\u0300-\u036f\u0483-\u0489]/g;

const CYRILLIC_RE = /[\u0400-\u04FF]/;

/**
 * Shortest accepted stem. Three characters keeps `kris`, `noel` and `сюз` intact while
 * refusing to truncate `only` down to `on`.
 */
export const MIN_LORE_STEM_LENGTH = 3;

/**
 * Latin inflection suffixes, longest first. `-ies` is rewritten to `-y` instead of being
 * cut, so `stories` and `story` meet in the middle; `-ian` is here because the classic
 * scanner matched `Hometownian` by substring while BM25 missed it.
 */
const LATIN_SUFFIX_RULES = Object.freeze([
  Object.freeze(['ies', 'y']),
  Object.freeze(['ians', '']),
  Object.freeze(['ian', '']),
  Object.freeze(['ing', '']),
  Object.freeze(['ed', '']),
  Object.freeze(['es', '']),
  Object.freeze(['ly', '']),
  Object.freeze(['s', '']),
]);

/** Tails whose final `s` is not a plural marker: `Kris`, `glass`, `nervous`. */
const LATIN_S_GUARDS = Object.freeze(['ss', 'us', 'is', 'ous']);

/** `-es` is a plural marker only after a sibilant (`wishes`, `boxes`), not in `Noelles`. */
const LATIN_ES_STEMS = Object.freeze(['s', 'x', 'z', 'ch', 'sh']);

/**
 * Cyrillic case and number endings, longest first. Single-letter endings live in a
 * separate list because cutting them needs a stricter length rule.
 */
const CYRILLIC_SUFFIX_RULES = Object.freeze([
  'иями',
  'ями',
  'ами',
  'ыми',
  'ими',
  'ов',
  'ев',
  'ом',
  'ем',
  'ам',
  'ям',
  'ах',
  'ях',
  'ой',
  'ей',
  'ых',
  'ая',
  'ое',
  'ые',
  'ий',
  'ый',
  'ия',
  'ию',
  'ью',
]);

/**
 * Single-letter Cyrillic suffixes: vowels and the soft sign. Cutting them is what makes
 * `Ноэль` and `Ноэли` share one term — both sides of a match are stemmed, so an inflected
 * form in a message still finds the nominative the author wrote in the lorebook.
 */
const CYRILLIC_SINGLE_SUFFIXES = Object.freeze(['а', 'я', 'ы', 'и', 'е', 'у', 'ю', 'о', 'ь']);

/**
 * A single-letter suffix is cut only when at least `MIN_LORE_STEM_LENGTH` characters stay
 * behind, i.e. the word is four characters or longer: `она` stays `она`, while `кошка`
 * becomes `кошк`.
 */
const MIN_SINGLE_LETTER_SUFFIX_LENGTH = MIN_LORE_STEM_LENGTH + 1;

/**
 * Normalizes a single word: combining marks stripped, lowercased. Deliberately no
 * stemming — callers that need the raw spelling (`Noelle`, `Ноэль`) rely on this shape.
 */
export function normalizeLoreToken(raw = '') {
  const text = String(raw ?? '');
  if (!text) return '';
  return text.normalize('NFD').replace(COMBINING_MARKS_RE, '').toLowerCase();
}

function stemLatinToken(token) {
  for (const [suffix, replacement] of LATIN_SUFFIX_RULES) {
    if (!token.endsWith(suffix)) continue;
    if (suffix === 's' && LATIN_S_GUARDS.some((guard) => token.endsWith(guard))) continue;
    const stem = token.slice(0, token.length - suffix.length);
    if (suffix === 'es' && !LATIN_ES_STEMS.some((tail) => stem.endsWith(tail))) continue;
    if (stem.length < MIN_LORE_STEM_LENGTH) continue;
    return `${stem}${replacement}`;
  }
  return token;
}

function stemCyrillicToken(token) {
  for (const suffix of CYRILLIC_SUFFIX_RULES) {
    if (!token.endsWith(suffix)) continue;
    const stem = token.slice(0, token.length - suffix.length);
    if (stem.length < MIN_LORE_STEM_LENGTH) continue;
    return stem;
  }
  if (token.length < MIN_SINGLE_LETTER_SUFFIX_LENGTH) return token;
  for (const suffix of CYRILLIC_SINGLE_SUFFIXES) {
    if (!token.endsWith(suffix)) continue;
    const stem = token.slice(0, token.length - 1);
    if (stem.length < MIN_LORE_STEM_LENGTH) continue;
    return stem;
  }
  return token;
}

/**
 * Applies the conservative suffix table to an already normalized token.
 * No shape this table produces can be stemmed again into something shorter, so applying
 * it twice is harmless.
 */
export function stemLoreToken(token = '') {
  const value = String(token ?? '');
  if (value.length <= MIN_LORE_STEM_LENGTH) return value;
  return CYRILLIC_RE.test(value) ? stemCyrillicToken(value) : stemLatinToken(value);
}

/**
 * Full pipeline for one word: normalization, then the suffix table.
 * Passages, queries and the alias dictionary all go through this function, so a term can
 * never be indexed in one shape and searched in another.
 */
export function normalizeLoreTerm(raw = '') {
  const normalized = normalizeLoreToken(raw);
  return normalized ? stemLoreToken(normalized) : '';
}

/**
 * Splits arbitrary text into canonical index terms.
 */
export function tokenizeLoreText(text = '') {
  const source = String(text ?? '');
  if (!source) return [];
  const matches = source.match(WORD_CHAR_RE);
  if (!matches) return [];
  const tokens = [];
  for (const match of matches) {
    const token = normalizeLoreTerm(match);
    if (token) tokens.push(token);
  }
  return tokens;
}

/**
 * Canonicalizes already-split tokens (used by alias dictionaries, which must produce
 * exactly the terms the index contains).
 */
export function normalizeLoreTokens(rawTokens = []) {
  const list = Array.isArray(rawTokens) ? rawTokens : [];
  const out = [];
  for (const raw of list) {
    const token = normalizeLoreTerm(raw);
    if (token) out.push(token);
  }
  return out;
}