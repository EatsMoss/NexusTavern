import { isDemoCardId } from '@core/cards/cardsApi.js';
import { useCharacterSessionState } from './useCharacterSessionState.js';
import { useCharacterLibrary } from './useCharacterLibrary.js';
import { useCharacterEditor } from './useCharacterEditor.js';
import { useCharacterPortraits } from './useCharacterPortraits.js';
import { useCharacterBindings } from './useCharacterBindings.js';
import { useCharacterNavigation } from './useCharacterNavigation.js';
import { useCharacterLibraryView } from './useCharacterLibraryView.js';
import { useCharacterLibraryActions } from './useCharacterLibraryActions.js';
import { useCharacterBulkActions } from './useCharacterBulkActions.js';
import { useCharacterMenus } from './useCharacterMenus.js';
import { useCharacterStableCommands } from './useCharacterStableCommands.js';

export { isDemoCardId };
export const EMPTY_CHARACTER_FALLBACK = {
  id: '',
  avatar: '',
  name: 'No Character Selected',
  subtitle: '',
  initials: 'NT',
  thumbnailUrl: null,
  avatarUrl: null,
};

/**
 * Coordinates scenario hooks. State ownership and admission are documented in WORKSPACE_CONTRACTS.md.
 * @param {import('./characterWorkspaceContracts.js').CharacterWorkspacePorts} ports Application-owned dependencies.
 */
