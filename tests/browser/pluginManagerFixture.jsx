import React, { useEffect, useRef, useState } from 'react';
import { createPluginHostOwner } from '../../src/app/AppShell/pluginHostOwner.js';
import { usePluginManager } from '../../src/app/AppShell/usePluginManager.js';
import { createIsolatedPluginHost } from '../../src/app/plugins/isolatedHost.js';
import { PluginsTomeContent } from '../../src/app/AppShell/PluginsTomeContent.jsx';
import { PluginsWorkspace } from '../../src/app/AppShell/PluginsWorkspace.jsx';

const manifest = (id, name) => ({ manifestVersion: 1, id, name, version: '1.0.0',
  description: 'Synthetic isolated worker for manager verification', author: 'Fixture author',
  api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' },
  permissions: { required: ['context.chat.read'], optional: [] } });
const port = { getSelection: () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }),
  readStatus: () => ({ loading: false, isGenerating: false }) };

export function PluginManagerFixture() {
  const ownerRef = useRef(null);
  const fail = useRef(true);
  if (!ownerRef.current) ownerRef.current = createPluginHostOwner({ createHost({ chatContext }) {
    const host = createIsolatedPluginHost({ chatContext });
    if (new URLSearchParams(globalThis.location.search).has('empty')) return host;
    host.register(manifest('fixture.managed', 'Managed worker'), 'export async function activate(api) { await api.context.getSelectedChat(); }');
    host.register(manifest('fixture.failing', 'Failing worker'), 'export function activate() { throw new Error("private-manager-canary"); }');
    host.register(manifest('fixture.retry', 'Retry worker'), 'export function activate() {}');
    // Trusted fixture fault injection only; manager still uses real registry/grants/runtime.
    return Object.freeze({ ...host, get closed() { return host.closed; }, get safeMode() { return host.safeMode; },
      async enable(id) {
        if (id === 'fixture.retry' && fail.current) throw Object.assign(new Error('private-manager-canary'), { code: 'PLUGIN_SANDBOX_FAILED' });
        return host.enable(id);
      } });
  } });
  const owner = ownerRef.current;
  useEffect(() => owner.mount(port), [owner]);
  const manager = usePluginManager(owner);
  const [regex, setRegex] = useState(false);
  const [recap, setRecap] = useState(false);
  const [neighbor, setNeighbor] = useState(0);
  const [visible, setVisible] = useState(true);
  const [toast, setToast] = useState('');
  const modal = new URLSearchParams(globalThis.location.search).has('modal');
  const Content = modal ? PluginsWorkspace : PluginsTomeContent;
  return <main style={{ maxWidth: 550, margin: 'auto', padding: 12 }}>
    <button onClick={() => setNeighbor((value) => value + 1)}>Neighbor {neighbor}</button>
    <button onClick={() => setVisible((value) => !value)}>Toggle manager screen</button>
    <button onClick={() => { fail.current = false; }}>Repair synthetic worker</button>
    <button onClick={() => {
      const host = owner.getHost();
      for (const entry of manager.actions.getSnapshot().entries) {
        if (!entry.grants.includes('context.chat.read')) host.setGrants(entry.id, ['context.chat.read']);
      }
    }}>Approve fixture permissions</button>
    <button onClick={() => { void manager.reconnect(); }}>Refresh policy</button>
    <output aria-label="Manager connection">{manager.snapshot.connected ? 'connected' : 'disconnected'}</output>
    <output aria-label="Managed state">{manager.snapshot.entries.find((entry) => entry.id === 'fixture.managed')?.state}</output>
    <output aria-label="Managed instance">{manager.snapshot.entries.find((entry) => entry.id === 'fixture.managed')?.instanceId ?? 'none'}</output>
    <output aria-label="Regex enabled">{String(regex)}</output>
    <output aria-label="Recap enabled">{String(recap)}</output>
    <output aria-label="Retry state">{manager.snapshot.entries.find((entry) => entry.id === 'fixture.retry')?.state}</output>
    <output aria-label="Retry instance">{manager.snapshot.entries.find((entry) => entry.id === 'fixture.retry')?.instanceId ?? 'none'}</output>
    <output aria-label="Last toast">{toast}</output>
    {visible && <Content open onClose={() => setVisible(false)} pluginManager={manager} onNotifyToast={setToast}
      characterWs={{ activeCharacter: {}, hasActiveCharacter: false, cards: [] }} personasWs={{}} apiHub={{}} presets={{ activePresets: {} }} chat={{ messages: [] }}
      regexWorkspace={{ masterEnabled: regex, activeScripts: [], handleToggleMaster: setRegex }}
      messageRecap={{ config: { enabled: recap }, handlePatchConfig: async (patch) => setRecap(patch.enabled) }}
      refusalCatcher={{ enabled: false, bannedPhrases: [] }} comfyWorkspace={{ config: { enabled: false } }} stImporter={{}} />}
  </main>;
}
