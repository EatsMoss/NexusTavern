import React, { useState, useMemo } from 'react';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Input, SearchInput } from '../../atoms/Input/Input.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { EmptyState } from '../../molecules/EmptyState/EmptyState.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';
import { PanelScreenHeader } from '../../molecules/PanelScreenHeader/PanelScreenHeader.jsx';
import { SettingsGroup, SettingsCard } from '../../molecules/SettingsCard/SettingsCard.jsx';
import { ConnectionModelPicker } from '../../molecules/ConnectionModelPicker/ConnectionModelPicker.jsx';
import {
  DEFAULT_BANNED_PHRASES,
  DEFAULT_REFUSAL_DELAY_MS,
  normalizeForRefusalMatch,
} from '@core/refusal/refusalEngine.js';
import './RefusalCatcherManager.css';

const EMPTY_ARRAY = Object.freeze([]);

export function RefusalCatcherManager({
  enabled = true,
  delayMs = DEFAULT_REFUSAL_DELAY_MS,
  bannedPhrases = DEFAULT_BANNED_PHRASES,
  onToggleEnabled,
  onAddPhrase,
  onRemovePhrase,
  onReplacePhrases,
  fallbackEnabled = false,
  fallbackConnectionId = '',
  fallbackModelId = '',
  onToggleFallbackEnabled,
  onSelectFallbackTarget,
  connections = [],
  customFamilies = [],
  onUpdateConnection,
  onFetchConnectionModels,
  onDeleteConnection,
  onRevealConnectionKey,
  onPingConnections,
  onFetchTelemetry,
  onAddCustomFamily,
  onDeleteCustomFamily,
  onOpenAddConnection,
  onBack = null,
  hideBackButton = false,
  backLabel = 'Back to Plugins',
  className = '',
}) {
  const [draftPhrase, setDraftPhrase] = useState('');
  const [filterQuery, setFilterQuery] = useState('');

  const safePhrases = Array.isArray(bannedPhrases) ? bannedPhrases : EMPTY_ARRAY;
  const trimmedDraft = draftPhrase.replace(/\s+/g, ' ').trim();

  const isDuplicateDraft = useMemo(() => {
    if (!trimmedDraft) return false;
    const draftKey = normalizeForRefusalMatch(trimmedDraft);
    return safePhrases.some((item) => normalizeForRefusalMatch(item) === draftKey);
  }, [trimmedDraft, safePhrases]);

  const filteredPhrases = useMemo(() => {
    const q = normalizeForRefusalMatch(filterQuery);
    if (!q) return safePhrases;
    return safePhrases.filter((phrase) =>
      normalizeForRefusalMatch(phrase).includes(q),
    );
  }, [safePhrases, filterQuery]);

  const resolvedFallbackConn = useMemo(() => {
    if (!Array.isArray(connections) || connections.length === 0) return null;
    return (
      connections.find((c) => c.id === fallbackConnectionId) ||
      connections[0] ||
      null
    );
  }, [connections, fallbackConnectionId]);

  const resolvedFallbackModel = useMemo(() => {
    if (!resolvedFallbackConn) return null;
    const models = Array.isArray(resolvedFallbackConn.models)
      ? resolvedFallbackConn.models
      : [];
    if (fallbackModelId) {
      const exact = models.find((m) => m.id === fallbackModelId);
      if (exact) return exact;
      return { id: fallbackModelId, name: fallbackModelId };
    }
    return models[0] || null;
  }, [resolvedFallbackConn, fallbackModelId]);

  const handleSubmitAdd = (e) => {
    if (e) e.preventDefault();
    if (!trimmedDraft || isDuplicateDraft) return;
    onAddPhrase?.(trimmedDraft);
    setDraftPhrase('');
  };

  const delaySecondsLabel = (Math.max(0, Number(delayMs) || 0) / 1000)
    .toFixed(1)
    .replace(/\.0$/, '');

  const menuItems = [
    {
      label: 'Restore Defaults',
      icon: 'refresh',
      onClick: () => {
        onReplacePhrases?.([...DEFAULT_BANNED_PHRASES]);
      },
    },
    ...(safePhrases.length > 0
      ? [
          {
            label: 'Clear All Phrases',
            icon: 'trash',
            danger: true,
            onClick: () => onReplacePhrases?.([]),
          },
        ]
      : []),
  ];

  return (
    <section
      className={[
        'bb-rc-sheet',
        onBack ? 'is-subscreen' : '',
        !enabled ? 'is-disabled' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <PanelScreenHeader
        title="Refusal Catcher"
        subtitle={`${delaySecondsLabel}s stream hold · Skips " ' * RP starts`}
        icon="shieldAlert"
        backLabel={backLabel}
        onBack={onBack}
        hideBackButton={hideBackButton}
        badge={
          <Badge counter variant={enabled ? 'tonal' : 'neutral'} size="sm" mono>
            {safePhrases.length}
          </Badge>
        }
        actions={
          <>
            <Switch
              bare
              checked={enabled}
              onChange={(val) => onToggleEnabled?.(val)}
              title={enabled ? 'Refusal Catcher enabled' : 'Refusal Catcher paused'}
            />
            <KebabMenu items={menuItems} size="sm" title="Refusal Catcher options" />
          </>
        }
      />

      {enabled && (
        <div className="bb-rc-sheet__body">
      <SettingsGroup title="Fallback Routing" icon="refresh">
            <SettingsCard
              title="Auto-Switch Backup Model"
              description="Retry once with a backup connection & model when a refusal is caught"
              checked={fallbackEnabled}
              onToggle={(val) => onToggleFallbackEnabled?.(val)}
            >
              {fallbackEnabled && (
                <ConnectionModelPicker
                  fullWidth
                  showConnectionName
                  placement="bottom"
                  connections={connections}
                  customFamilies={customFamilies}
                  activeConnectionId={resolvedFallbackConn?.id || ''}
                  activeModelId={resolvedFallbackModel?.id || ''}
                  activeModelName={
                    resolvedFallbackModel?.name ||
                    resolvedFallbackModel?.id ||
                    'Select Backup Model'
                  }
                  onSelectConnection={(connId, modId) =>
                    onSelectFallbackTarget?.(connId, modId)
                  }
                  onUpdateConnection={onUpdateConnection}
                  onFetchConnectionModels={onFetchConnectionModels}
                  onDeleteConnection={onDeleteConnection}
                  onRevealConnectionKey={onRevealConnectionKey}
                  onPingConnections={onPingConnections}
                  onFetchTelemetry={onFetchTelemetry}
                  onAddCustomFamily={onAddCustomFamily}
                  onDeleteCustomFamily={onDeleteCustomFamily}
                  onOpenAddConnection={onOpenAddConnection}
                />
              )}
            </SettingsCard>
          </SettingsGroup>

      <SettingsGroup title="Banned Refusal Phrases" icon="search" surface="plain">
            <form className="bb-rc-add-row" onSubmit={handleSubmitAdd}>
              <Input
                value={draftPhrase}
                onChange={(e) => setDraftPhrase(e.target.value)}
                placeholder="Add banned word or phrase..."
                aria-label="Add banned word or phrase"
              />
              <Button
                type="submit"
                variant="b1"
                emphasis="tonal"
                icon="plus"
                disabled={!trimmedDraft || isDuplicateDraft}
                title={
                  isDuplicateDraft
                    ? 'Phrase is already in the banned list'
                    : 'Add banned phrase'
                }
              >
                Add
              </Button>
            </form>

            {(safePhrases.length >= 6 || Boolean(filterQuery)) && (
              <SearchInput
                value={filterQuery}
                onChange={setFilterQuery}
                placeholder="Search banned phrases..."
              />
            )}

            {filteredPhrases.length === 0 ? (
              <EmptyState
                compact
                icon={safePhrases.length === 0 ? 'shieldAlert' : 'search'}
                title={
                  safePhrases.length === 0
                    ? 'No banned phrases configured'
                    : `No phrases matching "${filterQuery.trim()}"`
                }
                actions={
                  safePhrases.length === 0 ? (
                    <Button
                      variant="b1"
                      size="sm"
                      emphasis="tonal"
                      icon="refresh"
                      onClick={() =>
                        onReplacePhrases?.([...DEFAULT_BANNED_PHRASES])
                      }
                    >
                      Restore Defaults
                    </Button>
                  ) : null
                }
              />
            ) : (
              <div className="bb-rc-well">
                <OverlayScrollArea className="bb-rc-scroll" disabled={Boolean(onBack)}>
                  <div
                    className="bb-rc-list"
                    role="list"
                    aria-label="Banned refusal phrases"
                  >
                    {filteredPhrases.map((phrase) => (
                      <div key={phrase} className="bb-rc-item" role="listitem">
                        <span className="bb-rc-item__phrase">
                          <span className="bb-rc-item__quote">&ldquo;</span>
                          {phrase}
                          <span className="bb-rc-item__quote">&rdquo;</span>
                        </span>
                        <Button
                          variant="b2"
                          size="sm"
                          icon="close"
                          className="bb-rc-item__remove"
                          title={`Remove "${phrase}"`}
                          aria-label={`Remove "${phrase}"`}
                          onClick={() => onRemovePhrase?.(phrase)}
                        />
                      </div>
                    ))}
                  </div>
                </OverlayScrollArea>
              </div>
            )}
          </SettingsGroup>
        </div>
      )}
    </section>
  );
}
