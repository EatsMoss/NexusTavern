import React from 'react';
import { Button, SettingsGroup, SettingsExpander, LoreRetrievalPreview } from '@ui/index.js';

export function JournalLoreInspector({ promptPreview = {}, disabled = false, onOpenEntry }) {
  const { preview, loading, error, refresh, cancel } = promptPreview;
  return <SettingsGroup title="Lore Diagnostics" icon="eye">
    <SettingsExpander title="Lore Inspector" icon="database" description="Manual snapshot from the server dry-run; does not generate a reply or save the chat.">
      <Button size="sm" variant="b1" emphasis="outlined" onClick={refresh} disabled={disabled || loading || !refresh}>{preview ? 'Refresh' : 'Preview'}</Button>
      {loading && <Button size="sm" variant="b1" onClick={cancel}>Cancel</Button>}
      {disabled && <p role="status">Preview requires successfully saved settings and a loaded, idle chat. If saving failed, retry the setting change.</p>}
      {error && <p role="alert">{error}</p>}
      {loading ? <LoreRetrievalPreview loading /> : preview?.loreRetrievalDiagnostics
        ? <LoreRetrievalPreview {...preview.loreRetrievalDiagnostics} onOpenEntry={onOpenEntry} />
        : <p>{preview ? 'Lore diagnostics unavailable from this server.' : 'Preview uses saved settings. Refresh after changing the scene, bindings or lorebook content.'}</p>}
    </SettingsExpander>
  </SettingsGroup>;
}