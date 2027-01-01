import React from 'react';
import { PresetSamplersTab } from '@ui/organisms/PresetVaultInspector/PresetSamplersTab.jsx';
import '@ui/organisms/PresetVaultInspector/PresetVaultInspector.css';

// Behavior settings share the draft saved from the Prompts page.
export function PromptsSettingsContent({ presets }) {
  const doc = presets?.activeOpenaiDoc;
  if (!doc) return <p>Select a prompt preset on the Prompts page to edit its settings.</p>;
  const patchOaiField = (patch) => presets.setActiveOpenaiDoc((previous) => previous ? {
    ...previous, data: { ...previous.data, ...patch },
  } : previous);
  return <PresetSamplersTab oaiData={doc.data || {}} patchOaiField={patchOaiField} />;
}