import React, { createContext, useContext, useState, useSyncExternalStore } from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import { Modal } from '../../organisms/Modal/Modal.jsx';
import './PluginUiAttachments.css';

export const PluginUiContext = createContext(null);
const noopSubscribe = () => () => {};
const zero = () => 0;

function PluginUiContent({ host, entry }) {
  const [values, setValues] = useState(() => Object.fromEntries(entry.fields.map((field) => [field.id, field.value])));
  const [pending, setPending] = useState(null); const [error, setError] = useState(false);
  const perform = (action) => {
    setError(false);
    try {
      if (action.draftText !== undefined) setPending({ action, selection: host.getSelectionToken() });
      else host.invoke(entry.key, entry.version, action.id, values);
    } catch { setError(true); }
  };
  return <div className="bb-plugin-ui-content">
    <div className="bb-plugin-ui-text">{entry.text}</div>
    {entry.fields.map((field) => <label key={field.id}>{field.label}
      <input type="text" maxLength={512} value={values[field.id]} onChange={(event) => {
        const value = event.target.value; setValues((previous) => ({ ...previous, [field.id]: value }));
      }} />
    </label>)}
    <div className="bb-plugin-ui-actions">{entry.actions.map((action) => <Button key={action.id} size="sm" variant="b2"
      onClick={() => perform(action)}>{action.label}</Button>)}</div>
    {error && <p role="alert">Plugin action unavailable. Reopen the panel and try again.</p>}
    {pending && <Modal open title={`Insert draft · ${entry.pluginId}`} onClose={() => setPending(null)}>
      <p>This appends the following text to the current draft. It does not send a message or share your draft with the plugin.</p>
      <pre className="bb-plugin-ui-text">{pending.action.draftText}</pre>
      <Button onClick={() => {
        try { host.insertDraft(entry.key, entry.version, pending.action.id, pending.selection); }
        catch { setError(true); } setPending(null);
      }}>Confirm draft insertion</Button>
      <Button variant="b2" onClick={() => setPending(null)}>Cancel draft insertion</Button>
    </Modal>}
  </div>;
}

export function PluginUiSlot({ slot, pluginId }) {
  const host = useContext(PluginUiContext);
  useSyncExternalStore(host?.subscribe ?? noopSubscribe, host?.getRevision ?? zero, zero);
  const entries = (host?.list(slot) ?? []).filter((entry) => !pluginId || entry.pluginId === pluginId);
  if (!entries.length) return null;
  return <div role="group" className="bb-plugin-ui-actions" aria-label={`Plugin ${slot} actions`}>
    {entries.map((entry) => entry.presentation === 'inline'
      ? <section key={`${entry.key}:${entry.version}`} className="bb-plugin-ui-inline" aria-label={`${entry.label} · ${entry.pluginId}`}>
        <strong>{entry.label}<span className="bb-plugin-ui-source">{entry.pluginId}</span></strong>
        <PluginUiContent host={host} entry={entry} />
      </section> : <Button key={entry.key} size="sm" variant="b2"
      title={`${entry.label} · ${entry.pluginId}`} onClick={() => { try { host.open(entry.key); } catch { /* Revoked action. */ } }}>
      {entry.label}<span className="bb-plugin-ui-source">{entry.pluginId}</span>
    </Button>)}
  </div>;
}

export function PluginUiSurfaces() {
  const host = useContext(PluginUiContext);
  useSyncExternalStore(host?.subscribe ?? noopSubscribe, host?.getRevision ?? zero, zero);
  const opened = host?.getOpened();
  const notices = host?.notifications() ?? [];
  return <>
    <aside className="bb-plugin-ui-launcher"><PluginUiSlot slot="panel" /></aside>
    {opened && <Modal open title={`${opened.label} · ${opened.pluginId}`} onClose={host.close}>
      <PluginUiContent key={`${opened.key}:${opened.version}`} host={host} entry={opened} />
    </Modal>}
    {notices.length > 0 && <aside className="bb-plugin-ui-notices" aria-label="Plugin notifications" aria-live="polite">
      {notices.map((entry) => <section key={entry.key}><strong>{entry.label} · {entry.pluginId}</strong>
        <p className="bb-plugin-ui-text">{entry.text}</p>
        <Button size="sm" variant="b2" onClick={() => host.dismiss(entry.key)}>Dismiss {entry.label}</Button>
      </section>)}
    </aside>}
  </>;
}