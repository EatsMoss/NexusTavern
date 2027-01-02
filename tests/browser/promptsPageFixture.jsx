import React, { useState } from 'react';
import { PresetVaultInspector } from '../../src/ui/organisms/PresetVaultInspector/PresetVaultInspector.jsx';
import { OverlayScrollArea } from '../../src/ui/atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { ViewTransitionStage } from '../../src/ui/atoms/ViewTransitionStage/ViewTransitionStage.jsx';
import { SettingsWorkspace } from '../../src/app/AppShell/SettingsWorkspace.jsx';
import { normalizeCustomizationConfig } from '../../src/core/customization/customizationDefaults.js';
import { normalizeGenerationSettings } from '../../src/core/presets/generationSettings.js';
import { writeExtensionPromptOverride } from '../../src/core/presets/extensionPromptOverrides.js';
import '../../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.css';

export function PromptsPageFixture() {
  const [generationSettings, setGenerationSettings] = useState(() => normalizeGenerationSettings());
  const patchGenerationSettings = (patch) => setGenerationSettings((previous) => ({ ...previous, ...patch }));
  const [doc, setDoc] = useState(() => ({ data: {}, orderedPrompts: Array.from({ length: new URLSearchParams(location.search).has('short') ? 1 : 45 }, (_, index) => ({
    identifier: `prompt-${index}`, name: `Prompt ${index + 1}`, content: 'Fixture instructions', role: 'system', enabled: true,
  })), unlinkedPrompts: [{ identifier: 'removed', name: 'Removed prompt', content: 'Restored instructions', role: 'user', enabled: true }] }));
  const [selection, setSelection] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savedDoc, setSavedDoc] = useState(doc);
  return <div className="bb-tome" style={{ width: 'min(460px, 100vw)', height: '100dvh' }}>
    <button onClick={() => setSettingsOpen(true)}>Open application settings</button>
    <button onClick={() => {
      const next = { ...doc, data: {}, name: 'Other preset' };
      setDoc(next); setSavedDoc(next);
    }}>Switch fixture preset</button>
    <OverlayScrollArea className="bb-tome__body-wrap" viewportClassName="bb-tome__body" aria-label="Prompts page scroll">
      <ViewTransitionStage viewKey="aiconfig" fill>
        <PresetVaultInspector openaiPresets={[{ name: 'Fixture preset' }]} activePresets={{ openai: 'Fixture preset' }}
          activeOpenaiDoc={doc} onChangeOpenaiDoc={setDoc} onSaveOpenaiDoc={() => setSavedDoc(doc)}
          generationSettings={generationSettings} onPatchGenerationSettings={patchGenerationSettings}
          isPresetDirty={JSON.stringify(doc) !== JSON.stringify(savedDoc)}
          activeModelMeta={{ modelId: 'gpt-4o', protocol: 'openai' }}
          promptTokenContext={new URLSearchParams(location.search).has('extensions') ? {
            extensionPromptContributions: [{ pluginId: 'example.memory', id: 'rules', source: 'plugin:example.memory/rules',
              content: 'Generated extension instructions', role: 'system', position: 'before-history' }],
            extensionPromptData: doc.data, extensionPromptMetadata: { 'example.memory': { name: 'Memory', icon: 'bookOpen' } },
            onSaveExtensionPrompt: (prompt) => setDoc((previous) => ({ ...previous, data: { ...previous.data,
              extension_prompt_overrides: writeExtensionPromptOverride(previous.data, prompt.identifier, { enabled: prompt.enabled }),
            } })),
          } : null}
          editingPromptSelection={selection} onChangeEditingPromptSelection={setSelection} />
      </ViewTransitionStage>
    </OverlayScrollArea>
    <output hidden aria-label="Prompt fixture document">{JSON.stringify(doc)}</output>
    <output hidden aria-label="Global generation settings">{JSON.stringify(generationSettings)}</output>
    <output hidden aria-label="Prompt fixture selection">{JSON.stringify(selection)}</output>
    <output hidden aria-label="Saved prompt preset">{JSON.stringify(savedDoc)}</output>
    <SettingsWorkspace modal open={settingsOpen} onClose={() => setSettingsOpen(false)}
      customization={{ config: normalizeCustomizationConfig() }}
      promptsProps={{ apiHub: { activeModelMeta: { modelId: 'gpt-4o', protocol: 'openai' } }, presets: {
        generationSettings, handlePatchGenerationSettings: patchGenerationSettings,
        activeOpenaiDoc: new URLSearchParams(location.search).has('empty') ? null : doc,
        setActiveOpenaiDoc: setDoc, activePresets: { openai: 'Fixture preset' },
        isCurrentPresetDirty: JSON.stringify(doc) !== JSON.stringify(savedDoc),
        handleSavePresetDoc: (_category, nextDoc) => setSavedDoc(nextDoc),
      } }} />
  </div>;
}