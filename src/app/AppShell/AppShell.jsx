import { buildPromptTree, buildAssistantPrefillPrompt, computeTotalPromptTokens, resolvePromptEditorTarget, buildExtensionPromptConfigPatch } from '@core/presets/promptGroupsModel.js';
import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { useViewport } from '@core/hooks/useViewport.js';
import { fetchCharacterCard, isDemoCardId } from '@core/cards/cardsApi.js';
import { resolveScenarioFolderName } from '@core/media/mediaModel.js';
import { readCachedUiState } from '@core/session/sessionApi.js';
import { resolveLeftPageOpen } from '@core/session/workspaceNavigation.js';
import { readCachedCustomization } from '@core/customization/customizationApi.js';
import { useSessionBoot } from '@core/session/useSessionBoot.js';
import {
  TopBar,
  ToastStack,
  useToastQueue,
  WorkspaceLayout,
  NavigationRail,
  ViewTransitionStage,
} from '@ui/index.js';
import { useChatWorkspace } from '@features/chat/useChatWorkspace.js';
import { useConsoleStream } from '@features/chat/useConsoleStream.js';
import { useCharacterWorkspace } from '@features/characters/useCharacterWorkspace.js';
import { usePersonasWorkspace } from '@features/personas/usePersonasWorkspace.js';
import { useApiHubWorkspace } from '@features/api-hub/useApiHubWorkspace.js';
import { usePresetsWorkspace } from '@features/settings-tome/usePresetsWorkspace.js';
import { useRegexWorkspace } from '@features/regex/useRegexWorkspace.js';
import { useRefusalCatcher } from '@features/refusal/useRefusalCatcher.js';
import { useMessageRecap } from '@features/recap/useMessageRecap.js';
import { useAutoTitle } from '@features/auto-title/useAutoTitle.js';
import { useComfyWorkspace } from '@features/comfyui/useComfyWorkspace.js';
import { useToolsWorkspace } from '@features/tools/useToolsWorkspace.js';
import { describeComfyToolAvailability } from '@core/comfyui/toolAvailability.js';
import { useStImporter } from '@features/st-importer/useStImporter.js';
import { useCustomizationWorkspace } from '@features/customization/useCustomizationWorkspace.js';
import { useWorldsWorkspace } from '@features/worlds/useWorldsWorkspace.js';
import { useAssistantWorkspace } from '@features/assistant/useAssistantWorkspace.js';
import { ASSISTANT_PRESET_NAME } from '@core/assistant/assistantContracts.js';
import { useLoreEmbeddingNotifications } from '@features/worlds/useLoreEmbeddingNotifications.js';
import { useWorkspaceSheetDismiss } from './useWorkspaceSheetDismiss.js';
import {
  useAdaptivePanes,
  DEFAULT_TOME_WIDTH,
  MIN_SINGLE_TOME_WIDTH,
  MAX_STORED_TOME_WIDTH,
  DEFAULT_CHAT_COLUMN_WIDTH,
} from './useAdaptivePanes.js';
import { usePromptTokenTelemetry } from './usePromptTokenTelemetry.js';
import { useExtensionPromptSnapshot } from './useExtensionPromptSnapshot.js';
import { buildPromptTokenBreakdown } from '@core/presets/promptTokenBreakdown.js';
import { usePluginHost } from './usePluginHost.js';
import { usePluginDisplayTransform } from './usePluginDisplayTransform.js';
import { usePluginMessageActions } from './usePluginMessageActions.js';
import { PluginGenerationTasks } from './PluginGenerationTasks.jsx';
import { PluginConnectionTasks } from './PluginConnectionTasks.jsx';
import { PluginUiProvider } from './PluginUiProvider.jsx';
import { PluginUiSurfaces } from '@ui/molecules/PluginUiAttachments/PluginUiAttachments.jsx';
import { usePluginManager } from './usePluginManager.js';
import { buildCharacterSheetSharedProps } from './buildCharacterSheetSharedProps.js';
import { LeftTomeContent } from './LeftTomeContent.jsx';
import { RightTomeContent } from './RightTomeContent.jsx';
import { CenterWorkspaceSheets } from './CenterWorkspaceSheets.jsx';
import { AppShellOverlays } from './AppShellOverlays.jsx';
import { useMobileNavigation } from './useMobileNavigation.js';
import { useMobileCompactChrome } from './MobileCompactStage.jsx';
import { WorkspaceErrorBoundary } from '@ui/organisms/WorkspaceErrorBoundary/WorkspaceErrorBoundary.jsx';

const LazySettingsWorkspace = lazy(() =>
  import('./SettingsWorkspace.jsx').then((m) => ({
    default: m.SettingsWorkspace,
  })),
);

const LazyTopBarChatPopover = lazy(() =>
  import('@features/groups/TopBarChatPopover.jsx').then((m) => ({
    default: m.TopBarChatPopover,
  })),
);

const LazyPluginsWorkspace = lazy(() =>
  import('./PluginsWorkspace.jsx').then((m) => ({
    default: m.PluginsWorkspace,
  })),
);

const LazyMediaGalleryModal = lazy(() =>
  import('@features/media/MediaGalleryModal.jsx').then((m) => ({
    default: m.MediaGalleryModal,
  })),
);

const LazyPromptReviewModal = lazy(() =>
  import('@ui/organisms/PromptReviewModal/PromptReviewModal.jsx').then((m) => ({
    default: m.PromptReviewModal,
  })),
);

const LEFT_TABS = [
  { id: 'characters', label: 'Chars', icon: 'addressCard' },
  { id: 'chats', label: 'Chats', icon: 'comments' },
  { id: 'worldinfo', label: 'Worlds', icon: 'bookAtlas' },
  { id: 'media', label: 'Media', icon: 'images' },
  { id: 'extensions', label: 'Plugins', icon: 'puzzle' },
  { id: 'aiconfig', label: 'Prompts', icon: 'sliders' },
  { id: 'usersettings', label: 'Settings', icon: 'settings' },
];

const TOME_WIDTH_STORAGE_KEY = 'bookbound_panel_widths_v1';

function sanitizeStoredTomeWidth(width) {
  return Math.max(MIN_SINGLE_TOME_WIDTH, Math.min(MAX_STORED_TOME_WIDTH, Math.round(width)));
}

