import React, { useRef, useState } from 'react';
import { createSelectedChatNotifications } from '../../src/core/plugins/chatNotifications.js';
import { usePluginHost } from '../../src/app/AppShell/usePluginHost.js';
import { usePluginManager } from '../../src/app/AppShell/usePluginManager.js';
import { PluginsTomeContent } from '../../src/app/AppShell/PluginsTomeContent.jsx';
import { usePluginMessageActions } from '../../src/app/AppShell/usePluginMessageActions.js';
import { PluginGenerationTasks } from '../../src/app/AppShell/PluginGenerationTasks.jsx';
import { PluginConnectionTasks } from '../../src/app/AppShell/PluginConnectionTasks.jsx';
import { ChatMessageCard } from '../../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx';
import { createPluginMessageIdentity } from '../../src/core/plugins/messageIdentity.js';
import { PluginUiProvider } from '../../src/app/AppShell/PluginUiProvider.jsx';
import { PluginDocumentSurfaces } from '../../src/ui/molecules/PluginDocumentSurfaces/PluginDocumentSurfaces.jsx';
import { PluginUiSurfaces, PluginUiSlot } from '../../src/ui/molecules/PluginUiAttachments/PluginUiAttachments.jsx';
import { ChatComposer } from '../../src/features/chat/ChatComposer.jsx';
import { PluginButtons } from '../../src/ui/molecules/PluginButtons/PluginButtons.jsx';
import { NavigationRail } from '../../src/ui/organisms/NavigationRail/NavigationRail.jsx';
import { NavigationDrawer } from '../../src/ui/organisms/NavigationDrawer/NavigationDrawer.jsx';
import { MobileTopAppBar } from '../../src/ui/organisms/MobileTopAppBar/MobileTopAppBar.jsx';
import { TopBar } from '../../src/ui/organisms/TopBar/TopBar.jsx';
import { CharacterSheetHeader } from '../../src/features/characters/CharacterSheet/CharacterSheetHeader.jsx';
import { useChatComposerActions } from '../../src/features/chat/useChatComposerActions.js';

const port = { getSelection: () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }),
  readStatus: () => ({ loading: false, isGenerating: false }),
  subscribe: createSelectedChatNotifications().subscribe };

