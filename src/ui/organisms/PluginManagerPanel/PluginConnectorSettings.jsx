import React, { useEffect, useState } from 'react';
import { readPluginConnectors, configurePluginConnector } from '../../../core/api/pluginsApi.js';
import { Button } from '../../atoms/Button/Button.jsx';

function Connector({ pluginId, item, disabled, onSaved, onError }) {
  const [baseUrl, setBaseUrl] = useState(item.baseUrl); const [local, setLocal] = useState(item.local);
  const [secret, setSecret] = useState(''); const [busy, setBusy] = useState(false);
  return <fieldset disabled={disabled || busy}>
    <legend>{item.label}</legend>
    <label>Connector URL<input aria-label={`${item.label} URL`} value={baseUrl} maxLength={2048} onChange={(event) => setBaseUrl(event.target.value)} /></label>
    {item.localAllowed && <label><input type="checkbox" checked={local} onChange={(event) => setLocal(event.target.checked)} />Allow this exact local/LAN destination</label>}
    <label>Server API key<input aria-label={`${item.label} API key`} type="password" autoComplete="new-password" value={secret} maxLength={4096}
      placeholder={item.hasSecret ? 'Stored on server; blank keeps existing key' : item.requiresSecret ? 'Required' : 'Optional'} onChange={(event) => setSecret(event.target.value)} /></label>
    <p>{item.configured ? 'Configured' : 'Not configured'}. Keys are never given to the plugin. A saved URL is not consent to send requests.</p>
    <Button disabled={!baseUrl || item.requiresSecret && !item.hasSecret && !secret} onClick={async () => {
      setBusy(true); try { const result = await configurePluginConnector(pluginId, { connectorId: item.id, baseUrl, local, revision: item.revision,
        ...(secret ? { secret } : {}) }); setSecret(''); onSaved(result.connectors); }
      catch { onError('Connector could not be saved. Check the URL, local permission and server key, then reopen settings.'); }
      finally { setBusy(false); }
    }}>Save {item.label} connector</Button>
  </fieldset>;
}

export function PluginConnectorSettings({ pack, disabled }) {
  const [items, setItems] = useState([]); const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    readPluginConnectors(pack.id, controller.signal).then((result) => { if (!controller.signal.aborted) setItems(result.connectors); },
      () => { if (!controller.signal.aborted) setError('Connector settings are unavailable.'); });
    return () => controller.abort();
  }, [pack.id, pack.digest]);
  return <section aria-label="Plugin connector settings">
    <h3>Server connectors</h3><p>Package updates require configuring connectors again. Secrets are stored in the server vault, separately from plugin data.</p>
    {items.map((item) => <Connector key={`${item.id}:${item.revision}`} pluginId={pack.id} item={item} disabled={disabled} onSaved={setItems} onError={setError} />)}
    {error && <p role="alert">{error}</p>}
  </section>;
}