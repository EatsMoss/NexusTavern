import React from 'react';
import { PresetSamplersCard } from '@ui/organisms/PresetVaultInspector/PresetSamplersTab.jsx';
import '@ui/organisms/PresetVaultInspector/PresetVaultInspector.css';

export function ChatGenerationSettings({ settings = {}, onPatch, activeModelMeta }) {
  return <PresetSamplersCard oaiData={settings} patchOaiField={onPatch}
    activeModelMeta={activeModelMeta} flat showScope={false} />;
}