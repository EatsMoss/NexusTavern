import React, { useEffect, useRef, useState } from 'react';
import { TopBarChatPopover } from '../../src/features/groups/TopBarChatPopover.jsx';
import { TopBar } from '../../src/ui/organisms/TopBar/TopBar.jsx';
import { ChatRenameModal } from '../../src/ui/organisms/ChatRenameModal/ChatRenameModal.jsx';
import { useChatSessionState } from '../../src/features/chat/useChatSessionState.js';
import { useChatTimelines } from '../../src/features/chat/useChatTimelines.js';
import { LorebookRow } from '../../src/ui/molecules/LorebookCard/LorebookCard.jsx';

const noop = () => {};
const initialChats = [
  { fileName: 'original-branch.jsonl', customTitle: 'Evening adventure', messageCount: 24 },
  { fileName: 'other-branch.jsonl', customTitle: 'Other adventure', messageCount: 2 },
];
const portrait = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="32" height="32"%3E%3Crect width="32" height="32" fill="teal"/%3E%3C/svg%3E';
const cards = [
  { id: 'scenario.png', name: 'Tavern scenario', thumbnailUrl: portrait },
  { id: 'alice.png', name: 'Alice', thumbnailUrl: portrait },
  { id: 'bob.png', name: 'Bob', thumbnailUrl: portrait },
];
const worlds = [
  { name: 'Atlas', coverImage: portrait, entriesCount: 12, totalTokens: 1750, isGlobal: true, isPersonaBound: true },
  { name: 'Without cover', entriesCount: 1, totalTokens: 80 },
  { name: 'Empty book', entriesCount: 0, totalTokens: 0 },
  { name: 'A very long lorebook title that should stay inside the selector on a small mobile screen', coverImage: portrait, entriesCount: 1234, totalTokens: 98765 },
];

export function TopBarChatPopoverFixture() {
  const params = new URLSearchParams(globalThis.location.search);
  const isGroup = !params.has('solo');
  const [open, setOpen] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [personaOpens, setPersonaOpens] = useState(0);
  const [group, setGroup] = useState({
    id: 'fixture-group',
    name: 'Roster name',
    scenarioCard: params.has('empty-scenario') ? '' : 'scenario.png',
    members: ['alice.png'],
    disabledMembers: [],
    lorebook: params.has('unlisted-lorebook') ? 'Unlisted book' : params.has('lorebooks') ? 'Atlas' : '',
  });
  const selectedCardId = isGroup ? group.id : 'alice.png';
  const selectedCardIdRef = useRef(selectedCardId);
  const sessionState = useChatSessionState({ hasActiveCharacter: true, selectedCardId });
  const { setActiveChatFile, setChatFiles, setTimelineChats } = sessionState;
  useEffect(() => {
    setActiveChatFile('original-branch.jsonl');
    setChatFiles(initialChats);
    setTimelineChats(initialChats);
  }, [setActiveChatFile, setChatFiles, setTimelineChats]);
  const timelines = useChatTimelines({
    sessionState,
    selectedCardId,
    selectedCardIdRef,
    groups: isGroup ? [group] : [],
    generation: { isGenerating: false },
    window: { clearOlderPrefetch: noop, primeOlderMessagesPrefetch: noop },
    pushToast: (toast) => setToasts((previous) => [...previous, toast]),
  });
  const chatTitle = timelines.activeChatDisplayTitle;
  const participants = [
    { id: 'alice.png', name: 'Alice', avatarUrl: portrait },
    { id: 'persona', kind: 'persona', name: 'Morgan', avatarUrl: portrait },
  ];

  return (
    <main style={{ height: '100dvh' }}>
      <TopBar
        chatTitle={chatTitle}
        participants={participants}
        promptTokens={1750}
        chatPopoverOpen={open}
        onChatPopoverOpenChange={setOpen}
        chatPopoverTitle="Chat Info"
        chatPopoverWidth={432}
        showQrButton={false}
        isDemoCard
        chatPopoverContent={({ close }) => (
          <TopBarChatPopover
            isGroup={isGroup}
            chatTitle={chatTitle}
            chatFile="original-branch.jsonl"
            messageCount={24}
            promptTokens={1750}
            personaName="Morgan"
            personaAvatarUrl={params.has('no-portrait') ? null : portrait}
            onOpenPersona={() => setPersonaOpens((count) => count + 1)}
            activeChatWorld={params.has('no-chat-lorebook') ? '' : 'Atlas'}
            characterLorebook={params.has('bound-lorebook')
              ? params.has('unlisted-lorebook') ? 'Unlisted book' : params.has('long-lorebook') ? worlds[3].name : 'Atlas'
              : ''}
            canRenameChat={!params.has('read-only')}
            savingChatRename={sessionState.savingChatRename}
            onRenameChat={timelines.handleRenameChatBranch}
            onOpenChatsList={close}
            group={isGroup ? group : null}
            cards={cards}
            worlds={params.has('lorebooks') ? worlds : []}
            onUpdateGroup={(patch) => setGroup((previous) => ({ ...previous, ...patch }))}
            onClose={close}
          />
        )}
      />
      {sessionState.chatRenameDialog && (
        <ChatRenameModal
          open
          target={sessionState.chatRenameDialog}
          saving={sessionState.savingChatRename}
          onClose={() => sessionState.setChatRenameDialog(null)}
          onSave={timelines.handleSaveChatRename}
        />
      )}
      <output aria-label="Persona manager opens">{personaOpens}</output>
      <output aria-label="Roster name">{group.name}</output>
      <output aria-label="Group lorebook">{group.lorebook}</output>
      {params.has('lorebooks') && (
        <section aria-label="Worlds reference card"><LorebookRow book={worlds[0]} /></section>
      )}
      <output aria-label="Chat catalog">{JSON.stringify(sessionState.chatFiles)}</output>
      <output aria-label="Timeline chats">{JSON.stringify(sessionState.timelineChats)}</output>
      <output aria-label="Rename saving">{String(sessionState.savingChatRename)}</output>
      <output aria-label="Rename toasts">{JSON.stringify(toasts)}</output>
      <button onClick={() => timelines.handleOpenRenameChatBranch()}>Rename branch from chat list</button>
      <button onClick={() => timelines.handleOpenRenameTimeline()}>Rename timeline from chat list</button>
    </main>
  );
}