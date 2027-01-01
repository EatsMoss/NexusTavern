import { FACET_KEYS } from './facetPresets.js';

function bounded(value, fallback, max) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(0, parsed)) : fallback;
}

/** Selects from an already ranked, deduplicated broad pool without changing scores. */
export function selectTwoPassPassages(pool, { topK, facets }) {
  const dominantFacet = FACET_KEYS.reduce((best, key) =>
    bounded(facets?.[key], 0, 100) > bounded(facets?.[best], 0, 100) ? key : best,
  FACET_KEYS[0]);
  const narrowLimit = Math.min(topK, Math.max(1, Math.trunc(bounded(facets?.twoPassTopK, 6, 50))));
  const narrow = pool.map((passage, index) => ({
    passage, index,
    score: (passage.rawScore ?? passage.score) * (0.5 + 0.5 * bounded(passage.facets?.[dominantFacet], 0, 1)),
  })).sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, narrowLimit).map((row) => row.passage);
  const guaranteed = new Set(narrow);
  const passages = [...narrow, ...pool.filter((passage) => !guaranteed.has(passage))].slice(0, topK);
  return { passages, dominantFacet, narrowPassages: narrow.length };
}