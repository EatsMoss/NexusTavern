import React, { useMemo, useState } from 'react';
import { usePromptPreview } from '../../src/app/AppShell/usePromptPreview.js';
import { ChatMessageCard } from '../../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx';
import { JournalScanSettingsView } from '../../src/features/worlds/JournalScanSettingsView.jsx';
import { JournalBookEmbeddingStatus } from '../../src/features/worlds/JournalBookEmbeddingStatus.jsx';
import { normalizeLoreRetrievalSettings, mergeLoreRetrievalSettings } from '../../src/core/lore/retrievalSettings.js';
import { ToastStack, useToastQueue } from '../../src/ui/index.js';
import { useLoreEmbeddingNotifications } from '../../src/features/worlds/useLoreEmbeddingNotifications.js';

export function JournalRetrievalFixture() {
  const { toasts, pushToast, dismissToast } = useToastQueue();
  useLoreEmbeddingNotifications({ pushToast });
  const [showBook, setShowBook] = useState(true);
  const [scanSettings, setScanSettings] = useState({ retrieval: normalizeLoreRetrievalSettings() });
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
  return <main style={{ width: '100%', maxWidth: 420, margin: '0 auto' }}>
    <button onClick={() => setFile('second.jsonl')}>Switch inspector chat</button>
    <button onClick={() => setShowBook((value) => !value)}>Toggle opened book</button>
    {showBook && <JournalBookEmbeddingStatus bookDoc={{ name: 'Synthetic book', entries: [] }}
      onNotifyToast={(message, variant) => pushToast({ message, variant })} />}
    <ToastStack toasts={toasts} onDismiss={dismissToast} />
    <JournalScanSettingsView scanSettings={scanSettings} availableContextTokens={15384}
      promptPreview={promptPreview}
      apiHub={apiHub}
      onPatchScanSettings={(patch) => setScanSettings((previous) => ({
        ...previous, ...patch,
        ...(patch.retrieval ? { retrieval: mergeLoreRetrievalSettings(previous.retrieval, patch.retrieval) } : {}),
      }))} onBack={() => {}} />
    <output aria-label="Saved scan settings">{JSON.stringify(scanSettings)}</output>
    <section aria-label="Lore tooltip fixture"><ChatMessageCard message={{ id: 'tooltip', role: 'assistant', text: 'Synthetic message',
      worldInfoInfo: { count: 2, tokens: 25, entries: [{ uid: 1, title: 'Modern lore', book: 'Book', mechanism: 'bm25', tokens: 20 },
        { uid: 2, title: 'Legacy lore', book: 'Old book', strategy: 'constant' }] } }} /></section>
  </main>;
}