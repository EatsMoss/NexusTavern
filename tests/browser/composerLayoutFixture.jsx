import React, { useState } from 'react';
import { ChatComposer } from '../../src/features/chat/ChatComposer.jsx';
import { PromptsSettingsContent } from '../../src/app/AppShell/PromptsSettingsContent.jsx';
import { CharacterBindingBar } from '../../src/ui/molecules/CharacterBindingBar/CharacterBindingBar.jsx';
import { TopBar } from '../../src/ui/organisms/TopBar/TopBar.jsx';
import { buildPromptTokenBreakdown, latestLorebookTokens } from '../../src/core/presets/promptTokenBreakdown.js';
import '../../src/features/chat/ChatViewport.css';

const connections = [{ id: 'proxy', name: 'Proxy', type: 'custom', models: ['fixture-model'] }];

export function ComposerLayoutFixture() {
  const [generating, setGenerating] = useState(false);
  const [sent, setSent] = useState([]);
  const [settings, setSettings] = useState({ temperature: 0.73, openai_max_context: 16384, openai_max_tokens: 1000 });
  const [applicationSettingsOpen, setApplicationSettingsOpen] = useState(false);
  const [boundCharacters, setBoundCharacters] = useState([]);
  const [tokenMessages, setTokenMessages] = useState([{ isUser: false, worldInfoInfo: { tokens: 250 } }]);
  const tokenBreakdown = buildPromptTokenBreakdown(1500, 1200, latestLorebookTokens(tokenMessages));
  const portrait = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="32" height="40"%3E%3Crect width="32" height="40" fill="teal"/%3E%3C/svg%3E';
  const characters = [{ avatar: 'alice', name: 'Alice', thumbnailUrl: portrait }, { avatar: 'bob', name: 'Bob', thumbnailUrl: portrait, boundPresetName: 'Other preset' }];
  const patchSettings = (patch) => setSettings((previous) => ({ ...previous, ...patch }));
  return <main className="bb-chat-viewport" style={{ width: '100%', height: '100dvh' }}>
    {new URLSearchParams(globalThis.location.search).has('tokens') && <>
      <TopBar chatTitle="Token fixture" onToggleChatList={() => {}}
        promptTokens={tokenBreakdown.totalTokens} promptTokenBreakdown={tokenBreakdown} />
      <button onClick={() => setTokenMessages((previous) => [...previous, { isUser: false, worldInfoInfo: { tokens: 100 } }])}>Update lore token snapshot</button>
      <button onClick={() => setTokenMessages([])}>Clear token chat</button>
    </>}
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
    {new URLSearchParams(globalThis.location.search).has('bindings') && <div style={{ position: 'absolute', top: 20, left: 12, right: 12 }}>
      <CharacterBindingBar inline entityName="Fixture preset" linkedCharacters={boundCharacters}
        availableCharacters={characters} activeCharacter={characters[0]}
        onBindCharacter={(avatar) => setBoundCharacters((previous) => [...previous.filter((ch) => ch.avatar !== avatar), characters.find((ch) => ch.avatar === avatar)])}
        onUnbindCharacter={(avatar) => setBoundCharacters((previous) => previous.filter((ch) => ch.avatar !== avatar))} />
    </div>}
    {applicationSettingsOpen && <section aria-label="Application prompt settings" style={{ overflow: 'auto', maxHeight: '70vh' }}>
      <PromptsSettingsContent presets={{ generationSettings: settings, handlePatchGenerationSettings: patchSettings }}
        activeModelMeta={{ modelId: 'gpt-4o', protocol: 'openai' }} />
    </section>}
  </main>;
}