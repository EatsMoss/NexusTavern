import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { MessageDecorator } from '../../src/ui/molecules/MessageDecorator/MessageDecorator.jsx';
import { PromptTracePanel } from '../../src/ui/organisms/PromptTracePanel/PromptTracePanel.jsx';
import { usePromptPreview } from '../../src/app/AppShell/usePromptPreview.js';
import { usePluginHost } from '../../src/app/AppShell/usePluginHost.js';
import { usePluginDisplayTransform } from '../../src/app/AppShell/usePluginDisplayTransform.js';
import { ChatMessageCard } from '../../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx';

export function PluginContributionsFixture() {
  const [source, setSource] = useState('Source');
  const [file, setFile] = useState('first.jsonl');
  const [mounted, setMounted] = useState(true);
  const epoch = useRef(1);
  const [cardId, setCardId] = useState('fixture');
  const characterWs = useMemo(() => ({ selectedCardId: cardId, activeCardFull: { name: 'Fixture' } }), [cardId]);
  const presets = useMemo(() => ({ activeOpenaiDoc: { data: {}, orderedPrompts: [] } }), []);
  const apiHub = useMemo(() => ({ apiHubState: { activeModelId: 'synthetic' } }), []);
  const chat = useMemo(() => ({ committedChatCardId: 'fixture', activeChatFile: file,
    pluginContext: { getSelection: () => ({ revision: epoch.current, cardId: 'fixture', chatFile: file }) } }), [file]);
  const preview = usePromptPreview({ characterWs, chat, presets, apiHub });
  const displayPort = useMemo(() => ({ getSelection: () => ({ revision: 1, cardId: 'fixture', chatFile: 'first.jsonl' }),
    readStatus: () => ({ loading: false, isGenerating: false }) }), []);
  const owner = usePluginHost(displayPort);
  const host = useSyncExternalStore(owner.subscribe, owner.getHost, () => null);
  const nativeDisplayTransform = usePluginDisplayTransform(owner, displayPort);
  useEffect(() => {
    if (!host || host.closed) return;
    const manifest = { manifestVersion: 1, id: 'example.display', name: 'Display', version: '1.0.0',
      api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['text.display'] } };
    host.register(manifest, { activate(api) { api.text.register('display', { id: 'text' }, ({ text }) => text + ' HOST DISPLAY'); } });
    host.setGrants(manifest.id, ['text.display']); void host.enable(manifest.id).catch(() => {});
  }, [host]);
  const transform = useCallback(async (_stage, text, _context, { signal }) => {
    window.__pl5Pending ||= [];
    return new Promise((resolve) => {
      const entry = { text, signal, resolve: () => resolve({ text: `${text} DISPLAY <script>window.__pl5Injected=true</script>` }) };
      window.__pl5Pending.push(entry);
    });
  }, []);
  useEffect(() => () => { delete window.__pl5Pending; }, []);
  return <main>
    <button onClick={() => setSource('New source')}>Change source</button>
    <button onClick={() => { epoch.current += 1; setFile('second.jsonl'); }}>Switch preview chat</button>
    <button onClick={() => { epoch.current += 2; }}>Replace same chat</button>
    <button onClick={() => setCardId('c_real.png')}>Select real prefixed card</button>
    <button onClick={() => setCardId('c_1')}>Select demo card</button>
    <button onClick={() => setMounted(false)}>Unmount display</button>
    <output aria-label="Native source">{source}</output>
    <button onClick={() => owner.getHost().revoke('example.display')}>Revoke display</button>
    <section aria-label="Native chat display"><ChatMessageCard message={{ id: 'native', index: 1, text: source, isUser: true }}
      displayTransform={nativeDisplayTransform} swipeMotionEnabled={false} /></section>
    {mounted && <section aria-label="Transformed display"><MessageDecorator text={source} displayTransform={transform} /></section>}
    <PromptTracePanel {...preview} />
  </main>;
}