export function PluginPackageFixture() {
  const [messages, setMessages] = useState([{ id: 'ui-message', index: 0,
    text: new URLSearchParams(location.search).has('markdown') ? '**Selected source**\n\n- Native list item' : 'Selected source',
    sender: 'Fixture', swipeId: 0 }]);
  const [selection, setSelection] = useState(1);
  const [messageVisible, setMessageVisible] = useState(true);
  const [identity] = useState(createPluginMessageIdentity);
  const [context] = useState(() => ({ ...port, getSelection: () => context.currentSelection,
    currentSelection: { revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }, readMessage: identity.read }));
  context.currentSelection = { revision: selection, cardId: 'Fixture.json', chatFile: 'first.jsonl' };
  identity.update(messages, String(selection));
  const owner = usePluginHost(context); const manager = usePluginManager(owner);
  const actions = usePluginMessageActions(owner, context, messages);
  const [toast, setToast] = useState('');
  const [draft, setDraft] = useState(''); context.insertDraft = setDraft;
  const loadedSessionRef = useRef({ cardId: 'Fixture.json', chatFile: 'first.jsonl' });
  const selectedCardIdRef = useRef('Fixture.json'); const chatWindowSeqRef = useRef(1); chatWindowSeqRef.current = selection;
  const cardLoadSeqRef = useRef(1); const sessionPersonaHintRef = useRef(null);
  const [generationCount, setGenerationCount] = useState(0);
  const [injectionCount, setInjectionCount] = useState(0);
  const [sendError, setSendError] = useState('');
  const { handleSend } = useChatComposerActions({
    generation: { isGenerating: false, setGenerationError: setSendError,
      async runChatGenerationStream({ injectionTurn }) {
        injectionTurn?.assertCurrent();
        setInjectionCount(injectionTurn?.ids.length || 0); setGenerationCount((count) => count + 1);
      } },
    presentation: { isSwitchingCharacter: false },
    sessionState: { loadingChat: false, activeChatFile: 'first.jsonl', loadedSessionRef, chatWindowSeqRef, cardLoadSeqRef,
      setActiveChatFile() {}, setCommittedChatCardId() {}, setMessages, mapServerMsgToUi: (value) => ({ ...value, text: value.mes }),
      setActiveCheckpointId() {}, setChatMetaStats() {}, messages },
    libraryActions: {}, selectedCardId: 'Fixture.json', selectedCardIdRef, beforeSend: (input) => owner.interceptSend(input),
    activeIntroIdx: 0, recordSessionPointer() {}, personaName: 'User', activePersonaAvatar: '', sessionPersonaHintRef,
    patchCardChatSummary() {}, scrollToChatBottom() {},
  });
  return <PluginUiProvider owner={owner}><main style={{ maxWidth: 550, margin: 'auto', padding: 12 }}>
    <PluginUiSurfaces />
    <PluginDocumentSurfaces surfaces={['chat.header.hud', 'chat.sidebar', 'chat.drawer', 'chat.modal', 'chat.composer.bar']} />
    <PluginDocumentSurfaces surfaces={['chat.overlay']} />
    <PluginUiSlot slot="composer" />
    <PluginUiSlot slot="settings" />
    {new URLSearchParams(location.search).has('buttons') && <>
      {window.innerWidth < 768 ? <MobileTopAppBar title="Fixture chat" pluginChatActions /> : <TopBar />}
      {window.innerWidth < 768 ? <NavigationDrawer inline items={[{ id: 'native', label: 'Native destination', icon: 'home' }]}>
        <PluginButtons location="navigation.rail" presentation="drawer" />
      </NavigationDrawer> : <NavigationRail items={[{ id: 'native', label: 'Native destination', icon: 'home' }]} />}
      <CharacterSheetHeader card={{ name: 'Fixture' }} />
      <div style={{ position: 'relative', height: 100 }}><PluginButtons location="floating.fab" presentation="floating" /></div>
    </>}
    <output aria-label="Plugin draft">{draft}</output>
    <output aria-label="Last toast">{toast}</output>
    <output aria-label="Package connection">{String(manager.snapshot.connected)}</output>
    <output aria-label="Package states">{manager.snapshot.entries.map((item) => `${item.id}:${item.state}`).join(',')}</output>
    <output aria-label="Send generations">{generationCount}</output>
    <output aria-label="Send injection permits">{injectionCount}</output>
    <output aria-label="Send error">{sendError}</output>
    {new URLSearchParams(location.search).has('composer') && <ChatComposer onSendMessage={handleSend} />}
    <PluginGenerationTasks owner={owner} />
    <PluginConnectionTasks owner={owner} />
    <button onClick={() => setMessages((previous) => previous.map((message) => ({ ...message, text: 'Edited source' })))}>Edit selected source</button>
    <button onClick={() => setMessages((previous) => previous.map((message) => ({ ...message, swipeId: message.swipeId + 1 })))}>Switch selected variant</button>
    <button onClick={() => setSelection((previous) => previous + 1)}>Switch action chat</button>
    <button onClick={() => setMessageVisible((previous) => !previous)}>Toggle selected message</button>
    {new URLSearchParams(location.search).has('buttons') && <button onClick={() => setMessages((previous) =>
      previous.map((message) => ({ ...message, isStreaming: !message.isStreaming })))}>Toggle source streaming</button>}
    <output aria-label="Original source">{messages[0].text}</output>
    <output aria-label="Registered message actions">{actions?.list().map((action) => action.label).join(',')}</output>
    {messageVisible && <ChatMessageCard message={messages[0]} pluginMessageActions={actions} isLast />}
    <PluginsTomeContent pluginManager={manager} onNotifyToast={setToast}
      characterWs={{ activeCharacter: {}, hasActiveCharacter: false, cards: [] }} personasWs={{}} apiHub={{}} presets={{ activePresets: {} }} chat={{ messages: [] }}
      regexWorkspace={{ masterEnabled: false, activeScripts: [] }} messageRecap={{ config: { enabled: false } }}
      refusalCatcher={{ enabled: false, bannedPhrases: [] }} comfyWorkspace={{ config: { enabled: false } }} stImporter={{}} />
  </main></PluginUiProvider>;
}
