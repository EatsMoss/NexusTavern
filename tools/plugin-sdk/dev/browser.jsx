import React, { useEffect, useRef, useState } from 'react';
import { createDocumentPluginHost } from '../../../src/app/plugins/documentHost.js';
import { createPluginThemeBridge } from '../../../src/app/plugins/themeBridge.js';
import '../../../src/styles/tokens.css';

export function DevHost() {
  const panel = useRef(null); const state = useRef(null);
  const [status, setStatus] = useState('disabled'); const [error, setError] = useState('');
  const [accepted, setAccepted] = useState(false); const [theme, setTheme] = useState('dark');
  const [chat, setChat] = useState('first.jsonl'); const [stops, setStops] = useState(0);
  const [other, setOther] = useState(0);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => {
    if (!accepted) return;
    let mounted = true;
    const listeners = new Set();
    const selection = { revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl', generating: true };
    const bridge = createPluginThemeBridge();
    const post = async (operation, id, key, value, revision, authorize) => {
      authorize();
      const response = await fetch('/fixture/storage', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ operation, id, key, ...(operation === 'write' ? { value, revision } : {}) }) });
      const result = await response.json();
      if (!response.ok) throw Object.assign(new Error('Synthetic storage failed.'), { code: result.code });
      return result;
    };
    const host = createDocumentPluginHost({ acceptDocumentRisks: true, container: panel.current,
      theme: bridge, storage: {
        read: (id, key, authorize) => post('read', id, key, null, 0, authorize),
        write: (id, key, value, revision, authorize) => post('write', id, key, value, revision, authorize),
      }, chatContext: {
        getSelection: () => ({ revision: selection.revision, cardId: selection.cardId, chatFile: selection.chatFile }),
        readStatus: () => ({ loading: false, isGenerating: selection.generating }),
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        stopGeneration() {
          const result = selection.generating; selection.generating = false;
          if (mounted) setStops((count) => count + Number(result));
          listeners.forEach((listener) => listener()); return result;
        },
      } });
    const unsubscribe = host.subscribe(() => { if (mounted) setStatus(host.list()[0]?.state ?? 'disabled'); });
    const load = async (enable = true) => {
      setError('');
      try {
        const response = await fetch('/fixture/package'); const pack = await response.json();
        if (!response.ok) throw new Error();
        if (host.get(pack.manifest.id)) { await host.disable(pack.manifest.id); host.unregister(pack.manifest.id); }
        host.register(pack.manifest, pack.source, pack.css);
        // Explicit synthetic consent only after the visible risk acceptance; never production or owner grants.
        host.setGrants(pack.manifest.id, [...pack.manifest.permissions.required, ...(pack.manifest.permissions.optional ?? [])]);
        await host.disable(pack.manifest.id);
        if (enable) await host.enable(pack.manifest.id);
      } catch (failure) { if (mounted) setError(failure.code ?? 'PLUGIN_DEV_FAILED'); }
    };
    state.current = { host, selection, listeners, load };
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
      void host.shutdown().finally(() => bridge.close());
    };
  }, [accepted]);
  const switchChat = () => {
    const current = state.current; if (!current) return;
    current.selection.chatFile = current.selection.chatFile === 'first.jsonl' ? 'second.jsonl' : 'first.jsonl';
    current.selection.revision += 1; current.selection.generating = true;
    setChat(current.selection.chatFile); current.listeners.forEach((listener) => listener());
  };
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
      <button onClick={() => { const host = state.current?.host; if (host) void host.revoke(host.list()[0].id); }}>Revoke permissions</button>
      <button onClick={() => { const host = state.current?.host; if (host) void host.setSafeMode(!host.safeMode); }}>Toggle safe mode</button>
      <button onClick={() => setOther((value) => value + 1)}>Other area {other}</button>
    </div>
    <output aria-label="Plugin state">{status}</output> <output aria-label="Synthetic chat">{chat}</output>
    <output aria-label="Stop requests">{stops}</output> <output role="alert">{error}</output>
    <section ref={panel} aria-label="External panel" style={{ height: '70vh', minHeight: 400, marginTop: 12 }} />
  </main>;
}
