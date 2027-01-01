import React, { useEffect, useRef, useState } from 'react';
import { usePluginHost } from '../../src/app/AppShell/usePluginHost.js';
import { createSelectedChatStatusPlugin } from '../../tools/plugin-examples/selected-chat-status/index.js';
import manifest from '../../tools/plugin-examples/selected-chat-status/manifest.json';

/** Synthetic host decisions and presentation only; never imported by the application. */
export function PluginStatusProbe({ port }) {
  const owner = usePluginHost(port);
  const live = useRef(false);
  const [update, setUpdate] = useState(null);
  const [updates, setUpdates] = useState(0);
  const [lifecycle, setLifecycle] = useState('unregistered');
  const [error, setError] = useState(null);
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const manage = async (operation) => {
    const host = owner.getHost();
    if (!host) return;
    try {
      if (operation === 'register') {
        host.register(manifest, createSelectedChatStatusPlugin({ onUpdate(value) {
          if (live.current) { setUpdate(value); setUpdates((count) => count + 1); }
        } }));
      } else if (operation === 'grant') host.setGrants(manifest.id, ['context.chat.read']);
      else if (operation === 'revoke') host.revoke(manifest.id);
      else await host[operation](manifest.id);
      if (live.current) { setLifecycle(host.get(manifest.id).state); setError(null); }
    } catch (failure) { if (live.current) setError(failure.toJSON()); }
  };
  return <section aria-label="Selected chat status example">
    <button onClick={() => manage('register')}>Register status example</button>
    <button onClick={() => manage('grant')}>Grant status example</button>
    <button onClick={() => manage('revoke')}>Revoke status example</button>
    <button onClick={() => manage('enable')}>Enable status example</button>
    <button onClick={() => manage('disable')}>Disable status example</button>
    <output aria-label="Status example update">{JSON.stringify(update)}</output>
    <output aria-label="Status example updates">{String(updates)}</output>
    <output aria-label="Status example lifecycle">{lifecycle}</output>
    <output aria-label="Status example error">{JSON.stringify(error)}</output>
  </section>;
}
