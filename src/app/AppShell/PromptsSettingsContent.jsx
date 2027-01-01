import React from 'react';
import { Icon } from '@ui/index.js';
import { SettingsCard } from '@ui/molecules/SettingsCard/SettingsCard.jsx';
import { PresetSamplersCard, PresetSamplersTab } from '@ui/organisms/PresetVaultInspector/PresetSamplersTab.jsx';
import '@ui/organisms/PresetVaultInspector/PresetVaultInspector.css';

// Sampling controls live in the composer; all other generation settings stay here.
export function PromptsSettingsContent({ presets, activeModelMeta }) {
  return <>
    <div className="bb-settings-info-banner" role="note">
      <Icon name="info" size={16} />
      <span>Settings are saved automatically. Sampling controls are available above the chat composer using the sliders button beside (+).</span>
    </div>
    <PresetSamplersCard oaiData={presets?.generationSettings || {}}
      patchOaiField={presets?.handlePatchGenerationSettings} activeModelMeta={activeModelMeta}
      showSampling={false} defaultOpen />
    <SettingsCard title="Load sampler values when switching presets"
      description="Off by default: keep your current sampler values. System markers and prompt templates are never loaded from presets."
      checked={presets?.generationSettings?.load_samplers_on_preset_change === true}
      onToggle={(value) => presets?.handlePatchGenerationSettings?.({ load_samplers_on_preset_change: value })} />
    <PresetSamplersTab oaiData={presets?.generationSettings || {}}
      patchOaiField={presets?.handlePatchGenerationSettings} />
  </>;
}