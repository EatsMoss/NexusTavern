import React, { useCallback, useRef, useState } from 'react';
import { useChatWorkspace } from '../../src/features/chat/useChatWorkspace.js';
import { useCharacterWorkspace } from '../../src/features/characters/useCharacterWorkspace.js';

const noop = () => {};
const guard = (action) => action();
const empty = () => '';
const card = { id: 'Fixture.json', avatar: 'Fixture.json', name: 'Fixture', first_mes: 'Greeting', description: 'Saved description', extensions: {} };
const cards = [card];
const groups = [];

export function ChatWorkspaceFixture() {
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
    <button onClick={() => chat.handleSelectChatFromList('second.jsonl')}>Select second workspace chat</button>
    <button onClick={() => { chat.resetActiveCardChatSession(); setSelected(''); }}>Clear workspace selection</button>
    <button onClick={() => chat.stableHandleSaveEditedMessage(last.index, 'Edited answer')}>Edit workspace answer</button>
    <button onClick={() => chat.stableHandleSwipeMessage(last, 1)}>Swipe workspace answer</button>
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