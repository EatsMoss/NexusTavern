import { computePassageFacets, computeFacetMultiplier } from './facets.js';
import { splitPassageSentences } from './passageText.js';
import { estimateLoreTokens } from '../worlds/worldInfoModel.js';

export function detectFacetConflict(facetsCfg) {
  return (facetsCfg?.facts ?? 0) >= 50
    && (facetsCfg?.detail ?? 0) >= (facetsCfg?.facts ?? 0) ? 'no-trim' : '';
}

/** Selects complete sentences only; never mutates source passages or index data. */
export function compressPassage(text = '', { facetsCfg = null } = {}) {
  const source = String(text ?? '');
  const originalTokens = estimateLoreTokens(source);
  const unchanged = { text: source, compressed: false, facetConflict: '', originalTokens, tokens: originalTokens };
  if (!((facetsCfg?.facts ?? 0) >= 50)) return unchanged;
  const facetConflict = detectFacetConflict(facetsCfg);
  if (facetConflict) return { ...unchanged, facetConflict };
  const sentences = splitPassageSentences(source);
  if (sentences.length <= 2) return unchanged;
  const parsedPercent = Number(facetsCfg?.compressKeepPercent ?? 50);
  const keepPercent = Number.isFinite(parsedPercent) ? Math.min(100, Math.max(20, parsedPercent)) : 50;
  if (keepPercent === 100) return unchanged;
  const targetTokens = Math.ceil(originalTokens * keepPercent / 100);
  const ranked = sentences.map((sentence, index) => ({
    text: sentence, index,
    score: computeFacetMultiplier(computePassageFacets(sentence), facetsCfg),
  })).sort((a, b) => b.score - a.score || a.index - b.index);
  const selected = [];
  for (const sentence of ranked) {
    const candidateText = [...selected, sentence].map((row) => row.text).join(' ');
    if (selected.length === 0 || estimateLoreTokens(candidateText) <= targetTokens) {
      selected.push(sentence);
    }
  }
  if (selected.length === sentences.length) return unchanged;
  const compressedText = selected.sort((a, b) => a.index - b.index).map((row) => row.text).join(' ');
  return { text: compressedText, compressed: true, facetConflict: '', originalTokens,
    tokens: estimateLoreTokens(compressedText) };
}