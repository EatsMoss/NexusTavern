import { useChatSessionState } from './useChatSessionState.js';
import { useChatCatalog } from './useChatCatalog.js';
import { useChatWindow } from './useChatWindow.js';
import { useChatNavigation } from './useChatNavigation.js';
import { useChatLibraryActions } from './useChatLibraryActions.js';
import { useChatPresentation } from './useChatPresentation.js';
import { useChatGeneration } from './useChatGeneration.js';
import { useChatMessageMutations } from './useChatMessageMutations.js';
import { useChatAttachments } from './useChatAttachments.js';
import { useChatTimelines } from './useChatTimelines.js';
import { useChatComposerActions } from './useChatComposerActions.js';
import { useChatStableCommands } from './useChatStableCommands.js';
import { useChatContextPort } from './useChatContextPort.js';

/**
 * Coordinates scenario hooks. State ownership and admission are documented in WORKSPACE_CONTRACTS.md.
 * @param {import('./chatWorkspaceContracts.js').ChatWorkspacePorts} ports Application-owned dependencies.
 */
export function useChatWorkspace({
  isMobile,
  cards,
  groups,
  selectedCardId,
  selectedCardIdRef,
  hasActiveCharacter,
  activeCharacter,
  activeCardFull,
  matchedActiveCardFull,
  activeIntroIdx,
  setActiveIntroIdx,
  commitLoadedActiveCard,
  patchCardChatSummary,
  handleDeleteCard,
  setCardSaveStatus,
  personaName,
  personaDescription,
  activePersonaAvatar,
  sessionPersonaHintRef,
  syncSessionPersona,
  activeOpenaiDoc,
  apiHubState,
  setApiHubState,
  timelinesOpen: _timelinesOpen,
  setTimelinesOpen,
  setEditingPromptSelection,
  setEditingIntroTarget,
  setEditingLoreTarget,
  setCreateCharacterModalOpen,
  setPersonaModalOpen,
  setSheetExpanded,
  setLeftOpen,
  setRightOpen,
  setLeftTab,
  setRightTab,
  consumeRestoredChatFile,
  recordSessionPointer,
  forgetDeletedCharacterChats,
  finishBootSplash,
  runWithWorkspaceUnsavedGuard,
  chatStreamRef: _chatStreamRef,
  chatComposerRef,
  scrollToChatBottom,
  pushToast,
  beforeSend,
}) {
  const sessionState = useChatSessionState({ hasActiveCharacter, selectedCardId, groups });
  const { isGroup, isGroupRef } = sessionState;
  const catalog = useChatCatalog({ sessionState, selectedCardIdRef, selectedCardId, isGroup, isGroupRef });
  const window = useChatWindow({ sessionState, catalog, setTimelinesOpen, selectedCardIdRef, sessionPersonaHintRef, syncSessionPersona, recordSessionPointer, scrollToChatBottom, selectedCardId, isGroup, isGroupRef, groups, commitLoadedActiveCard, consumeRestoredChatFile, finishBootSplash, pushToast, activeCardFull });
  const navigation = useChatNavigation({ sessionState, window, catalog, runWithWorkspaceUnsavedGuard, setTimelinesOpen, setEditingPromptSelection, setEditingIntroTarget, setEditingLoreTarget, setCreateCharacterModalOpen, setPersonaModalOpen, setSheetExpanded, setRightTab, scrollToChatBottom, isMobile, setRightOpen, setLeftOpen, setLeftTab, selectedCardId });
  const presentation = useChatPresentation({
    sessionState, hasActiveCharacter, selectedCardId, cards, groups,
    activeCharacter, patchCardChatSummary, activeCardFull, matchedActiveCardFull,
  });
  const generation = useChatGeneration({
    sessionState, window, selectedCardId, isGroup, activeCharacter,
    activeCardFull, personaName, personaDescription, activePersonaAvatar,
    activeOpenaiDoc, apiHubState, setApiHubState, pushToast,
  });
  const libraryActions = useChatLibraryActions({
    sessionState, window, catalog, generation, selectedCardId, isGroup,
    sessionPersonaHintRef, syncSessionPersona, recordSessionPointer,
    patchCardChatSummary, pushToast, forgetDeletedCharacterChats,
    activeCardFull, groups, handleDeleteCard, setTimelinesOpen, activeIntroIdx,
    setActiveIntroIdx, scrollToChatBottom, selectedCardIdRef,
  });
  const messageMutations = useChatMessageMutations({
    window, sessionState, generation, syncSessionPersona, selectedCardId,
    selectedCardIdRef, isGroup, pushToast, activeCardFull, groups,
  });
  const attachments = useChatAttachments({ sessionState, generation, messageMutations, selectedCardId, selectedCardIdRef, pushToast });
  const timelines = useChatTimelines({ sessionState, generation, window, selectedCardId, setCardSaveStatus, groups, selectedCardIdRef, sessionPersonaHintRef, syncSessionPersona, setTimelinesOpen, pushToast, recordSessionPointer, isMobile, setLeftOpen, activeIntroIdx, patchCardChatSummary });
  const composerActions = useChatComposerActions({ generation, presentation, sessionState, libraryActions, selectedCardId, selectedCardIdRef, isGroup, beforeSend, activeIntroIdx, recordSessionPointer, personaName, activePersonaAvatar, sessionPersonaHintRef, patchCardChatSummary, scrollToChatBottom });
  const stableCommands = useChatStableCommands({ messageMutations, composerActions, attachments, timelines });
  const pluginContext = useChatContextPort({ sessionState, generation, selectedCardIdRef, hasActiveCharacter, composerRef: chatComposerRef,
    refresh: () => window.openChatFileWindow(selectedCardIdRef.current, sessionState.activeChatFile, { force: true }) });

  return {
    pluginContext,
    ...libraryActions.legacyMigration,
    committedChatCardId: sessionState.committedChatCardId,
    loadingCardAndChats: sessionState.loadingCardAndChats,
    activeChatWorld: sessionState.activeChatWorld,
    activeChatPortraitUrl: sessionState.activeChatPortraitUrl,
    swipeIdx: sessionState.swipeIdx,
    chatFiles: sessionState.chatFiles,
    setChatFiles: sessionState.setChatFiles,
    chatListMeta: sessionState.chatListMeta,
    activeChatFile: sessionState.activeChatFile,
    activeCheckpointId: sessionState.activeCheckpointId,
    previousBranchReturn: sessionState.previousBranchReturn,
    previousChatReturn: sessionState.previousChatReturn,
    timelineRefreshKey: sessionState.timelineRefreshKey,
    activeChatDisplayTitle: timelines.activeChatDisplayTitle,
    timelineChats: sessionState.timelineChats,
    timelineForest: timelines.timelineForest,
    setTimelineChats: sessionState.setTimelineChats,
    loadingTimelines: sessionState.loadingTimelines,
    focusedTimelineRequest: sessionState.focusedTimelineRequest,
    focusedTimelineNodeFile: sessionState.focusedTimelineNodeFile,
    setFocusedTimelineNodeFile: sessionState.setFocusedTimelineNodeFile,
    timelineJumpRequest: sessionState.timelineJumpRequest,
    chatMetaStats: sessionState.chatMetaStats,
    setChatMetaStats: sessionState.setChatMetaStats,
    loadingChat: sessionState.loadingChat,
    loadingOlderMessages: sessionState.loadingOlderMessages,
    chatBulkBusy: sessionState.chatBulkBusy || libraryActions.legacyMigration.migrationBusy,
    messages: sessionState.messages,
    setMessages: sessionState.setMessages,
    isGenerating: generation.isGenerating,
    imageReview: generation.imageReview,
    imageReviewBusy: generation.imageReviewBusy,
    respondImageReview: generation.respondImageReview,
    isSwitchingCharacter: presentation.isSwitchingCharacter,
    committedCharacterObj: presentation.committedCharacterObj,
    chatDisplayCharacter: presentation.chatDisplayCharacter,
    activeCharacterAvatarUrl: presentation.activeCharacterAvatarUrl,
    chatCharacterAvatarUrl: presentation.chatCharacterAvatarUrl,
    heroCharacterAvatarUrl: presentation.heroCharacterAvatarUrl,
    characterEnterToken: sessionState.characterEnterState.token,
    completedCharacterEnterToken: sessionState.characterEnterState.completedToken,
    completeCharacterEnter: sessionState.completeCharacterEnter,
    effectiveUserMessageCount: presentation.effectiveUserMessageCount,
    effectiveHasUserMessages: presentation.effectiveHasUserMessages,
    mapServerMsgToUi: sessionState.mapServerMsgToUi,
    resetActiveCardChatSession: window.resetActiveCardChatSession,
    reloadActiveCharacterChatList: catalog.reloadActiveCharacterChatList,
    handleChangeActiveChatWorld: timelines.handleChangeActiveChatWorld,
    handleLoadOlderMessages: window.handleLoadOlderMessages,
    handleLoadNewerMessages: window.handleLoadNewerMessages,
    handleBackToChat: navigation.handleBackToChat,
    handleToggleChatList: navigation.handleToggleChatList,
    handleFocusNodeOnTree: navigation.handleFocusNodeOnTree,
    handleToggleTimelines: navigation.handleToggleTimelines,
    handleLoadMoreChats: catalog.handleLoadMoreChats,
    handleSelectChatFromList: navigation.handleSelectChatFromList,
    handleSelectTimelineMessage: timelines.handleSelectTimelineMessage,
    handleSelectCheckpointFromList: timelines.handleSelectCheckpointFromList,
    handleSelectBranchFromList: timelines.handleSelectBranchFromList,
    handleReturnToPreviousBranch: timelines.handleReturnToPreviousBranch,
    handleDismissPreviousBranchReturn: timelines.handleDismissPreviousBranchReturn,
    handleOpenRenameCheckpointFromList: timelines.handleOpenRenameCheckpointFromList,
    handleRemoveCheckpointFromList: timelines.handleRemoveCheckpointFromList,
    handleManageMessageCheckpoint: timelines.handleManageMessageCheckpoint,
    handleBranchChatFromList: libraryActions.handleBranchChatFromList,
    handleDeleteChatsFromList: libraryActions.handleDeleteChatsFromList,
    handleExportAllCharacterChats: libraryActions.handleExportAllCharacterChats,
    handleImportCharacterChats: libraryActions.handleImportCharacterChats,
    handleDeleteAllCharacterChats: libraryActions.handleDeleteAllCharacterChats,
    handleInspectDuplicateChats: libraryActions.handleInspectDuplicateChats,
    handleConfirmRemoveDuplicates: libraryActions.handleConfirmRemoveDuplicates,
    duplicatePlanDialog: sessionState.duplicatePlanDialog,
    setDuplicatePlanDialog: sessionState.setDuplicatePlanDialog,
    deduplicating: sessionState.deduplicating,
    handleInspectDeadEndChats: libraryActions.handleInspectDeadEndChats,
    handleConfirmCleanDeadEnds: libraryActions.handleConfirmCleanDeadEnds,
    deadEndPlanDialog: sessionState.deadEndPlanDialog,
    setDeadEndPlanDialog: sessionState.setDeadEndPlanDialog,
    cleaningDeadEnds: sessionState.cleaningDeadEnds,
    chatRenameDialog: sessionState.chatRenameDialog,
    setChatRenameDialog: sessionState.setChatRenameDialog,
    savingChatRename: sessionState.savingChatRename,
    handleOpenRenameChatBranch: timelines.handleOpenRenameChatBranch,
    handleRenameChatBranch: timelines.handleRenameChatBranch,
    handleOpenRenameTimeline: timelines.handleOpenRenameTimeline,
    handleSaveChatRename: timelines.handleSaveChatRename,
    handleRemoveCheckpointFromRenameDialog: timelines.handleRemoveCheckpointFromRenameDialog,
    handleCreateNewChat: libraryActions.handleCreateNewChat,
    handleReturnToPreviousChat: libraryActions.handleReturnToPreviousChat,
    handleStopGeneration: generation.handleStopGeneration,
    stableHandleSwipeMessage: stableCommands.stableHandleSwipeMessage,
    stableHandleGenerateSwipe: stableCommands.stableHandleGenerateSwipe,
    stableHandleContinueMessage: stableCommands.stableHandleContinueMessage,
    stableHandleDeleteSwipe: stableCommands.stableHandleDeleteSwipe,
    stableHandleSaveEditedMessage: stableCommands.stableHandleSaveEditedMessage,
    stableHandleSaveImagePrompt: stableCommands.stableHandleSaveImagePrompt,
    stableHandleRemoveMessageAttachment: stableCommands.stableHandleRemoveMessageAttachment,
    stableHandleDeleteMessage: stableCommands.stableHandleDeleteMessage,
    stableHandleDuplicateMessage: stableCommands.stableHandleDuplicateMessage,
    stableHandleMoveMessage: stableCommands.stableHandleMoveMessage,
    stableHandleDeleteMessagesBatch: stableCommands.stableHandleDeleteMessagesBatch,
    stableHandleCreateBranchAtMessage: stableCommands.stableHandleCreateBranchAtMessage,
    stableHandleManageCheckpoint: stableCommands.stableHandleManageCheckpoint,
    stableHandleSend: stableCommands.stableHandleSend,
  };
}
