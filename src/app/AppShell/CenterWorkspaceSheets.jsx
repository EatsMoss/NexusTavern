import React, { lazy, Suspense } from 'react';
import { resolveWebSearchMode } from '@core/tools/webMode.js';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import { resolveEffectiveUseSysprompt } from '@core/presets/promptCompilationRules.js';
import { Button, ProgressIndicator, OverlayScrollArea, EditorModal } from '@ui/index.js';
import { useViewport } from '@core/hooks/useViewport.js';
import { useEditorModalPresence } from '@ui/organisms/EditorModal/useEditorModalPresence.js';
import { ChatViewport } from '@features/chat/ChatViewport.jsx';
import { ChatComposer } from '@features/chat/ChatComposer.jsx';
import { AssistantViewport } from '@features/assistant/AssistantViewport.jsx';
import { ComfyWorkflowFields } from '@features/comfyui/ComfyWorkflowFields.jsx';

const EMPTY_ARRAY = Object.freeze([]);

const LazyCharacterSheet = lazy(() =>
  import('@features/characters/CharacterSheet/CharacterSheet.jsx').then((m) => ({
    default: m.CharacterSheet,
  })),
);

const LazyTokenSandbox = lazy(() =>
  import('@ui/tokens/TokenSandbox.jsx').then((m) => ({ default: m.TokenSandbox })),
);
const LazyCreateCharacterSheet = lazy(() =>
  import('@features/characters/CreateCharacterSheet.jsx').then((m) => ({
    default: m.CreateCharacterSheet,
  })),
);
const LazyPersonaSheet = lazy(() =>
  import('@features/personas/PersonaSheet.jsx').then((m) => ({ default: m.PersonaSheet })),
);
const LazyPromptEditorSheet = lazy(() =>
  import('@ui/organisms/PromptManager/PromptEditorSheet.jsx').then((m) => ({
    default: m.PromptEditorSheet,
  })),
);
const LazyIntroEditorSheet = lazy(() =>
  import('@features/characters/CharacterSheet/IntroEditorSheet.jsx').then((m) => ({
    default: m.IntroEditorSheet,
  })),
);
const LazyLoreEntryEditorSheet = lazy(() =>
  import('@features/worlds/LoreEntryEditorSheet.jsx').then((m) => ({
    default: m.LoreEntryEditorSheet,
  })),
);

/**
 * Renders an active central workspace sheet (`sandbox` | `createCharacter` |
 * `persona` | `prompt` | `intro` | `expandedCharacter`) when open, or `null`
 * when the default `ChatViewport` should be displayed.
 */
