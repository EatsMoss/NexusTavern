import React from 'react';
import { SettingsGroup, SettingsExpander, SettingsSubRow, Slider, ToggleGroup, TokenCountChip } from '@ui/index.js';
import { normalizeLoreRetrievalSettings, DEFAULT_LORE_RETRIEVAL_SETTINGS } from '@core/lore/retrievalSettings.js';
import { FACET_KEYS, FACET_PRESETS } from '@core/lore/facetPresets.js';
import { detectFacetConflict } from '@core/lore/facetCompress.js';
import { resolveJournalLoreBudget, resolveJournalLoreCap, describeJournalLoreBudget } from './journalRetrievalSettingsModel.js';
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

  return <SettingsGroup title="Lore Mode & Budget" description="One budget for lore; Smart Hybrid ranks passages, Classic uses keyword scanning" icon="database">
    {budget && <TokenCountChip tokens={budget.budgetTokens} label="Resolved lore budget limit (not usage)" />}
    {cfg.enabled ? slider('loreBudgetPercent', 'Lore Budget', describeJournalLoreBudget(budget), 0, 100, 1, '%', undefined, 'Auto')
      : <Slider variant="row" label="Context Budget (%)" description={describeJournalLoreBudget(budget)}
        value={Number(scanSettings.contextBudgetPercent ?? 25)} min={5} max={80} step={5} defaultValue={25} unit="%"
        onChange={(contextBudgetPercent) => onPatchScanSettings?.({ contextBudgetPercent })} />}
    <Slider variant="row" label="Hard Lore Cap (Optional)" description="Shared token ceiling for Smart and Classic. Off uses the percentage budget only."
      value={resolveJournalLoreCap(scanSettings)} min={0} max={65536} inputMax={2000000} step={64} defaultValue={0} unit="tok" zeroLabel="Off"
      onChange={(value) => { const cap = Math.max(0, value); onPatchScanSettings?.({ budgetCapTokens: cap, retrieval: { loreBudgetCapTokens: cap } }); }} />
    {cfg.enabled && slider('constantReservePercent', 'Constant Reserve', 'Guaranteed share for constant entries. Ignore Budget entries are accounted separately.', 0, 100, 5, '%')}
    <SettingsExpander title="Smart Lore Retrieval" icon="database"
      description="When disabled, use the classic scanner and its context budget"
      checked={cfg.enabled} onToggle={(enabled) => patch({ enabled })} defaultOpen={cfg.enabled}
      >
      <SettingsExpander title="Text Delivery" icon="layers" description="Control passage selection and whole-entry expansion.">
      {slider('topK', 'Top K Passages', 'Maximum passages selected before whole-entry expansion and budget packing.', 1, 50, 1, '', 100)}
      {slider('wholeEntryThresholdPercent', 'Whole Entry Threshold', 'Include a complete entry when this share of its passages is relevant. Whole entries are never sentence-compressed.', 0, 100, 5, '%')}
      <SettingsSubRow title="Respect Structural Breaks" description="Do not merge across standalone XML tags, Markdown headings or horizontal rules."
        checked={facets.respectStructuralBreaks} onToggle={(value) => patchFacets({ respectStructuralBreaks: value })} />
      </SettingsExpander>

      <JournalRetrievalProviders cfg={cfg} apiHub={apiHub} settingsPending={settingsPending} patch={patch} />

      <SettingsExpander title="Advanced Tuning" icon="sliders" description="Chunk sizes, facets, sentence compression and two-pass selection.">
      {slider('chunkTargetTokens', 'Target Chunk Size', 'Preferred passage size. Increasing the target also raises the maximum when needed.', 100, 1000, 1, 'tok', 4000)}
      {slider('chunkMaxTokens', 'Max Chunk Size', 'Hard passage ceiling; cannot be lower than the target size.', 200, 2000, 1, 'tok', 8000)}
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