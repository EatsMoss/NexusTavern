export const FACET_KEYS = Object.freeze(['facts', 'voice', 'psychology', 'detail']);
export const FACET_PRESETS = Object.freeze({
  balanced: Object.freeze({ facts: 0, voice: 0, psychology: 0, detail: 0 }),
  facts: Object.freeze({ facts: 80, voice: 10, psychology: 15, detail: 10 }),
  voice: Object.freeze({ facts: 15, voice: 85, psychology: 35, detail: 25 }),
  psychology: Object.freeze({ facts: 15, voice: 30, psychology: 85, detail: 25 }),
  author: Object.freeze({ facts: 20, voice: 65, psychology: 50, detail: 75 }),
});

export function resolveFacetPresetId(weightsPercent) {
  return Object.keys(FACET_PRESETS).find((id) => FACET_KEYS.every((key) =>
    (weightsPercent?.[key] ?? 0) === FACET_PRESETS[id][key],
  )) || 'custom';
}