function loadInitialTomeWidths() {
  try {
    const raw = localStorage.getItem(TOME_WIDTH_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const left = Number(parsed?.left);
    const right = Number(parsed?.right);
    return {
      linked: parsed?.linked !== false,
      left: sanitizeStoredTomeWidth(
        Number.isFinite(left) && left >= MIN_SINGLE_TOME_WIDTH ? left : DEFAULT_TOME_WIDTH,
      ),
      right: sanitizeStoredTomeWidth(
        Number.isFinite(right) && right >= MIN_SINGLE_TOME_WIDTH ? right : DEFAULT_TOME_WIDTH,
      ),
    };
  } catch (_err) {
    const def = sanitizeStoredTomeWidth(DEFAULT_TOME_WIDTH);
    return { left: def, right: def, linked: true };
  }
}

export function AppShell({
  serverStatus,
  onToggleTunnel,
  onRotatePairingKey,
  tunnelBusy,
  keyRotating,
  onRefreshStatus,
}) {
  const { width: viewportWidth } = useViewport();
  const initialUiRef = useRef(null);
  if (initialUiRef.current === null) {
    initialUiRef.current = readCachedUiState() || {};
  }
  const initialUi = initialUiRef.current;

  const [chatColMaxPref, setChatColMaxPref] = useState(
    () => readCachedCustomization()?.chatColumnMaxWidth || DEFAULT_CHAT_COLUMN_WIDTH,
  );
  const [leftWidth, setLeftWidth] = useState(() => loadInitialTomeWidths().left);
  const [rightWidth, setRightWidth] = useState(() => loadInitialTomeWidths().right);
  const [linkedPaneWidths, setLinkedPaneWidths] = useState(() => loadInitialTomeWidths().linked);

  const [assistantMode, setAssistantMode] = useState(false);
  const prevRpPresetRef = useRef('');
  const prevSelectedCardForAssistantRef = useRef(null);

  const {
    layoutMode,
    leftOpen,
    rightOpen,
    setLeftOpen,
    setRightOpen,
    closeDrawers,
    hydrateDesktopPanes,
    desktopPanesRef,
    minTomeWidth,
    maxLeftTomeWidth,
    maxRightTomeWidth,
    effectiveLeftWidth,
    effectiveRightWidth,
    leftTomeInset,
    rightTomeInset,
    allowResize,
    isOverlayDrawer,
  } = useAdaptivePanes({
    viewportWidth,
    chatColumnMaxWidth: chatColMaxPref,
    initialLeftOpen: typeof initialUi.leftOpen === 'boolean' ? initialUi.leftOpen : true,
    initialRightOpen: typeof initialUi.rightOpen === 'boolean' ? initialUi.rightOpen : true,
    leftWidth,
    rightWidth,
  });

  const [viewMode, setViewMode] = useState('tavern'); // 'tavern' | 'sandbox'
  const { toasts, pushToast, dismissToast } = useToastQueue();
  useLoreEmbeddingNotifications({ pushToast, paused: viewMode === 'sandbox' });
  const [leftTab, setLeftTab] = useState(() =>
    ['assistant', 'usersettings', 'extensions', 'media'].includes(initialUi.leftTab)
      ? 'chats'
      : initialUi.leftTab || 'chats',
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pluginsOpen, setPluginsOpen] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [mediaModalLoaded, setMediaModalLoaded] = useState(false);
  const [rightTab, setRightTab] = useState(() => initialUi.rightTab || 'selected');
  const exitAssistantModeRef = useRef(null);
  const handleSelectLeftPage = useCallback((id) => {
    if (id === 'media' && layoutMode !== 'compact') {
      setMediaModalLoaded(true);
      setMediaOpen(true);
      return;
    }
    if (id === 'extensions' && layoutMode !== 'compact') {
      setPluginsOpen(true);
      return;
    }
    if (id === 'usersettings' && layoutMode !== 'compact') {
      setSettingsOpen(true);
      return;
    }
    if (assistantModeRef.current && (id === 'characters' || id === 'chats')) {
      exitAssistantModeRef.current?.({ openRight: true, targetLeftTab: id });
      setLeftOpen(true);
      setLeftTab(id);
      return;
    }
    setLeftOpen((isOpen) => resolveLeftPageOpen(leftTab, id, isOpen));
    setLeftTab(id);
  }, [leftTab, setLeftOpen, layoutMode]);
  const [aiSubTab, setAiSubTab] = useState(() => initialUi.aiSubTab || 'prompts');
  const [charSplitRatio, setCharSplitRatio] = useState(() => {
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem('nexustavern_char_split_ratio');
        if (raw !== null && raw.trim() !== '') {
          const parsed = Number(raw);
          if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
            return Number(parsed.toFixed(6));
          }
        }
      } catch {
        // ignore storage errors
      }
    }
    return initialUi.charSplitRatio ?? null;
  });

  const [activeSheetTab, setActiveSheetTab] = useState(
    () => initialUi.activeSheetTab || 'description',
  );
  const [activeSheetScreen, setActiveSheetScreen] = useState('definitions');
  const [sheetExpanded, setSheetExpanded] = useState(() => Boolean(initialUi.sheetExpanded));

  // Central workspace sheet refs & cross-domain bridges
  const createCharacterSheetRef = useRef(null);
  const introEditorSheetRef = useRef(null);
  const centerSheetSurfaceRef = useRef(null);
  const workspaceGuardBridgeRef = useRef({
    activeKind: null,
    isCardDirty: false,
    runGuard: (fn) => fn?.(),
  });
  const runWithWorkspaceUnsavedGuard = useCallback((proceedAction, opts) => {
    workspaceGuardBridgeRef.current.runGuard(proceedAction, opts);
  }, []);

  const [qrModalOpen, setQrModalOpen] = useState(false);
  const chatComposerRef = useRef(null);
  const beforeSendBridgeRef = useRef(null);
  const beforeSend = useCallback((input) => {
    if (!beforeSendBridgeRef.current) throw new Error('Plugin send owner unavailable.');
    return beforeSendBridgeRef.current(input);
  }, []);
  const chatStreamRef = useRef(null);
  const [timelinesOpen, setTimelinesOpen] = useState(() => Boolean(initialUi.timelinesOpen));
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [topBarPopoverOpen, setTopBarPopoverOpen] = useState(false);
  const [inspectedGroupMemberId, setInspectedGroupMemberId] = useState('');

  const loadCardsAndPersonasRef = useRef(null);
  const presetBridgeRef = useRef({
    refreshCategory: async () => null,
    setEditingPromptSelection: () => {},
    setStatusMsg: () => {},
  });
  const personaBridgeRef = useRef({
    setModalOpen: () => {},
    onLoaded: () => {},
    onUpdated: () => {},
  });
  const chatSessionBridgeRef = useRef({
    activeChatFile: '',
    chatFilesLength: 0,
    mapServerMsgToUi: null,
    setMessages: null,
    setChatMetaStats: null,
    setChatFiles: null,
    setTimelineChats: null,
    resetSession: () => {},
  });

  const assistantModeRef = useRef(assistantMode);
  assistantModeRef.current = assistantMode;

  const handleHydrateServerUiState = useCallback(
    (srvUi) => {
      if (assistantModeRef.current) {
        hydrateDesktopPanes(true, false);
        setLeftTab('assistant');
      } else {
        hydrateDesktopPanes(srvUi.leftOpen, srvUi.rightOpen);
        setLeftTab(['assistant', 'usersettings', 'extensions', 'media'].includes(srvUi.leftTab) ? 'chats' : srvUi.leftTab || 'chats');
      }
      setRightTab(srvUi.rightTab);
      setActiveSheetTab(srvUi.activeSheetTab);
      setAiSubTab(srvUi.aiSubTab);
      setTimelinesOpen(Boolean(srvUi.timelinesOpen));
      setSheetExpanded(Boolean(srvUi.sheetExpanded));
      if (srvUi.charSplitRatio !== null && srvUi.charSplitRatio !== undefined) {
        setCharSplitRatio(srvUi.charSplitRatio);
      }
    },
    [hydrateDesktopPanes],
  );

  const boot = useSessionBoot({
    isMobile: isOverlayDrawer,
    uiSnapshot: {
      desktopLeftOpen: desktopPanesRef.current.leftOpen,
      desktopRightOpen: desktopPanesRef.current.rightOpen,
      leftOpen,
      rightOpen,
      leftTab: leftTab === 'assistant' ? 'chats' : leftTab,
      rightTab,
      activeSheetTab,
      aiSubTab,
      timelinesOpen,
      sheetExpanded,
      charSplitRatio,
    },
    onHydrateServerUiState: handleHydrateServerUiState,
    loadCardsAndPersonasRef,
  });

  const backgroundReady = !boot.bootSplashOpen;
  const consoleStream = useConsoleStream({
    enabled: Boolean(consoleOpen),
  });

  const scrollToChatBottom = useCallback(() => {
    requestAnimationFrame(() => {
      if (chatStreamRef.current) {
        chatStreamRef.current.scrollTop = chatStreamRef.current.scrollHeight;
      }
    });
  }, []);

  const handleResetActiveCardChatSession = useCallback(() => {
    chatSessionBridgeRef.current.resetSession();
  }, []);

  const handleSetPersonaModalOpenBridge = useCallback((nextOpen) => {
    personaBridgeRef.current.setModalOpen(nextOpen);
  }, []);

  const handlePersonasLoadedFromBootOrRefresh = useCallback((personaRes) => {
    personaBridgeRef.current.onLoaded(personaRes);
  }, []);

  const handlePersonasUpdatedList = useCallback((nextPersonas) => {
    personaBridgeRef.current.onUpdated(nextPersonas);
  }, []);

  const handleRefreshOpenaiPresetsSafe = useCallback(() => {
    return presetBridgeRef.current.refreshCategory('openai')?.catch?.(() => null);
  }, []);

  const handleSetEditingPromptSelectionBridge = useCallback((nextVal) => {
    presetBridgeRef.current.setEditingPromptSelection(nextVal);
  }, []);

  const handleHubModelErrorBridge = useCallback((msg) => {
    presetBridgeRef.current.setStatusMsg(msg);
  }, []);

  const mobileNavBridgeRef = useRef({ navigateTab: () => {} });
  const handleNavigateMobileTabBridge = useCallback((tabId) => {
    mobileNavBridgeRef.current.navigateTab(tabId);
  }, []);

  const isCompactLayout = layoutMode === 'compact';

  const characterWs = useCharacterWorkspace({
    isMobile: isOverlayDrawer,
    isCompact: isCompactLayout,
    onNavigateMobileTab: handleNavigateMobileTabBridge,
    sheetExpanded,
    setSheetExpanded,
    setLeftOpen,
    setRightOpen,
    setLeftTab,
    setRightTab,
    setTimelinesOpen,
    setEditingPromptSelection: handleSetEditingPromptSelectionBridge,
    setPersonaModalOpen: handleSetPersonaModalOpenBridge,
    consumeRestoredCardAvatar: boot.consumeRestoredCardAvatar,
    retireRestorePointers: boot.retireRestorePointers,
    recordSessionPointer: boot.recordSessionPointer,
    forgetDeletedCharactersSession: boot.forgetDeletedCharactersSession,
    runWithWorkspaceUnsavedGuard,
    workspaceGuardBridgeRef,
    onPersonasLoaded: handlePersonasLoadedFromBootOrRefresh,
    onPersonasUpdated: handlePersonasUpdatedList,
    onRefreshOpenaiPresets: handleRefreshOpenaiPresetsSafe,
    onResetActiveCardChatSession: handleResetActiveCardChatSession,
    scrollToChatBottom,
    pushToast,
  });

  useEffect(() => {
    setActiveSheetScreen('definitions');
  }, [characterWs.selectedCardId]);

  useEffect(() => {
    const onHoverOpen = () => setTopBarPopoverOpen(true);
    window.addEventListener('nexustavern:topbar-group-hover-open', onHoverOpen);
    return () => window.removeEventListener('nexustavern:topbar-group-hover-open', onHoverOpen);
  }, []);

  const activeGroupParticipantIds = useMemo(() => {
    const grp = characterWs.activeGroup;
    if (!characterWs.isGroupSelected || !grp) return [];
    const list = [];
    const seen = new Set();
    const scenarioId = String(grp.scenarioCard || '').trim();
    if (scenarioId) {
      seen.add(scenarioId);
      list.push(scenarioId);
    }
    for (const m of Array.isArray(grp.members) ? grp.members : []) {
      if (m && !seen.has(m)) {
        seen.add(m);
        list.push(m);
      }
    }
    return list;
  }, [characterWs.isGroupSelected, characterWs.activeGroup]);

  useEffect(() => {
    if (!characterWs.isGroupSelected) {
      setInspectedGroupMemberId('');
      return;
    }
    setInspectedGroupMemberId((prev) =>
      prev && activeGroupParticipantIds.includes(prev)
        ? prev
        : activeGroupParticipantIds[0] || '',
    );
  }, [characterWs.isGroupSelected, characterWs.activeGroup?.id, activeGroupParticipantIds]);

  const { commitLoadedActiveCard } = characterWs;
  const activeCardFullAvatar = characterWs.activeCardFull?.avatar || '';
  useEffect(() => {
    if (!characterWs.isGroupSelected || !inspectedGroupMemberId) return undefined;
    if (activeCardFullAvatar === inspectedGroupMemberId) return undefined;
    let cancelled = false;
    fetchCharacterCard(inspectedGroupMemberId)
      .then((full) => {
        if (!cancelled && full) {
          commitLoadedActiveCard(full, { resetIntroState: true });
        }
      })
      .catch(() => {
        // ignore missing member card
      });
    return () => {
      cancelled = true;
    };
  }, [
    characterWs.isGroupSelected,
    inspectedGroupMemberId,
    activeCardFullAvatar,
    commitLoadedActiveCard,
  ]);

  loadCardsAndPersonasRef.current = characterWs.loadCardsAndPersonas;

  const personasWs = usePersonasWorkspace({
    isMobile: isOverlayDrawer,
    selectedCardId: characterWs.selectedCardId,
    activeCardFull: characterWs.activeCardFull,
    chatSessionBridgeRef,
    setBusyLinksAction: characterWs.setBusyLinksAction,
    setCardSaveStatus: characterWs.setCardSaveStatus,
    setTimelinesOpen,
    setEditingPromptSelection: handleSetEditingPromptSelectionBridge,
    setEditingIntroTarget: characterWs.setEditingIntroTarget,
    setCreateCharacterModalOpen: characterWs.setCreateCharacterModalOpen,
    setSheetExpanded,
    setLeftOpen,
    setRightOpen,
    runWithWorkspaceUnsavedGuard,
    markOnboardingDismissed: boot.markOnboardingDismissed,
    pushToast,
  });

  personaBridgeRef.current = {
    setModalOpen: personasWs.setPersonaModalOpen,
    onLoaded: personasWs.syncPersonasFromServer,
    onUpdated: personasWs.updatePersonasList,
  };

  const apiHub = useApiHubWorkspace({
    onModelError: handleHubModelErrorBridge,
  });

  const presets = usePresetsWorkspace({
    isMobile: isOverlayDrawer,
    selectedCardId: characterWs.selectedCardId,
    loadingCards: characterWs.loadingCards,
    ensureSessionPromise: boot.ensureSessionPromise,
    queueSessionPatch: boot.queueSessionPatch,
    onHydrateApiHub: apiHub.setApiHubState,
    setTimelinesOpen,
    setSheetExpanded,
    setEditingIntroTarget: characterWs.setEditingIntroTarget,
    setCreateCharacterModalOpen: characterWs.setCreateCharacterModalOpen,
    setPersonaModalOpen: personasWs.setPersonaModalOpen,
    setRightOpen,
    runWithWorkspaceUnsavedGuard,
    scrollToChatBottom,
    pushToast,
  });

  const handleWorldsPushToast = useCallback(
    ({ message, tone = 'info' }) => pushToast({ variant: tone, message }),
    [pushToast],
  );

  const worldsWs = useWorldsWorkspace({
    onSyncAvailableWorlds: characterWs.setWorlds,
    ensureSessionPromise: boot.ensureSessionPromise,
    queueSessionPatch: boot.queueSessionPatch,
    runWithWorkspaceUnsavedGuard,
    pushToast: handleWorldsPushToast,
  });

  const handleOpenBeforeLoreEditor = useCallback(() => {
    setTimelinesOpen(false);
    presets.setEditingPromptSelection(null);
    characterWs.setEditingIntroTarget(null);
    characterWs.setCreateCharacterModalOpen(false);
    personasWs.setPersonaModalOpen(false);
    setSheetExpanded(false);
  }, [
    setTimelinesOpen,
    presets,
    characterWs,
    personasWs,
    setSheetExpanded,
  ]);

  presetBridgeRef.current = {
    refreshCategory: presets.refreshCategoryListState,
    setEditingPromptSelection: presets.setEditingPromptSelection,
    setStatusMsg: presets.setPresetStatusMsg,
  };

  const chat = useChatWorkspace({
    isMobile: isOverlayDrawer,
    cards: characterWs.cards,
    groups: characterWs.groups,
    selectedCardId: characterWs.selectedCardId,
    selectedCardIdRef: characterWs.selectedCardIdRef,
    hasActiveCharacter: characterWs.hasActiveCharacter,
    activeCharacter: characterWs.activeCharacter,
    activeCardFull: characterWs.activeCardFull,
    matchedActiveCardFull: characterWs.matchedActiveCardFull,
    activeIntroIdx: characterWs.activeIntroIdx,
    setActiveIntroIdx: characterWs.setActiveIntroIdx,
    commitLoadedActiveCard: characterWs.commitLoadedActiveCard,
    patchCardChatSummary: characterWs.patchCardChatSummary,
    handleDeleteCard: characterWs.handleDeleteCard,
    setCardSaveStatus: characterWs.setCardSaveStatus,
    personaName: personasWs.personaName,
    activePersonaAvatar: personasWs.activePersonaAvatar,
    sessionPersonaHintRef: personasWs.sessionPersonaHintRef,
    syncSessionPersona: personasWs.syncSessionPersona,
    activeOpenaiDoc: presets.activeOpenaiDoc,
    apiHubState: apiHub.apiHubState,
    setApiHubState: apiHub.setApiHubState,
    timelinesOpen,
    setTimelinesOpen,
    setEditingPromptSelection: presets.setEditingPromptSelection,
    setEditingIntroTarget: characterWs.setEditingIntroTarget,
    setEditingLoreTarget: worldsWs.setEditingLoreTarget,
    setCreateCharacterModalOpen: characterWs.setCreateCharacterModalOpen,
    setPersonaModalOpen: personasWs.setPersonaModalOpen,
    setSheetExpanded,
    setLeftOpen,
    setRightOpen,
    setLeftTab,
    setRightTab,
    consumeRestoredChatFile: boot.consumeRestoredChatFile,
    recordSessionPointer: boot.recordSessionPointer,
    forgetDeletedCharacterChats: boot.forgetDeletedCharacterChats,
    finishBootSplash: boot.finishBootSplash,
    runWithWorkspaceUnsavedGuard,
    chatStreamRef,
    chatComposerRef,
    scrollToChatBottom,
    pushToast,
    beforeSend,
  });

  // Empty experimental host, owned by this shell; never passed to features or UI.
  const pluginHostOwner = usePluginHost(chat.pluginContext);
  beforeSendBridgeRef.current = (input) => pluginHostOwner.interceptSend(input);
  const pluginManager = usePluginManager(pluginHostOwner);
  const displayTransform = usePluginDisplayTransform(pluginHostOwner, chat.pluginContext);
  const pluginMessageActions = usePluginMessageActions(pluginHostOwner, chat.pluginContext, chat.messages);

  chatSessionBridgeRef.current = {
    activeChatFile: chat.activeChatFile,
    chatFilesLength: chat.chatFiles.length,
    mapServerMsgToUi: chat.mapServerMsgToUi,
    setMessages: chat.setMessages,
    setChatMetaStats: chat.setChatMetaStats,
    setChatFiles: chat.setChatFiles,
    setTimelineChats: chat.setTimelineChats,
    resetSession: chat.resetActiveCardChatSession,
  };

  const activeCharacterAvatar = !isDemoCardId(characterWs.selectedCardId)
    ? characterWs.activeCharacter?.avatar || characterWs.selectedCardId || ''
    : '';

  const { handleUpdateActiveCharacterMeta } = characterWs;
  const handleClearCharacterTheme = useCallback(
    () => handleUpdateActiveCharacterMeta?.({ themePresetId: null }),
    [handleUpdateActiveCharacterMeta],
  );

  const handleCustomizationNotify = useCallback(
    (message, tone = 'info') => pushToast({ message, tone }),
    [pushToast],
  );

  const customization = useCustomizationWorkspace({
    characterThemePresetId: characterWs.activeCardFull?.characterMeta?.themePresetId || null,
    onClearCharacterTheme: handleClearCharacterTheme,
    activePortraitUrl:
      chat.activeCharacterAvatarUrl || characterWs.activeCharacter?.avatarUrl || null,
    activeCharacterAvatar,
    activeCharacter: characterWs.hasActiveCharacter && !isDemoCardId(characterWs.selectedCardId)
      ? characterWs.activeCharacter
      : null,
    availableCharacters: characterWs.cards,
    onSelectCharacter: characterWs.stableHandleSelectCard,
    onNotify: handleCustomizationNotify,
  });

  const lowGpu = Boolean(customization.config.system?.lowGpu);
  const lowGpuOverrides = customization.config.system?.lowGpuOverrides || {};
  const replyShaderLowGpu = lowGpu && !lowGpuOverrides.replyShader;
  const splashTransitionLowGpu = lowGpu && !lowGpuOverrides.splashTransition;
  const idleFade = Boolean(customization.config.idleFade);
  const shaderStyle =
    customization.config.shaderStyle === 'off' ? 'none' : customization.config.shaderStyle;
  const shaderIntensity =
    customization.config.shaderStyle === 'off'
      ? 0
      : Number((customization.config.shaderIntensity / 100).toFixed(2));

  useEffect(() => {
    const nextMax = Number(customization.config.chatColumnMaxWidth) || DEFAULT_CHAT_COLUMN_WIDTH;
    setChatColMaxPref((prev) => (prev === nextMax ? prev : nextMax));
  }, [customization.config.chatColumnMaxWidth]);

  // Global shortcut Ctrl+Shift+U to toggle UI Kit Sandbox page
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.code === 'KeyU' || e.key?.toLowerCase() === 'u')) {
        e.preventDefault();
        setViewMode((prev) => (prev === 'sandbox' ? 'tavern' : 'sandbox'));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Persist user-selected tome widths to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(
        TOME_WIDTH_STORAGE_KEY,
        JSON.stringify({
          left: sanitizeStoredTomeWidth(leftWidth),
          right: sanitizeStoredTomeWidth(rightWidth),
          linked: linkedPaneWidths,
        }),
      );
    } catch (_err) {
      // ignore storage quota errors
    }
  }, [leftWidth, rightWidth, linkedPaneWidths]);

  const regexWorkspace = useRegexWorkspace({
    enabled: backgroundReady,
    activeCardAvatar: characterWs.hasActiveCharacter
      ? characterWs.activeCharacter.avatar || characterWs.activeCharacter.id
      : '',
    activePresetName: presets.activePresets?.openai || 'Default',
    onNotify: (message, tone = 'info') => pushToast({ variant: tone, message }),
  });

  const refusalCatcher = useRefusalCatcher({
    enabled: backgroundReady,
    connections: apiHub.apiHubState?.connections || [],
    activeConnectionId:
      apiHub.apiHubState?.activeConnectionId || apiHub.apiHubState?.activeProviderId || '',
    activeModelId: apiHub.apiHubState?.activeModelId || '',
    onNotify: (message, tone = 'info') => pushToast({ variant: tone, message }),
  });

  const comfyWorkspace = useComfyWorkspace({
    enabled: backgroundReady,
    onNotify: (message, tone = 'info') => pushToast({ variant: tone, message }),
  });
  const toolsWorkspace = useToolsWorkspace({
    enabled: backgroundReady,
    availableTools: comfyWorkspace.connection ? describeComfyToolAvailability(comfyWorkspace.config, comfyWorkspace.connection) : [],
    onNotify: (message, tone = 'info') => pushToast({ variant: tone, message }),
  });
  const messageRecap = useMessageRecap({
    enabled: backgroundReady,
    onNotify: (message, tone = 'info') => pushToast({ variant: tone, message }),
  });
  const autoTitle = useAutoTitle({
    enabled: backgroundReady,
    onNotify: (message, tone = 'info') => pushToast({ variant: tone, message }),
  });

  const stImporter = useStImporter({
    enabled: backgroundReady,
    onImportCompleted: async (report) => {
      boot.markOnboardingDismissed({ closeModal: false });
      const cats = report?.categories || {};
      const tasks = [
        characterWs.loadCardsAndPersonas(),
        worldsWs.refreshWorlds(),
        regexWorkspace.syncWorkspace(),
        chat.reloadActiveCharacterChatList(),
        Promise.resolve(onRefreshStatus?.()),
      ];
      if ((cats.backgrounds?.imported || 0) > 0) {
        tasks.push(customization.refreshBackgrounds());
      }
      if ((cats.presets?.imported || 0) > 0) {
        if (presets.isCurrentPresetDirty) {
          tasks.push(
            presets.refreshCategoryListState('openai'),
            presets.refreshCategoryListState('textgen').catch(() => null),
          );
        } else {
          tasks.push(presets.loadPresetsAndVault());
        }
      }
      await Promise.all(tasks);
    },
    onNotify: (message, tone = 'info') => pushToast({ variant: tone, message }),
  });

  // Surface completed card and gallery events/errors as TopBar notifications
  useEffect(() => {
    const text = String(characterWs.cardSaveStatus || '').trim();
    if (!text || text.endsWith('...')) return;
    const isErr = /^(error|upload error|switch failed|remove failed|unbind error|lore error)/i.test(text);
    pushToast({
      variant: isErr ? 'error' : 'success',
      message: text,
    });
  }, [characterWs.cardSaveStatus, pushToast]);

  useEffect(() => {
    const text = String(characterWs.galleryStatus || '').trim();
    if (!text || text.endsWith('...')) return;
    const isErr = /failed|error/i.test(text);
    pushToast({
      variant: isErr ? 'error' : 'success',
      message: text,
    });
  }, [characterWs.galleryStatus, pushToast]);

  const handleToggleTunnelWithToast = useCallback(
    async (rotate = false, targetPort, provider = 'serveo') => {
      if (!onToggleTunnel) return;
      try {
        const res = await onToggleTunnel(rotate, targetPort, provider);
        if (res?.isStopping) {
          pushToast({ variant: 'info', message: 'Mobile tunnel stopped' });
        } else if (rotate) {
          pushToast({ variant: 'success', message: 'Encrypted tunnel key rotated' });
        } else if (res?.tunnel?.active) {
          pushToast({ variant: 'success', message: 'Encrypted mobile tunnel enabled' });
        } else if (res?.tunnel?.error) {
          pushToast({ variant: 'error', message: res.tunnel.error });
        }
      } catch (err) {
        pushToast({
          variant: 'error',
          message: `Tunnel error: ${err?.message || 'Failed to toggle mobile tunnel'}`,
        });
      }
    },
    [onToggleTunnel, pushToast],
  );

  const handleRotatePairingKeyWithToast = useCallback(async () => {
    if (!onRotatePairingKey) return;
    try {
      await onRotatePairingKey();
      pushToast({ variant: 'success', message: 'Session pairing key rotated' });
    } catch (err) {
      pushToast({
        variant: 'error',
        message: err?.message || 'Failed to rotate pairing key',
      });
    }
  }, [onRotatePairingKey, pushToast]);

  const { handlePatchConfig: handlePatchRecapConfig } = messageRecap;
  const { handlePatchConfig: handlePatchAutoTitleConfig } = autoTitle;
  const { handleUpdateActiveGroup } = characterWs;
  const { handleSaveEditedPromptInDoc } = presets;
  const extensionPromptContributions = useExtensionPromptSnapshot({ characterWs, chat, presets, apiHub,
    enabled: leftTab === 'aiconfig' || rightTab === 'aiconfig' });
  const handleSavePromptWithContext = useCallback((updatedPrompt) => {
    const extPatch = buildExtensionPromptConfigPatch(updatedPrompt);
    if (extPatch?.extensionId === 'recap') {
      handlePatchRecapConfig(extPatch.patch, { immediate: true });
      return;
    }
    if (extPatch?.extensionId === 'auto-title') {
      handlePatchAutoTitleConfig(extPatch.patch, { immediate: true });
      return;
    }
    if (extPatch?.extensionId === 'group-chat') {
      handleUpdateActiveGroup?.(extPatch.patch);
      return;
    }
    handleSaveEditedPromptInDoc(updatedPrompt);
  }, [handlePatchRecapConfig, handlePatchAutoTitleConfig, handleUpdateActiveGroup, handleSaveEditedPromptInDoc]);
  const { chatHistoryTokenBreakdown, promptTokenContext: basePromptTokenContext, lorebookTokens } = usePromptTokenTelemetry({
    hasActiveCharacter: characterWs.hasActiveCharacter,
    committedChatCardId: chat.committedChatCardId,
    selectedCardId: characterWs.selectedCardId,
    activeChatFile: chat.activeChatFile,
    chatMetaStats: chat.chatMetaStats,
    messages: chat.messages,
    activeCardFull: characterWs.activeCardFull,
    activeCharacter: characterWs.activeCharacter,
    personaName: personasWs.personaName,
    activePersonaObj: personasWs.activePersonaObj,
    regexWorkspace,
    recapConfig: messageRecap.config,
    autoTitleConfig: autoTitle.config,
    promptCachingConfig: customization.config?.chatAndAi?.promptCaching || null,
    activeModelMeta: apiHub.activeModelMeta,
  });
  const promptTokenContext = useMemo(() => ({ ...basePromptTokenContext,
    activeGroup: characterWs.activeGroup || null,
    extensionPromptContributions, extensionPromptData: presets.activeOpenaiDoc?.data,
    extensionPromptMetadata: Object.fromEntries((pluginManager.snapshot?.entries || []).map((entry) =>
      [entry.id, { name: entry.manifest?.name || entry.name, icon: entry.icon || 'puzzle' }])),
    onSaveExtensionPrompt: handleSavePromptWithContext,
  }), [basePromptTokenContext, characterWs.activeGroup, extensionPromptContributions, presets.activeOpenaiDoc?.data,
    pluginManager.snapshot?.entries, handleSavePromptWithContext]);

  const topBarParticipants = [
    ...(characterWs.isGroupSelected && characterWs.activeGroup
      ? (() => {
          const cardMap = new Map();
          for (const c of characterWs.cards || []) {
            if (c?.id) cardMap.set(c.id, c);
            if (c?.avatar) cardMap.set(c.avatar, c);
          }
          const disabledSet = new Set(characterWs.activeGroup.disabledMembers || []);
          const list = [];
          if (characterWs.activeGroup.scenarioCard) {
            const sc = cardMap.get(characterWs.activeGroup.scenarioCard);
            const scName = sc?.name || characterWs.activeGroup.scenarioCard.replace(/\.[^.]+$/, '');
            list.push({
              id: `group-scenario-${characterWs.activeGroup.scenarioCard}`,
              name: scName,
              title: `Scenario: ${scName}`,
              avatarUrl: sc?.thumbnailUrl || sc?.avatarUrl || characterWs.activeGroup.scenarioThumbnailUrl || null,
              initials: String(scName).trim().slice(0, 2).toUpperCase() || 'SC',
            });
          }
          for (const avatar of characterWs.activeGroup.members || []) {
            if (disabledSet.has(avatar)) continue;
            const c = cardMap.get(avatar);
            const name = c?.name || avatar.replace(/\.[^.]+$/, '');
            list.push({
              id: `group-member-${avatar}`,
              name,
              title: name,
              avatarUrl: c?.thumbnailUrl || c?.avatarUrl || null,
              initials: String(name).trim().slice(0, 2).toUpperCase() || 'CH',
            });
          }
          return list;
        })()
      : characterWs.hasActiveCharacter
        ? [
            {
              id: `character-${characterWs.selectedCardId || 'active'}`,
              name: characterWs.activeCharacter.name || 'Character',
              avatarUrl: chat.activeCharacterAvatarUrl,
              initials: characterWs.activeCharacter.initials || 'CH',
            },
          ]
        : []),
    {
      id: `persona-${personasWs.activePersonaAvatar || personasWs.personaName || 'user'}`,
      kind: 'persona',
      name: personasWs.personaName || 'User',
      avatarUrl: personasWs.activePersonaAvatarUrl,
      initials: String(personasWs.personaName || 'ME').trim().slice(0, 2).toUpperCase() || 'ME',
    },
  ];

  const topBarTokenBreakdown = useMemo(() => {
    const doc = presets.activeOpenaiDoc;
    const promptTokens = computeTotalPromptTokens(
      buildPromptTree(doc?.orderedPrompts || [], promptTokenContext),
      promptTokenContext,
      buildAssistantPrefillPrompt(doc?.data || {}, promptTokenContext),
    );
    return buildPromptTokenBreakdown(promptTokens, chatHistoryTokenBreakdown.activeTokens, lorebookTokens);
  }, [presets.activeOpenaiDoc, promptTokenContext, chatHistoryTokenBreakdown.activeTokens, lorebookTokens]);
  const totalPromptTokens = topBarTokenBreakdown.totalTokens;

  const resolvedEditingPrompt = useMemo(
    () =>
      resolvePromptEditorTarget(
        presets.activeOpenaiDoc?.orderedPrompts || [],
        presets.editingPromptSelection,
        promptTokenContext,
        presets.activeOpenaiDoc?.data || null,
      ),
    [
      presets.activeOpenaiDoc?.orderedPrompts,
      presets.activeOpenaiDoc?.data,
      presets.editingPromptSelection,
      promptTokenContext,
    ],
  );

  const { setEditingPromptSelection, handleSaveEditedGroupInDoc } = presets;

  useEffect(() => {
    if (
      !presets.loadingPreset &&
      presets.activeOpenaiDoc &&
      presets.editingPromptSelection &&
      !resolvedEditingPrompt
    ) {
      setEditingPromptSelection(null);
    }
  }, [
    presets.loadingPreset,
    presets.activeOpenaiDoc,
    presets.editingPromptSelection,
    resolvedEditingPrompt,
    setEditingPromptSelection,
  ]);

  const handleSaveGroupWithContext = useCallback(
    (updatedGroup) => handleSaveEditedGroupInDoc(updatedGroup, promptTokenContext),
    [handleSaveEditedGroupInDoc, promptTokenContext],
  );

  const sheetDismiss = useWorkspaceSheetDismiss({
    viewMode,
    createCharacterModalOpen: characterWs.createCharacterModalOpen,
    setCreateCharacterModalOpen: characterWs.setCreateCharacterModalOpen,
    personaModalOpen: personasWs.personaModalOpen,
    setPersonaModalOpen: personasWs.setPersonaModalOpen,
    resolvedEditingPrompt,
    setEditingPromptSelection: presets.setEditingPromptSelection,
    resolvedEditingIntro: characterWs.resolvedEditingIntro,
    setEditingIntroTarget: characterWs.setEditingIntroTarget,
    editingLoreTarget: worldsWs.editingLoreTarget,
    setEditingLoreTarget: worldsWs.setEditingLoreTarget,
    sheetExpanded,
    setSheetExpanded,
    setRightTab,
    matchedActiveCardFull: characterWs.matchedActiveCardFull,
    hasActiveCharacter: characterWs.hasActiveCharacter,
    isActiveCardDirty: characterWs.isActiveCardDirty,
    activeCardFull: characterWs.activeCardFull,
    activeCharacterName: characterWs.activeCharacter?.name,
    cardSaving: characterWs.cardSaving,
    handleSaveCardToPng: characterWs.handleSaveCardToPng,
    handleDiscardCardChanges: characterWs.handleDiscardCardChanges,
    createCharacterSheetRef,
    personaSheetRef: personasWs.personaSheetRef,
    promptEditorSheetRef: presets.promptEditorSheetRef,
    introEditorSheetRef,
    loreEditorSheetRef: worldsWs.loreEditorSheetRef,
    centerSheetSurfaceRef,
    workspaceGuardBridgeRef,
    scrollToChatBottom,
  });

  const mobileNav = useMobileNavigation({
    layoutMode,
    viewMode,
    setViewMode,
    activeWorkspaceSheetKind: sheetDismiss.activeWorkspaceSheetKind,
    requestCloseActiveWorkspaceSheet: sheetDismiss.requestCloseActiveWorkspaceSheet,
    timelinesOpen,
    onCloseTimelines: chat.handleBackToChat,
    activeSheetScreen,
    setActiveSheetScreen,
    sheetExpanded,
    setSheetExpanded,
    runWithWorkspaceUnsavedGuard,
    onRefreshChatBranches: chat.reloadActiveCharacterChatList,
  });

  mobileNavBridgeRef.current.navigateTab = mobileNav.navigateMobileTab;

  const characterSheetSharedProps = buildCharacterSheetSharedProps({
    onRefreshWorlds: worldsWs.refreshWorlds,
    isOverlayDrawer,
    isCompact: isCompactLayout,
    onNavigateMobileTab: mobileNav.navigateMobileTab,
    characterWs,
    personasWs,
    presets,
    chat,
    customization,
    activeSheetTab,
    setActiveSheetTab,
    activeSheetScreen,
    setActiveSheetScreen,
    sheetExpanded,
    setSheetExpanded,
    setRightOpen,
    setRightTab,
    setLeftOpen,
    setLeftTab,
    setTimelinesOpen,
    activeWorkspaceSheetKind: sheetDismiss.activeWorkspaceSheetKind,
    runWithWorkspaceUnsavedGuard,
    scrollToChatBottom,
  });

  const activeScenarioMediaFolder = useMemo(
    () => resolveScenarioFolderName(characterWs.activeCharacter, characterWs.activeCardFull),
    [characterWs.activeCharacter, characterWs.activeCardFull],
  );

  const handleAttachGalleryFiles = useCallback(async (files) => {
    await chatComposerRef.current?.addAttachments?.(files);
  }, []);

  const mediaSharedProps = useMemo(
    () => ({
      scenarioFolder: activeScenarioMediaFolder,
      onAttachFiles: handleAttachGalleryFiles,
      onNotifyToast: (message, tone = 'info') => pushToast({ message, tone }),
    }),
    [activeScenarioMediaFolder, handleAttachGalleryFiles, pushToast],
  );

  const assistantWs = useAssistantWorkspace({
    enabled: assistantMode,
    activeProviderId:
      apiHub.apiHubState?.activeConnectionId ||
      apiHub.apiHubState?.activeProviderId ||
      '',
    activeModelId: apiHub.apiHubState?.activeModelId || '',
    activeModelName: apiHub.apiHubState?.activeModelName || '',
    onNotifyToast: (message, tone = 'info') => pushToast({ message, tone }),
    onRefreshWorlds: () => worldsWs.refreshWorlds?.(),
    onRefreshSettings: () => customization.reloadCustomization?.(),
  });

  const {
    openaiPresets: assistantOpenaiPresets,
    activePresets: assistantActivePresets,
    handleSelectPreset: handleSelectAssistantPreset,
  } = presets;

  // Auto-select "NexusTavern - Base Assistant" when in Assistant Mode
  useEffect(() => {
    if (!assistantMode) return;
    const list = assistantOpenaiPresets || [];
    if (!list.includes(ASSISTANT_PRESET_NAME)) return;
    const current = assistantActivePresets?.openai || '';
    if (current && current !== ASSISTANT_PRESET_NAME) {
      prevRpPresetRef.current = current;
    }
    if (current !== ASSISTANT_PRESET_NAME) {
      handleSelectAssistantPreset?.('openai', ASSISTANT_PRESET_NAME);
    }
  }, [assistantMode, assistantOpenaiPresets, assistantActivePresets?.openai, handleSelectAssistantPreset]);

  const handleEnterAssistantMode = useCallback(() => {
    setAssistantMode(true);
    setRightOpen(false);
    setLeftTab('assistant');
    setLeftOpen(true);
  }, [setRightOpen, setLeftTab, setLeftOpen]);

  const handleExitAssistantMode = useCallback(
    ({ openRight = true, targetLeftTab = null } = {}) => {
      setAssistantMode(false);
      setLeftTab((prev) => targetLeftTab || (prev === 'assistant' ? 'chats' : prev));
      if (openRight && layoutMode !== 'compact') {
        setRightOpen(true);
      }
      const prevPreset = prevRpPresetRef.current;
      if (
        prevPreset &&
        prevPreset !== ASSISTANT_PRESET_NAME &&
        assistantActivePresets?.openai === ASSISTANT_PRESET_NAME
      ) {
        handleSelectAssistantPreset?.('openai', prevPreset);
      }
    },
    [layoutMode, setRightOpen, setLeftTab, assistantActivePresets?.openai, handleSelectAssistantPreset],
  );
  exitAssistantModeRef.current = handleExitAssistantMode;

  const handleEditAssistantPreset = useCallback(() => {
    setLeftTab('aiconfig');
    setAiSubTab('prompts');
    setLeftOpen(true);
  }, [setLeftTab, setAiSubTab, setLeftOpen]);

  // If the user explicitly clicks a different character card while in Assistant Mode, switch back to RP
  useEffect(() => {
    if (characterWs.loadingCards) return;
    const currentId = characterWs.selectedCardId || '';
    if (prevSelectedCardForAssistantRef.current === null) {
      prevSelectedCardForAssistantRef.current = currentId;
      return;
    }
    if (currentId && currentId !== prevSelectedCardForAssistantRef.current) {
      prevSelectedCardForAssistantRef.current = currentId;
      if (assistantMode) {
        handleExitAssistantMode({ openRight: true });
      }
    }
  }, [characterWs.loadingCards, characterWs.selectedCardId, assistantMode, handleExitAssistantMode]);

  const lastRpCharacter = useMemo(() => {
    const active = characterWs.hasActiveCharacter && !isDemoCardId(characterWs.selectedCardId)
      ? characterWs.activeCharacter
      : (characterWs.cards || []).find((c) => c && !isDemoCardId(c.id || c.avatar));
    if (!active) return null;
    const avatar = active.avatar || active.id || '';
    return {
      id: avatar,
      name: active.name || 'Last RP',
      avatarUrl: avatar
        ? `/api/thumbnails/avatar/${encodeURIComponent(avatar)}?size=chat`
        : null,
    };
  }, [characterWs.hasActiveCharacter, characterWs.selectedCardId, characterWs.activeCharacter, characterWs.cards]);

  const handleOpenLorebookFromAssistant = useCallback(
    (worldName) => {
      setLeftTab('worldinfo');
      setLeftOpen(true);
      if (worldName) {
        worldsWs.refreshWorlds?.().then(() => worldsWs.openBook?.(worldName));
      }
    },
    [setLeftTab, setLeftOpen, worldsWs],
  );

  const handleOpenSettingsFromAssistant = useCallback(() => {
    if (layoutMode !== 'compact') {
      setSettingsOpen(true);
    } else {
      setLeftTab('usersettings');
      setLeftOpen(true);
    }
  }, [layoutMode, setSettingsOpen, setLeftTab, setLeftOpen]);

  const leftTomeSharedProps = {
    assistantWs,
    onEditAssistantPreset: handleEditAssistantPreset,
    mediaProps: mediaSharedProps,
    promptsProps: { characterWs, apiHub, presets, promptTokenContext },
    pluginsProps: {
      pluginManager,
      characterWs, personasWs, apiHub, presets, chat, promptTokenContext,
      savedChatTokens: chatHistoryTokenBreakdown.savedTokens,
      stImporter, messageRecap, autoTitle, refusalCatcher, regexWorkspace, comfyWorkspace,
      onNotifyToast: (message, tone = 'info') => pushToast({ message, tone }),
    },
    characterWs,
    personasWs,
    worldsWs,
    chat,
    charSplitRatio,
    setCharSplitRatio,
    timelinesOpen,
    customization,
    onOpenBeforeLoreEditor: handleOpenBeforeLoreEditor,
    onNotifyToast: (message, tone = 'info') => pushToast({ message, tone }),
    serverStatus,
    tunnelBusy,
    onToggleTunnelWithToast: handleToggleTunnelWithToast,
    onRefreshStatus,
    onOpenQrModal: () => setQrModalOpen(true),
    onOpenWelcomeGuide: boot.openWelcomeModal,
  };

  const leftTomeContent = <LeftTomeContent leftTab={leftTab} {...leftTomeSharedProps} />;

  const centerSheetsSharedProps = {
    assistantMode,
    assistantWs,
    lastRpCharacter,
    onContinueLastRp: () => handleExitAssistantMode({ openRight: true }),
    onOpenLorebookFromAssistant: handleOpenLorebookFromAssistant,
    onOpenSettingsFromAssistant: handleOpenSettingsFromAssistant,
    onOpenIntros: () => {
      setActiveSheetScreen('definitions');
      if (characterWs.isGroupSelected) {
        const scenarioId = String(characterWs.activeGroup?.scenarioCard || '').trim();
        if (scenarioId) {
          setInspectedGroupMemberId(scenarioId);
          setActiveSheetTab('intros');
          setRightTab('selected');
          setRightOpen(true);
          if (layoutMode === 'compact') {
            mobileNav.navigateMobileTab('card');
          }
          return;
        }
        setTopBarPopoverOpen(true);
        return;
      }
      setActiveSheetTab('intros');
      setRightTab('selected');
      setRightOpen(true);
      if (layoutMode === 'compact') {
        mobileNav.navigateMobileTab('card');
      }
    },
    displayTransform,
    pluginMessageActions,
    viewMode,
    onExitSandbox: () => setViewMode('tavern'),
    leftTomeInset,
    rightTomeInset,
    timelinesOpen,
    centerSheetSurfaceRef,
    createCharacterSheetRef,
    introEditorSheetRef,
    chatStreamRef,
    chatComposerRef,
    characterWs,
    personasWs,
    worldsWs,
    apiHub,
    presets,
    chat,
    sheetDismiss,
    resolvedEditingPrompt,
    onSaveEditedPromptInDoc: handleSavePromptWithContext,
    onSaveEditedGroupInDoc: handleSaveGroupWithContext,
    sheetExpanded,
    characterSheetSharedProps,
    shaderStyle,
    shaderIntensity,
    lowGpu: replyShaderLowGpu,
    consoleStream,
    consoleOpen,
    onChangeConsoleOpen: setConsoleOpen,
    recapConfig: messageRecap.config,
    toolsWorkspace,
    comfyWorkspace,
    bootSplashActive: Boolean(boot.bootSplashOpen && !boot.bootSplashExiting),
  };

  const resolvedTopBarChatTitle = isDemoCardId(characterWs.selectedCardId)
    ? characterWs.hasActiveCharacter
      ? characterWs.activeCharacter.name
      : 'NexusTavern'
    : chat.committedChatCardId === characterWs.selectedCardId
      ? chat.activeChatDisplayTitle ||
        chat.activeChatFile ||
        (characterWs.hasActiveCharacter ? characterWs.activeCharacter.name : 'NexusTavern')
      : chat.committedChatCardId
        ? chat.activeChatDisplayTitle ||
          chat.activeChatFile ||
          chat.committedCharacterObj?.name ||
          'NexusTavern'
        : characterWs.hasActiveCharacter
          ? characterWs.activeCharacter.name
          : 'NexusTavern';

  const topBarChatCardId = chat.committedChatCardId || characterWs.selectedCardId;
  const topBarChatCharacter = characterWs.activeCardFull?.avatar === topBarChatCardId
    ? characterWs.activeCardFull
    : characterWs.cards.find((card) => card.id === topBarChatCardId);

  const canRenameTopBarChat = Boolean(
    characterWs.hasActiveCharacter &&
      !isDemoCardId(characterWs.selectedCardId) &&
      (chat.committedChatCardId === characterWs.selectedCardId ||
        Boolean(chat.committedChatCardId)) &&
      chat.activeChatFile,
  );

  const handleInspectGroupMemberFromPopover = useCallback(
    (memberId) => {
      if (!memberId) return;
      setInspectedGroupMemberId(memberId);
      setActiveSheetScreen('definitions');
      setRightTab('selected');
      if (layoutMode === 'compact') {
        mobileNav.navigateMobileTab('card');
      } else {
        setRightOpen(true);
      }
    },
    [layoutMode, mobileNav, setRightOpen, setRightTab],
  );

  const centerContent = (
    <ViewTransitionStage
      viewKey={assistantMode ? 'assistant' : 'rp'}
      mode="tab"
      fill
    >
      {!assistantMode && (
        <TopBar
          promptTokens={totalPromptTokens}
          promptTokenBreakdown={topBarTokenBreakdown}
          rightOpen={rightOpen}
          onToggleRight={() => setRightOpen((v) => !v)}
          rightTomeInset={rightTomeInset}
          chatTitle={resolvedTopBarChatTitle}
          participants={topBarParticipants}
          onToggleChatList={chat.handleToggleChatList}
          chatPopoverOpen={topBarPopoverOpen}
          onChatPopoverOpenChange={setTopBarPopoverOpen}
          chatPopoverTitle={characterWs.isGroupSelected ? 'Group Chat & Info' : 'Chat Info'}
          chatPopoverWidth={characterWs.isGroupSelected ? 432 : 368}
          chatPopoverContent={({ close }) => (
            <Suspense fallback={null}>
              <LazyTopBarChatPopover
                isGroup={Boolean(characterWs.isGroupSelected && characterWs.activeGroup)}
                chatTitle={resolvedTopBarChatTitle}
                chatFile={chat.activeChatFile}
                messageCount={chat.chatMetaStats?.totalMessages ?? chat.messages.length}
                promptTokens={totalPromptTokens}
                personaName={personasWs.personaName}
                personaAvatarUrl={personasWs.activePersonaAvatarUrl}
                onOpenPersona={() =>
                  personasWs.handleOpenManagePersonaModal(personasWs.activePersonaAvatar)
                }
                activeChatWorld={chat.activeChatWorld}
                characterLorebook={topBarChatCharacter?.extensions?.world ?? topBarChatCharacter?.primaryWorld ?? ''}
                canRenameChat={canRenameTopBarChat}
                savingChatRename={chat.savingChatRename}
                onRenameChat={chat.handleRenameChatBranch}
                onOpenChatsList={chat.handleToggleChatList}
                group={characterWs.activeGroup}
                cards={characterWs.cards}
                worlds={worldsWs.worlds.length ? worldsWs.worlds : characterWs.worlds || []}
                onUpdateGroup={characterWs.handleUpdateActiveGroup}
                onOpenSoloChat={characterWs.handleSelectCard}
                onInspectMember={handleInspectGroupMemberFromPopover}
                onNotifyToast={(payload) =>
                  typeof payload === 'string'
                    ? pushToast({ message: payload, variant: 'info' })
                    : pushToast(payload)
                }
                onClose={close}
              />
            </Suspense>
          )}
          timelinesOpen={timelinesOpen}
          onToggleTimelines={chat.handleToggleTimelines}
          sheetExpanded={sheetExpanded}
          workspaceSheetOpen={Boolean(
            characterWs.resolvedEditingIntro ||
              worldsWs.editingLoreTarget ||
              characterWs.createCharacterModalOpen ||
              personasWs.personaModalOpen,
          )}
          onBackToChat={chat.handleBackToChat}
          qrModalOpen={qrModalOpen}
          tunnelActive={Boolean(serverStatus?.tunnel?.active)}
          onClickQrButton={() => setQrModalOpen(true)}
          showQrButton={true}
          isDemoCard={!characterWs.hasActiveCharacter || isDemoCardId(characterWs.selectedCardId)}
          loadingChat={chat.loadingChat}
          onCreateNewChat={chat.handleCreateNewChat}
        />
      )}

      <WorkspaceErrorBoundary label="Chat and editors" resetKey={`${characterWs.selectedCardId}:${chat.activeChatFile}`}><CenterWorkspaceSheets {...centerSheetsSharedProps} /></WorkspaceErrorBoundary>
    </ViewTransitionStage>
  );

  const rightTomeSharedProps = {
    mediaProps: mediaSharedProps,
    pluginManager,
    sheetExpanded,
    characterWs,
    personasWs,
    apiHub,
    presets,
    chat,
    characterSheetSharedProps,
    aiSubTab,
    setAiSubTab,
    promptTokenContext,
    savedChatTokens: chatHistoryTokenBreakdown.savedTokens,
    stImporter,
    messageRecap,
    autoTitle,
    comfyWorkspace,
    refusalCatcher,
    regexWorkspace,
    inspectedGroupMemberId,
    onSelectInspectedGroupMember: setInspectedGroupMemberId,
    onNotifyToast: (message, tone = 'info') => pushToast({ message, tone }),
  };

  const rightTomeContent = <RightTomeContent rightTab={rightTab} {...rightTomeSharedProps} />;

  const { mobileTopBarNode, mobileDrawerNode, mobileStageNode } =
    useMobileCompactChrome({
      mobileNav,
      setViewMode,
      timelinesOpen,
      leftTomeSharedProps,
      rightTomeSharedProps,
      centerSheetsSharedProps,
      characterWs,
      personasWs,
      apiHub,
      presets,
      chat,
      stImporter,
      serverStatus,
      consoleOpen,
      onToggleConsole: () => setConsoleOpen((prev) => !prev),
      onOpenConsoleInChat: () => {
        setConsoleOpen(true);
        mobileNav.navigateMobileTab('chat');
      },
      onOpenQrModal: () => setQrModalOpen(true),
    });

  const handleFocusWelcomeTourStep = useCallback(
    (stepId) => {
      if (isCompactLayout) {
        if (stepId === 'characters') {
          mobileNav.navigateMobileTab('characters');
        } else if (stepId === 'character-info') {
          mobileNav.navigateMobileTab('card');
        } else if (stepId === 'personas' || stepId === 'connection' || stepId === 'finish') {
          mobileNav.navigateMobileTab('chat');
        } else if (stepId === 'prompts') {
          mobileNav.navigateMobileTab('prompts');
        }
        return;
      }

      if (stepId === 'characters') {
        setLeftOpen(true);
        setLeftTab('characters');
      } else if (stepId === 'character-info') {
        setRightOpen(true);
        setRightTab('selected');
      } else if (stepId === 'personas' || stepId === 'connection') {
        setTimelinesOpen(false);
        if (isOverlayDrawer) {
          closeDrawers();
        }
      } else if (stepId === 'prompts') {
        setLeftOpen(true);
        setLeftTab('aiconfig');
        setAiSubTab('prompts');
      } else if (stepId === 'finish') {
        if (isOverlayDrawer) {
          closeDrawers();
        }
      }
    },
    [
      isCompactLayout,
      isOverlayDrawer,
      mobileNav,
      setLeftOpen,
      setLeftTab,
      setRightOpen,
      setRightTab,
      setAiSubTab,
      setTimelinesOpen,
      closeDrawers,
    ],
  );

  const overlaysContent = (
    <>
      <PluginGenerationTasks owner={pluginHostOwner} />
      <PluginConnectionTasks owner={pluginHostOwner} />
      <PluginUiSurfaces />
      {viewMode !== 'sandbox' && (
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      )}
      <AppShellOverlays
        viewMode={viewMode}
        boot={boot}
        onFocusWelcomeTourStep={handleFocusWelcomeTourStep}
        characterWs={characterWs}
        chat={chat}
        personasWs={personasWs}
        apiHub={apiHub}
        sheetDismiss={sheetDismiss}
        lowGpu={splashTransitionLowGpu}
        splashExitStyle={customization.config.splashExitStyle}
        splashExitResolution={customization.config.splashExitResolution}
        stImporter={stImporter}
        qrModalOpen={qrModalOpen}
        onCloseQrModal={() => setQrModalOpen(false)}
        serverStatus={serverStatus}
        tunnelBusy={tunnelBusy}
        keyRotating={keyRotating}
        onRefreshStatus={onRefreshStatus}
        onToggleTunnelWithToast={handleToggleTunnelWithToast}
        onRotatePairingKeyWithToast={handleRotatePairingKeyWithToast}
        onNotifyToast={(message, tone = 'info') => pushToast({ message, tone })}
      />
      {chat.imageReview && (
        <Suspense fallback={null}>
          <LazyPromptReviewModal key={chat.imageReview.reviewId} open
            prompts={chat.imageReview.prompts} negativeAvailable={chat.imageReview.negativeAvailable}
            busy={chat.imageReviewBusy}
            onConfirm={(prompts) => chat.respondImageReview('confirm', prompts)}
            onCancel={() => chat.respondImageReview('cancel')} />
        </Suspense>
      )}
      {layoutMode !== 'compact' && settingsOpen && (
        <Suspense fallback={null}>
          <LazySettingsWorkspace modal open={settingsOpen}
            onClose={() => setSettingsOpen(false)} {...leftTomeSharedProps} />
        </Suspense>
      )}
      {layoutMode !== 'compact' && pluginsOpen && (
        <Suspense fallback={null}>
          <LazyPluginsWorkspace open={pluginsOpen}
            onClose={() => setPluginsOpen(false)} {...leftTomeSharedProps.pluginsProps} />
        </Suspense>
      )}
      {layoutMode !== 'compact' && mediaModalLoaded && (
        <Suspense fallback={null}>
          <LazyMediaGalleryModal
            open={mediaOpen}
            onClose={() => setMediaOpen(false)}
            {...mediaSharedProps}
          />
        </Suspense>
      )}
    </>
  );

  return (
    <PluginUiProvider owner={pluginHostOwner}><WorkspaceLayout
      layoutMode={layoutMode}
      idleFade={idleFade}
      allowResize={allowResize}
      minTomeWidth={minTomeWidth}
      maxLeftTomeWidth={maxLeftTomeWidth}
      maxRightTomeWidth={maxRightTomeWidth}
      defaultTomeWidth={DEFAULT_TOME_WIDTH}
      linkedPaneWidths={linkedPaneWidths}
      onToggleLinkedPaneWidths={setLinkedPaneWidths}
      leftOpen={leftOpen}
      leftWidth={leftTab === 'assistant' ? minTomeWidth : effectiveLeftWidth}
      onChangeLeftWidth={setLeftWidth}
      leftTabs={LEFT_TABS}
      navigationRail={
        <NavigationRail
          brandActive={assistantMode}
          onSelectBrand={handleEnterAssistantMode}
          items={LEFT_TABS.filter((item) => item.id !== 'extensions' && item.id !== 'usersettings')}
          bottomItems={LEFT_TABS.filter((item) => item.id === 'extensions' || item.id === 'usersettings')}
          activeId={settingsOpen ? 'usersettings' : leftOpen && leftTab !== 'assistant' ? leftTab : ''}
          onSelect={handleSelectLeftPage}
        />
      }
      leftTab={leftTab}
      leftPanelFrameless={leftTab === 'characters' && Boolean(characterWs.gallery?.splitView) && layoutMode !== 'compact'}
      onChangeLeftTab={handleSelectLeftPage}
      leftScrollDisabled={
        leftTab === 'assistant' ||
        leftTab === 'characters' ||
        leftTab === 'chats' ||
        leftTab === 'worldinfo' ||
        leftTab === 'usersettings'
      }
      leftContent={<WorkspaceErrorBoundary label="Library and settings" resetKey={leftTab}>{leftTomeContent}</WorkspaceErrorBoundary>}
      rightOpen={assistantMode ? false : rightOpen}
      rightWidth={effectiveRightWidth}
      onChangeRightWidth={setRightWidth}
      rightTab={rightTab}
      rightScrollDisabled={rightTab === 'selected'}
      rightContent={<WorkspaceErrorBoundary label="Character editor" resetKey={`${rightTab}:${characterWs.selectedCardId}`}>{rightTomeContent}</WorkspaceErrorBoundary>}
      onCloseDrawers={closeDrawers}
      mobileTopBar={mobileTopBarNode}
      mobileDrawer={<WorkspaceErrorBoundary label="Navigation">{mobileDrawerNode}</WorkspaceErrorBoundary>}
      overlays={<WorkspaceErrorBoundary label="Dialogs">{overlaysContent}</WorkspaceErrorBoundary>}
    >
      {isCompactLayout ? <WorkspaceErrorBoundary label="Mobile workspace" resetKey={`${mobileNav.mobileTab}:${characterWs.selectedCardId}`}>{mobileStageNode}</WorkspaceErrorBoundary> : centerContent}
    </WorkspaceLayout></PluginUiProvider>
  );
}


