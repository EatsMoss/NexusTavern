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
import { resolveWebSearchMode } from '../../src/core/tools/webMode.js';
import { SliderFixture } from './sliderFixture.jsx';
import { JournalRetrievalFixture } from './journalRetrievalFixture.jsx';
import { PromptsPageFixture } from './promptsPageFixture.jsx';
import { CompactCardsFixture } from './compactCardsFixture.jsx';
import { ComposerLayoutFixture } from './composerLayoutFixture.jsx';
import { ModelIconsFixture } from './modelIconsFixture.jsx';
import { TimelineStartFixture } from './timelineStartFixture.jsx';
import { MessageOpacityFixture } from './messageOpacityFixture.jsx';
import { TopBarChatPopoverFixture } from './topBarChatPopoverFixture.jsx';
import { TopBarNavigationFixture } from './topBarNavigationFixture.jsx';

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
    {messages.map((message) => <MessageDecorator key={message.id} text={message.text} reasoning={message.reasoning}
      webFetchActions={message.webFetchActions} isStreaming={message.isStreaming}
      streamPhase={message.streamPhase} streamStatus={message.streamStatus} streamStalled={message.streamStalled} />)}
  </section>;
}

function WebFetchFixture() {
  const [data, setData] = useState({ enable_web_search: false });
  const [toolsEnabled, setToolsEnabled] = useState(true);
  const [actions, setActions] = useState([]);
  const [finished, setFinished] = useState(false);
  return <main>
    <ChatComposer characterName="Fixture" webSearchMode={resolveWebSearchMode(data)}
      toolsEnabled={toolsEnabled} toolsDisabled={false} onToggleTools={() => setToolsEnabled((previous) => !previous)}
      onPatchOpenaiData={(patch) => setData((previous) => ({ ...previous, ...patch }))} />
    <output aria-label="Web mode data">{JSON.stringify(data)}</output>
    <button onClick={() => setActions([{ callId: 'one', status: 'reading', url: 'https://example.org/source' }])}>Read fixture source</button>
    <button onClick={() => setActions((previous) => [...previous.map((action) => ({ ...action, status: 'success' })), { callId: 'two', status: 'reading', url: 'https://ru.wikipedia.org/wiki/Test' }])}>Read next fixture source</button>
    <button onClick={() => setActions([{ callId: 'one', status: 'success', url: 'https://example.org/source', title: 'Fixture source', truncated: true }])}>Finish fixture source</button>
    <button onClick={() => setActions([{ callId: 'one', status: 'success', url: 'https://example.org/source' }])}>Finish untitled fixture source</button>
    <button onClick={() => setActions([{ callId: 'one', status: 'failed', message: 'Unable to read this page.' }])}>Fail fixture source</button>
    <button onClick={() => setFinished(true)}>Finish fixture generation</button>
    <MessageDecorator text={new URLSearchParams(location.search).get('body') || ''} webFetchActions={actions}
      reasoning={new URLSearchParams(location.search).get('thoughts') || ''}
      isStreaming={!finished && (new URLSearchParams(location.search).get('stream') === 'true' || actions.some((action) => action.status === 'reading'))} streamPhase="generating" streamStalled />
  </main>;
}

const fixture = new URLSearchParams(location.search).get('fixture');
createRoot(document.getElementById('root')).render(fixture === 'message-opacity' ? <MessageOpacityFixture /> : fixture === 'timeline-start' ? <TimelineStartFixture /> : fixture === 'previous-chat' ? <ChatWorkspaceFixture withPreviousChat /> : fixture === 'model-icons' ? <ModelIconsFixture /> : ['chat', 'plugin-chat', 'plugin-status', 'plugin-command', 'plugin-sandbox'].includes(fixture)
  ? <ChatWorkspaceFixture withPlugin={fixture === 'plugin-chat'} withStatusExample={fixture === 'plugin-status'} withCommandExample={fixture === 'plugin-command'} withSandbox={fixture === 'plugin-sandbox'} />
  : fixture === 'character' ? <CharacterWorkspaceFixture /> : fixture === 'plugin-document' ? <DevHost />
    : fixture === 'plugin-packages' ? <React.StrictMode><PluginPackageFixture /></React.StrictMode>
    : fixture === 'prompts-page' ? <React.StrictMode><PromptsPageFixture /></React.StrictMode>
    : fixture === 'compact-cards' ? <CompactCardsFixture />
    : fixture === 'composer-layout' ? <ComposerLayoutFixture />
    : fixture === 'topbar-chat-popover' ? <TopBarChatPopoverFixture />
    : fixture === 'topbar-navigation' ? <TopBarNavigationFixture />
    : fixture === 'plugin-manager' ? <React.StrictMode><PluginManagerFixture /></React.StrictMode>
      : fixture === 'plugin-contributions' ? <React.StrictMode><PluginContributionsFixture /></React.StrictMode>
         : fixture === 'plugin-model-picker' ? <PluginModelPickerFixture />
           : fixture === 'slider' ? <SliderFixture />
           : fixture === 'journal-retrieval' ? <JournalRetrievalFixture />
           : fixture === 'web-fetch' ? <WebFetchFixture />
             : fixture === 'stale-tab' ? <React.StrictMode><StaleTabFixture /></React.StrictMode> : <Harness />);
