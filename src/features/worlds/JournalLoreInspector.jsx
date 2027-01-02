import React, { useState } from 'react';
import { Button, SettingsGroup, SettingsExpander, LoreRetrievalPreview, LoreContextModal } from '@ui/index.js';

export function JournalLoreInspector({ promptPreview = {}, disabled = false, onOpenEntry }) {
  const { preview, loading, error, refresh, cancel } = promptPreview;
  const [fullOpen, setFullOpen] = useState(false);
  const diag = preview?.loreRetrievalDiagnostics || null;
  const hasEntries = Boolean(diag?.activatedEntries?.length);

  return <SettingsGroup title="Lore Diagnostics">
    <SettingsExpander title="Lore Inspector" icon="database" description="Manual snapshot from the server dry-run; does not generate a reply or save the chat.">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        <Button size="sm" variant="b1" emphasis="outlined" onClick={refresh} disabled={disabled || loading || !refresh}>{preview ? 'Refresh' : 'Preview'}</Button>
        {hasEntries && !loading && (
          <Button size="sm" variant="b1" emphasis="outlined" icon="bookAtlas" onClick={() => setFullOpen(true)}>
            View Full Context
          </Button>
        )}
        {loading && <Button size="sm" variant="b1" onClick={cancel}>Cancel</Button>}
      </div>
      {disabled && <p role="status">Preview requires successfully saved settings and a loaded, idle chat. If saving failed, retry the setting change.</p>}
      {error && <p role="alert">{error}</p>}
      {loading ? <LoreRetrievalPreview loading /> : diag
        ? <LoreRetrievalPreview {...diag} onOpenEntry={onOpenEntry} />
        : <p>{preview ? 'Lore diagnostics unavailable from this server.' : 'Preview uses saved settings. Refresh after changing the scene, bindings or lorebook content.'}</p>}
    </SettingsExpander>
    {diag && fullOpen && (
      <LoreContextModal
        open={fullOpen}
        onClose={() => setFullOpen(false)}
        title="Current Lorebook Context"
        entries={diag.activatedEntries}
        totalTokens={diag.totalTokens}
        budgetTokens={diag.budgetTokens}
        activatedRawTokens={diag.activatedRawTokens}
        retentionPercent={diag.retentionPercent}
        onOpenEntry={onOpenEntry}
      />
    )}
  </SettingsGroup>;
}