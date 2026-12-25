import React, { lazy, Suspense, useEffect, useState, useMemo } from 'react';
import { apiFetchJson } from '@core/api/apiClient.js';
import {
  Button, ModuleNavCard, PanelScreenHeader, ProgressIndicator, SettingsGroup,
  ViewTransitionStage,
} from '@ui/index.js';

const LazyStImporterTomePanel = lazy(() =>
  import('@features/st-importer/StImporterTomePanel.jsx').then((m) => ({
    default: m.StImporterTomePanel,
  })),
);
const LazyRecapTomePanel = lazy(() =>
  import('@features/recap/RecapTomePanel.jsx').then((m) => ({ default: m.RecapTomePanel })),
);
const LazyRefusalCatcherManager = lazy(() =>
  import('@ui/organisms/RefusalCatcherManager/RefusalCatcherManager.jsx').then((m) => ({
    default: m.RefusalCatcherManager,
  })),
);
const LazyRegexTomePanel = lazy(() =>
  import('@features/regex/RegexTomePanel.jsx').then((m) => ({ default: m.RegexTomePanel })),
);
const LazyDecisionTreePanel = lazy(() =>
  import('@features/decision-tree/DecisionTreePanel.jsx').then((m) => ({
    default: m.DecisionTreePanel,
  })),
);
const LazyEphemeralPromptsPanel = lazy(() =>
  import('@features/chat/ephemeral-prompts/EphemeralPromptsPanel.jsx')
    .then((m) => ({ default: m.EphemeralPromptsPanel })),
);

const DECISION_TREE_PATH = '/api/decision-tree';
let pendingTreeSave;

async function fetchDecisionTree(options) {
  const config = await apiFetchJson(DECISION_TREE_PATH, options);
  const root = config?.root;
  if (
    typeof config?.enabled !== 'boolean' ||
    typeof root?.connectionId !== 'string' ||
    typeof root.state !== 'string' ||
    typeof root.instructions !== 'string' ||
    !Array.isArray(root.questions)
  ) {
    throw new Error('The server did not return a decision tree.');
  }
  return config;
}

