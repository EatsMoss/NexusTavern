import React, { lazy, Suspense, useEffect, useState, useMemo, useRef } from 'react';
import { Button, Icon, SettingsGroup, ModuleNavCard, ProgressIndicator, ViewTransitionStage } from '@ui/index.js';
import { PluginManagerPanel } from '@ui/organisms/PluginManagerPanel/PluginManagerPanel.jsx';
import { PluginDetailsPanel } from '@ui/organisms/PluginManagerPanel/PluginDetailsPanel.jsx';
import { pluginManagerDiagnostic } from '@core/plugins/managerContracts.js';

const LazyPluginManagerModal = lazy(() => import('@ui/organisms/PluginManagerPanel/PluginManagerModal.jsx').then((module) => ({ default: module.PluginManagerModal })));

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
const LazyComfyTomePanel = lazy(() =>
  import('@features/comfyui/ComfyTomePanel.jsx').then((m) => ({ default: m.ComfyTomePanel })),
);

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
  comfyWorkspace,
  refusalCatcher,
  regexWorkspace,
  onNotifyToast,
  activeExtensionId: controlledExtensionId,
  onChangeExtensionId,
  pluginManager,
}) {
  const [managerView, setManagerView] = useState(null);
  const [enableExtensionId, setEnableExtensionId] = useState(null);
  const managerTrigger = useRef(null);
  const openManager = (event, id = null) => {
    managerTrigger.current = event?.currentTarget ?? document.activeElement;
    managerTrigger.current?.focus();
    setManagerView({ id });
  };
  const manager = pluginManager ?? { snapshot: { connected: false, canManage: false, safeMode: true, entries: [] },
    policyStatus: { busy: false, diagnostic: null } };
  const contributions = manager.snapshot.entries.map((entry) => ({ ...entry,
    ...manager.packages?.find((item) => item.id === entry.id), registrationId: entry.registrationId,
    name: entry.manifest.name, version: entry.manifest.version, description: entry.manifest.description, icon: 'puzzle' }));
  const previousStates = useRef(new Map());
  useEffect(() => {
    const next = new Map();
    for (const entry of manager.snapshot.entries) {
      const key = `${entry.id}:${entry.registrationId}`;
      const previous = previousStates.current.get(key);
      if (previous?.state === 'active' && entry.diagnostic && entry.diagnostic.code !== previous.diagnostic?.code) {
        const diagnostic = pluginManagerDiagnostic(entry.diagnostic);
        onNotifyToast?.(`${diagnostic.code}: ${diagnostic.error}`, 'error');
      }
      next.set(key, { state: entry.state, diagnostic: entry.diagnostic });
    }
    previousStates.current = next;
  }, [manager.snapshot.entries, onNotifyToast]);
  const [uncontrolledExtensionId, setUncontrolledExtensionId] = useState(null);
  const activeExtensionId =
    controlledExtensionId !== undefined ? controlledExtensionId : uncontrolledExtensionId;
  const setActiveExtensionId = onChangeExtensionId || setUncontrolledExtensionId;
  const activeThirdParty = contributions.find((entry) => `third-party:${entry.id}` === activeExtensionId);
  const openSettings = (entry, enable = false) => {
    setEnableExtensionId(enable || entry.runtime === 'document' ? entry.id : null);
    setManagerView(null);
    setActiveExtensionId(`third-party:${entry.id}`);
  };
  const lifecycle = async (action, entry) => {
    try { await manager.actions[action](entry.id, entry.registrationId); }
    catch (error) {
      const current = manager.actions.getSnapshot().entries.find((value) => value.registrationId === entry.registrationId && value.id === entry.id);
      const diagnostic = pluginManagerDiagnostic(current?.diagnostic ?? error);
      throw Object.assign(new Error(diagnostic.error), { code: diagnostic.code });
    }
  };
  const { activeCharacter, hasActiveCharacter } = characterWs;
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
    setApiModalOpen,
  } = apiHub;
  const onOpenAddConnection = () => setApiModalOpen(true);
  const personaName = personasWs.activePersonaObj?.name || personasWs.personaName || 'User';
  const latestMessageText =
    chat.messages.length > 0
      ? String(chat.messages[chat.messages.length - 1]?.text || '')
      : '';

  const activeRegexCount = useMemo(() => {
    if (!regexWorkspace?.masterEnabled) return 0;
    return (regexWorkspace.activeScripts || []).filter((script) => !script.disabled).length;
  }, [regexWorkspace?.masterEnabled, regexWorkspace?.activeScripts]);
  const recapEnabled = Boolean(messageRecap?.config?.enabled);
  const savedNum = Math.max(0, Math.round(Number(savedChatTokens) || 0));

  return (
        <Suspense
          fallback={
            <ProgressIndicator
              variant="linear"
              size="sm"
              overlay="top"
              ariaLabel="Loading extensions"
            />
          }
        >
          <ViewTransitionStage
            viewKey={activeExtensionId || 'hub'}
            depth={activeExtensionId ? 1 : 0}
            fill={Boolean(activeExtensionId === 'regex')}
          >
          {activeThirdParty ? (
            <PluginDetailsPanel key={`${activeThirdParty.id}:${activeThirdParty.registrationId}`} item={activeThirdParty}
              canManage={manager.snapshot.connected && manager.snapshot.canManage} executionBlocked={manager.snapshot.safeMode}
              onAction={lifecycle} onNotifyToast={onNotifyToast} setPackageSlot={manager.setPackageSlot}
              enableOnOpen={enableExtensionId === activeThirdParty.id}
              onBack={() => { setEnableExtensionId(null); setActiveExtensionId(null); }} />
          ) : activeExtensionId === 'comfyui' ? (
            <LazyComfyTomePanel workspace={comfyWorkspace} onBack={() => setActiveExtensionId(null)} />
          ) : activeExtensionId === 'st-importer' ? (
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
          ) : activeExtensionId === 'regex' ? (
            <LazyRegexTomePanel
              onBack={() => setActiveExtensionId(null)}
              workspace={regexWorkspace}
              hasActiveCharacter={hasActiveCharacter}
              activeCharacterName={activeCharacter?.name || ''}
              activeCardAvatar={hasActiveCharacter ? activeCharacter?.avatar || activeCharacter?.id || '' : ''}
              cards={characterWs.cards}
              activePresetName={activePresets?.openai || 'Default'}
              personaName={personaName}
              latestMessageText={latestMessageText}
              onNotify={onNotifyToast}
            />
          ) : (
            <div className="bb-tome-plugins-stack" inert={Boolean(managerView)} aria-hidden={managerView ? true : undefined}>
              <Button fullWidth icon={<Icon name="puzzle" size={18} />} aria-haspopup="dialog"
                onClick={(event) => openManager(event)}>Manage plugins</Button>
              <SettingsGroup title="AI & Prompt Pipeline" icon="sparkles">
                <ModuleNavCard
                  icon="regex"
                  title="Regex Studio"
                  badge={regexWorkspace?.masterEnabled ? `${activeRegexCount} active` : 'Paused'}
                  badgeTone={regexWorkspace?.masterEnabled ? 'active' : 'neutral'}
                  subtitle="Global, character & preset regex rules with live debugger"
                  toggleChecked={Boolean(regexWorkspace?.masterEnabled)}
                  onToggleChange={regexWorkspace?.handleToggleMaster}
                  onClick={() => setActiveExtensionId('regex')}
                />
                <ModuleNavCard
                  icon="scissors"
                  title="Message Recap"
                  badge={recapEnabled && savedNum > 0
                    ? `-${savedNum >= 1000 ? `${(savedNum / 1000).toFixed(1)}k` : savedNum} tok`
                    : recapEnabled ? 'On' : 'Off'}
                  badgeTone={recapEnabled && savedNum > 0 ? 'saved' : recapEnabled ? 'active' : 'neutral'}
                  subtitle={recapEnabled
                    ? messageRecap?.config?.stripEnabled
                      ? `Compressing older history at Depth ≥ ${messageRecap.config.keepFullDepth ?? 4}`
                      : 'Recap prompts active (history stripping off)'
                    : 'Automatic context compression for long roleplay chats'}
                  toggleChecked={recapEnabled}
                  onToggleChange={(value) => messageRecap?.handlePatchConfig?.({ enabled: value }, { immediate: true })}
                  onClick={() => setActiveExtensionId('recap')}
                />
                <ModuleNavCard
                  icon="shieldAlert"
                  title="Refusal Catcher"
                  badge={refusalCatcher?.enabled ? `${refusalCatcher.bannedPhrases?.length || 0} phrases` : 'Off'}
                  badgeTone={refusalCatcher?.enabled ? 'active' : 'neutral'}
                  subtitle={refusalCatcher?.enabled && refusalCatcher?.fallbackEnabled
                    ? 'Intercepts refusals & auto-routes to fallback model'
                    : 'Detects canned AI refusals and retries or redirects'}
                  toggleChecked={Boolean(refusalCatcher?.enabled)}
                  onToggleChange={refusalCatcher?.handleToggleEnabled}
                  onClick={() => setActiveExtensionId('refusal')}
                />
              </SettingsGroup>
              <SettingsGroup title="Image Generation" icon="images">
                <ModuleNavCard
                  icon="images"
                  title="ComfyUI"
                  badge={comfyWorkspace?.connection ? 'Connected' : 'Not connected'}
                  badgeTone={comfyWorkspace?.connection ? 'active' : 'neutral'}
                  subtitle="Connect your ComfyUI server and import an original workflow PNG"
                  toggleChecked={Boolean(comfyWorkspace?.config.enabled)}
                  onToggleChange={comfyWorkspace?.ready && !comfyWorkspace?.busy ? comfyWorkspace.toggle : undefined}
                  onClick={() => setActiveExtensionId('comfyui')}
                />
              </SettingsGroup>
              <SettingsGroup title="Data & Migration" icon="database">
                <ModuleNavCard
                  icon="fileImport"
                  title="SillyTavern Importer"
                  badge={stImporter?.job?.running ? `${Math.round(stImporter.job.percent || 0)}%` : null}
                  badgeTone="active"
                  subtitle="One-click import of cards, presets, chats, personas, backgrounds & regex"
                  onClick={() => setActiveExtensionId('st-importer')}
                />
              </SettingsGroup>
              <PluginManagerPanel contributions={contributions} snapshot={manager.snapshot}
                policyStatus={manager.policyStatus} hostStatus={manager.hostStatus}
                onOpen={(entry) => openSettings(entry)}
                onToggle={async (entry, enabled) => {
                  if (enabled && entry.runtime === 'document') { openSettings(entry, true); return; }
                  try { await manager.actions[enabled ? 'enable' : 'disable'](entry.id, entry.registrationId); }
                  catch (error) {
                    const current = manager.actions.getSnapshot().entries.find((item) => item.registrationId === entry.registrationId && item.id === entry.id);
                    const diagnostic = pluginManagerDiagnostic(current?.diagnostic ?? error);
                    onNotifyToast?.(`${diagnostic.code}: ${diagnostic.error}`, 'error');
                  }
                }} />
            </div>
          )}
          </ViewTransitionStage>
          {managerView && <LazyPluginManagerModal open initialId={managerView.id} onClose={() => setManagerView(null)} manager={manager}
            contributions={contributions} onNotifyToast={onNotifyToast} returnFocusRef={managerTrigger} onOpenSettings={openSettings} />}
        </Suspense>
  );
}
