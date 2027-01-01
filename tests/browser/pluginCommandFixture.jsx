import React, { useRef, useState } from 'react';
import { usePluginHost } from '../../src/app/AppShell/usePluginHost.js';
import { createSelectedChatStopPlugin } from '../../tools/plugin-examples/selected-chat-stop/index.js';
import manifest from '../../tools/plugin-examples/selected-chat-stop/manifest.json';

/** Explicit trusted test composition, not ordinary application UI or a manager. */
export function PluginCommandProbe({ port }) {
  const owner = usePluginHost(port);
  const facade = useRef(null);
  const retained = useRef(null);
  const snapshot = useRef(null);
  const [result, setResult] = useState(null);
  const [captured, setCaptured] = useState(null);
  const [state, setState] = useState('unregistered');
  const manage = async (action) => {
    const host = owner.getHost();
    try {
      if (action === 'register') host.register(manifest, createSelectedChatStopPlugin({ onReady(value) { facade.current = value; } }));
      else if (action === 'grant') host.setGrants(manifest.id, ['context.chat.read', 'commands.chat.generation.stop']);
      else if (action === 'revoke') host.revoke(manifest.id);
      else await host[action](manifest.id);
      setState(host.get(manifest.id).state); setResult(null);
    } catch (error) { setResult(error.toJSON()); }
  };
  const capture = async () => {
    try { snapshot.current = await facade.current.read(); retained.current = facade.current; setCaptured(snapshot.current); }
    catch (error) { setResult(error.toJSON()); }
  };
  const stop = async () => {
    try { setResult(await retained.current.stop(snapshot.current)); }
    catch (error) { setResult(error.toJSON()); }
  };
  return <section aria-label="Selected chat command example">
    <button onClick={() => manage('register')}>Register command example</button>
    <button onClick={() => manage('grant')}>Grant command example</button>
    <button onClick={() => manage('revoke')}>Revoke command example</button>
    <button onClick={() => manage('enable')}>Enable command example</button>
    <button onClick={() => manage('disable')}>Disable command example</button>
    <button onClick={capture}>Capture command target</button>
    <button onClick={stop}>Stop captured chat generation</button>
    <output aria-label="Command example state">{state}</output>
    <output aria-label="Command example snapshot">{JSON.stringify(captured)}</output>
    <output aria-label="Command example result">{JSON.stringify(result)}</output>
  </section>;
}
