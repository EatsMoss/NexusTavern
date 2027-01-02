import React, { useEffect, useState } from 'react';
import { ModelIcon } from '../../src/ui/atoms/ModelIcon/ModelIcon.jsx';
import { ConnectionModelPicker } from '../../src/ui/molecules/ConnectionModelPicker/ConnectionModelPicker.jsx';
import { startModelIconUpdates } from '../../src/core/models/modelIconRuntime.js';

export function ModelIconsFixture() {
  const largeCatalog = new URLSearchParams(window.location.search).has('large');
  const [pane, setPane] = useState(null);
  const [selected, setSelected] = useState('');
  useEffect(() => { startModelIconUpdates(); }, []);
  return <main>
    {['gemini-3-pro', 'claude-sonnet-4', 'qwen3-235b', 'kimi-k2', 'unknown-model', 'newbrand-v1'].map((model) =>
      <div key={model} aria-label={model} style={{ color: 'var(--md-sys-color-on-surface)' }}><ModelIcon model={model} size={24} />{model}</div>)}
    <div aria-label="duplicate Gemini"><ModelIcon model="gemini-3-pro" /></div>
    <button onClick={startModelIconUpdates}>Start again</button>
    <button onClick={() => setPane('model')}>Open models</button>
    <output aria-label="Selected model">{selected}</output>
    <ConnectionModelPicker hideTrigger openPane={pane} onOpenPaneChange={setPane}
      activeConnectionId="fixture" activeModelId="gemini-3-pro"
      onSelectConnection={(_connection, model) => setSelected(model)}
      connections={[{ id: 'fixture', name: 'Fixture', type: 'custom', models: [
        { id: 'gemini-3-pro', name: 'Gemini', starred: true },
        { id: 'claude-sonnet-4', name: 'Claude' }, { id: 'qwen3-235b', name: 'Qwen' },
        { id: 'unknown-model', name: 'Unknown' },
        ...(largeCatalog ? Array.from({ length: 3000 }, (_, index) => ({ id: `catalog-${index}`, name: `Catalog model ${index}` })) : []),
      ], modelGroups: [{ id: 'group', name: 'Grouped', members: ['qwen3-235b'] }] },
      { id: 'other', name: 'Other', type: 'custom', models: [{ id: 'gemini-2.5-flash', name: 'Other Gemini' }] }]} />
  </main>;
}