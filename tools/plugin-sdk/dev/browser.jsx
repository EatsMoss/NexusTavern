import React, { useEffect, useRef, useState } from 'react';
import { createPluginPackageHost } from '../../../src/app/plugins/packageHost.js';
import { createPluginHost } from '../../../src/core/plugins/host.js';
import { createPluginBeforeSendHost } from '../../../src/core/plugins/beforeSend.js';
import { createPluginUiAttachmentHost } from '../../../src/core/plugins/uiAttachments.js';
import { createPluginUiButtonHost } from '../../../src/core/plugins/uiButtons.js';
import { PluginButtonContext, PluginButtons } from '../../../src/ui/molecules/PluginButtons/PluginButtons.jsx';
import { createPluginMessageActionHost } from '../../../src/core/plugins/messageActions.js';
import { PluginUiContext, PluginUiSlot, PluginUiSurfaces } from '../../../src/ui/molecules/PluginUiAttachments/PluginUiAttachments.jsx';
import { PluginDocumentSurfaces, PluginDocumentSurfaceContext } from '../../../src/ui/molecules/PluginDocumentSurfaces/PluginDocumentSurfaces.jsx';
import { createPluginDevSimulator } from './simulator.js';
import { createPluginMessageRendererHost } from '../../../src/core/plugins/messageRenderers.js';
import { sanitizePluginRichMessage } from '../../../src/app/plugins/richMessageHtml.js';
import { PluginRichMessage, PluginRichMessageContext } from '../../../src/ui/molecules/PluginRichMessage/PluginRichMessage.jsx';
import '../../../src/styles/tokens.css';

