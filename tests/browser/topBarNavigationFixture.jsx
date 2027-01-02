import React, { useState } from 'react';
import { TopBar } from '../../src/ui/organisms/TopBar/TopBar.jsx';
import { MobileCompactTopBar } from '../../src/app/AppShell/MobileCompactTopBar.jsx';
import { WorkspaceLayout } from '../../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.jsx';
import { RightTomeContent } from '../../src/app/AppShell/RightTomeContent.jsx';

export function TopBarNavigationFixture() {
  const params = new URLSearchParams(globalThis.location.search);
  const [timelinesOpen, setTimelinesOpen] = useState(params.has('open'));
  const [qrOpen, setQrOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(params.has('editor'));
  const [timelineToggles, setTimelineToggles] = useState(0);
  const [chatReturns, setChatReturns] = useState(0);
  const [inspectedMemberId, setInspectedMemberId] = useState('scenario.png');
  const handleToggleTimelines = () => {
    setTimelineToggles((count) => count + 1);
    setTimelinesOpen((open) => !open);
  };
  const handleBackToChat = params.has('fallback') ? undefined : () => {
    setChatReturns((count) => count + 1);
    setTimelinesOpen(false);
    setEditorOpen(false);
  };

  if (params.has('alignment')) {
    const cards = [
      { id: 'scenario.png', name: 'Scenario' },
      { id: 'alice.png', name: 'Alice' },
      { id: 'bob.png', name: 'Bob' },
    ];
    const group = {
      id: 'fixture-group',
      scenarioCard: params.has('empty-group') ? '' : 'scenario.png',
      members: params.has('empty-group') || params.has('single-participant') ? [] : ['alice.png', 'bob.png'],
      disabledMembers: ['bob.png'],
    };
    return (
      <WorkspaceLayout
        layoutMode={params.has('drawer') ? 'medium' : 'expanded-dual'}
        allowResize={false}
        rightOpen
        rightWidth={360}
        rightScrollDisabled
        rightContent={(
          <RightTomeContent
            rightTab="selected"
            characterWs={{ isGroupSelected: !params.has('solo'), activeGroup: group, cards }}
            characterSheetSharedProps={{ card: null }}
            inspectedGroupMemberId={inspectedMemberId}
            onSelectInspectedGroupMember={setInspectedMemberId}
          />
        )}
      >
        <TopBar chatTitle="Evening adventure" onToggleChatList={() => {}} onToggleRight={() => {}} />
      </WorkspaceLayout>
    );
  }

  return (
    <main style={{ width: '100%', height: '100dvh' }}>
      {params.has('compact') ? (
        <MobileCompactTopBar
          timelinesOpen={timelinesOpen}
          characterWs={{ hasActiveCharacter: true, selectedCardId: 'fixture.png', activeCharacter: { name: 'Fixture', initials: 'FX' } }}
          chat={{ committedChatCardId: 'fixture.png', activeChatFile: 'story.jsonl', handleToggleTimelines, handleBackToChat }}
          onOpenQrModal={() => setQrOpen(true)}
        />
      ) : (
        <TopBar
          chatTitle="Evening adventure"
          promptTokens={1750}
          timelinesOpen={timelinesOpen}
          onToggleTimelines={handleToggleTimelines}
          onBackToChat={handleBackToChat}
          onToggleChatList={() => {}}
          workspaceSheetOpen={editorOpen}
          qrModalOpen={qrOpen}
          onClickQrButton={() => setQrOpen(true)}
          showQrButton={!params.has('no-qr')}
          isDemoCard={params.has('demo')}
        />
      )}
      <output aria-label="Current view">{editorOpen ? 'Editor' : timelinesOpen ? 'Timelines' : 'Chat'}</output>
      <output aria-label="Timeline toggles">{timelineToggles}</output>
      <output aria-label="Chat returns">{chatReturns}</output>
      <output aria-label="QR opened">{String(qrOpen)}</output>
    </main>
  );
}