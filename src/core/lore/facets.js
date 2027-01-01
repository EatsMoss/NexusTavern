import { ACTION_STATEMENT_VERBS, INTERNAL_STATE_TERMS, SENSORY_DETAIL_TERMS } from './facetLexicons.js';
import { tokenizeLoreText } from './tokenizer.js';
import { splitPassageSentences } from './passageText.js';
import { estimateLoreTokens } from '../worlds/worldInfoModel.js';
import { FACET_KEYS } from './facetPresets.js';

export { FACET_KEYS, FACET_PRESETS, resolveFacetPresetId } from './facetPresets.js';

const ACTIONS = new Set(ACTION_STATEMENT_VERBS);
const INTERNAL = compileLexicon(INTERNAL_STATE_TERMS);
const SENSORY = compileLexicon(SENSORY_DETAIL_TERMS);
const QUOTED_RE = /"[^"\n]*"|“[^”\n]*”|«[^»\n]*»|(?<![\p{L}\p{N}])'[^'\n]*'(?![\p{L}\p{N}])|‘[^’\n]*’/gu;
const DASH_DIALOGUE_RE = /^\s*(?:—|–|-\s)/u;

function roundUnit(value) {
  return Math.round(Math.min(1, Math.max(0, value)) * 10000) / 10000;
}

function compileLexicon(lexicon) {
  return {
    singles: new Set(lexicon.filter((term) => !term.includes(' '))),
    phrases: lexicon.filter((term) => term.includes(' ')).map((term) => term.split(' ')),
  };
}

function countLexiconHits(tokens, { singles, phrases }) {
  let hits = tokens.reduce((sum, term) => sum + Number(singles.has(term)), 0);
  for (const terms of phrases) {
    for (let i = 0; i <= tokens.length - terms.length; i += 1) {
      if (terms.every((term, offset) => tokens[i + offset] === term)) hits += 1;
    }
  }
  return hits;
}

/** Measures observable text structure only; the source text is never rewritten. */
export function computePassageFacets(text = '') {
  const source = String(text ?? '').replace(/\r\n?/g, '\n');
  const tokens = tokenizeLoreText(source);
  if (tokens.length === 0) return { facts: 0, voice: 0, psychology: 0, detail: 0 };
  const sentences = splitPassageSentences(source);
  const lines = source.split('\n').filter((line) => line.trim());
  let quotedWords = 0;
  const outsideQuotes = source.replace(QUOTED_RE, (quote) => {
    quotedWords += tokenizeLoreText(quote).length;
    return ' '.repeat(quote.length);
  });
  const outsideLines = outsideQuotes.split('\n');
  for (const line of outsideLines) {
    if (DASH_DIALOGUE_RE.test(line)) quotedWords += tokenizeLoreText(line).length;
  }

  let statements = 0;
  for (const sentence of sentences) {
    if (/^["“«'‘]/u.test(sentence) || DASH_DIALOGUE_RE.test(sentence)) continue;
    const outside = sentence.replace(QUOTED_RE, ' ');
    const words = tokenizeLoreText(sentence);
    const plainWords = tokenizeLoreText(outside);
    if (plainWords.length / Math.max(1, words.length) < 0.7) continue;
    const originalWords = outside.match(/[\p{L}\p{N}_]+/gu) || [];
    const named = originalWords.slice(1).some((word) => /^\p{Lu}/u.test(word));
    if (named || /\p{N}/u.test(outside) || plainWords.some((word) => ACTIONS.has(word))) statements += 1;
  }

  const lineLengths = lines.map((line) => tokenizeLoreText(line).length);
  const mean = lineLengths.reduce((sum, length) => sum + length, 0) / Math.max(1, lineLengths.length);
  const variance = lineLengths.reduce((sum, length) => sum + (length - mean) ** 2, 0) / Math.max(1, lineLengths.length);
  const expressive = (source.match(/!|…|—|\.{3}/gu) || []).length;
  const caps = (source.match(/[\p{L}]+/gu) || []).filter((word) => /^\p{Lu}{2,}$/u.test(word)).length;
  const dialogue = Math.min(1, quotedWords / tokens.length * 1.5);
  const emphasis = Math.min(1, (expressive + caps) / Math.max(1, sentences.length) / 2);
  const rhythm = Math.min(1, Math.sqrt(variance) / 12);
  const totalTokens = Math.max(1, estimateLoreTokens(source));
  return {
    facts: roundUnit(statements / Math.max(1, sentences.length)),
    voice: roundUnit((dialogue + emphasis + rhythm) / 3),
    psychology: roundUnit(countLexiconHits(tokens, INTERNAL) / totalTokens * 12),
    detail: roundUnit(countLexiconHits(tokens, SENSORY) / totalTokens * 12),
  };
}

function clamp(value, max) {
  const number = Number(value ?? 0);
  return Number.isNaN(number) ? 0 : Math.min(max, Math.max(0, number));
}

/** Percentage weights are preferences: every axis has a positive floor, never a gate. */
export function computeFacetMultiplier(facets, weightsPercent) {
  return FACET_KEYS.reduce((product, key) => {
    const weight = clamp(weightsPercent?.[key], 100) / 100;
    const facet = clamp(facets?.[key], 1);
    return product * Math.max(0.05, 1 - weight + weight * facet);
  }, 1);
}
