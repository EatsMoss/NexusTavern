import React from 'react';
import { SettingsGroup, SettingsExpander, SettingsSubRow, Slider, ToggleGroup, TokenCountChip } from '@ui/index.js';
import { normalizeLoreRetrievalSettings, DEFAULT_LORE_RETRIEVAL_SETTINGS } from '@core/lore/retrievalSettings.js';
import { FACET_KEYS, FACET_PRESETS } from '@core/lore/facetPresets.js';
import { detectFacetConflict } from '@core/lore/facetCompress.js';
import { resolveJournalLoreBudget, describeJournalLoreBudget } from './journalRetrievalSettingsModel.js';
import './JournalRetrievalSettings.css';
import { JournalRetrievalProviders } from './JournalRetrievalProviders.jsx';

const FACET_COPY = {
  facts: ['Facts', 'Prefer statements, names and dates. High weights can enable sentence compression.'],
  voice: ['Voice', 'Prefer dialogue, emphasis and speech rhythm.'],
  psychology: ['Psychology', 'Prefer emotional and internal-state cues in English and Russian.'],
  detail: ['Detail', 'Prefer sensory descriptions. At or above Facts, preserve the complete passage.'],
};
const PRESET_OPTIONS = [
  ['balanced', 'Balanced'], ['facts', 'Facts'], ['voice', 'Voice'],
  ['psychology', 'Psychology'], ['author', 'Author'], ['custom', 'Custom'],
].map(([value, label]) => ({ value, label }));

export function JournalRetrievalSettings({ scanSettings = {}, availableContextTokens = null, apiHub, settingsPending = false, onPatchScanSettings }) {
  const cfg = normalizeLoreRetrievalSettings(scanSettings.retrieval);
  const defaults = DEFAULT_LORE_RETRIEVAL_SETTINGS;
  const facets = cfg.facets;
  const budget = resolveJournalLoreBudget(scanSettings, availableContextTokens);
  const patch = (value) => onPatchScanSettings?.({ retrieval: value });
  const patchFacets = (value) => patch({ facets: value });
  const conflict = detectFacetConflict(facets) === 'no-trim';

  const slider = (key, label, description, min, max, step, unit = '', inputMax, zeroLabel = '') => (
    <Slider key={key} variant="row" label={label} description={description} value={cfg[key]}
      min={min} max={max} inputMax={inputMax} step={step} unit={unit} zeroLabel={zeroLabel}
      defaultValue={defaults[key]} onChange={(value) => patch({ [key]: value })} />
  );

  return <SettingsGroup title="Smart Lore" description="Rank passages within a hard budget while preserving World Info activation rules" icon="database">
    <SettingsExpander title="Smart Lore Retrieval" icon="database"
      description="When disabled, use the classic scanner and its context budget"
      checked={cfg.enabled} onToggle={(enabled) => patch({ enabled })} defaultOpen={cfg.enabled}
      actions={cfg.enabled && budget ? <TokenCountChip tokens={budget.budgetTokens} label="Resolved lore budget limit (not usage)" /> : null}>
      {slider('loreBudgetPercent', 'Lore Budget', describeJournalLoreBudget(budget), 0, 100, 1, '%', undefined, 'Auto')}
      {slider('loreBudgetCapTokens', 'Hard Lore Cap (Optional)', 'Additional token ceiling. The classic hard token cap also remains a ceiling.', 0, 65536, 64, 'tok', 2000000, 'Off')}
      {slider('constantReservePercent', 'Constant Reserve', 'Guaranteed share for constant entries; every entry still obeys the hard budget.', 0, 100, 5, '%')}
      {slider('topK', 'Top K Passages', 'Maximum passages selected before whole-entry expansion and budget packing.', 1, 50, 1, '', 100)}

      <JournalRetrievalProviders cfg={cfg} apiHub={apiHub} settingsPending={settingsPending} patch={patch} />

      <SettingsExpander title="Facet Mix" icon="sliders" description="Weights are preferences, not activation gates. Zero is neutral.">
        <SettingsSubRow title="Preset" description="Named combinations of the four weights; manual edits derive Custom when they do not match a preset.">
          <ToggleGroup title="Facet preset" size="sm" columns={3} options={PRESET_OPTIONS}
            value={facets.preset} onChange={(id) => {
              if (FACET_PRESETS[id]) patchFacets(FACET_PRESETS[id]);
            }} />
        </SettingsSubRow>
        {FACET_KEYS.map((key) => <SettingsSubRow key={key} title={FACET_COPY[key][0]} description={FACET_COPY[key][1]}
          className="bb-journal-retrieval__facet"
          control={<Slider variant="inline" label={`${FACET_COPY[key][0]} weight`} value={facets[key]}
            min={0} max={100} step={5} unit="%" defaultValue={0} onChange={(value) => patchFacets({ [key]: value })} />} />)}
        {conflict && <div role="status" className="bb-journal-retrieval__warning">
          <SettingsSubRow icon="warning" title="Sentence compression is disabled"
            description="Detail preservation takes priority; sentence compression is disabled." />
        </div>}
      </SettingsExpander>

      <SettingsExpander title="Chunking & Monoliths" icon="layers" description="Keep structural sections intact and control passage selection.">
        <SettingsSubRow title="Respect Structural Breaks" description="Do not merge across standalone XML tags, Markdown headings or horizontal rules."
          checked={facets.respectStructuralBreaks} onToggle={(value) => patchFacets({ respectStructuralBreaks: value })} />
        {slider('wholeEntryThresholdPercent', 'Whole Entry Threshold', 'Include a complete entry when this share of its passages is relevant. Whole entries are never sentence-compressed.', 0, 100, 5, '%')}
        {slider('chunkTargetTokens', 'Target Chunk Size', 'Preferred passage size. Increasing the target also raises the maximum when needed.', 100, 1000, 1, 'tok', 4000)}
        {slider('chunkMaxTokens', 'Max Chunk Size', 'Hard passage ceiling; cannot be lower than the target size.', 200, 2000, 1, 'tok', 8000)}
        <Slider variant="row" label="Compression Keep" description="Sentence-selection target when Facts is at least 50% and Detail is below Facts. At least one complete sentence is kept."
          value={facets.compressKeepPercent} min={20} max={100} step={5} unit="%" defaultValue={50}
          onChange={(value) => patchFacets({ compressKeepPercent: value })} />
        <SettingsExpander title="Two-Pass Selection" icon="filter" description="Reserve narrow selections from a broader deduplicated pool. Neutral weights keep single-pass behavior."
          checked={facets.twoPass} onToggle={(value) => patchFacets({ twoPass: value })} defaultOpen={facets.twoPass}>
          <Slider variant="row" label="Narrow Pass Places" description={`Guaranteed places, limited to Top K (${cfg.topK}). Remaining places follow the broad rank.`}
            value={facets.twoPassTopK} min={1} max={50} step={1} defaultValue={6}
            onChange={(value) => patchFacets({ twoPassTopK: value })} />
        </SettingsExpander>
      </SettingsExpander>
    </SettingsExpander>
  </SettingsGroup>;
}