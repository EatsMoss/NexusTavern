import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { WorkspaceErrorBoundary } from '../../src/ui/organisms/WorkspaceErrorBoundary/WorkspaceErrorBoundary.jsx';
import { ChatComposer } from '../../src/features/chat/ChatComposer.jsx';
import { useChatStreaming } from '../../src/features/chat/useChatStreaming.js';
import { MessageDecorator } from '../../src/ui/molecules/MessageDecorator/MessageDecorator.jsx';
import { OverlayScrollArea } from '../../src/ui/atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { ChatWorkspaceFixture, CharacterWorkspaceFixture } from './workspaceFixture.jsx';
import '../../src/styles/base.css';
import { DevHost } from '../../tools/plugin-sdk/dev/browser.jsx';
import { PluginManagerFixture } from './pluginManagerFixture.jsx';
import { PluginPackageFixture } from './pluginPackageFixture.jsx';
import { PluginContributionsFixture } from './pluginContributionsFixture.jsx';
import { StaleTabFixture } from './staleTabFixture.jsx';
import { PluginModelPickerFixture } from './pluginModelPickerFixture.jsx';

function Editor() {
  const [draft, setDraft] = useState('');
  const [failed, setFailed] = useState(false);
  if (failed) throw new Error('Synthetic editor failure');
  return <section><label>Editor draft<input aria-label="Editor draft" value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
    <button onClick={() => setFailed(true)}>Break editor</button></section>;
}

function Harness() {
  const [neighbor, setNeighbor] = useState(0);
  const [sent, setSent] = useState([]);
  const [composer, setComposer] = useState(0);
  return <main style={{ maxWidth: 900, margin: '20px auto' }}>
    <button onClick={() => setNeighbor((count) => count + 1)}>Other area {neighbor}</button>
    <WorkspaceErrorBoundary label="Editor"><Editor /></WorkspaceErrorBoundary>
    <button onClick={() => setComposer((value) => value + 1)}>Remount composer</button>
    <ChatComposer key={composer} characterName="Fixture" onSendMessage={async (text) => { setSent((previous) => [...previous, text]); return { ok: true }; }} />
    <output aria-label="Sent messages">{JSON.stringify(sent)}</output>
    <StreamingFixture />
    <section aria-label="HTML message"><MessageDecorator text={'<style>.fixture-rich { color: rgb(1, 90, 120); }</style><div class="fixture-rich">Safe rich text</div><details><summary>Details</summary>Expanded details</details><script>window.__injected=true</script><img src="/missing.png" onerror="window.__injected=true">'} /></section>
    <OverlayScrollArea style={{ height: 160 }} viewportClassName="fixture-scroll">
      {Array.from({ length: 60 }, (_, index) => <p key={index}>Scrollable line {index + 1}</p>)}
    </OverlayScrollArea>
  </main>;
}

function StreamingFixture() {
  const [card, setCard] = useState('fixture-card');
  const [file, setFile] = useState('first.jsonl');
  const [messages, setMessages] = useState([]);
  const [hub, setHub] = useState({});
  const [, setStats] = useState({});
  const [, setFiles] = useState([]);
  const streaming = useChatStreaming({ selectedCardId: card, activeChatFile: file,
    activeCharacterName: 'Fixture', activeCardFull: null, messages, activeOpenaiDoc: null,
    apiHubState: hub, setApiHubState: setHub, setMessages, setChatMetaStats: setStats, setChatFiles: setFiles,
    mapServerMsgToUi: (message) => ({ id: 'saved', text: message.mes }), openChatFileWindow: async () => {} });
  return <section aria-label="Streaming fixture">
    <button onClick={() => streaming.startGenerationStream()}>Start fixture generation</button>
    <button onClick={() => { setFile('second.jsonl'); setMessages([{ id: 'second', text: 'Second chat' }]); }}>Switch fixture chat</button>
    <button onClick={() => { setCard(''); setFile(''); setMessages([]); }}>Clear fixture selection</button>
    <button onClick={() => { setFile('fresh.jsonl'); setMessages([]); void streaming.startGenerationStream({ targetFile: 'fresh.jsonl' }); }}>Create fixture chat and generate</button>
    <button onClick={() => streaming.retryLastGeneration()}>Retry fixture generation</button>
    <output aria-label="Fixture chat">{file}</output>
    <output aria-label="Fixture messages">{JSON.stringify(messages)}</output>
    <output aria-label="Fixture generating">{String(streaming.isGenerating)}</output>
    <output aria-label="Fixture generation error">{streaming.generationError}</output>
  </section>;
}

const fixture = new URLSearchParams(location.search).get('fixture');
createRoot(document.getElementById('root')).render(['chat', 'plugin-chat', 'plugin-status', 'plugin-command', 'plugin-sandbox'].includes(fixture)
  ? <ChatWorkspaceFixture withPlugin={fixture === 'plugin-chat'} withStatusExample={fixture === 'plugin-status'} withCommandExample={fixture === 'plugin-command'} withSandbox={fixture === 'plugin-sandbox'} />
  : fixture === 'character' ? <CharacterWorkspaceFixture /> : fixture === 'plugin-document' ? <DevHost />
    : fixture === 'plugin-packages' ? <React.StrictMode><PluginPackageFixture /></React.StrictMode>
    : fixture === 'plugin-manager' ? <React.StrictMode><PluginManagerFixture /></React.StrictMode>
      : fixture === 'plugin-contributions' ? <React.StrictMode><PluginContributionsFixture /></React.StrictMode>
         : fixture === 'plugin-model-picker' ? <PluginModelPickerFixture />
           : fixture === 'stale-tab' ? <React.StrictMode><StaleTabFixture /></React.StrictMode> : <Harness />);
