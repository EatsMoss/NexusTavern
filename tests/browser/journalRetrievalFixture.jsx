import React, { useMemo, useState } from 'react';
import { usePromptPreview } from '../../src/app/AppShell/usePromptPreview.js';
import { ChatMessageCard } from '../../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx';
import { JournalScanSettingsView } from '../../src/features/worlds/JournalScanSettingsView.jsx';
import { JournalBookEmbeddingStatus } from '../../src/features/worlds/JournalBookEmbeddingStatus.jsx';
import { normalizeLoreRetrievalSettings, mergeLoreRetrievalSettings } from '../../src/core/lore/retrievalSettings.js';
import { ToastStack, useToastQueue, EditorModal } from '../../src/ui/index.js';
import { useLoreEmbeddingNotifications } from '../../src/features/worlds/useLoreEmbeddingNotifications.js';
import { LoreEntryEditorSheet } from '../../src/features/worlds/LoreEntryEditorSheet.jsx';
import { useWorldsWorkspace } from '../../src/features/worlds/useWorldsWorkspace.js';
import { JournalBookView } from '../../src/features/worlds/JournalBookView.jsx';
import { SettingsTomePanel } from '../../src/features/customization/SettingsTomePanel.jsx';
import { normalizeCustomizationConfig, BUILTIN_THEME_PRESETS } from '../../src/core/customization/customizationDefaults.js';
import { buildDerivedTavernPalette, resolveEffectiveChatTextColors } from '../../src/core/customization/paletteEngine.js';

function WorkspaceActionsFixture() {
  const [pending, setPending] = useState(null);
  const ws = useWorldsWorkspace({ runWithWorkspaceUnsavedGuard: (proceed) => {
    if (ws.loreEditorSheetRef.current?.isDirty) setPending(() => proceed);
    else proceed();
  } });
  return <section aria-label="Workspace actions fixture">
    <button onClick={() => ws.openBook('Other book')}>Open other book</button>
    <button onClick={() => ws.handleOpenInspectorEntry({ book: 'Book', uid: 1 })}>Navigate to Book entry</button>
    {pending && <div role="dialog" aria-label="Fixture unsaved guard">
      <button onClick={() => setPending(null)}>Cancel navigation</button>
      <button onClick={async () => { await ws.loreEditorSheetRef.current.save(); setPending(null); pending(); }}>Save and proceed</button>
      <button onClick={() => { ws.loreEditorSheetRef.current.discard(); setPending(null); pending(); }}>Discard and proceed</button>
    </div>}
    <output aria-label="Workspace target">{JSON.stringify(ws.editingLoreTarget)}</output>
    {ws.editingLoreTarget && <LoreEntryEditorSheet ref={ws.loreEditorSheetRef} target={ws.editingLoreTarget}
      onSaveEntry={ws.handleSaveEditedLoreEntry}
      onDuplicateEntry={(target) => ws.handleEditorEntryAction('duplicate', target)}
      onDeleteEntry={(target) => ws.handleEditorEntryAction('delete', target)} />}
    {ws.activeBookDoc && <JournalBookView bookDoc={ws.activeBookDoc}
      onBulkSetEntriesStrategy={ws.handleBulkSetEntriesStrategy} />}
  </section>;
}

