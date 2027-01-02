import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useChatWorkspace } from '../../src/features/chat/useChatWorkspace.js';
import { ChatViewport } from '../../src/features/chat/ChatViewport.jsx';
import { useCharacterWorkspace } from '../../src/features/characters/useCharacterWorkspace.js';
import { createPluginHost } from '../../src/core/plugins/host.js';
import { PluginStatusProbe } from './pluginStatusFixture.jsx';
import { PluginCommandProbe } from './pluginCommandFixture.jsx';
import { PluginSandboxOwnerProbe } from './pluginSandboxFixture.jsx';

const noop = () => {};
const guard = (action) => action();
const empty = () => '';
const card = { id: 'Fixture.json', avatar: 'Fixture.json', name: 'Fixture', first_mes: 'Greeting', description: 'Saved description', extensions: {} };
const cards = [card];
const groups = [];

function PluginContextProbe({ port }) {
  const hostRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [result, setResult] = useState(null);
  const [pending, setPending] = useState(false);
  const [lifecycle, setLifecycle] = useState(null);
  const [notifications, setNotifications] = useState(0);
  useEffect(() => {
    let mounted = true;
    const state = { host: null, api: null, events: null, unsubscribe: null, release: null, paused: false,
      activations: 0, disposed: 0 };
    const host = createPluginHost({ chatContext: { getSelection: port.getSelection,
      subscribe: port.subscribe,
      readStatus(options) {
        const status = port.readStatus(options);
        if (!state.paused) return status;
        return new Promise((resolve) => { state.release = () => resolve(status); });
      },
    } });
    state.host = host;
    // The probe can activate without read access; granting its optional read is a synthetic host decision.
    host.register({ manifestVersion: 1, id: 'fixture.workspace', name: 'Workspace', version: '1.0.0',
      api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: [], optional: ['context.chat.read'] } },
    { activate(context) {
      state.api = context.context; state.activations += 1;
      state.events = context.events;
      context.onDispose(() => { state.disposed += 1; });
    } });
    hostRef.current = state;
    void host.enable('fixture.workspace').then((snapshot) => {
      if (mounted) { setReady(true); setLifecycle({ ...snapshot, activations: state.activations, disposed: state.disposed }); }
    }, (error) => { if (mounted) setResult(error.toJSON()); });
    return () => {
      mounted = false; state.release?.(); hostRef.current = null;
      void host.shutdown();
    };
  }, [port]);
  const read = async (paused) => {
    const state = hostRef.current;
    state.paused = paused;
    setPending(true);
    try { setResult(await state.api.getSelectedChat()); }
    catch (error) { setResult(error.toJSON()); }
    finally { setPending(false); }
  };
  const manage = async (operation) => {
    const state = hostRef.current;
    try {
      const snapshot = await state.host[operation]('fixture.workspace');
      setLifecycle({ ...snapshot, activations: state.activations, disposed: state.disposed });
    } catch (error) { setResult(error.toJSON()); }
  };
  const subscribe = () => {
    const state = hostRef.current;
    state.unsubscribe?.();
    try { state.unsubscribe = state.events.subscribeSelectedChat(() => {
      if (hostRef.current === state) setNotifications((value) => value + 1);
    }); } catch (error) { setResult(error.toJSON()); }
  };
  return <section aria-label="Plugin context probe">
    <button disabled={!ready || pending} onClick={() => hostRef.current.host.setGrants('fixture.workspace', ['context.chat.read'])}>Grant workspace plugin</button>
    <button disabled={!ready} onClick={() => hostRef.current.host.revoke('fixture.workspace')}>Revoke workspace plugin</button>
    <button disabled={!ready} onClick={() => manage('enable')}>Enable workspace plugin</button>
    <button disabled={!ready} onClick={() => manage('disable')}>Disable workspace plugin</button>
    <button disabled={!ready} onClick={subscribe}>Subscribe workspace plugin context</button>
    <button disabled={!ready} onClick={() => hostRef.current.unsubscribe?.()}>Unsubscribe workspace plugin context</button>
    <button disabled={!ready || pending} onClick={() => read(false)}>Read workspace plugin context</button>
    <button disabled={!ready || pending} onClick={() => read(true)}>Pause workspace plugin read</button>
    <button onClick={() => hostRef.current.release?.()}>Release workspace plugin read</button>
    <output aria-label="Plugin context result">{JSON.stringify(result)}</output>
    <output aria-label="Plugin context pending">{String(pending)}</output>
    <output aria-label="Plugin lifecycle result">{JSON.stringify(lifecycle)}</output>
    <output aria-label="Plugin context notifications">{String(notifications)}</output>
  </section>;
}