export function DevHost() {
  const panel = useRef(null); const state = useRef(null);
  const [status, setStatus] = useState('disabled'); const [error, setError] = useState('');
  const [accepted, setAccepted] = useState(false); const [theme, setTheme] = useState('dark');
  const [chat, setChat] = useState('first.jsonl'); const [stops, setStops] = useState(0);
  const [other, setOther] = useState(0);
  const [messageText, setMessageText] = useState('Synthetic message'); const [rich, setRich] = useState(null);
  const [surfaces, setSurfaces] = useState(null); const [draft, setDraft] = useState('Hello');
  const [attachments, setAttachments] = useState(null);
  const [buttons, setButtons] = useState(null);
  const [busy, setBusy] = useState(false);
  const [compiled, setCompiled] = useState(''); const [toolResult, setToolResult] = useState('');
  const [tools, setTools] = useState([]); const [toolArgs, setToolArgs] = useState('{}');
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => {
    if (!accepted) return;
    let mounted = true;
    const listeners = new Set();
    const selection = { revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl', generating: true };
    const post = async (operation, id, key, value, revision, authorize) => {
      authorize();
      const response = await fetch('/fixture/storage', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ operation, id, key, ...(operation === 'write' ? { value, revision } : {}) }) });
      const result = await response.json();
      if (!response.ok) throw Object.assign(new Error('Synthetic storage failed.'), { code: result.code });
      return result;
    };
    let message = { id: 'synthetic-message', role: 'assistant', text: 'Synthetic message', variantId: 'synthetic-variant', revision: 1 };
    const chatContext = {
      getSelection: () => ({ revision: selection.revision, cardId: selection.cardId, chatFile: selection.chatFile }),
      readStatus: () => ({ loading: false, isGenerating: selection.generating }),
      readMessage: (id) => id === 'synthetic-owner' ? { ...message } : null,
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      stopGeneration() {
        const result = selection.generating; selection.generating = false;
        if (mounted) setStops((count) => count + Number(result));
        listeners.forEach((listener) => listener()); return result;
      },
      editMessage(text) { message = { ...message, text, revision: message.revision + 1 }; setMessageText(text); listeners.forEach((fn) => fn()); },
      insertDraft: setDraft,
    };
    const messageRenderers = createPluginMessageRendererHost({ chatContext });
    const beforeSend = createPluginBeforeSendHost({ chatContext });
    const uiAttachments = createPluginUiAttachmentHost({ chatContext });
    const uiButtons = createPluginUiButtonHost({ chatContext });
    const messageActions = createPluginMessageActionHost({ chatContext });
    const runtime = createPluginDevSimulator({ chatContext, storage: (id, request) =>
      post(request.operation, id, request.key, request.value, request.revision, () => {}),
    onChange() { if (mounted) setTools(runtime.listTools()); } });
    const host = createPluginPackageHost({ createHost: createPluginHost, chatContext, messageRenderers, messageActions, uiAttachments, uiButtons, beforeSend, runtime });
    setButtons(uiButtons);
    setAttachments(uiAttachments);
    setMessageText(message.text);
    setRich({ host: messageRenderers, mountIsland: (token, id, container) => host.mountMessageIsland(token, id, container), sanitize: (reply, id, token) =>
      sanitizePluginRichMessage({ html: reply.html, css: reply.css, mode: reply.mode }, id, token) });
    setSurfaces({ subscribe: host.subscribePackageSurfaces, getSnapshot: () => JSON.stringify(host.listPackageSurfaces()),
      setSlot: host.setPackageSlot, closeModal: host.closePackageModal });
    const unsubscribe = host.subscribe(() => { if (mounted) {
      const entry = host.list()[0]; setStatus(entry?.state ?? 'disabled');
      const diagnostic = entry && host.getDiagnostic(entry.id); if (diagnostic) setError(JSON.stringify(diagnostic));
    } });
    const load = async (enable = true) => {
      setError('');
      try {
        const response = await fetch('/fixture/package'); const pack = await response.json();
        if (!response.ok) throw new Error();
        if (host.get(pack.manifest.id)) await host.disable(pack.manifest.id);
        await host.syncPackages([]);
        await host.syncPackages([{ id: pack.manifest.id, manifest: pack.manifest, pack,
          runtime: pack.runtime ?? pack.manifest.runtime ?? 'document', handler: pack.handler ?? pack.manifest.handler,
          digest: '0'.repeat(64), blocked: false, acceptDocumentRisks: true,
          grants: [...pack.manifest.permissions.required, ...(pack.manifest.permissions.optional ?? [])] }]);
        host.setPackageSlot(pack.manifest.id, panel.current);
        if (enable) await host.enable(pack.manifest.id);
      } catch (failure) { if (mounted) setError(failure.code ?? failure.message ?? 'PLUGIN_DEV_FAILED'); }
    };
    state.current = { host, runtime, beforeSend, selection, listeners, load, editMessage: chatContext.editMessage };
    void load();
    let version;
    const poll = setInterval(async () => {
      try {
        const response = await fetch('/fixture/version'); const next = await response.text();
        if (version !== undefined && next !== version && host.list()[0]?.state === 'active') await load();
        version = next;
      } catch { /* A dev rebuild may briefly be unavailable. */ }
    }, 700);
    return () => {
      mounted = false; clearInterval(poll); unsubscribe(); state.current = null;
      void host.shutdown();
    };
  }, [accepted]);
  const switchChat = () => {
    const current = state.current; if (!current) return;
    current.selection.chatFile = current.selection.chatFile === 'first.jsonl' ? 'second.jsonl' : 'first.jsonl';
    current.selection.revision += 1; current.selection.generating = true;
    setChat(current.selection.chatFile); current.listeners.forEach((listener) => listener());
    current.host.generationTasks.invalidate();
  };
  const run = (action) => { if (busy) return; setBusy(true); setError('');
    void Promise.resolve().then(action).catch((failure) => setError(failure.code ?? failure.message)).finally(() => setBusy(false)); };
  return <main style={{ padding: 16, background: 'var(--md-sys-color-background)', color: 'var(--md-sys-color-on-background)', minHeight: '100vh', fontFamily: 'system-ui' }}>
    <h1>Plugin development host</h1>
    <p>Synthetic data only. Document plugins can self-navigate and may stall this tab. No application backend or credentials.</p>
    {!accepted && <button onClick={() => setAccepted(true)}>Accept document risks and enable</button>}
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
      <button onClick={() => setTheme((value) => value === 'dark' ? 'light' : 'dark')}>Toggle theme</button>
      <button onClick={switchChat}>Switch synthetic chat</button>
      <button onClick={() => { const host = state.current?.host; if (host) void host.disable(host.list()[0].id); }}>Disable plugin</button>
      <button onClick={() => { const host = state.current?.host; if (host) void host.enable(host.list()[0].id).catch((failure) => setError(failure.code)); }}>Enable plugin</button>
      <button onClick={() => void state.current?.load()}>Reload package</button>
      <button onClick={() => { const host = state.current?.host; if (host) {
        const id = host.list()[0].id; host.setGrants(id, []); void host.disable(id);
      } }}>Revoke permissions</button>
      <button onClick={() => { const host = state.current?.host; if (host) void host.setSafeMode(!host.safeMode); }}>Toggle safe mode</button>
      <button onClick={() => setOther((value) => value + 1)}>Other area {other}</button>
    </div>
    <output aria-label="Plugin state">{status}</output> <output aria-label="Synthetic chat">{chat}</output>
    <output aria-label="Stop requests">{stops}</output> <output role="alert">{error}</output>
    <section aria-label="Synthetic chat simulator">
      <label>Composer <input value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
      <button disabled={!accepted || busy} onClick={() => run(async () => {
        const current = state.current;
        const result = await current.beforeSend.intercept({ text: draft, mode: 'reply', attachments: [] });
        if (result.cancel) { setCompiled('Send cancelled'); if (result.clearComposer) setDraft(''); return; }
        try { result.injectionTurn?.assertCurrent(); setDraft(result.text);
          setCompiled(JSON.stringify(await current.runtime.compilePrompt(), null, 2));
        } finally { await result.injectionTurn?.release(); }
      })}>Send</button>
      <button disabled={!accepted || busy} onClick={() => run(async () => setCompiled(JSON.stringify(await state.current.runtime.compilePrompt(), null, 2)))}>Compile prompt</button>
      <pre aria-label="Compiled prompt">{compiled}</pre>
      <label>Tool arguments <input value={toolArgs} onChange={(event) => setToolArgs(event.target.value)} /></label>
      {tools.map((tool) => <button key={`${tool.pluginId}:${tool.id}`} onClick={() => run(async () =>
        setToolResult(JSON.stringify(await state.current.runtime.invokeTool(tool.pluginId, tool.id, JSON.parse(toolArgs))))) }>Invoke {tool.id}</button>)}
      <output aria-label="Tool result">{toolResult}</output>
      <button disabled={!accepted} onClick={() => run(async () => {
        const host = state.current.host;
        for (const task of host.generationTasks.list()) if (task.status === 'awaiting-consent') await host.generationTasks.approve(task.id, task.targets[0], false);
        for (const task of host.connectionTasks.list()) if (task.status === 'awaiting-consent') await host.connectionTasks.approve(task.id);
        for (const task of host.integrationTasks.list()) if (task.status === 'awaiting-consent') await host.integrationTasks.approve(task.id, task.targets[0], {});
        for (const task of host.historyWrites.list()) if (task.status === 'awaiting-consent') await host.historyWrites.approve(task.id);
      })}>Approve synthetic requests</button>
    </section>
    <PluginDocumentSurfaceContext.Provider value={surfaces}>
      <PluginDocumentSurfaces surfaces={['chat.sidebar', 'chat.drawer', 'chat.composer.bar', 'chat.header.hud', 'chat.modal']} />
      <PluginDocumentSurfaces surfaces={['chat.overlay']} />
    </PluginDocumentSurfaceContext.Provider>
    <PluginUiContext.Provider value={attachments}>
      <PluginUiSurfaces />
      <PluginUiSlot slot="settings" /><PluginUiSlot slot="composer" /><PluginUiSlot slot="message" />
    </PluginUiContext.Provider>
    <PluginButtonContext.Provider value={buttons}>
      <section aria-label="Synthetic native buttons">
        {['composer.toolbar', 'chat.header', 'message.actions', 'character.header', 'navigation.rail', 'floating.fab'].map((location) =>
          <PluginButtons key={location} location={location} messageId={location === 'message.actions' ? 'synthetic-owner' : undefined} />)}
      </section>
    </PluginButtonContext.Provider>
    <section aria-label="Synthetic message preview">
      <label>Synthetic message text <input value={messageText} disabled={!accepted}
        onChange={(event) => state.current?.editMessage(event.target.value)} /></label>
      <PluginRichMessageContext.Provider value={rich}>
        <PluginRichMessage ownerId="synthetic-owner" text={messageText} source={chat}>
          <p>{messageText}</p>
        </PluginRichMessage>
      </PluginRichMessageContext.Provider>
      <p>Rich HTML, Message Islands and document surfaces use the installed package host and sandbox contracts.</p>
    </section>
    <section ref={panel} aria-label="External panel" style={{ height: '70vh', minHeight: 400, marginTop: 12 }} />
  </main>;
}
