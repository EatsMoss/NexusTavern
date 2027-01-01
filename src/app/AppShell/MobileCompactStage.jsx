import { PluginButtons } from '@ui/molecules/PluginButtons/PluginButtons.jsx';
import React, { useState, useMemo, useCallback } from 'react';
import {
  NavigationDrawer,
  OverlayScrollArea,
  PersonaPicker,
  ConnectionModelPicker,
  ViewTransitionStage,
  AmbientSurfaceLight,
} from '@ui/index.js';
import { LeftTomeContent } from './LeftTomeContent.jsx';
import { RightTomeContent } from './RightTomeContent.jsx';
import { CenterWorkspaceSheets } from './CenterWorkspaceSheets.jsx';
import { MobileCompactTopBar } from './MobileCompactTopBar.jsx';
import { MobileChatBranchesSheet } from './MobileChatBranchesSheet.jsx';
import './MobileCompactStage.css';

const EMPTY_ARRAY = Object.freeze([]);

export function useMobileCompactChrome({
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
  consoleOpen = false,
  onToggleConsole,
  onOpenConsoleInChat,
  onOpenQrModal,
}) {
  const [mobilePersonaPickerOpen, setMobilePersonaPickerOpen] = useState(false);
  const [mobileModelPickerPane, setMobileModelPickerPane] = useState(null);

  const {
    mobileTab,
    navigateMobileTab,
    mobileDrawerOpen,
    openMobileDrawer,
    closeMobileDrawer,
    activePluginId,
    setActivePluginId,
    chatBranchesOpen,
    openChatBranchesSheet,
    closeChatBranchesSheet,
    hasActiveFullScreenEditor,
    allowDrawerEdgeSwipe,
  } = mobileNav;

  const handleOpenPersonaPicker = useCallback(() => {
    closeMobileDrawer();
    setMobilePersonaPickerOpen(true);
  }, [closeMobileDrawer]);

  const handleOpenModelPicker = useCallback((pane = 'model') => {
    closeMobileDrawer();
    if (apiHub.apiHubState?.connections?.length) {
      setMobileModelPickerPane(pane);
    } else {
      setMobileModelPickerPane('provider');
    }
  }, [closeMobileDrawer, apiHub]);

  const hasTopBar = Boolean(
    !hasActiveFullScreenEditor && !(mobileTab === 'plugins' && activePluginId),
  );

  const mobileTopBarNode = (
    <MobileCompactTopBar
      mobileTab={mobileTab}
      activePluginId={activePluginId}
      hasActiveFullScreenEditor={hasActiveFullScreenEditor}
      timelinesOpen={timelinesOpen}
      chatBranchesOpen={chatBranchesOpen}
      onOpenMobileDrawer={openMobileDrawer}
      onOpenChatBranches={openChatBranchesSheet}
      onOpenPersonaPicker={handleOpenPersonaPicker}
      onNavigateMobileTab={navigateMobileTab}
      characterWs={characterWs}
      personasWs={personasWs}
      chat={chat}
      consoleOpen={consoleOpen}
      onToggleConsole={onToggleConsole}
      onOpenQrModal={onOpenQrModal}
    />
  );

  const personaName = personasWs.activePersonaObj?.name || personasWs.personaName || 'User';
  const personasCount = Array.isArray(personasWs.personas) ? personasWs.personas.length : 0;
  const cardsCount = Array.isArray(characterWs.cards) ? characterWs.cards.length : 0;
  const chatsCount =
    chat.committedChatCardId === characterWs.selectedCardId || !chat.loadingCardAndChats
      ? (chat.timelineChats?.length || chat.chatFiles?.length || 0)
      : 0;
  const tunnelActive = Boolean(serverStatus?.tunnel?.active);

  const drawerProfile = useMemo(
    () => ({
      name: personaName,
      subtitle: 'Active Persona · Tap to switch',
      avatarUrl: personasWs.activePersonaAvatarUrl || '',
      badge: personasCount > 1 ? `${personasCount}` : '',
      onClick: handleOpenPersonaPicker,
      secondaryLabel: apiHub.selectedModelLabel || 'Connect API Provider',
      secondaryDotTone: apiHub.selectedModelLabel ? 'ok' : '',
      onSecondaryClick: () => handleOpenModelPicker(),
    }),
    [
      personaName,
      personasWs.activePersonaAvatarUrl,
      personasCount,
      handleOpenPersonaPicker,
      apiHub.selectedModelLabel,
      handleOpenModelPicker,
    ],
  );

  const drawerSections = useMemo(
    () => [
      {
        id: 'workspace',
        label: 'Workspace',
        items: [
          {
            id: 'chat',
            label: 'Active Chat',
            subtitle: characterWs.hasActiveCharacter ? characterWs.activeCharacter.name : '',
            icon: 'comments',
            dot: Boolean(chat.isGenerating),
            dotTone: 'live',
          },
          {
            id: 'characters',
            label: 'Characters',
            icon: 'addressCard',
            badge: cardsCount > 0 ? cardsCount : null,
          },
          {
            id: 'chats',
            label: 'Chats & Branches',
            icon: 'timeline',
            badge: chatsCount > 0 ? chatsCount : null,
          },
          {
            id: 'card',
            label: 'Character Card',
            icon: 'bookOpen',
            dot: Boolean(characterWs.isActiveCardDirty),
            dotTone: 'warning',
          },
          {
            id: 'prompts',
            label: 'Prompts & Presets',
            icon: 'sliders',
            dot: Boolean(presets.isCurrentPresetDirty),
            dotTone: 'warning',
          },
        ],
      },
      {
        id: 'world-plugins',
        label: 'World & Automation',
        items: [
          {
            id: 'worldinfo',
            label: 'Worlds',
            icon: 'bookAtlas',
          },
          {
            id: 'media',
            label: 'Media & Backgrounds',
            icon: 'images',
          },
          {
            id: 'plugins',
            label: 'Plugins & Regex',
            icon: 'puzzle',
            dot: Boolean(stImporter?.job?.running),
            dotTone: 'live',
          },
        ],
      },
      {
        id: 'system',
        label: 'System',
        items: [
          {
            id: 'settings',
            label: 'Settings & Themes',
            icon: 'settings',
          },
          {
            id: 'action-api-vault',
            label: 'API Vault & Models',
            icon: 'plug',
            active: false,
            onClick: () => handleOpenModelPicker('provider'),
          },
          {
            id: 'action-remote-qr',
            label: 'Remote Access & QR',
            icon: 'qr',
            active: false,
            badge: tunnelActive ? 'Live' : null,
            badgeTone: 'live',
            onClick: onOpenQrModal,
          },
          {
            id: 'action-console',
            label: 'Live Output Console',
            icon: 'code',
            active: false,
            badge: consoleOpen ? 'Open' : null,
            badgeTone: 'primary',
            onClick: onOpenConsoleInChat,
          },
          {
            id: 'action-sandbox',
            label: 'UI-Kit & Token Sandbox',
            icon: 'palette',
            active: false,
            onClick: () => setViewMode('sandbox'),
          },
        ],
      },
    ],
    [
      characterWs.hasActiveCharacter,
      characterWs.activeCharacter?.name,
      characterWs.isActiveCardDirty,
      chat.isGenerating,
      cardsCount,
      chatsCount,
      presets.isCurrentPresetDirty,
      stImporter?.job?.running,
      handleOpenModelPicker,
      tunnelActive,
      onOpenQrModal,
      consoleOpen,
      onOpenConsoleInChat,
      setViewMode,
    ],
  );

  const mobileChatsBridge = useMemo(
    () => ({
      ...chat,
      handleSelectChatFromList: async (fileName) => {
        await chat.handleSelectChatFromList?.(fileName);
        navigateMobileTab('chat');
      },
      handleSelectCheckpointFromList: async (fileName, checkpointId) => {
        await chat.handleSelectCheckpointFromList?.(fileName, checkpointId);
        navigateMobileTab('chat');
      },
      handleBranchChatFromList: async (fileName) => {
        await chat.handleBranchChatFromList?.(fileName);
        navigateMobileTab('chat');
      },
      handleCreateNewChat: async (introPayload) => {
        await chat.handleCreateNewChat?.(introPayload);
        navigateMobileTab('chat');
      },
      handleToggleTimelines: () => {
        navigateMobileTab('chat');
        chat.handleToggleTimelines?.();
      },
      handleFocusNodeOnTree: (fileName, opts) => {
        navigateMobileTab('chat');
        chat.handleFocusNodeOnTree?.(fileName, opts);
      },
    }),
    [chat, navigateMobileTab],
  );

  const handleOpenMobileDrawer = useCallback(() => {
    openMobileDrawer();
  }, [openMobileDrawer]);

  const mobileDrawerNode = (
    <NavigationDrawer
      open={mobileDrawerOpen}
      onOpen={handleOpenMobileDrawer}
      onClose={closeMobileDrawer}
      edgeSwipeEnabled={allowDrawerEdgeSwipe}
      profile={drawerProfile}
      sections={drawerSections}
      activeId={mobileTab}
      onSelect={navigateMobileTab}
      ariaLabel="NexusTavern navigation menu"
    >
      <PluginButtons location="navigation.rail" presentation="drawer" onInvoked={closeMobileDrawer} />
    </NavigationDrawer>
  );

  let activeScreenNode = null;

  if (hasActiveFullScreenEditor || mobileTab === 'chat') {
    const centerScreen = (
      <CenterWorkspaceSheets
        {...centerSheetsSharedProps}
        leftTomeInset={0}
        rightTomeInset={0}
        sheetExpanded={false}
      />
    );
    activeScreenNode = hasActiveFullScreenEditor
      ? centerScreen
      : <div className="bb-mobile-chat-window"><AmbientSurfaceLight />{centerScreen}</div>;
  } else if (mobileTab === 'characters') {
    activeScreenNode = (
      <div className="bb-mobile-pane">
        <AmbientSurfaceLight />
        <LeftTomeContent {...leftTomeSharedProps} leftTab="characters" />
      </div>
    );
  } else if (mobileTab === 'chats') {
    activeScreenNode = (
      <div className="bb-mobile-pane">
        <AmbientSurfaceLight />
        <div className="bb-mobile-pane__fill">
          <LeftTomeContent {...leftTomeSharedProps} chat={mobileChatsBridge} leftTab="chats" />
        </div>
      </div>
    );
  } else if (mobileTab === 'card') {
    activeScreenNode = (
      <div className="bb-mobile-pane">
        <AmbientSurfaceLight />
        <RightTomeContent {...rightTomeSharedProps} rightTab="selected" sheetExpanded={false} />
      </div>
    );
  } else if (mobileTab === 'prompts') {
    activeScreenNode = (
      <OverlayScrollArea
        className="bb-mobile-scroll-wrap"
        backgroundLayer={<AmbientSurfaceLight />}
        viewportClassName="bb-mobile-scroll"
      >
        <RightTomeContent {...rightTomeSharedProps} rightTab="aiconfig" sheetExpanded={false} />
      </OverlayScrollArea>
    );
  } else if (mobileTab === 'worldinfo') {
    activeScreenNode = (
      <div className="bb-mobile-pane bb-mobile-pane--settings">
        <AmbientSurfaceLight />
        <div className="bb-mobile-pane__fill">
          <LeftTomeContent {...leftTomeSharedProps} leftTab="worldinfo" />
        </div>
      </div>
    );
  } else if (mobileTab === 'media') {
    activeScreenNode = (
      <OverlayScrollArea
        className="bb-mobile-scroll-wrap"
        backgroundLayer={<AmbientSurfaceLight />}
        viewportClassName="bb-mobile-scroll"
      >
        <RightTomeContent {...rightTomeSharedProps} rightTab="media" sheetExpanded={false} />
      </OverlayScrollArea>
    );
  } else if (mobileTab === 'plugins') {
    activeScreenNode = (
      <OverlayScrollArea
        className="bb-mobile-scroll-wrap"
        backgroundLayer={<AmbientSurfaceLight />}
        viewportClassName="bb-mobile-scroll"
      >
        <RightTomeContent
          {...rightTomeSharedProps}
          rightTab="extensions"
          activeExtensionId={activePluginId}
          onChangeExtensionId={setActivePluginId}
        />
      </OverlayScrollArea>
    );
  } else if (mobileTab === 'settings') {
    activeScreenNode = (
      <div className="bb-mobile-pane bb-mobile-pane--settings">
        <AmbientSurfaceLight />
        <div className="bb-mobile-pane__fill">
          <LeftTomeContent {...leftTomeSharedProps} leftTab="usersettings" />
        </div>
      </div>
    );
  }

  const mobileStageKey = hasActiveFullScreenEditor
    ? 'fullscreen-editor'
    : mobileTab;
  const mobileStageDepth = hasActiveFullScreenEditor ? 1 : 0;

  const mobileStageNode = (
    <>
      <ViewTransitionStage
        viewKey={mobileStageKey}
        depth={mobileStageDepth}
        fill
      >
        {activeScreenNode}
      </ViewTransitionStage>
      <MobileChatBranchesSheet
        open={chatBranchesOpen}
        onClose={closeChatBranchesSheet}
        characterWs={characterWs}
        personasWs={personasWs}
        chat={chat}
        timelinesOpen={timelinesOpen}
      />
      <PersonaPicker
        hideTrigger
        open={mobilePersonaPickerOpen}
        onOpenChange={setMobilePersonaPickerOpen}
        personas={personasWs.personas}
        activePersonaAvatar={personasWs.activePersonaAvatar}
        personaName={personaName}
        personaAvatarUrl={personasWs.activePersonaAvatarUrl}
        cards={characterWs.cards}
        groups={characterWs.groups}
        activeCharacter={characterWs.activeCharacter}
        hasUserMessages={chat.effectiveHasUserMessages}
        userMessageCount={chat.effectiveUserMessageCount}
        disabled={chat.isGenerating}
        onSelectPersona={personasWs.handleSelectPersona}
        onConfirmReplacePersonaInChat={personasWs.handleConfirmReplacePersonaInChat}
        onToggleBindActiveCharacter={personasWs.handleToggleBindPersonaToActiveCard}
        onOpenManageModal={personasWs.handleOpenManagePersonaModal}
        onOpenCreateModal={personasWs.handleOpenCreatePersonaModal}
        onDuplicatePersona={personasWs.handleDuplicatePersona}
        onDeletePersona={personasWs.handleDeletePersona}
      />
      <ConnectionModelPicker
        hideTrigger
        openPane={mobileModelPickerPane}
        onOpenPaneChange={setMobileModelPickerPane}
        connections={apiHub.apiHubState?.connections || EMPTY_ARRAY}
        showDecisionConnections
        decisionConnections={apiHub.apiHubState?.decisionConnections}
        activeDecisionConnectionId={apiHub.apiHubState?.activeDecisionConnectionId}
        onSelectDecisionConnection={apiHub.handleSelectDecisionConnection}
        customFamilies={apiHub.apiHubState?.customFamilies || EMPTY_ARRAY}
        activeConnectionId={
          apiHub.apiHubState?.activeConnectionId ||
          apiHub.apiHubState?.activeProviderId ||
          ''
        }
        activeModelId={apiHub.apiHubState?.activeModelId || ''}
        activeModelGroupId={apiHub.apiHubState?.activeModelGroupId || ''}
        activeModelName={apiHub.apiHubState?.activeModelName || ''}
        onSelectConnection={apiHub.handleSelectHubModel}
        onUpdateConnection={apiHub.handleUpdateHubProvider}
        autoSwitchKeys={apiHub.apiHubState?.autoSwitchKeys !== false}
        modelFailover={apiHub.apiHubState?.modelFailover || null}
        onUpdateSettings={apiHub.handleUpdateHubSettings}
        onFetchConnectionModels={apiHub.handleFetchHubModels}
        onDeleteConnection={apiHub.handleDeleteCustomHubConn}
        onRevealConnectionKey={apiHub.handleRevealHubKey}
        onPingConnections={apiHub.handlePingHubConnections}
        onFetchTelemetry={apiHub.handleFetchHubTelemetry}
        onAddCustomFamily={apiHub.handleAddHubCustomFamily}
        onDeleteCustomFamily={apiHub.handleDeleteHubCustomFamily}
        onCreateModelGroup={apiHub.handleCreateHubModelGroup}
        onSelectModelGroup={apiHub.handleSelectHubModelGroup}
        onUpdateModelGroup={apiHub.handleUpdateHubModelGroup}
        onDeleteModelGroup={apiHub.handleDeleteHubModelGroup}
        onOpenAddConnection={apiHub.handleClickModelBadge}
      />
    </>
  );

  return {
    mobileTopBarNode: hasTopBar ? mobileTopBarNode : null,
    mobileDrawerNode,
    mobileStageNode,
  };
}