export function ChatWorkspaceFixture({ withPlugin = false, withStatusExample = false, withCommandExample = false, withSandbox = false, withPreviousChat = false }) {
  const [statusMounted, setStatusMounted] = useState(withStatusExample);
  const [selected, setSelected] = useState('Fixture.json');
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const [full, setFull] = useState(null);
  const [hub, setHub] = useState({});
  const [intro, setIntro] = useState(0);
  const [events, setEvents] = useState([]);
  const [toasts, setToasts] = useState([]);
  const pushToast = useCallback((toast) => setToasts((previous) => [...previous, toast]), []);
  const personaHint = useRef({});
  const scroll = useRef(null);
  const chat = useChatWorkspace({
    isMobile: false, cards, groups, selectedCardId: selected, selectedCardIdRef: selectedRef,
    hasActiveCharacter: Boolean(selected), activeCharacter: card, activeCardFull: full,
    matchedActiveCardFull: full, activeIntroIdx: intro, setActiveIntroIdx: setIntro,
    commitLoadedActiveCard: setFull, patchCardChatSummary: noop, handleDeleteCard: noop,
    setCardSaveStatus: noop, personaName: 'User', activePersonaAvatar: '',
    sessionPersonaHintRef: personaHint, syncSessionPersona: noop, activeOpenaiDoc: null,
    apiHubState: hub, setApiHubState: setHub, setTimelinesOpen: noop,
    setEditingPromptSelection: noop, setEditingIntroTarget: noop, setEditingLoreTarget: noop,
    setCreateCharacterModalOpen: noop, setPersonaModalOpen: noop, setSheetExpanded: noop,
    setLeftOpen: noop, setRightOpen: noop, setLeftTab: noop, setRightTab: noop,
    consumeRestoredChatFile: empty, recordSessionPointer: noop, forgetDeletedCharacterChats: noop,
    finishBootSplash: noop, runWithWorkspaceUnsavedGuard: guard, scrollToChatBottom: noop,
    pushToast,
  });
  const last = chat.messages.at(-1);
  return <section aria-label="Chat workspace">
    {withPreviousChat && <>
      <button onClick={() => chat.handleCreateNewChat()}>New Chat</button>
      <button onClick={() => chat.stableHandleGenerateSwipe(chat.messages[0])}>Generate unsaved intro</button>
      <div style={{ height: 650, display: 'flex' }}>
        <ChatViewport
          timelineAvatar={selected}
          characterName="Fixture"
          lowGpu
          messages={chat.messages}
          activeChatFile={chat.activeChatFile}
          chatMetaStats={chat.chatMetaStats}
          loadingChat={chat.loadingChat}
          hasUserMessages={chat.effectiveHasUserMessages}
          previousChatReturn={chat.previousChatReturn}
          onReturnToPreviousChat={chat.handleReturnToPreviousChat}
          onSendMessage={chat.stableHandleSend}
          onSwipeMessage={chat.stableHandleSwipeMessage}
          onGenerateSwipe={chat.stableHandleGenerateSwipe}
          isGenerating={chat.isGenerating}
        />
      </div>
    </>}
    {withPlugin && <PluginContextProbe port={chat.pluginContext} />}
    {withCommandExample && <PluginCommandProbe port={chat.pluginContext} />}
    {withSandbox && <PluginSandboxOwnerProbe port={chat.pluginContext} />}
    {statusMounted && <PluginStatusProbe port={chat.pluginContext} />}
    {withStatusExample && <button onClick={() => setStatusMounted(false)}>Unmount status example</button>}
    <button onClick={() => chat.handleSelectChatFromList('first.jsonl')}>Select first workspace chat</button>
    <button onClick={() => chat.handleSelectChatFromList('second.jsonl')}>Select second workspace chat</button>
    <button onClick={() => setSelected('Other.json')}>Select other workspace character</button>
    <button onClick={() => setSelected('c1')}>Select demo workspace character</button>
    <button onClick={() => setSelected('Fixture.json')}>Restore workspace character</button>
    <button onClick={() => chat.resetActiveCardChatSession()}>Reset workspace chat session</button>
    <button onClick={() => { chat.resetActiveCardChatSession(); setSelected(''); }}>Clear workspace selection</button>
    <button onClick={() => chat.stableHandleSaveEditedMessage(last.index, 'Edited answer')}>Edit workspace answer</button>
    <button onClick={() => chat.stableHandleSwipeMessage(last, 1)}>Swipe workspace answer</button>
    <button onClick={() => chat.stableHandleDeleteMessage(last.index)}>Delete workspace answer</button>
    <button onClick={() => chat.handleManageMessageCheckpoint({ messageIndex: last.index, label: 'Saved checkpoint' })}>Save workspace checkpoint</button>
    <button onClick={() => chat.stableHandleSend({ text: '' })}>Generate workspace reply</button>
    <button onClick={chat.handleStopGeneration}>Stop workspace generation</button>
    <button onClick={() => toasts.at(-1)?.onAction?.()}>Retry workspace generation</button>
    <button onClick={() => chat.handleLoadOlderMessages({ onBeforeCommit: () => {
      const element = scroll.current;
      const before = element.scrollHeight;
      const top = element.scrollTop;
      requestAnimationFrame(() => { element.scrollTop = top + element.scrollHeight - before; });
      setEvents((previous) => [...previous, 'before-prepend']);
    } })}>Prepend workspace history</button>
    <div ref={scroll} data-testid="workspace-scroll" style={{ height: 160, overflow: 'auto' }}>
      {chat.messages.map((message) => <p key={message.id} data-message-index={message.index} style={{ height: 40, margin: 0 }}>{message.text}</p>)}
    </div>
    <output aria-label="Workspace file">{chat.activeChatFile}</output>
    <output aria-label="Workspace messages">{JSON.stringify(chat.messages)}</output>
    <output aria-label="Workspace loading">{String(chat.loadingChat)}</output>
    <output aria-label="Workspace generating">{String(chat.isGenerating)}</output>
    <output aria-label="Workspace events">{JSON.stringify(events)}</output>
    <output aria-label="Workspace notices">{JSON.stringify(toasts)}</output>
  </section>;
}