export function useCharacterWorkspace({
  isMobile,
  isCompact = false,
  onNavigateMobileTab = null,
  sheetExpanded,
  setSheetExpanded,
  setLeftOpen,
  setRightOpen,
  setLeftTab,
  setRightTab,
  setTimelinesOpen,
  setEditingPromptSelection,
  setPersonaModalOpen,
  consumeRestoredCardAvatar,
  retireRestorePointers,
  recordSessionPointer,
  forgetDeletedCharactersSession,
  runWithWorkspaceUnsavedGuard,
  workspaceGuardBridgeRef,
  onPersonasLoaded,
  onPersonasUpdated,
  onRefreshOpenaiPresets,
  onResetActiveCardChatSession,
  scrollToChatBottom,
  pushToast,
}) {
  const sessionState = useCharacterSessionState({ onPersonasLoaded, onPersonasUpdated, onRefreshOpenaiPresets, onResetActiveCardChatSession });
  const library = useCharacterLibrary({ sessionState, consumeRestoredCardAvatar, pushToast });
  const editor = useCharacterEditor({ sessionState, library, workspaceGuardBridgeRef, sheetExpanded, runWithWorkspaceUnsavedGuard, setTimelinesOpen, setEditingPromptSelection, setPersonaModalOpen, isMobile, setRightOpen, scrollToChatBottom });
  const portraits = useCharacterPortraits({ sessionState, library });
  const bindings = useCharacterBindings({ sessionState, library });
  const libraryView = useCharacterLibraryView({ sessionState, isMobile });
  const navigation = useCharacterNavigation({ sessionState, library, libraryView, workspaceGuardBridgeRef, retireRestorePointers, recordSessionPointer, setPersonaModalOpen, isCompact, setTimelinesOpen, onNavigateMobileTab, runWithWorkspaceUnsavedGuard, setSheetExpanded, setEditingPromptSelection, setLeftTab, setRightOpen, setRightTab, forgetDeletedCharactersSession, pushToast });
  const libraryActions = useCharacterLibraryActions({ sessionState, library, runWithWorkspaceUnsavedGuard, setTimelinesOpen, setEditingPromptSelection, setSheetExpanded, setPersonaModalOpen, isMobile, setLeftOpen, setRightOpen, setLeftTab, setRightTab, isCompact, onNavigateMobileTab, pushToast });
  const bulkActions = useCharacterBulkActions({ sessionState, libraryView, library, libraryActions, pushToast, forgetDeletedCharactersSession, setSheetExpanded, setEditingPromptSelection });
  const menus = useCharacterMenus({ sessionState, libraryView, navigation, bulkActions });
  const stableCommands = useCharacterStableCommands({ navigation, libraryView, bulkActions, menus, libraryActions });

  return {
    cards: sessionState.cards,
    setCards: sessionState.setCards,
    loadingCards: sessionState.loadingCards,
    selectedCardId: sessionState.selectedCardId,
    setSelectedCardId: sessionState.setSelectedCardId,
    selectedCardIdRef: sessionState.selectedCardIdRef,
    activeCardFull: sessionState.activeCardFull,
    setActiveCardFull: sessionState.setActiveCardFull,
    cleanCardSnapshot: sessionState.cleanCardSnapshot,
    commitLoadedActiveCard: sessionState.commitLoadedActiveCard,
    busyPortrait: sessionState.busyPortrait,
    busyLinksAction: sessionState.busyLinksAction,
    setBusyLinksAction: sessionState.setBusyLinksAction,
    worlds: sessionState.worlds,
    setWorlds: sessionState.setWorlds,
    activeIntroIdx: sessionState.activeIntroIdx,
    setActiveIntroIdx: sessionState.setActiveIntroIdx,
    editingIntroTarget: sessionState.editingIntroTarget,
    setEditingIntroTarget: sessionState.setEditingIntroTarget,
    cardSaveStatus: sessionState.cardSaveStatus,
    setCardSaveStatus: sessionState.setCardSaveStatus,
    cardSaving: sessionState.cardSaving,
    tags: sessionState.tags,
    groups: sessionState.groups,
    setGroups: sessionState.setGroups,
    activeGroup: editor.activeGroup,
    isGroupSelected: editor.isGroupSelected,
    handleUpdateActiveGroup: editor.handleUpdateActiveGroup,
    hiddenTagIds: sessionState.hiddenTagIds,
    galleryStatus: sessionState.galleryStatus,
    exportingCharacters: sessionState.exportingCharacters,
    handleExportAllCharacters: bulkActions.handleExportAllCharacters,
    gallery: sessionState.gallery,
    pinnedLayout: libraryView.pinnedLayout,
    multiSelectActive: sessionState.multiSelectActive,
    multiSelectedIds: sessionState.multiSelectedIds,
    multiSelectSubpopover: sessionState.multiSelectSubpopover,
    visibleCards: libraryView.visibleGalleryCards,
    visibleGroups: libraryView.visibleGalleryGroups,
    visibleSelectableIds: libraryView.visibleSelectableIds,
    allResultsSelected: libraryView.allResultsSelected,
    multiSelectPopover: menus.multiSelectPopover,
    multiSelectActions: menus.multiSelectActions,
    renameDialog: sessionState.renameDialog,
    setRenameDialog: sessionState.setRenameDialog,
    renameDialogUnsavedOpen: sessionState.renameDialogUnsavedOpen,
    setRenameDialogUnsavedOpen: sessionState.setRenameDialogUnsavedOpen,
    handleConfirmRenameDialog: bulkActions.handleConfirmRenameDialog,
    deleteDialog: sessionState.deleteDialog,
    setDeleteDialog: sessionState.setDeleteDialog,
    createGroupDialog: sessionState.createGroupDialog,
    setCreateGroupDialog: sessionState.setCreateGroupDialog,
    createGroupUnsavedOpen: sessionState.createGroupUnsavedOpen,
    setCreateGroupUnsavedOpen: sessionState.setCreateGroupUnsavedOpen,
    handleConfirmCreateGroup: bulkActions.handleConfirmCreateGroup,
    bulkDeleteDialog: sessionState.bulkDeleteDialog,
    setBulkDeleteDialog: sessionState.setBulkDeleteDialog,
    handleConfirmBulkDelete: bulkActions.handleConfirmBulkDelete,
    createCharacterModalOpen: sessionState.createCharacterModalOpen,
    setCreateCharacterModalOpen: sessionState.setCreateCharacterModalOpen,
    createCharacterModalMode: sessionState.createCharacterModalMode,
    creatingCharacter: sessionState.creatingCharacter,
    createCharacterStatus: sessionState.createCharacterStatus,
    selectedCharacterObj: editor.selectedCharacterObj,
    hasActiveCharacter: editor.hasActiveCharacter,
    activeCharacter: editor.activeCharacter,
    matchedActiveCardFull: editor.matchedActiveCardFull,
    isActiveCardDirty: editor.isActiveCardDirty,
    resolvedEditingIntro: editor.resolvedEditingIntro,
    loadCardsAndPersonas: library.loadCardsAndPersonas,
    patchCardChatSummary: library.patchCardChatSummary,
    handleSaveCardToPng: editor.handleSaveCardToPng,
    handlePersistCardPatch: editor.handlePersistCardPatch,
    handleDiscardCardChanges: editor.handleDiscardCardChanges,
    handleToggleSpoilerBlur: editor.handleToggleSpoilerBlur,
    handleToggleActiveCardPin: libraryView.handleToggleActiveCardPin,
    handlePickMainPortraitFile: portraits.handlePickMainPortraitFile,
    handleUploadGalleryPortraits: portraits.handleUploadGalleryPortraits,
    handleSelectGalleryPortrait: portraits.handleSelectGalleryPortrait,
    handleDeleteGalleryPortrait: portraits.handleDeleteGalleryPortrait,
    handleUploadIntroPortrait: portraits.handleUploadIntroPortrait,
    portraitCropModalProps: portraits.portraitCropModalProps,
    handlePickReplaceCardFile: editor.handlePickReplaceCardFile,
    handleConvertActiveCardToPersona: bindings.handleConvertActiveCardToPersona,
    handleRefreshChatPortraits: portraits.handleRefreshChatPortraits,
    handleUpdateActiveCharacterMeta: editor.handleUpdateActiveCharacterMeta,
    handleAssignTagOnActiveCard: bindings.handleAssignTagOnActiveCard,
    handleRemoveTagOnActiveCard: bindings.handleRemoveTagOnActiveCard,
    handleCreateAndAssignTagOnActiveCard: bindings.handleCreateAndAssignTagOnActiveCard,
    handleImportEmbeddedTagsOnActiveCard: bindings.handleImportEmbeddedTagsOnActiveCard,
    handleChangePrimaryWorld: bindings.handleChangePrimaryWorld,
    handleUpdateAuxWorlds: bindings.handleUpdateAuxWorlds,
    handleToggleWorldOnActiveCard: bindings.handleToggleWorldOnActiveCard,
    handleToggleWorldOnCharacter: bindings.handleToggleWorldOnCharacter,
    handleImportEmbeddedLoreOnActiveCard: bindings.handleImportEmbeddedLoreOnActiveCard,
    handleOpenCreateCharacterModal: libraryActions.handleOpenCreateCharacterModal,
    handleOpenCreateGroupModal: bulkActions.handleOpenCreateGroupModal,
    handleCreateCharacter: libraryActions.handleCreateCharacter,
    handleImportCharacterFiles: libraryActions.handleImportCharacterFiles,
    handleSelectCard: navigation.handleSelectCard,
    handleRenameCard: libraryActions.handleRenameCard,
    handleDeleteTag: libraryActions.handleDeleteTag,
    handleCreateTag: libraryView.handleCreateTag,
    handleRenameTagFolder: libraryView.handleRenameTagFolder,
    handleToggleTagHidden: libraryView.handleToggleTagHidden,
    handleExportCard: navigation.handleExportCard,
    handleDuplicateCard: navigation.handleDuplicateCard,
    handleDeleteCard: navigation.handleDeleteCard,
    handleToggleMultiSelectMode: bulkActions.handleToggleMultiSelectMode,
    handleExitMultiSelect: bulkActions.handleExitMultiSelect,
    handleClearMultiSelect: bulkActions.handleClearMultiSelect,
    handleSelectAllResults: bulkActions.handleSelectAllResults,
    stableHandleSelectCard: stableCommands.stableHandleSelectCard,
    stableHandleGalleryOpenCard: stableCommands.stableHandleGalleryOpenCard,
    stableHandleGalleryTogglePin: stableCommands.stableHandleGalleryTogglePin,
    stableHandleToggleMultiSelectCard: stableCommands.stableHandleToggleMultiSelectCard,
    stableKebabItemsForCard: stableCommands.stableKebabItemsForCard,
    stableHandleDropImportGalleryFiles: stableCommands.stableHandleDropImportGalleryFiles,
    kebabItemsForTagFolder: menus.kebabItemsForTagFolder,
    kebabItemsForPinnedFolder: menus.kebabItemsForPinnedFolder,
    handleOpenIntroEditor: editor.handleOpenIntroEditor,
    handleSaveEditedIntro: editor.handleSaveEditedIntro,
  };
}
