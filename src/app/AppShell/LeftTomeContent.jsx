import React, { lazy, Suspense } from 'react';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import {
  ProgressIndicator,
  TimelineBranchList,
  ViewTransitionStage,
} from '@ui/index.js';
import { CharacterTome } from '@features/characters/CharacterTome.jsx';
import { PluginsTomeContent } from './PluginsTomeContent.jsx';
import { MediaTomeContent } from './MediaTomeContent.jsx';
import { JournalTomeContent } from './JournalTomeContent.jsx';
import { PromptsTomeContent } from './PromptsTomeContent.jsx';
import { LoreSettingsContent } from './LoreSettingsContent.jsx';

const LazySettingsTomePanel = lazy(() =>
  import('@features/customization/SettingsTomePanel.jsx').then((m) => ({
    default: m.SettingsTomePanel,
  })),
);
/**
 * Left Tome page router for workspace navigation destinations.
 */
export function LeftTomeContent({
  leftTab,
  characterWs,
  personasWs,
  worldsWs,
  chat,
  charSplitRatio,
  setCharSplitRatio,
  timelinesOpen,
  customization,
  onOpenBeforeLoreEditor,
  onNotifyToast,
  serverStatus = null,
  tunnelBusy = false,
  onToggleTunnelWithToast,
  onRefreshStatus,
  onOpenQrModal,
  onOpenWelcomeGuide,
  pluginsProps,
  promptsProps,
}) {
  const {
    pinnedLayout,
    cards,
    groups,
    visibleCards,
    visibleGroups,
    tags,
    gallery,
    selectedCardId,
    hiddenTagIds,
    multiSelectActive,
    multiSelectedIds,
    stableHandleToggleMultiSelectCard: onToggleMultiSelect,
    handleToggleMultiSelectMode: onToggleMultiSelectMode,
    handleSelectAllResults: onSelectAllResults,
    handleClearMultiSelect: onClearMultiSelect,
    handleExitMultiSelect: onExitMultiSelect,
    visibleSelectableIds,
    allResultsSelected,
    multiSelectActions,
    multiSelectSubpopover,
    multiSelectPopover,
    stableHandleSelectCard: onSelectCard,
    stableHandleGalleryOpenCard: onOpenCard,
    stableHandleGalleryTogglePin: onTogglePinCard,
    handleCreateTag: onCreateTag,
    handleOpenCreateCharacterModal: onOpenCreateCharacterModal,
    handleOpenCreateGroupModal: onOpenCreateGroupModal,
    stableHandleDropImportGalleryFiles: onDropImportGalleryFiles,
    stableKebabItemsForCard: kebabItemsForCard,
    kebabItemsForPinnedFolder,
    kebabItemsForTagFolder,
    loadingCards,
    creatingCharacter,
    hasActiveCharacter,
    activeCharacter,
  } = characterWs;
  const totalSelectableCount = visibleSelectableIds.length;
  const loadingCardsOrCreating = loadingCards || creatingCharacter;
  const { personaName, activePersonaObj, activePersonaAvatarUrl } = personasWs;
  const resolvedPersonaName = activePersonaObj?.name || personaName;
  const {
    committedChatCardId,
    loadingCardAndChats,
    timelineChats,
    timelineForest,
    chatFiles,
    activeChatFile,
    activeCheckpointId,
    focusedTimelineNodeFile,
    activeCharacterAvatarUrl,
    loadingChat,
    handleToggleTimelines: onToggleTimelines,
    handleFocusNodeOnTree: onFocusNodeOnTree,
    handleCreateNewChat: onCreateNewChat,
    handleSelectChatFromList: onSelectChatFromList,
    handleSelectCheckpointFromList: onSelectCheckpoint,
    handleOpenRenameCheckpointFromList: onRenameCheckpoint,
    handleRemoveCheckpointFromList: onRemoveCheckpoint,
    handleDeleteChatsFromList: onDeleteChatsFromList,
    handleImportCharacterChats: onImportCharacterChats,
    handleExportAllCharacterChats: onExportAllCharacterChats,
    handleDeleteAllCharacterChats: onDeleteAllCharacterChats,
    handleInspectDuplicateChats: onRemoveDuplicateBranches,
    handleInspectDeadEndChats: onCleanDeadEndBranches,
    handleOpenRenameChatBranch: onRenameBranch,
    handleOpenRenameTimeline: onRenameTimeline,
    chatBulkBusy,
  } = chat;
  return (
    <ViewTransitionStage
      viewKey={leftTab}
      mode="tab"
      fill
    >
      {leftTab === 'media' && <MediaTomeContent />}
      {leftTab === 'aiconfig' && <PromptsTomeContent {...promptsProps} />}
      {leftTab === 'extensions' && <PluginsTomeContent {...pluginsProps} />}
      {leftTab === 'characters' && (
        <CharacterTome
          pinnedLayout={pinnedLayout}
          cards={cards}
          groups={groups}
          visibleCards={visibleCards}
          visibleGroups={visibleGroups}
          tags={tags}
          gallery={gallery}
          selectedCardId={selectedCardId}
          hiddenTagIds={hiddenTagIds}
          multiSelectActive={multiSelectActive}
          multiSelectedIds={multiSelectedIds}
          onToggleMultiSelect={onToggleMultiSelect}
          onToggleMultiSelectMode={onToggleMultiSelectMode}
          onSelectAllResults={onSelectAllResults}
          onClearMultiSelect={onClearMultiSelect}
          onExitMultiSelect={onExitMultiSelect}
          totalSelectableCount={totalSelectableCount}
          allResultsSelected={allResultsSelected}
          multiSelectActions={multiSelectActions}
          multiSelectActiveActionId={multiSelectSubpopover}
          multiSelectPopover={multiSelectPopover}
          onSelect={onSelectCard}
          onOpen={onOpenCard}
          onTogglePin={onTogglePinCard}
          onCreateTag={onCreateTag}
          onOpenCreateModal={onOpenCreateCharacterModal}
          onOpenCreateGroup={onOpenCreateGroupModal}
          onDropImportFiles={onDropImportGalleryFiles}
          onExportAllCharacters={characterWs.handleExportAllCharacters}
          exportingCharacters={characterWs.exportingCharacters}
          kebabItemsFor={kebabItemsForCard}
          kebabItemsForFolder={kebabItemsForPinnedFolder}
          kebabItemsForTagFolder={kebabItemsForTagFolder}
          userName={personaName}
          loading={loadingCardsOrCreating}
          splitRatio={charSplitRatio}
          onSplitRatioChange={setCharSplitRatio}
        />
      )}

      {leftTab === 'chats' && (
        <TimelineBranchList
          isDemoCard={!hasActiveCharacter || isDemoCardId(selectedCardId)}
          chats={
            committedChatCardId === selectedCardId || !loadingCardAndChats
              ? timelineChats.length > 0
                ? timelineChats
                : chatFiles
              : []
          }
          forest={
            committedChatCardId === selectedCardId || !loadingCardAndChats
              ? timelineForest
              : null
          }
          activeChatFile={committedChatCardId === selectedCardId ? activeChatFile : ''}
          activeCheckpointId={committedChatCardId === selectedCardId ? activeCheckpointId : ''}
          focusedTreeFile={focusedTimelineNodeFile}
          characterName={activeCharacter.name}
          characterAvatarUrl={activeCharacterAvatarUrl}
          characterInitials={activeCharacter.initials || 'CH'}
          personaName={resolvedPersonaName}
          personaAvatarUrl={activePersonaAvatarUrl}
          loadingChat={loadingChat}
          loadingList={loadingCardAndChats}
          timelinesOpen={timelinesOpen}
          onToggleTimelines={onToggleTimelines}
          onFocusNodeOnTree={onFocusNodeOnTree}
          onCreateNewChat={onCreateNewChat}
          onSelectChatFile={onSelectChatFromList}
          onSelectCheckpoint={onSelectCheckpoint}
          onRenameCheckpoint={onRenameCheckpoint}
          onRemoveCheckpoint={onRemoveCheckpoint}
          onDeleteChatFiles={onDeleteChatsFromList}
          onImportChats={onImportCharacterChats}
          onExportAllChats={onExportAllCharacterChats}
          onDeleteAllChats={onDeleteAllCharacterChats}
          onRemoveDuplicateBranches={onRemoveDuplicateBranches}
          onCleanDeadEndBranches={onCleanDeadEndBranches}
          onRenameBranch={onRenameBranch}
          onRenameTimeline={onRenameTimeline}
          busyBulkAction={chatBulkBusy}
          onMergeLegacyBranches={chat.handleInspectLegacyBranches}
          legacyBackups={chat.legacyBackups}
          onRestoreLegacyBackup={chat.handleRestoreLegacyBackup}
          onDeleteLegacyBackup={chat.handleDeleteLegacyBackup}
        />
      )}

      {leftTab === 'worldinfo' && worldsWs && (
        <JournalTomeContent characterWs={characterWs} personasWs={personasWs} worldsWs={worldsWs} chat={chat} onOpenBeforeLoreEditor={onOpenBeforeLoreEditor} onNotifyToast={onNotifyToast} />
      )}

      {leftTab === 'usersettings' && customization && (
        <Suspense
          fallback={
            <ProgressIndicator
              variant="linear"
              size="sm"
              overlay="top"
              ariaLabel="Loading settings"
            />
          }
        >
          <LazySettingsTomePanel
            customization={customization}
            loreSettingsContent={worldsWs && <LoreSettingsContent
              characterWs={characterWs} personasWs={personasWs} worldsWs={worldsWs} chat={chat}
              activeOpenaiDoc={promptsProps?.presets?.activeOpenaiDoc} apiHub={promptsProps?.apiHub}
              onOpenBeforeLoreEditor={onOpenBeforeLoreEditor} />}
            onNotify={onNotifyToast}
            serverStatus={serverStatus}
            tunnelBusy={tunnelBusy}
            onToggleTunnelWithToast={onToggleTunnelWithToast}
            onRefreshStatus={onRefreshStatus}
            onOpenQrModal={onOpenQrModal}
            onOpenWelcomeGuide={onOpenWelcomeGuide}
          />
        </Suspense>
      )}
    </ViewTransitionStage>
  );
}