export function CharacterWorkspaceFixture() {
  const [guardCalls, setGuardCalls] = useState(0);
  const bridge = useRef({ activeKind: null });
  const character = useCharacterWorkspace({ isMobile: false, sheetExpanded: false,
    setSheetExpanded: noop, setLeftOpen: noop, setRightOpen: noop, setLeftTab: noop,
    setRightTab: noop, setTimelinesOpen: noop, setEditingPromptSelection: noop,
    setPersonaModalOpen: noop, consumeRestoredCardAvatar: empty, retireRestorePointers: noop,
    recordSessionPointer: noop, forgetDeletedCharactersSession: noop,
    runWithWorkspaceUnsavedGuard: (action) => { setGuardCalls((count) => count + 1); action(); },
    workspaceGuardBridgeRef: bridge, onPersonasLoaded: noop, pushToast: noop,
  });
  bridge.current.isCardDirty = character.isActiveCardDirty;
  return <section aria-label="Character workspace">
    <button onClick={async () => { await character.loadCardsAndPersonas(); character.commitLoadedActiveCard(card); }}>Load workspace card</button>
    <button onClick={() => character.setActiveCardFull((previous) => ({ ...previous, description: 'Unsaved description' }))}>Dirty workspace card</button>
    <button onClick={() => character.handleChangePrimaryWorld('New World')}>Bind workspace lore</button>
    <button onClick={character.handleDiscardCardChanges}>Discard workspace draft</button>
    <button onClick={() => character.handleSelectCard('Other.json')}>Navigate workspace card</button>
    <output aria-label="Character dirty">{String(character.isActiveCardDirty)}</output>
    <output aria-label="Character draft">{JSON.stringify(character.activeCardFull)}</output>
    <output aria-label="Character baseline">{character.cleanCardSnapshot}</output>
    <output aria-label="Character guard calls">{guardCalls}</output>
  </section>;
}
