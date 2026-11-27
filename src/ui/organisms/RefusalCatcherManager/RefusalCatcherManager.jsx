import React, { useState, useMemo } from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Input, SearchInput } from '../../atoms/Input/Input.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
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
  backLabel = 'Back to Plugins',
  collapsible = false,
  defaultOpen = true,
  className = '',
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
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
    if (collapsible && !isOpen) setIsOpen(true);
  };

  const handleHeaderToggle = () => {
    if (!collapsible) return;
    setIsOpen((prev) => !prev);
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
        if (collapsible && !isOpen) setIsOpen(true);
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

  const showBody = !collapsible || isOpen;

  return (
    <section
      className={[
        'bb-rc-sheet',
        onBack ? 'is-subscreen' : '',
        collapsible ? 'bb-rc-sheet--collapsible' : '',
        !showBody ? 'is-collapsed' : '',
        !enabled ? 'is-disabled' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {onBack ? (
        <PanelScreenHeader
          title="Refusal Catcher"
          subtitle={`${delaySecondsLabel}s stream hold · Skips " ' * RP starts`}
          icon="shieldAlert"
          backLabel={backLabel}
          onBack={onBack}
          badge={
            <Badge variant={enabled ? 'tonal' : 'neutral'} size="sm" mono>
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
      ) : (
        <div className="bb-rc-sheet__header" onClick={handleHeaderToggle}>
          <div className="bb-rc-sheet__title-group">
            <Icon name="shieldAlert" size={17} className="bb-rc-sheet__title-icon" />
            <span>Refusal Catcher</span>
            <Badge variant={enabled ? 'tonal' : 'neutral'} size="sm" mono>
              {safePhrases.length}
            </Badge>
          </div>

          <div
            className="bb-rc-sheet__header-actions"
            onClick={(e) => e.stopPropagation()}
          >
            <Switch
              bare
              checked={enabled}
              onChange={(val) => onToggleEnabled?.(val)}
              title={enabled ? 'Refusal Catcher enabled' : 'Refusal Catcher paused'}
            />
            <KebabMenu items={menuItems} size="sm" title="Refusal Catcher options" />
            {collapsible && (
              <button
                type="button"
                className={`bb-rc-sheet__chevron ${showBody ? 'is-open' : ''}`.trim()}
                aria-label={showBody ? 'Collapse Refusal Catcher' : 'Expand Refusal Catcher'}
                title={showBody ? 'Collapse' : 'Expand'}
                onClick={handleHeaderToggle}
              >
                <Icon name="chevronDown" size={17} />
              </button>
            )}
          </div>
        </div>
      )}

      {showBody && (
        <div className="bb-rc-sheet__body">
          <SettingsGroup title="Fallback Routing">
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

          <SettingsGroup title="Banned Refusal Phrases" surface="plain">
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

          <div className="bb-rc-well">
            {filteredPhrases.length === 0 ? (
              <div className="bb-rc-empty">
                {safePhrases.length === 0 ? (
                  <>
                    <span>No banned phrases configured.</span>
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
                  </>
                ) : (
                  <span>
                    No phrases matching &ldquo;{filterQuery.trim()}&rdquo;
                  </span>
                )}
              </div>
            ) : (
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
                      <button
                        type="button"
                        className="bb-rc-item__remove"
                        title={`Remove "${phrase}"`}
                        aria-label={`Remove "${phrase}"`}
                        onClick={() => onRemovePhrase?.(phrase)}
                      >
                        <Icon name="close" size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </OverlayScrollArea>
            )}
          </div>
          </SettingsGroup>
        </div>
      )}
    </section>
  );
}
