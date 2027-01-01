import React, { useState } from 'react';
import { ChatComposer } from '../../src/features/chat/ChatComposer.jsx';
import { PromptsSettingsContent } from '../../src/app/AppShell/PromptsSettingsContent.jsx';
import '../../src/features/chat/ChatViewport.css';

const connections = [{ id: 'proxy', name: 'Proxy', type: 'custom', models: ['fixture-model'] }];

export function ComposerLayoutFixture() {
  const [generating, setGenerating] = useState(false);
  const [sent, setSent] = useState([]);
  const [settings, setSettings] = useState({ temperature: 0.73, openai_max_context: 16384, openai_max_tokens: 1000 });
  const [applicationSettingsOpen, setApplicationSettingsOpen] = useState(false);
  const patchSettings = (patch) => setSettings((previous) => ({ ...previous, ...patch }));
  return <main className="bb-chat-viewport" style={{ width: '100%', height: '100dvh' }}>
    <div style={{ flex: 1, minHeight: 0 }} aria-hidden="true" />
    <ChatComposer characterName="Fixture" personaName="User" hubConnections={connections}
      activeProviderId="proxy" activeModelId="fixture-model" isGenerating={generating}
      generationSettings={settings} onPatchGenerationSettings={patchSettings}
      activeModelMeta={{ modelId: 'gpt-4o', protocol: 'openai' }}
      onSendMessage={async (message) => {
        setSent((previous) => [...previous, message]);
        setGenerating(true);
        return { ok: true };
      }} onStopGeneration={() => setGenerating(false)} />
    <output aria-label="Sent messages">{JSON.stringify(sent)}</output>
    <output aria-label="Saved generation settings">{JSON.stringify(settings)}</output>
    <button type="button" onClick={() => setApplicationSettingsOpen((open) => !open)}>Application prompt settings</button>
    {applicationSettingsOpen && <section aria-label="Application prompt settings" style={{ overflow: 'auto', maxHeight: '70vh' }}>
      <PromptsSettingsContent presets={{ generationSettings: settings, handlePatchGenerationSettings: patchSettings }}
        activeModelMeta={{ modelId: 'gpt-4o', protocol: 'openai' }} />
    </section>}
  </main>;
}