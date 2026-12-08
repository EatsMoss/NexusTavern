/**
 * Unicode- and Cyrillic-aware tokenizer for the local lore retrieval index.
 *
 * The word-character class `[\p{L}\p{N}_]` matches the boundary rules of
 * `matchWorldInfoKey` in `../worlds/worldInfoMatchers.js`, so passages accepted by
 * the classic keyword scanner produce the same terms here.
 *
 * Normalization is diacritic-insensitive (NFD + combining mark removal + lowercase):
 * `Noëlle` and `Noelle` collapse to `noelle`, and Cyrillic `й`/`ё` fold to `и`/`е`.
 * That folding is deliberate for cross-transliteration matching, not a loss of text:
 * the original passage text is never rewritten, only the index terms are normalized.
 */

const WORD_CHAR_RE = /[\p{L}\p{N}_]+/gu;

// Combining diacritical marks (Latin, Cyrillic) plus Cyrillic breve/diaeresis ranges.
const COMBINING_MARKS_RE = /[\u0300-\u036f\u0483-\u0489]/g;

/**
 * Normalizes a single word into an index term.
 */
export function normalizeLoreToken(raw = '') {
  const text = String(raw ?? '');
  if (!text) return '';
  return text.normalize('NFD').replace(COMBINING_MARKS_RE, '').toLowerCase();
}

/**
 * Splits arbitrary text into normalized index terms.
 */
export function tokenizeLoreText(text = '') {
  const source = String(text ?? '');
  if (!source) return [];
  const matches = source.match(WORD_CHAR_RE);
  if (!matches) return [];
  const tokens = [];
  for (const match of matches) {
    const token = normalizeLoreToken(match);
    if (token) tokens.push(token);
  }
  return tokens;
}

/**
 * Normalizes already-split query tokens (used by alias dictionaries).
 */
export function normalizeLoreTokens(rawTokens = []) {
  const list = Array.isArray(rawTokens) ? rawTokens : [];
  const out = [];
  for (const raw of list) {
    const token = normalizeLoreToken(raw);
    if (token) out.push(token);
  }
  return out;
}