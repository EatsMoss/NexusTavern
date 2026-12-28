import React, { useState } from 'react';
import { createSelectedChatNotifications } from '../../src/core/plugins/chatNotifications.js';
import { usePluginHost } from '../../src/app/AppShell/usePluginHost.js';
import { usePluginManager } from '../../src/app/AppShell/usePluginManager.js';
import { PluginsTomeContent } from '../../src/app/AppShell/PluginsTomeContent.jsx';
import { usePluginMessageActions } from '../../src/app/AppShell/usePluginMessageActions.js';
import { PluginGenerationTasks } from '../../src/app/AppShell/PluginGenerationTasks.jsx';
import { ChatMessageCard } from '../../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx';
import { createPluginMessageIdentity } from '../../src/core/plugins/messageIdentity.js';
import { PluginUiProvider } from '../../src/app/AppShell/PluginUiProvider.jsx';
import { PluginUiSurfaces, PluginUiSlot } from '../../src/ui/molecules/PluginUiAttachments/PluginUiAttachments.jsx';

const port = { getSelection: () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }),
  readStatus: () => ({ loading: false, isGenerating: false }),
  subscribe: createSelectedChatNotifications().subscribe };

export function PluginPackageFixture() {
  const [messages, setMessages] = useState([{ id: 'ui-message', index: 0, text: 'Selected source', sender: 'Fixture', swipeId: 0 }]);
  const [selection, setSelection] = useState(1);
  const [identity] = useState(createPluginMessageIdentity);
  const [context] = useState(() => ({ ...port, getSelection: () => context.currentSelection,
    currentSelection: { revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }, readMessage: identity.read }));
  context.currentSelection = { revision: selection, cardId: 'Fixture.json', chatFile: 'first.jsonl' };
  identity.update(messages, String(selection));
  const owner = usePluginHost(context); const manager = usePluginManager(owner);
  const actions = usePluginMessageActions(owner, context, messages);
  const [toast, setToast] = useState('');
  const [draft, setDraft] = useState(''); context.insertDraft = setDraft;
  return <PluginUiProvider owner={owner}><main style={{ maxWidth: 550, margin: 'auto', padding: 12 }}>
    <PluginUiSurfaces />
    <PluginUiSlot slot="composer" />
    <PluginUiSlot slot="settings" />
    <output aria-label="Plugin draft">{draft}</output>
    <output aria-label="Last toast">{toast}</output>
    <output aria-label="Package connection">{String(manager.snapshot.connected)}</output>
    <output aria-label="Package states">{manager.snapshot.entries.map((item) => `${item.id}:${item.state}`).join(',')}</output>
    <PluginGenerationTasks owner={owner} />
    <button onClick={() => setMessages((previous) => previous.map((message) => ({ ...message, text: 'Edited source' })))}>Edit selected source</button>
    <button onClick={() => setMessages((previous) => previous.map((message) => ({ ...message, swipeId: message.swipeId + 1 })))}>Switch selected variant</button>
    <button onClick={() => setSelection((previous) => previous + 1)}>Switch action chat</button>
    <output aria-label="Original source">{messages[0].text}</output>
    <output aria-label="Registered message actions">{actions?.list().map((action) => action.label).join(',')}</output>
    <ChatMessageCard message={messages[0]} pluginMessageActions={actions} isLast />
    <PluginsTomeContent pluginManager={manager} onNotifyToast={setToast}
      characterWs={{ activeCharacter: {}, hasActiveCharacter: false, cards: [] }} personasWs={{}} apiHub={{}} presets={{ activePresets: {} }} chat={{ messages: [] }}
      regexWorkspace={{ masterEnabled: false, activeScripts: [] }} messageRecap={{ config: { enabled: false } }}
      refusalCatcher={{ enabled: false, bannedPhrases: [] }} comfyWorkspace={{ config: { enabled: false } }} stImporter={{}} />
  </main></PluginUiProvider>;
}
