import React, { useState } from 'react';
import {
  Badge,
  Button,
  Icon,
  SettingsGroup,
  SettingsExpander,
  LoreRetrievalPreview,
  LoreContextModal,
} from '@ui/index.js';
import './JournalLoreInspector.css';

export function JournalLoreInspector({ promptPreview = {}, disabled = false, onOpenEntry }) {
  const { preview, loading, error, refresh, cancel } = promptPreview;
  const [fullOpen, setFullOpen] = useState(false);
  const diag = preview?.loreRetrievalDiagnostics || null;
  const activeCount = diag?.activatedEntries?.length || 0;
  const hasEntries = activeCount > 0;

  return (
    <SettingsGroup title="Lore Diagnostics">
      <SettingsExpander
        title="Lore Inspector"
        icon="database"
        description="Manual snapshot from the server dry-run; does not generate a reply or save the chat."
        paddedContent
        badge={
          diag && !loading ? (
            <Badge size="xs" variant="tonal">
              {activeCount} active
            </Badge>
          ) : null
        }
      >
        <div className="bb-lore-inspector">
          <div className="bb-lore-inspector__toolbar">
            <Button
              size="sm"
              variant="b1"
              emphasis={preview ? 'outlined' : 'tonal'}
              icon={preview ? 'refresh' : 'play'}
              onClick={refresh}
              disabled={disabled || loading || !refresh}
            >
              {preview ? 'Refresh' : 'Preview'}
            </Button>
            {hasEntries && !loading && (
              <Button
                size="sm"
                variant="b1"
                emphasis="outlined"
                icon="bookAtlas"
                onClick={() => setFullOpen(true)}
              >
                View Full Context
              </Button>
            )}
            {loading && (
              <Button size="sm" variant="b1" emphasis="outlined" icon="close" onClick={cancel}>
                Cancel
              </Button>
            )}
          </div>

          {disabled && (
            <p role="status" className="bb-lore-inspector__callout">
              <Icon name="info" size={14} className="bb-lore-inspector__callout-icon" />
              <span>
                Preview requires successfully saved settings and a loaded, idle chat. If saving failed, retry the setting change.
              </span>
            </p>
          )}

          {error && (
            <p role="alert" className="bb-lore-inspector__callout is-error">
              <Icon name="warning" size={14} className="bb-lore-inspector__callout-icon" />
              <span>{error}</span>
            </p>
          )}

          {loading ? (
            <LoreRetrievalPreview loading />
          ) : diag ? (
            <LoreRetrievalPreview {...diag} onOpenEntry={onOpenEntry} />
          ) : (
            <p className="bb-lore-inspector__empty">
              {preview
                ? 'Lore diagnostics unavailable from this server.'
                : 'Preview uses saved settings. Refresh after changing the scene, bindings or lorebook content.'}
            </p>
          )}
        </div>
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
    </SettingsGroup>
  );
}