export function JournalRetrievalFixture() {
  const worldsWs = useWorldsWorkspace({});
  const workspaceMode = new URLSearchParams(window.location.search).has('workspace');
  const { toasts, pushToast, dismissToast } = useToastQueue();
  useLoreEmbeddingNotifications({ pushToast });
  const [showBook, setShowBook] = useState(true);
  const [showEditor, setShowEditor] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [customizationConfig, setCustomizationConfig] = useState(() => normalizeCustomizationConfig());
  const [openedEntry, setOpenedEntry] = useState(null);
  const [savedEntry, setSavedEntry] = useState(null);
  const [scanSettings, setScanSettings] = useState({ retrieval: normalizeLoreRetrievalSettings(
    new URLSearchParams(window.location.search).has('connected')
      ? { embeddings: { connectionId: 'embed', modelId: 'gemini-embedding-001' } } : undefined) });
  const [file, setFile] = useState('first.jsonl');
  const characterWs = useMemo(() => ({ selectedCardId: 'fixture', activeCardFull: { name: 'Fixture' } }), []);
  const presets = useMemo(() => ({ activeOpenaiDoc: { data: {} } }), []);
  const apiHub = useMemo(() => ({ apiHubState: { activeConnectionId: 'main', activeModelId: 'synthetic',
    connections: [{ id: 'main', name: 'Main API', type: 'official_api', officialProviderId: 'openai', isConfigured: true,
      models: [{ id: 'synthetic', name: 'Main chat model' }] },
    { id: 'embed', name: 'Embedding API', type: 'official_api', officialProviderId: 'google', isConfigured: false,
      models: [{ id: 'gemini-embedding-001', name: 'gemini-embedding-001' }] }],
  } }), []);
  const chat = useMemo(() => ({ committedChatCardId: 'fixture', activeChatFile: file,
    pluginContext: { getSelection: () => ({ cardId: 'fixture', chatFile: file, revision: 1 }) } }), [file]);
  const promptPreview = usePromptPreview({ characterWs, chat, presets, apiHub, contextKey: JSON.stringify(scanSettings) });
  const settingsMode = new URLSearchParams(window.location.search).get('settings') === '1';
  const modalMode = new URLSearchParams(window.location.search).get('modal') === '1';
  const effectiveScanSettings = workspaceMode ? worldsWs.scanSettings : scanSettings;
  const loreSettingsContent = <JournalScanSettingsView scanSettings={effectiveScanSettings} availableContextTokens={15384}
    settingsPending={workspaceMode && Boolean(worldsWs.scanSettingsPending)}
    showHeader={!settingsMode} promptPreview={promptPreview} onOpenEntry={setOpenedEntry} apiHub={apiHub}
    onPatchScanSettings={workspaceMode ? worldsWs.handlePatchScanSettings : (patch) => setScanSettings((previous) => ({
      ...previous, ...patch,
      ...(patch.retrieval ? { retrieval: mergeLoreRetrievalSettings(previous.retrieval, patch.retrieval) } : {}),
    }))} onBack={() => {}} />;
  const settingsPanel = <SettingsTomePanel customization={{ config: customizationConfig, allPresets: BUILTIN_THEME_PRESETS,
    customPresets: [], backgrounds: [], derivedPalette: buildDerivedTavernPalette(customizationConfig),
    effectiveChatText: resolveEffectiveChatTextColors(customizationConfig, buildDerivedTavernPalette(customizationConfig)),
    effectiveBackdropState: { mode: customizationConfig.backdropMode },
    updateConfig: (patch) => setCustomizationConfig((previous) => normalizeCustomizationConfig({ ...previous, ...patch })),
    updateChatAndAi: (patch) => setCustomizationConfig((previous) => normalizeCustomizationConfig({ ...previous, chatAndAi: { ...previous.chatAndAi, ...patch } })),
    updateSystem: (patch) => setCustomizationConfig((previous) => normalizeCustomizationConfig({ ...previous, system: { ...previous.system, ...patch } })),
  }} serverStatus={{ isLocalHost: true, lanAddresses: [] }}
    onClose={modalMode ? () => setSettingsOpen(false) : undefined} loreSettingsContent={loreSettingsContent} />;
  return <main style={{ width: '100%', maxWidth: 420, margin: '0 auto' }}>
    <button onClick={() => setFile('second.jsonl')}>Switch inspector chat</button>
    <button onClick={() => setShowBook((value) => !value)}>Toggle opened book</button>
    <button onClick={() => setShowEditor((value) => !value)}>Toggle lore editor</button>
    <button onClick={() => setShowActions((value) => !value)}>Toggle workspace actions</button>
    {showActions && <WorkspaceActionsFixture />}
    <output aria-label="Inspector navigation">{JSON.stringify(openedEntry)}</output>
    {showEditor && <section aria-label="Lore editor fixture"><LoreEntryEditorSheet
      target={{ bookName: 'Synthetic book', entry: { uid: 0, content: 'Synthetic lore.', characterFilter: [
        { type: 'tag', name: 'hero', state: 'required', custom: 'retained' },
      ] } }} onSaveEntry={async (entry) => { setSavedEntry(entry); return entry; }} /></section>}
    <output aria-label="Saved lore entry">{JSON.stringify(savedEntry)}</output>
    {showBook && <JournalBookEmbeddingStatus bookDoc={{ name: 'Synthetic book', entries: [] }}
      onNotifyToast={(message, variant) => pushToast({ message, variant })} />}
    <ToastStack toasts={toasts} onDismiss={dismissToast} />
    {settingsMode ? modalMode ? <EditorModal open={settingsOpen} title="Application settings" widthStorageKey="settings"
      onClose={() => setSettingsOpen(false)}>{settingsPanel}</EditorModal> : settingsPanel : loreSettingsContent}
    <output aria-label="Saved scan settings">{JSON.stringify(effectiveScanSettings)}</output>
    <section aria-label="Lore tooltip fixture"><ChatMessageCard message={{ id: 'tooltip', role: 'assistant', text: 'Synthetic message',
      worldInfoInfo: { count: 2, tokens: 25, entries: [{ uid: 1, title: 'Modern lore', book: 'Book', mechanism: 'bm25', tokens: 20 },
        { uid: 2, title: 'Legacy lore', book: 'Old book', strategy: 'constant' }] } }} /></section>
  </main>;
}