import { isDemoCardId } from '@core/cards/cardsApi.js';
import { resolveCharacterBoundPreset } from '@core/presets/presetsApi.js';
import { BUILTIN_THEME_PRESETS } from '@core/customization/customizationDefaults.js';

/**
 * Builds the shared prop bundle passed to `CharacterSheet` in both Right Tome
 * (`isExpanded={false}`) and Central Stage (`isExpanded`) modes.
 */
export function buildCharacterSheetSharedProps({
  isOverlayDrawer = false,
  isCompact = false,
  onNavigateMobileTab = null,
  characterWs,
  personasWs,
  presets,
  chat,
  customization = null,
  activeSheetTab,
  setActiveSheetTab,
  sheetExpanded,
  setSheetExpanded,
  setRightOpen,
  setRightTab,
  setLeftOpen,
  setLeftTab,
  setTimelinesOpen,
  activeWorkspaceSheetKind,
  runWithWorkspaceUnsavedGuard,
  scrollToChatBottom,
}) {
  const { activeCardFull, selectedCardId } = characterWs;
  const resolvedSheetCard =
    characterWs.matchedActiveCardFull ||
    (characterWs.hasActiveCharacter
      ? !isDemoCardId(selectedCardId) && activeCardFull
        ? activeCardFull
        : characterWs.activeCharacter
      : null);

  return {
    card: resolvedSheetCard,
    compactMode: isCompact,
    loading: false,
    cleanSnapshot: characterWs.cleanCardSnapshot,
    activeIntroIdx: characterWs.activeIntroIdx,
    onChangeIntroIdx: characterWs.setActiveIntroIdx,
    editingIntroTarget: characterWs.editingIntroTarget,
    onOpenIntroEditor: characterWs.handleOpenIntroEditor,
    activeTab: activeSheetTab,
    onChangeTab: setActiveSheetTab,
    saving: characterWs.cardSaving,
    busyPortrait: characterWs.busyPortrait,
    statusMsg: characterWs.cardSaveStatus,
    onChangeCardField: (patch) =>
      characterWs.setActiveCardFull((prev) => (prev ? { ...prev, ...patch } : prev)),
    onPersistCardPatch: characterWs.handlePersistCardPatch,
    onSaveCard: characterWs.handleSaveCardToPng,
    onDiscardChanges: characterWs.handleDiscardCardChanges,
    onToggleSpoilerBlur: characterWs.handleToggleSpoilerBlur,
    onTogglePin: characterWs.handleToggleActiveCardPin,
    onOpenAdvanced: () => {
      if (isCompact) {
        setActiveSheetTab((prev) => (prev === 'advanced' ? 'description' : 'advanced'));
        return;
      }
      const guardKind =
        activeWorkspaceSheetKind && activeWorkspaceSheetKind !== 'expandedCharacter'
          ? activeWorkspaceSheetKind
          : null;
      runWithWorkspaceUnsavedGuard(
        () => {
          setTimelinesOpen(false);
          presets.setEditingPromptSelection(null);
          characterWs.setEditingIntroTarget(null);
          characterWs.setCreateCharacterModalOpen(false);
          personasWs.setPersonaModalOpen(false);
          setSheetExpanded(true);
          setRightOpen(true);
          setRightTab('selected');
        },
        { targetKind: guardKind },
      );
    },
    onToggleExpand: isCompact
      ? null
      : () => {
          if (sheetExpanded) {
            runWithWorkspaceUnsavedGuard(
              () => {
                setSheetExpanded(false);
                setRightTab('selected');
                scrollToChatBottom();
              },
              { targetKind: 'expandedCharacter' },
            );
            return;
          }
          const guardKind =
            activeWorkspaceSheetKind && activeWorkspaceSheetKind !== 'expandedCharacter'
              ? activeWorkspaceSheetKind
              : null;
          runWithWorkspaceUnsavedGuard(
            () => {
              setTimelinesOpen(false);
              presets.setEditingPromptSelection(null);
              characterWs.setEditingIntroTarget(null);
              characterWs.setCreateCharacterModalOpen(false);
              personasWs.setPersonaModalOpen(false);
              if (!isOverlayDrawer) {
                setRightOpen(true);
              }
              setRightTab('selected');
              setSheetExpanded(true);
            },
            { targetKind: guardKind },
          );
        },
    onStartNewChat: async (introPayload) => {
      await chat.handleCreateNewChat?.(introPayload);
      if (isCompact) {
        onNavigateMobileTab?.('chat');
      }
    },
    onPickMainPortraitFile: characterWs.handlePickMainPortraitFile,
    onUploadGalleryPortraits: characterWs.handleUploadGalleryPortraits,
    onSelectGalleryPortrait: characterWs.handleSelectGalleryPortrait,
    onDeleteGalleryPortrait: characterWs.handleDeleteGalleryPortrait,
    onUploadIntroPortrait: characterWs.handleUploadIntroPortrait,
    onPickReplaceCardFile: characterWs.handlePickReplaceCardFile,
    onExportCard: (fmt) =>
      characterWs.handleExportCard(activeCardFull?.avatar || selectedCardId, fmt),
    onDuplicateCard: () =>
      characterWs.handleDuplicateCard(activeCardFull?.avatar || selectedCardId),
    onConvertToPersona: characterWs.handleConvertActiveCardToPersona,
    onRefreshChatPortraits: characterWs.handleRefreshChatPortraits,
    onDeleteCard: () => {
      if (!activeCardFull) return;
      characterWs.setDeleteDialog({
        kind: 'card',
        id: activeCardFull.avatar || activeCardFull.id,
        name: activeCardFull.name || activeCardFull.avatar,
        deleteChats: true,
      });
    },
    linksProps: {
      allTags: characterWs.tags,
      personas: personasWs.personas,
      worlds: characterWs.worlds,
      themePresets: customization?.allPresets || BUILTIN_THEME_PRESETS,
      activeChatFile: chat.activeChatFile,
      activeChatWorld: chat.activeChatWorld,
      busyAction: characterWs.busyLinksAction,
      onAssignTag: characterWs.handleAssignTagOnActiveCard,
      onRemoveTag: characterWs.handleRemoveTagOnActiveCard,
      onCreateAndAssignTag: characterWs.handleCreateAndAssignTagOnActiveCard,
      onImportEmbeddedTags: characterWs.handleImportEmbeddedTagsOnActiveCard,
      onBindPersona: personasWs.handleBindPersonaToActiveCard,
      onUnbindPersona: personasWs.handleUnbindPersonaFromActiveCard,
      onUnbindAllPersonas: personasWs.handleUnbindAllPersonasFromActiveCard,
      onSelectActivePersona: personasWs.handleSelectPersona,
      openaiPresets: presets.openaiPresets,
      starredPresets:
        presets.presetCategoryMeta.openai?.starred || presets.starredPresets,
      onToggleStarPreset: (val) =>
        presets.handlePresetMetaPatch('openai', { toggleStar: val }),
      activePresetName: presets.activePresets?.openai || '',
      boundPresetName: resolveCharacterBoundPreset(
        presets.presetCategoryMeta.openai?.characterBindings,
        activeCardFull?.avatar || selectedCardId,
      ),
      onBindPreset: (presetName) =>
        presets.handleBindPresetToCharacter(
          activeCardFull?.avatar || selectedCardId,
          presetName,
          'openai',
        ),
      onUnbindPreset: () =>
        presets.handleBindPresetToCharacter(
          activeCardFull?.avatar || selectedCardId,
          null,
          'openai',
        ),
      onActivatePreset: (presetName) => presets.handleSelectPreset('openai', presetName),
      onOpenPresetInspector: () => {
        if (isCompact) {
          onNavigateMobileTab?.('prompts');
          return;
        }
        setLeftOpen(true);
        setLeftTab('aiconfig');
      },
      onChangePrimaryWorld: characterWs.handleChangePrimaryWorld,
      onAddAuxWorld: (wName) => {
        const cur = Array.isArray(activeCardFull?.auxWorlds)
          ? activeCardFull.auxWorlds
          : [];
        if (!cur.includes(wName)) characterWs.handleUpdateAuxWorlds([...cur, wName]);
      },
      onRemoveAuxWorld: (wName) => {
        const cur = Array.isArray(activeCardFull?.auxWorlds)
          ? activeCardFull.auxWorlds
          : [];
        characterWs.handleUpdateAuxWorlds(cur.filter((x) => x !== wName));
      },
      onImportEmbeddedLore: characterWs.handleImportEmbeddedLoreOnActiveCard,
      onChangeChatWorld: chat.handleChangeActiveChatWorld,
      onUpdateCharacterMeta: characterWs.handleUpdateActiveCharacterMeta,
    },
  };
}
