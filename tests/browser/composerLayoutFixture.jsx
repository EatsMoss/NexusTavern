import React, { useState } from 'react';
import { ChatComposer } from '../../src/features/chat/ChatComposer.jsx';
import '../../src/features/chat/ChatViewport.css';

const connections = [{ id: 'proxy', name: 'Proxy', type: 'custom', models: ['fixture-model'] }];

export function ComposerLayoutFixture() {
  const [generating, setGenerating] = useState(false);
  const [sent, setSent] = useState([]);
  return <main className="bb-chat-viewport" style={{ width: '100%', height: '100dvh' }}>
    <ChatComposer characterName="Fixture" personaName="User" hubConnections={connections}
      activeProviderId="proxy" activeModelId="fixture-model" isGenerating={generating}
      onSendMessage={async (message) => {
        setSent((previous) => [...previous, message]);
        setGenerating(true);
        return { ok: true };
      }} onStopGeneration={() => setGenerating(false)} />
    <output aria-label="Sent messages">{JSON.stringify(sent)}</output>
  </main>;
}