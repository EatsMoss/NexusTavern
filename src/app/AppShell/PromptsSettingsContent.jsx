import React from 'react';
import { Icon } from '@ui/index.js';
import { SettingsCard } from '@ui/molecules/SettingsCard/SettingsCard.jsx';
import { PresetSamplersTab } from '@ui/organisms/PresetVaultInspector/PresetSamplersTab.jsx';
import '@ui/organisms/PresetVaultInspector/PresetVaultInspector.css';

// User-owned settings persist independently of any selected prompt preset.
export function PromptsSettingsContent({ presets }) {
  return <>
    <div className="bb-settings-info-banner" role="note">
      <Icon name="info" size={16} />
      <span>Settings are saved automatically. Presets store sampler values, but load them only when enabled below. Prompt templates always remain global.</span>
    </div>
    <SettingsCard title="Load sampler values when switching presets"
      description="Off by default: keep your current sampler values. System markers and prompt templates are never loaded from presets."
      checked={presets?.generationSettings?.load_samplers_on_preset_change === true}
      onToggle={(value) => presets?.handlePatchGenerationSettings?.({ load_samplers_on_preset_change: value })} />
    <PresetSamplersTab oaiData={presets?.generationSettings || {}}
      patchOaiField={presets?.handlePatchGenerationSettings} />
  </>;
}