export function CenterWorkspaceSheets({
  viewMode,
  assistantMode = false,
  assistantWs = null,
  lastRpCharacter = null,
  onContinueLastRp,
  onOpenLorebookFromAssistant,
  onOpenSettingsFromAssistant,
  onOpenIntros,
  onExitSandbox,
  leftTomeInset = 0,
  rightTomeInset = 0,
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
  displayTransform = null,
  pluginMessageActions = null,
  comfyWorkspace,
  sheetDismiss,
  resolvedEditingPrompt,
  onSaveEditedPromptInDoc: customSaveEditedPromptInDoc,
  onSaveEditedGroupInDoc,
  sheetExpanded,
  characterSheetSharedProps,
  shaderStyle,
  shaderIntensity,
  lowGpu,
  consoleStream,
  consoleOpen,
  onChangeConsoleOpen,
  recapConfig,
  toolsWorkspace,
  bootSplashActive = false,
}) {
  const { isMobile } = useViewport();
  const visibleEditingPrompt = useEditorModalPresence(resolvedEditingPrompt, !isMobile);
  const visibleEditingLore = useEditorModalPresence(worldsWs?.editingLoreTarget, !isMobile);
  const visibleExpandedCharacter = useEditorModalPresence(sheetExpanded, !isMobile);
  const {
    createCharacterModalOpen,
    createCharacterModalMode,
    tags,
    creatingCharacter,
    createCharacterStatus,
    handleCreateCharacter: onCreateCharacter,
    handleImportCharacterFiles: onImportCharacterFiles,
    cards,
    groups,
    activeCharacter,
    resolvedEditingIntro,
    matchedActiveCardFull,
    busyPortrait,
    handleSaveEditedIntro: onSaveEditedIntro,
    setActiveIntroIdx,
    setEditingIntroTarget,
    handleUploadIntroPortrait: onUploadIntroPortrait,
    hasActiveCharacter,
  } = characterWs;
  const visibleCreateCharacter = useEditorModalPresence(createCharacterModalOpen, !isMobile);
  const {
    personaModalOpen,
    personaSheetRef,
    personaModalMode,
    personaModalTargetAvatar,
    personas,
    activePersonaAvatar,
    handleCreatePersona: onCreatePersona,
    handleSavePersonaById: onSavePersonaById,
    handleUploadPersonaAvatar: onUploadPersonaAvatar,
    handleDuplicatePersona: onDuplicatePersona,
    handleDeletePersona: onDeletePersona,
    handleSelectPersona: onSelectPersona,
    handleConfirmReplacePersonaInChat: onConfirmReplacePersonaInChat,
  } = personasWs;
  const visiblePersona = useEditorModalPresence(personaModalOpen, !isMobile);
  const {
    promptEditorSheetRef,
    handleSaveEditedPromptInDoc: defaultSaveEditedPromptInDoc,
  } = presets;
  const onSaveEditedPromptInDoc =
    customSaveEditedPromptInDoc || defaultSaveEditedPromptInDoc;
  const {
    effectiveHasUserMessages,
    effectiveUserMessageCount,
    handleCreateNewChat: onCreateNewChat,
  } = chat;
  const {
    requestCloseActiveWorkspaceSheet,
    handleCreateCharacterDirtyChange: onCreateCharacterDirtyChange,
    handlePersonaDirtyChange: onPersonaDirtyChange,
    handlePromptDirtyChange: onPromptDirtyChange,
    handleIntroDirtyChange: onIntroDirtyChange,
    handleLoreEntryDirtyChange: onLoreEntryDirtyChange,
  } = sheetDismiss;
  if (viewMode === 'sandbox') {
    return (
      <OverlayScrollArea
        className="bb-sandbox-scroll-wrap"
        viewportClassName="bb-sandbox-scroll"
      >
        <div style={{ maxWidth: 1120, margin: '0 auto' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '8px 14px',
              marginBottom: 12,
              borderRadius: 'var(--bb-shape-radius-12)',
              background: 'var(--md-sys-color-surface-container-high)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
          >
            <span className="bb-caption-text">
              <strong>NexusTavern UI Kit &amp; Token Sandbox</strong> — Shortcut:{' '}
              <code style={{ fontFamily: 'var(--bb-font-mono)' }}>Ctrl+Shift+U</code>
            </span>
            <Button
              variant="b1"
              size="sm"
              emphasis="filled"
              icon="close"
              onClick={onExitSandbox}
            >
              Return to Tavern (Ctrl+Shift+U)
            </Button>
          </div>
          <Suspense
            fallback={
              <div style={{ padding: '24px 16px' }}>
                <ProgressIndicator
                  variant="linear"
                  size="sm"
                  label="Loading UI Sandbox..."
                />
              </div>
            }
          >
            <LazyTokenSandbox />
          </Suspense>
        </div>
      </OverlayScrollArea>
    );
  }

  let createCharacterOverlay = null;
  if (visibleCreateCharacter) {
    const CreateCharacterSurface = isMobile ? 'section' : EditorModal;
    const createCharacterWorkspace = (
      <CreateCharacterSurface
        {...(isMobile
          ? { className: 'bb-center-column__sheet', 'aria-label': 'Create character workspace' }
          : { open: Boolean(createCharacterModalOpen), title: 'Create character', onClose: requestCloseActiveWorkspaceSheet, widthStorageKey: 'create-character' })}
      >
        <div ref={centerSheetSurfaceRef} className={isMobile ? 'bb-center-column__sheet-surface' : 'bb-create-char-modal-surface'}>
          <Suspense
            fallback={
              <ProgressIndicator
                variant="linear"
                size="sm"
                overlay="top"
                ariaLabel="Loading character editor"
              />
            }
          >
            <LazyCreateCharacterSheet
              ref={createCharacterSheetRef}
              initialMode={createCharacterModalMode}
              availableTags={tags}
              submitting={creatingCharacter}
              statusMsg={createCharacterStatus}
              onClose={requestCloseActiveWorkspaceSheet}
              onCreateCharacter={onCreateCharacter}
              onImportCharacterFiles={onImportCharacterFiles}
              onDirtyChange={onCreateCharacterDirtyChange}
            />
          </Suspense>
        </div>
      </CreateCharacterSurface>
    );
    if (isMobile) return createCharacterWorkspace;
    createCharacterOverlay = createCharacterWorkspace;
  }

  let personaOverlay = null;
  if (visiblePersona) {
    const PersonaSurface = isMobile ? 'section' : EditorModal;
    const personaWorkspace = (
      <PersonaSurface
        {...(isMobile
          ? { className: 'bb-center-column__sheet', 'aria-label': 'Persona workspace' }
          : { open: Boolean(personaModalOpen), title: 'Persona editor', onClose: requestCloseActiveWorkspaceSheet, widthStorageKey: 'personas' })}
      >
        <div ref={centerSheetSurfaceRef} className={isMobile ? 'bb-center-column__sheet-surface' : 'bb-persona-modal-surface'}>
          <Suspense
            fallback={
              <ProgressIndicator
                variant="linear"
                size="sm"
                overlay="top"
                ariaLabel="Loading persona editor"
              />
            }
          >
            <LazyPersonaSheet
              ref={personaSheetRef}
              initialMode={personaModalMode}
              initialTargetAvatar={personaModalTargetAvatar}
              personas={personas}
              activePersonaAvatar={activePersonaAvatar}
              cards={cards}
              groups={groups}
              worlds={characterWs.worlds}
              activeCharacter={activeCharacter}
              hasUserMessages={effectiveHasUserMessages}
              userMessageCount={effectiveUserMessageCount}
              onClose={requestCloseActiveWorkspaceSheet}
              onCreatePersona={onCreatePersona}
              onSavePersona={onSavePersonaById}
              onUploadPersonaAvatar={onUploadPersonaAvatar}
              onDuplicatePersona={onDuplicatePersona}
              onDeletePersona={onDeletePersona}
              onSelectPersonaInChat={onSelectPersona}
              onConfirmReplacePersonaInChat={onConfirmReplacePersonaInChat}
              onDirtyChange={onPersonaDirtyChange}
            />
          </Suspense>
        </div>
      </PersonaSurface>
    );
    if (isMobile) return personaWorkspace;
    personaOverlay = personaWorkspace;
  }

  let promptOverlay = null;
  if (visibleEditingPrompt) {
    const PromptSurface = isMobile ? 'section' : EditorModal;
    const promptWorkspace = (
      <PromptSurface
        {...(isMobile
          ? { className: 'bb-center-column__sheet', 'aria-label': 'Prompt editor workspace' }
          : { open: Boolean(resolvedEditingPrompt), title: 'Prompt editor', onClose: requestCloseActiveWorkspaceSheet, widthStorageKey: 'prompts' })}
      >
        <div ref={centerSheetSurfaceRef} className={isMobile ? 'bb-center-column__sheet-surface' : 'bb-pm-modal-surface'}>
          <Suspense
            fallback={
              <ProgressIndicator
                variant="linear"
                size="sm"
                overlay="top"
                ariaLabel="Loading prompt editor"
              />
            }
          >
            <LazyPromptEditorSheet
              ref={promptEditorSheetRef}
              mode={visibleEditingPrompt.mode}
              target={visibleEditingPrompt.target}
              isInherited={visibleEditingPrompt.isInherited}
              activeModelMeta={apiHub.activeModelMeta}
              connections={apiHub.apiHubState?.connections || EMPTY_ARRAY}
              customFamilies={apiHub.apiHubState?.customFamilies || EMPTY_ARRAY}
              onClose={requestCloseActiveWorkspaceSheet}
              onSavePrompt={onSaveEditedPromptInDoc}
              onSaveGroup={onSaveEditedGroupInDoc}
              onDirtyChange={onPromptDirtyChange}
            />
          </Suspense>
        </div>
      </PromptSurface>
    );
    if (isMobile) return promptWorkspace;
    promptOverlay = promptWorkspace;
  }

  if (resolvedEditingIntro && matchedActiveCardFull) {
    return (
      <section className="bb-center-column__sheet" aria-label="Greeting editor workspace">
        <div ref={centerSheetSurfaceRef} className="bb-center-column__sheet-surface">
          <Suspense
            fallback={
              <ProgressIndicator
                variant="linear"
                size="sm"
                overlay="top"
                ariaLabel="Loading greeting editor"
              />
            }
          >
            <LazyIntroEditorSheet
              ref={introEditorSheetRef}
              target={resolvedEditingIntro}
              characterName={matchedActiveCardFull.name || ''}
              defaultPortraitUrl={
                matchedActiveCardFull.thumbnailUrl || matchedActiveCardFull.avatarUrl || null
              }
              fallbackInitials={
                matchedActiveCardFull.initials ||
                String(matchedActiveCardFull.name || 'CH').slice(0, 2).toUpperCase()
              }
              portraitGallery={matchedActiveCardFull.characterMeta?.avatarGallery || []}
              busyPortrait={busyPortrait}
              onClose={requestCloseActiveWorkspaceSheet}
              onSave={onSaveEditedIntro}
              onDirtyChange={onIntroDirtyChange}
              onNavigateIndex={(nextKind, nextIdx) => {
                if (nextKind === 'standard') {
                  setActiveIntroIdx(nextIdx);
                }
                setEditingIntroTarget({
                  cardId: matchedActiveCardFull.avatar || matchedActiveCardFull.id,
                  kind: nextKind,
                  index: nextIdx,
                });
              }}
              onStartChat={(introPayload) => onCreateNewChat(introPayload)}
              onUploadPortraitFile={onUploadIntroPortrait}
            />
          </Suspense>
        </div>
      </section>
    );
  }

  let loreOverlay = null;
  if (visibleEditingLore) {
    const LoreSurface = isMobile ? 'section' : EditorModal;
    const loreWorkspace = (
      <LoreSurface
        {...(isMobile
          ? { className: 'bb-center-column__sheet', 'aria-label': 'Lorebook entry editor workspace' }
          : {
              open: Boolean(worldsWs?.editingLoreTarget),
              title: 'Lore entry editor',
              onClose: requestCloseActiveWorkspaceSheet,
              widthStorageKey: 'lore-entry',
            })}
      >
        <div ref={centerSheetSurfaceRef} className={isMobile ? 'bb-center-column__sheet-surface' : 'bb-lore-modal-surface'}>
          <Suspense
            fallback={
              <ProgressIndicator
                variant="linear"
                size="sm"
                overlay="top"
                ariaLabel="Loading lore entry editor"
              />
            }
          >
            <LazyLoreEntryEditorSheet
              ref={worldsWs.loreEditorSheetRef}
              target={visibleEditingLore}
              onClose={requestCloseActiveWorkspaceSheet}
              onSaveEntry={worldsWs.handleSaveEditedLoreEntry}
              onDuplicateEntry={(target) => worldsWs.handleEditorEntryAction('duplicate', target)}
              onDeleteEntry={(target) => worldsWs.handleEditorEntryAction('delete', target)}
              onDirtyChange={onLoreEntryDirtyChange}
            />
          </Suspense>
        </div>
      </LoreSurface>
    );
    if (isMobile) return loreWorkspace;
    loreOverlay = loreWorkspace;
  }

  let definitionsOverlay = null;
  if (visibleExpandedCharacter && (matchedActiveCardFull || hasActiveCharacter)) {
    const DefinitionsSurface = isMobile ? 'section' : EditorModal;
    const definitionsWorkspace = (
      <DefinitionsSurface
        {...(isMobile
          ? { className: 'bb-center-column__sheet', 'aria-label': 'Character sheet workspace' }
          : { open: Boolean(sheetExpanded), title: 'Character definitions', onClose: requestCloseActiveWorkspaceSheet, widthStorageKey: 'definitions' })}
      >
        <div ref={centerSheetSurfaceRef} className={isMobile ? 'bb-center-column__sheet-surface' : 'bb-definitions-modal-surface'}>
          <Suspense fallback={null}>
            <LazyCharacterSheet
              {...characterSheetSharedProps}
              isExpanded
              editorLayout={!isMobile}
              onToggleExpand={requestCloseActiveWorkspaceSheet}
            />
          </Suspense>
        </div>
      </DefinitionsSurface>
    );
    if (isMobile) return definitionsWorkspace;
    definitionsOverlay = definitionsWorkspace;
  }

  if (assistantMode && assistantWs) {
    const assistantComposerNode = (
      <ChatComposer
        ref={chatComposerRef}
        hasActiveCharacter={true}
        hidePersonaPicker={true}
        placeholderText="Message NexusTavern Assistant..."
        isGenerating={assistantWs.isGenerating}
        loadingChat={assistantWs.loadingChat}
        characterName="Assistant"
        isMobile={isMobile}
        consoleOpen={consoleOpen}
        onToggleConsole={() => onChangeConsoleOpen?.((v) => !v)}
        webSearchMode={resolveWebSearchMode(presets.activeOpenaiDoc?.data || {})}
        toolsEnabled={true}
        toolsDisabled={false}
        toolsBusy={false}
        availableToolCount={12}
        requestReasoningEnabled={Boolean(presets.activeOpenaiDoc?.data?.show_thoughts ?? true)}
        reasoningHidden={Boolean(presets.activeOpenaiDoc?.data?.reasoning_hidden ?? false)}
        reasoningEffort={(() => {
          const raw = String(
            presets.activeOpenaiDoc?.data?.reasoning_effort ||
              presets.activeOpenaiDoc?.data?.openai_reasoning_effort ||
              'auto',
          )
            .trim()
            .toLowerCase();
          if (raw === 'minimum') return 'min';
          if (raw === 'maximum') return 'max';
          return raw || 'auto';
        })()}
        sendInlineMediaEnabled={Boolean(
          presets.activeOpenaiDoc?.data?.media_inlining ??
            presets.activeOpenaiDoc?.data?.image_inlining ??
            true,
        )}
        streamingEnabled={Boolean(presets.activeOpenaiDoc?.data?.stream_openai ?? true)}
        upstreamNonStreaming={Boolean(
          presets.activeOpenaiDoc?.data?.upstream_non_streaming ?? false,
        )}
        systemPromptEnabled={resolveEffectiveUseSysprompt(
          presets.activeOpenaiDoc?.data,
          apiHub.activeModelMeta,
        )}
        presetTogglesDisabled={!presets.activeOpenaiDoc}
        onPatchOpenaiData={presets.handlePatchOpenaiData}
        generationSettings={presets.generationSettings}
        onPatchGenerationSettings={presets.handlePatchGenerationSettings}
        activeModelMeta={apiHub.activeModelMeta}
        onSendMessage={assistantWs.handleSendMessage}
        onStopGeneration={assistantWs.handleStopGeneration}
        modelLabel={apiHub.selectedModelLabel}
        activeModelGroupId={apiHub.apiHubState?.activeModelGroupId || ''}
        hubConnections={apiHub.apiHubState?.connections || EMPTY_ARRAY}
        hubCustomFamilies={apiHub.apiHubState?.customFamilies || EMPTY_ARRAY}
        activeProviderId={
          apiHub.apiHubState?.activeConnectionId ||
          apiHub.apiHubState?.activeProviderId ||
          ''
        }
        activeModelId={apiHub.apiHubState?.activeModelId || ''}
        activeModelName={apiHub.apiHubState?.activeModelName || ''}
        onSelectHubModel={apiHub.handleSelectHubModel}
        onUpdateHubConnection={apiHub.handleUpdateHubProvider}
        hubAutoSwitchKeys={apiHub.apiHubState?.autoSwitchKeys !== false}
        hubModelFailover={apiHub.apiHubState?.modelFailover || null}
        onUpdateHubSettings={apiHub.handleUpdateHubSettings}
        onFetchHubModels={apiHub.handleFetchHubModels}
        onDeleteHubConnection={apiHub.handleDeleteCustomHubConn}
        onRevealHubKey={apiHub.handleRevealHubKey}
        onPingHubConnections={apiHub.handlePingHubConnections}
        onFetchHubTelemetry={apiHub.handleFetchHubTelemetry}
        onAddHubCustomFamily={apiHub.handleAddHubCustomFamily}
        onDeleteHubCustomFamily={apiHub.handleDeleteHubCustomFamily}
        onCreateHubModelGroup={apiHub.handleCreateHubModelGroup}
        onSelectHubModelGroup={apiHub.handleSelectHubModelGroup}
        onUpdateHubModelGroup={apiHub.handleUpdateHubModelGroup}
        onDeleteHubModelGroup={apiHub.handleDeleteHubModelGroup}
        onClickModelBadge={apiHub.handleClickModelBadge}
      />
    );

    return (
      <>
        <AssistantViewport
          messages={assistantWs.messages}
          isGenerating={assistantWs.isGenerating}
          lowGpu={lowGpu}
          lastRpCharacter={lastRpCharacter}
          onContinueLastRp={onContinueLastRp}
          onPrefillPrompt={(promptText) => {
            chatComposerRef?.current?.setDraftText?.(promptText);
            chatComposerRef?.current?.focus?.();
          }}
          onRegenerateMessage={assistantWs.handleRegenerateMessage}
          onDeleteMessage={assistantWs.handleDeleteMessage}
          onSubmitAgentAnswers={assistantWs.handleSubmitAgentAnswers}
          onOpenLorebook={onOpenLorebookFromAssistant}
          onOpenSettings={onOpenSettingsFromAssistant}
          onUndoAgentAction={assistantWs.handleUndoAgentAction}
          undoBusyId={assistantWs.undoBusyId}
          composerNode={assistantComposerNode}
        />
        {promptOverlay}
        {loreOverlay}
        {createCharacterOverlay}
        {personaOverlay}
        {definitionsOverlay}
      </>
    );
  }

  const activeGroupRoster = characterWs?.isGroupSelected && characterWs?.activeGroup
    ? (() => {
        const cardMap = new Map();
        for (const c of characterWs.cards || []) {
          if (c?.id) cardMap.set(c.id, c);
          if (c?.avatar) cardMap.set(c.avatar, c);
        }
        const scenarioCard = characterWs.activeGroup.scenarioCard
          ? cardMap.get(characterWs.activeGroup.scenarioCard) || null
          : null;
        const memberObjs = (characterWs.activeGroup.members || [])
          .map((avatar) => {
            const c = cardMap.get(avatar);
            return {
              id: avatar,
              avatar,
              name: c?.name || avatar.replace(/\.[^.]+$/, ''),
              nickname: c?.nickname || '',
              thumbnailUrl: c?.thumbnailUrl || c?.avatarUrl || null,
              avatarUrl: c?.avatarUrl || c?.thumbnailUrl || null,
            };
          });
        return {
          scenarioPortraitUrl:
            scenarioCard?.thumbnailUrl ||
            scenarioCard?.avatarUrl ||
            characterWs.activeGroup.scenarioThumbnailUrl ||
            characterWs.activeGroup.scenarioAvatarUrl ||
            null,
          members: memberObjs,
        };
      })()
    : null;

  return (
    <>
    <ChatViewport
        groupRoster={activeGroupRoster}
        displayTransform={displayTransform}
        pluginMessageActions={pluginMessageActions}
      renderImageGenerationSettings={comfyWorkspace?.connection && comfyWorkspace?.config.imported?.prompt
        ? () => <ComfyWorkflowFields key={`${comfyWorkspace.config.imported.importedAt}-${comfyWorkspace.connection.checkedAt}`}
          workspace={comfyWorkspace} generationOnly /> : undefined}
      imageSwipeOptions={comfyWorkspace?.config}
      imageSwipeOptionsDisabled={!comfyWorkspace?.ready}
      imageSwipeOptionsBusy={Boolean(comfyWorkspace?.busy)}
      onToggleImageSwipeOption={comfyWorkspace?.toggleSwipeOption}
      streamRef={chatStreamRef}
      composerRef={chatComposerRef}
      isDemoCard={!characterWs.hasActiveCharacter || isDemoCardId(characterWs.selectedCardId)}
      hasActiveCharacter={characterWs.hasActiveCharacter}
      loadingCards={characterWs.loadingCards}
      switchingCharacter={chat.isSwitchingCharacter}
      onOpenCreateCharacter={() => characterWs.handleOpenCreateCharacterModal('create')}
      onOpenImportCharacter={() => characterWs.handleOpenCreateCharacterModal('import')}
      onOpenIntros={onOpenIntros}
      timelinesOpen={timelinesOpen}
      timelineAvatar={
        chat.committedChatCardId === characterWs.selectedCardId ? characterWs.selectedCardId : ''
      }
      isGroupChat={Boolean(characterWs.activeCharacter?.isGroup)}
      timelineRefreshKey={chat.timelineRefreshKey}
      timelineJumpRequest={chat.timelineJumpRequest}
      onSelectTimelineMessage={chat.handleSelectTimelineMessage}
      timelineChats={
        chat.committedChatCardId === characterWs.selectedCardId
          ? chat.timelineChats.length > 0
            ? chat.timelineChats
            : chat.chatFiles
          : []
      }
      timelineForest={
        chat.committedChatCardId === characterWs.selectedCardId
          ? chat.timelineForest
          : null
      }
      leftTomeInset={leftTomeInset}
      rightTomeInset={rightTomeInset}
      chatFiles={
        chat.committedChatCardId === characterWs.selectedCardId ? chat.chatFiles : []
      }
      onSelectChatFile={chat.handleSelectChatFromList}
      activeChatFile={
        chat.committedChatCardId === characterWs.selectedCardId ? chat.activeChatFile : ''
      }
      chatMetaStats={chat.chatMetaStats}
      loadingChat={chat.loadingChat}
      loadingOlderMessages={chat.loadingOlderMessages}
      onLoadOlderMessages={chat.handleLoadOlderMessages}
      onLoadNewerMessages={chat.handleLoadNewerMessages}
      previousBranchReturn={chat.previousBranchReturn}
      previousChatReturn={chat.previousChatReturn}
      onReturnToPreviousChat={chat.handleReturnToPreviousChat}
      onReturnToPreviousBranch={chat.handleReturnToPreviousBranch}
      onDismissPreviousBranchReturn={chat.handleDismissPreviousBranchReturn}
      messages={chat.messages}
      demoSwipeIdx={chat.swipeIdx}
      personas={personasWs.personas}
      activePersonaAvatar={personasWs.activePersonaAvatar}
      personaName={personasWs.activePersonaObj?.name || personasWs.personaName}
      personaAvatarUrl={personasWs.activePersonaAvatarUrl}
      personaTransitionEvent={personasWs.personaTransitionEvent}
      personaBootSettledRef={personasWs.personaBootSettledRef}
      handledPersonaTransitionSeqRef={personasWs.handledPersonaTransitionSeqRef}
      cards={characterWs.cards}
      groups={characterWs.groups}
      activeCharacter={characterWs.activeCharacter}
      macroCharacter={matchedActiveCardFull}
      hasUserMessages={chat.effectiveHasUserMessages}
      userMessageCount={chat.effectiveUserMessageCount}
      onSelectPersona={personasWs.handleSelectPersona}
      onConfirmReplacePersonaInChat={personasWs.handleConfirmReplacePersonaInChat}
      onToggleBindPersonaToActiveCard={personasWs.handleToggleBindPersonaToActiveCard}
      onOpenManagePersonaModal={personasWs.handleOpenManagePersonaModal}
      onOpenCreatePersonaModal={personasWs.handleOpenCreatePersonaModal}
      onDuplicatePersona={personasWs.handleDuplicatePersona}
      onDeletePersona={personasWs.handleDeletePersona}
      onClickPersonaBadge={personasWs.handleClickPersonaBadge}
      modelLabel={apiHub.selectedModelLabel}
      hubConnections={apiHub.apiHubState?.connections || EMPTY_ARRAY}
      decisionConnections={apiHub.apiHubState?.decisionConnections}
      activeDecisionConnectionId={apiHub.apiHubState?.activeDecisionConnectionId}
      onSelectDecisionConnection={apiHub.handleSelectDecisionConnection}
      activeProviderId={
        apiHub.apiHubState?.activeConnectionId ||
        apiHub.apiHubState?.activeProviderId ||
        ''
      }
      activeModelId={apiHub.apiHubState?.activeModelId || ''}
      activeModelGroupId={apiHub.apiHubState?.activeModelGroupId || ''}
      activeModelName={apiHub.apiHubState?.activeModelName || ''}
      onSelectHubModel={apiHub.handleSelectHubModel}
      onUpdateHubConnection={apiHub.handleUpdateHubProvider}
      hubAutoSwitchKeys={apiHub.apiHubState?.autoSwitchKeys !== false}
      hubModelFailover={apiHub.apiHubState?.modelFailover || null}
      onUpdateHubSettings={apiHub.handleUpdateHubSettings}
      onFetchHubModels={apiHub.handleFetchHubModels}
      onDeleteHubConnection={apiHub.handleDeleteCustomHubConn}
      onRevealHubKey={apiHub.handleRevealHubKey}
      onPingHubConnections={apiHub.handlePingHubConnections}
      onFetchHubTelemetry={apiHub.handleFetchHubTelemetry}
      hubCustomFamilies={apiHub.apiHubState?.customFamilies || EMPTY_ARRAY}
      onAddHubCustomFamily={apiHub.handleAddHubCustomFamily}
      onDeleteHubCustomFamily={apiHub.handleDeleteHubCustomFamily}
      onCreateHubModelGroup={apiHub.handleCreateHubModelGroup}
      onSelectHubModelGroup={apiHub.handleSelectHubModelGroup}
      onUpdateHubModelGroup={apiHub.handleUpdateHubModelGroup}
      onDeleteHubModelGroup={apiHub.handleDeleteHubModelGroup}
      onClickModelBadge={apiHub.handleClickModelBadge}
      characterName={chat.chatDisplayCharacter.name}
      characterAvatarUrl={chat.chatCharacterAvatarUrl}
      heroCharacterAvatarUrl={chat.heroCharacterAvatarUrl}
      characterInitials={chat.chatDisplayCharacter.initials || 'CH'}
      bootSplashActive={bootSplashActive}
      characterEnterToken={chat.characterEnterToken}
      completedCharacterEnterToken={chat.completedCharacterEnterToken}
      onCompleteCharacterEnter={chat.completeCharacterEnter}
      shaderStyle={shaderStyle}
      shaderIntensity={shaderIntensity}
      lowGpu={lowGpu}
      onSwipeMessage={chat.stableHandleSwipeMessage}
      onGenerateSwipe={chat.stableHandleGenerateSwipe}
      onContinueMessage={chat.stableHandleContinueMessage}
      onDeleteSwipe={chat.stableHandleDeleteSwipe}
      onSaveEditedMessage={chat.stableHandleSaveEditedMessage}
      onSaveImagePrompt={chat.stableHandleSaveImagePrompt}
      onRemoveMessageAttachment={chat.stableHandleRemoveMessageAttachment}
      onDeleteMessage={chat.stableHandleDeleteMessage}
      onDuplicateMessage={chat.stableHandleDuplicateMessage}
      onMoveMessage={chat.stableHandleMoveMessage}
      onDeleteMessagesBatch={chat.stableHandleDeleteMessagesBatch}
      onManageCheckpoint={chat.stableHandleManageCheckpoint}
      onSendMessage={chat.stableHandleSend}
      isGenerating={chat.isGenerating}
      onStopGeneration={chat.handleStopGeneration}
      consoleStream={consoleStream}
      consoleOpen={consoleOpen}
      onChangeConsoleOpen={onChangeConsoleOpen}
      webSearchMode={resolveWebSearchMode(presets.activeOpenaiDoc?.data || {})}
      toolsEnabled={toolsWorkspace.config.enabled}
      toolsDisabled={!toolsWorkspace.ready}
      toolsBusy={toolsWorkspace.busy}
      availableToolCount={toolsWorkspace.availableTools.length}
      onToggleTools={toolsWorkspace.toggle}
      requestReasoningEnabled={Boolean(presets.activeOpenaiDoc?.data?.show_thoughts ?? true)}
      reasoningHidden={Boolean(presets.activeOpenaiDoc?.data?.reasoning_hidden ?? false)}
      reasoningEffort={(() => {
        const raw = String(
          presets.activeOpenaiDoc?.data?.reasoning_effort ||
            presets.activeOpenaiDoc?.data?.openai_reasoning_effort ||
            'auto',
        )
          .trim()
          .toLowerCase();
        if (raw === 'minimum') return 'min';
        if (raw === 'maximum') return 'max';
        return raw || 'auto';
      })()}
      sendInlineMediaEnabled={Boolean(
        presets.activeOpenaiDoc?.data?.media_inlining ??
          presets.activeOpenaiDoc?.data?.image_inlining ??
          true,
      )}
      streamingEnabled={Boolean(presets.activeOpenaiDoc?.data?.stream_openai ?? true)}
      upstreamNonStreaming={Boolean(
        presets.activeOpenaiDoc?.data?.upstream_non_streaming ?? false,
      )}
      systemPromptEnabled={resolveEffectiveUseSysprompt(
        presets.activeOpenaiDoc?.data,
        apiHub.activeModelMeta,
      )}
      presetTogglesDisabled={!presets.activeOpenaiDoc}
      onPatchOpenaiData={presets.handlePatchOpenaiData}
      generationSettings={presets.generationSettings}
      onPatchGenerationSettings={presets.handlePatchGenerationSettings}
      activeModelMeta={apiHub.activeModelMeta}
      recapCompressDepth={
        recapConfig.enabled && recapConfig.stripEnabled
          ? recapConfig.keepFullDepth
          : null
      }
    />
    {promptOverlay}
    {loreOverlay}
    {createCharacterOverlay}
    {personaOverlay}
    {definitionsOverlay}
    </>
  );
}