function DecisionTreeView({ connections, onOpenAddConnection, onBack }) {
  const [config, setConfig] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function load() {
      try {
        // Mobile Back can close the view while a write is still in progress.
        if (pendingTreeSave) await pendingTreeSave.catch(() => {});
        if (signal.aborted) return;
        const nextConfig = await fetchDecisionTree({ signal });
        if (!signal.aborted) setConfig(nextConfig);
      } catch (error) {
        if (!signal.aborted) {
          setLoadError(error?.message || 'Could not load the decision tree.');
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [attempt]);

  async function save(nextConfig) {
    if (pendingTreeSave) throw new Error('A decision tree save is in progress.');
    pendingTreeSave = fetchDecisionTree({ method: 'PUT', body: nextConfig });
    try {
      setConfig(await pendingTreeSave);
    } finally {
      pendingTreeSave = undefined;
    }
  }

  if (config) {
    return (
      <LazyDecisionTreePanel
        config={config}
        onSave={save}
        connections={connections}
        onOpenAddConnection={onOpenAddConnection}
        onBack={onBack}
      />
    );
  }

  return (
    <div className="bb-tome-plugins-stack">
      <PanelScreenHeader
        title="Decision Tree"
        icon="codeBranch"
        backLabel="Back to Plugins"
        onBack={onBack}
      />
      {loadError ? (
        <SettingsGroup title="Decision tree unavailable" padded>
          <p role="alert">{loadError}</p>
          <Button size="sm" onClick={() => {
            setLoadError('');
            setAttempt((value) => value + 1);
          }}>
            Retry
          </Button>
        </SettingsGroup>
      ) : (
        <ProgressIndicator variant="linear" size="sm" ariaLabel="Load decision tree" />
      )}
    </div>
  );
}

export function PluginsTomeContent({
  characterWs,
  personasWs,
  apiHub,
  presets,
  chat,
  promptTokenContext,
  savedChatTokens,
  stImporter,
  messageRecap,
  refusalCatcher,
  regexWorkspace,
  onNotifyToast,
  activeExtensionId: controlledExtensionId,
  onChangeExtensionId,
}) {
  const [uncontrolledExtensionId, setUncontrolledExtensionId] = useState(null);
  const activeExtensionId =
    controlledExtensionId !== undefined ? controlledExtensionId : uncontrolledExtensionId;
  const setActiveExtensionId = onChangeExtensionId || setUncontrolledExtensionId;
  const { activeCharacter, hasActiveCharacter, selectedCardId } = characterWs;
  const { activeChatFile, committedChatCardId } = chat;
  const isSelectedChat = hasActiveCharacter && Boolean(committedChatCardId) &&
    committedChatCardId === selectedCardId;
  const { activePresets } = presets;
  const {
    apiHubState,
    handleUpdateHubProvider: onUpdateHubProvider,
    handleFetchHubModels: onFetchHubModels,
    handleDeleteCustomHubConn: onDeleteCustomHubConn,
    handleRevealHubKey: onRevealHubKey,
    handlePingHubConnections: onPingHubConnections,
    handleFetchHubTelemetry: onFetchHubTelemetry,
    handleAddHubCustomFamily: onAddHubCustomFamily,
    handleDeleteHubCustomFamily: onDeleteHubCustomFamily,
    handleClickModelBadge: onOpenAddConnection,
  } = apiHub;
  const personaName = personasWs.activePersonaObj?.name || personasWs.personaName || 'User';
  const latestMessageText =
    chat.messages.length > 0
      ? String(chat.messages[chat.messages.length - 1]?.text || '')
      : '';

  const activeRegexCount = useMemo(() => {
    if (!regexWorkspace?.masterEnabled) return 0;
    const g = (regexWorkspace.globalScripts || []).filter((s) => !s.disabled).length;
    const p = (regexWorkspace.presetScripts || []).filter((s) => !s.disabled).length;
    const c = hasActiveCharacter
      ? (regexWorkspace.cardScripts || []).filter((s) => !s.disabled).length
      : 0;
    return g + p + c;
  }, [
    regexWorkspace?.masterEnabled,
    regexWorkspace?.globalScripts,
    regexWorkspace?.presetScripts,
    regexWorkspace?.cardScripts,
    hasActiveCharacter,
  ]);

  const recapEnabled = Boolean(messageRecap?.config?.enabled);
  const savedNum = Math.max(0, Math.round(Number(savedChatTokens) || 0));
  const pendingExtension = activeExtensionId === 'decision-tree'
    ? 'Decision Tree'
    : activeExtensionId === 'ephemeral-prompts' ? 'Ephemeral Prompts' : '';
  return (
        <Suspense
          fallback={pendingExtension ? (
            <div className="bb-tome-plugins-stack">
              <PanelScreenHeader
                title={pendingExtension}
                backLabel="Back to Plugins"
                onBack={() => setActiveExtensionId(null)}
              />
              <ProgressIndicator
                variant="linear"
                size="sm"
                ariaLabel={`Load ${pendingExtension.toLowerCase()}`}
              />
            </div>
          ) : (
            <ProgressIndicator
              variant="linear"
              size="sm"
              overlay="top"
              ariaLabel="Loading extensions"
            />
          )}
        >
          <ViewTransitionStage
            viewKey={activeExtensionId || 'hub'}
            depth={activeExtensionId ? 1 : 0}
            fill={Boolean(activeExtensionId === 'regex')}
          >
          {activeExtensionId === 'st-importer' ? (
            <LazyStImporterTomePanel
              onBack={() => setActiveExtensionId(null)}
              importer={stImporter}
            />
          ) : activeExtensionId === 'recap' ? (
            <LazyRecapTomePanel
              onBack={() => setActiveExtensionId(null)}
              recap={messageRecap}
              tokenContext={promptTokenContext}
              savedChatTokens={savedChatTokens}
            />
          ) : activeExtensionId === 'refusal' ? (
            <LazyRefusalCatcherManager
              onBack={() => setActiveExtensionId(null)}
              enabled={refusalCatcher.enabled}
              delayMs={refusalCatcher.delayMs}
              bannedPhrases={refusalCatcher.bannedPhrases}
              onToggleEnabled={refusalCatcher.handleToggleEnabled}
              onAddPhrase={refusalCatcher.handleAddPhrase}
              onRemovePhrase={refusalCatcher.handleRemovePhrase}
              onReplacePhrases={refusalCatcher.handleReplacePhrases}
              fallbackEnabled={refusalCatcher.fallbackEnabled}
              fallbackConnectionId={refusalCatcher.fallbackConnectionId}
              fallbackModelId={refusalCatcher.fallbackModelId}
              onToggleFallbackEnabled={refusalCatcher.handleToggleFallbackEnabled}
              onSelectFallbackTarget={refusalCatcher.handleSelectFallbackTarget}
              connections={apiHubState?.connections || []}
              customFamilies={apiHubState?.customFamilies || []}
              onUpdateConnection={onUpdateHubProvider}
              onFetchConnectionModels={onFetchHubModels}
              onDeleteConnection={onDeleteCustomHubConn}
              onRevealConnectionKey={onRevealHubKey}
              onPingConnections={onPingHubConnections}
              onFetchTelemetry={onFetchHubTelemetry}
              onAddCustomFamily={onAddHubCustomFamily}
              onDeleteCustomFamily={onDeleteHubCustomFamily}
              onOpenAddConnection={onOpenAddConnection}
            />
          ) : activeExtensionId === 'decision-tree' ? (
            <DecisionTreeView
              connections={apiHubState?.decisionConnections}
              onOpenAddConnection={onOpenAddConnection}
              onBack={() => setActiveExtensionId(null)}
            />
          ) : activeExtensionId === 'ephemeral-prompts' ? (
            <LazyEphemeralPromptsPanel
              characterAvatar={isSelectedChat ? committedChatCardId : undefined}
              chatFileName={isSelectedChat ? activeChatFile : undefined}
              onBack={() => setActiveExtensionId(null)}
            />
          ) : activeExtensionId === 'regex' ? (
            <LazyRegexTomePanel
              onBack={() => setActiveExtensionId(null)}
              workspace={regexWorkspace}
              hasActiveCharacter={hasActiveCharacter}
              activeCharacterName={activeCharacter?.name || ''}
              activePresetName={activePresets?.openai || 'Default'}
              personaName={personaName}
              latestMessageText={latestMessageText}
              onNotify={onNotifyToast}
            />
          ) : (
            <div className="bb-tome-plugins-stack">
              <SettingsGroup title="AI & Prompt Pipeline">
                <ModuleNavCard
                  icon="regex"
                  title="Regex Studio"
                  badge={
                    regexWorkspace?.masterEnabled
                      ? `${activeRegexCount} active`
                      : 'Paused'
                  }
                  badgeTone={regexWorkspace?.masterEnabled ? 'active' : 'neutral'}
                  subtitle="Global, character & preset regex rules with live debugger"
                  toggleChecked={Boolean(regexWorkspace?.masterEnabled)}
                  onToggleChange={regexWorkspace?.handleToggleMaster}
                  onClick={() => setActiveExtensionId('regex')}
                />

                <ModuleNavCard
                  icon="scissors"
                  title="Message Recap"
                  badge={
                    recapEnabled && savedNum > 0
                      ? `-${savedNum >= 1000 ? `${(savedNum / 1000).toFixed(1)}k` : savedNum} tok`
                      : recapEnabled
                        ? 'On'
                        : 'Off'
                  }
                  badgeTone={
                    recapEnabled && savedNum > 0
                      ? 'saved'
                      : recapEnabled
                        ? 'active'
                        : 'neutral'
                  }
                  subtitle={
                    recapEnabled
                      ? messageRecap?.config?.stripEnabled
                        ? `Compressing older history at Depth ≥ ${messageRecap.config.keepFullDepth ?? 4}`
                        : 'Recap prompts active (history stripping off)'
                      : 'Automatic context compression for long roleplay chats'
                  }
                  toggleChecked={recapEnabled}
                  onToggleChange={(val) =>
                    messageRecap?.handlePatchConfig?.({ enabled: val }, { immediate: true })
                  }
                  onClick={() => setActiveExtensionId('recap')}
                />

                <ModuleNavCard
                  icon="shieldAlert"
                  title="Refusal Catcher"
                  badge={
                    refusalCatcher?.enabled
                      ? `${refusalCatcher.bannedPhrases?.length || 0} phrases`
                      : 'Off'
                  }
                  badgeTone={refusalCatcher?.enabled ? 'active' : 'neutral'}
                  subtitle={
                    refusalCatcher?.enabled && refusalCatcher?.fallbackEnabled
                      ? 'Intercepts refusals & auto-routes to fallback model'
                      : 'Detects canned AI refusals and retries or redirects'
                  }
                  toggleChecked={Boolean(refusalCatcher?.enabled)}
                  onToggleChange={refusalCatcher?.handleToggleEnabled}
                  onClick={() => setActiveExtensionId('refusal')}
                />

                <ModuleNavCard
                  icon="codeBranch"
                  title="Decision Tree"
                  subtitle="Evaluate replies and run actions for each branch"
                  onClick={() => setActiveExtensionId('decision-tree')}
                />

                <ModuleNavCard
                  icon="timer"
                  title="Ephemeral Prompts"
                  subtitle="Manage temporary prompt injections for the active chat"
                  onClick={() => setActiveExtensionId('ephemeral-prompts')}
                />
              </SettingsGroup>

              <SettingsGroup title="Data & Migration">
                <ModuleNavCard
                  icon="fileImport"
                  title="SillyTavern Importer"
                  badge={
                    stImporter?.job?.running
                      ? `${Math.round(stImporter.job.percent || 0)}%`
                      : null
                  }
                  badgeTone="active"
                  subtitle="One-click import of cards, presets, chats, personas, backgrounds & regex"
                  onClick={() => setActiveExtensionId('st-importer')}
                />
              </SettingsGroup>
            </div>
          )}
          </ViewTransitionStage>
        </Suspense>
  );
}
