import React, { lazy, Suspense, useCallback } from 'react';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import { BottomSheet } from '@ui/index.js';

const LazyTimelineBranchList = lazy(() =>
  import('@ui/organisms/TimelineBranchList/TimelineBranchList.jsx').then((m) => ({
    default: m.TimelineBranchList,
  })),
);

/**
 * MobileChatBranchesSheet — Quick M3 Modal Bottom Sheet triggered by tapping
 * the character / branch identity pill inside `MobileTopAppBar`.
 * Reuses `TimelineBranchList` with zero logic duplication.
 */
export function MobileChatBranchesSheet({
  open = false,
  onClose,
  characterWs,
  personasWs,
  chat,
  timelinesOpen = false,
}) {
  const { selectedCardId, hasActiveCharacter, activeCharacter } = characterWs;
  const resolvedPersonaName = personasWs.activePersonaObj?.name || personasWs.personaName;

  const chatFilesForSheet =
    chat.committedChatCardId === selectedCardId || !chat.loadingCardAndChats
      ? chat.timelineChats.length > 0
        ? chat.timelineChats
        : chat.chatFiles
      : [];

  const handleSelectChatAndClose = useCallback(
    async (fileName) => {
      await chat.handleSelectChatFromList?.(fileName);
      onClose?.();
    },
    [chat, onClose],
  );

  const handleSelectCheckpointAndClose = useCallback(
    async (fileName, checkpointId) => {
      await chat.handleSelectCheckpointFromList?.(fileName, checkpointId);
      onClose?.();
    },
    [chat, onClose],
  );

  const handleSelectBranchAndClose = useCallback(
    async (fileName, branchPath) => {
      await chat.handleSelectBranchFromList?.(fileName, branchPath);
      onClose?.();
    },
    [chat, onClose],
  );

  const handleCreateChatAndClose = useCallback(
    async (introPayload) => {
      await chat.handleCreateNewChat?.(introPayload);
      onClose?.();
    },
    [chat, onClose],
  );

  const handleToggleTimelinesFromSheet = useCallback(() => {
    onClose?.();
    chat.handleToggleTimelines?.();
  }, [chat, onClose]);

  const handleFocusNodeFromSheet = useCallback(
    (fileName, opts) => {
      onClose?.();
      chat.handleFocusNodeOnTree?.(fileName, opts);
    },
    [chat, onClose],
  );

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Stories & Saves"
      subtitle={
        hasActiveCharacter
          ? `${activeCharacter.name} · ${chatFilesForSheet.length} ${
              chatFilesForSheet.length === 1 ? 'story' : 'stories'
            }`
          : 'Select a character first'
      }
      icon="comments"
      bodyScrollable={false}
      maxWidth={600}
      bodyClassName="bb-mobile-branches-sheet__body"
    >
      <div className="bb-mobile-branches-sheet__stage">
        {open && (
          <Suspense fallback={null}>
            <LazyTimelineBranchList
              isDemoCard={!hasActiveCharacter || isDemoCardId(selectedCardId)}
              chats={chatFilesForSheet}
              chatCardId={selectedCardId}
              forest={
                chat.committedChatCardId === selectedCardId || !chat.loadingCardAndChats
                  ? chat.timelineForest
                  : null
              }
              activeChatFile={
                chat.committedChatCardId === selectedCardId ? chat.activeChatFile : ''
              }
              activeCheckpointId={
                chat.committedChatCardId === selectedCardId ? chat.activeCheckpointId : ''
              }
              focusedTreeFile={chat.focusedTimelineNodeFile}
              characterName={activeCharacter.name}
              characterAvatarUrl={chat.activeCharacterAvatarUrl}
              characterInitials={activeCharacter.initials || 'CH'}
              personaName={resolvedPersonaName}
              personaAvatarUrl={personasWs.activePersonaAvatarUrl}
              loadingChat={chat.loadingChat}
              loadingList={chat.loadingCardAndChats}
              timelinesOpen={timelinesOpen}
              onToggleTimelines={handleToggleTimelinesFromSheet}
              onFocusNodeOnTree={handleFocusNodeFromSheet}
              onCreateNewChat={handleCreateChatAndClose}
              onSelectChatFile={handleSelectChatAndClose}
              onBranchChatFile={chat.handleBranchChatFromList}
              onSelectBranch={handleSelectBranchAndClose}
              onSelectCheckpoint={handleSelectCheckpointAndClose}
              onRenameCheckpoint={chat.handleOpenRenameCheckpointFromList}
              onRemoveCheckpoint={chat.handleRemoveCheckpointFromList}
              onDeleteChatFiles={chat.handleDeleteChatsFromList}
              onImportChats={chat.handleImportCharacterChats}
              onExportAllChats={chat.handleExportAllCharacterChats}
              onDeleteAllChats={chat.handleDeleteAllCharacterChats}
              onRemoveDuplicateBranches={chat.handleInspectDuplicateChats}
              onCleanDeadEndBranches={chat.handleInspectDeadEndChats}
              onRenameBranch={chat.handleOpenRenameChatBranch}
              onRenameTimeline={chat.handleOpenRenameTimeline}
              busyBulkAction={chat.chatBulkBusy}
              onMergeLegacyBranches={chat.handleInspectLegacyBranches}
              legacyBackups={chat.legacyBackups}
              onRestoreLegacyBackup={chat.handleRestoreLegacyBackup}
              onDeleteLegacyBackup={chat.handleDeleteLegacyBackup}
            />
          </Suspense>
        )}
      </div>
    </BottomSheet>
  );
}
