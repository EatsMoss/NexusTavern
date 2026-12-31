import React, { useState } from 'react';
import { PromptsWorkspace } from '../../src/app/AppShell/PromptsWorkspace.jsx';
import { applyEditedPromptToOrdered, applyEditedGroupToOrdered } from '../../src/core/presets/promptGroupsModel.js';

const initialDoc = { data: { temperature: 0.8, openai_max_tokens: 300, openai_max_context: 8192 },
  orderedPrompts: [
    { identifier: 'first', name: 'First instructions', role: 'system', content: 'First section text', enabled: true },
    { identifier: 'second', name: 'Second instructions', role: 'user', content: 'Second section text', enabled: true },
    { identifier: 'chatHistory', name: 'Chat History', marker: true, enabled: true },
    { identifier: 'last', name: 'Last instructions', role: 'system', content: 'Last section text\n'.repeat(40), enabled: true },
  ], unlinkedPrompts: [] };

export function PromptsWorkspaceFixture() {
  const [doc, setDoc] = useState(initialDoc);
  const [selection, setSelection] = useState(null);
  const [name, setName] = useState('Fixture preset');
  const [open, setOpen] = useState(true);
  const [saved, setSaved] = useState(null);
  const [imports, setImports] = useState(0);
  const presets = {
    activeOpenaiDoc: doc, setActiveOpenaiDoc: setDoc, activePresets: { openai: name },
    openaiPresets: [{ name: 'Fixture preset' }, { name: 'Other preset' }],
    presetCategoryMeta: { openai: {} }, editingPromptSelection: selection,
    handleChangeEditingPromptSelection: setSelection,
    handleSaveEditedPromptInDoc: (prompt) => setDoc((current) => ({ ...current, orderedPrompts: applyEditedPromptToOrdered(current.orderedPrompts, prompt) })),
    handleSaveEditedGroupInDoc: (group) => setDoc((current) => ({ ...current, orderedPrompts: applyEditedGroupToOrdered(current.orderedPrompts, group) })),
    handleSelectPreset: (_category, nextName) => { setName(nextName); setSelection(null); },
    handleSavePresetDoc: (_category, value) => setSaved(value),
    handleImportPresetFiles: (_category, files) => setImports(files.length),
  };
  return <>
    <output aria-label="Current prompt document">{JSON.stringify(doc)}</output>
    <output aria-label="Saved prompt document">{JSON.stringify(saved)}</output>
    <output aria-label="Imported presets">{imports}</output>
    <PromptsWorkspace open={open} onClose={() => setOpen(false)} presets={presets}
      characterWs={{ cards: [], activeCharacter: {}, hasActiveCharacter: false }} apiHub={{ apiHubState: { connections: [] } }} />
  </>;
}