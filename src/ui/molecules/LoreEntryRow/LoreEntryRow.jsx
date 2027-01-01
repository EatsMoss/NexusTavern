import React from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { TokenCountChip } from '../TokenCountChip/TokenCountChip.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { Checkbox } from '../../atoms/Checkbox/Checkbox.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { KebabMenu } from '../KebabMenu/KebabMenu.jsx';
import { resolveLoreEntryDisplayTitle } from './loreEntryRowMath.js';
import './LoreEntryRow.css';

export { resolveLoreEntryDisplayTitle };

const STRATEGY_META = {
  constant: { icon: 'pin', label: 'Always Active', toneClass: 'is-constant' },
  vector: { icon: 'sparkles', label: 'Vectorized Match', toneClass: 'is-vector' },
  keyword: { icon: 'key', label: 'Triggered by Keys', toneClass: 'is-keyword' },
};

/**
 * LoreEntryRow — Compact 2-line Material You (M3) Molecule for displaying a Lorebook
 * (World Info) entry without inline form clutter.
 */
export function LoreEntryRow({
  title = '',
  fallbackIndex = 0,
  strategy = 'keyword',
  enabled = true,
  keys = [],
  secondaryCount = 0,
  secondaryLogicLabel = '',
  placementLabel = '',
  tokens = 0,
  advancedBadge = '',
  matchInfo = null,
  editing = false,
  selected = false,
  multiSelect = false,
  draggable = false,
  isGhost = false,
  disabled = false,
  kebabItems = [],
  onClick,
  onToggleEnabled,
  onToggleSelect,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  onPointerDown,
  isDragging = false,
  className = '',
}) {
  const strat = STRATEGY_META[strategy] || STRATEGY_META.keyword;
  const resolvedTitle = resolveLoreEntryDisplayTitle({ title, keys, fallbackIndex });
  const safeKeys = Array.isArray(keys)
    ? keys.map((k) => String(k || '').trim()).filter(Boolean)
    : [];
  const previewKeys = safeKeys.slice(0, 3);
  const extraKeyCount = Math.max(0, safeKeys.length - previewKeys.length);
  const isTriggered = Boolean(matchInfo);

  const matchTooltip =
    matchInfo?.recursionStep > 0
      ? `Triggered via recursion (#${matchInfo.recursionStep})${
          matchInfo?.matchedKey ? ` · "${matchInfo.matchedKey}"` : ''
        }`
      : matchInfo?.matchedKey
        ? `Matched "${matchInfo.matchedKey}"`
        : 'Always active in context';

  return (
    <div
      className={[
        'bb-lore-row',
        strat.toneClass,
        !enabled ? 'is-muted' : '',
        editing ? 'is-editing' : '',
        selected ? 'is-selected' : '',
        isTriggered ? 'is-triggered' : '',
        isGhost ? 'is-ghost' : '',
        isDragging ? 'is-dragging' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onPointerDown={onPointerDown}
    >
      {multiSelect ? (
        <div className="bb-lore-row__select" onClick={(e) => e.stopPropagation()}>
          <Checkbox
            checked={selected}
            disabled={disabled}
            aria-label={`Select ${resolvedTitle.text}`}
            onChange={(next, evt) => onToggleSelect?.(next, evt)}
          />
        </div>
      ) : (
        (draggable || onPointerDown) && (
          <Tooltip content="Drag to move entry">
            <span className="bb-lore-row__grip" data-bb-drag-handle="true" aria-hidden="true">
              <Icon name="gripVertical" size={14} />
            </span>
          </Tooltip>
        )
      )}

      <Tooltip content={strat.label}>
        <span className={`bb-lore-row__strategy ${strat.toneClass}`} aria-hidden="true">
          <Icon name={strat.icon} size={14} />
        </span>
      </Tooltip>

      <button
        type="button"
        disabled={disabled}
        className="bb-lore-row__body"
        onClick={(e) => {
          if (disabled) return;
          if (multiSelect) onToggleSelect?.(!selected, e);
          else onClick?.(e);
        }}
      >
        <div className="bb-lore-row__top">
          <span className={`bb-lore-row__title ${resolvedTitle.fromKeys ? 'is-fallback' : ''}`}>
            {resolvedTitle.text}
          </span>
          {tokens > 0 && <TokenCountChip tokens={tokens} prefix="~" label="Estimated lore entry tokens" />}
          {isTriggered && (
            <Badge size="xs" variant="saved" icon="bolt" title={matchTooltip}>
              {matchInfo?.recursionStep > 0
                ? `Chain #${matchInfo.recursionStep}`
                : matchInfo?.matchedKey || 'Active'}
            </Badge>
          )}
        </div>

        <div className="bb-lore-row__sub">
          {strategy === 'constant' ? (
            <span className="bb-lore-row__const-pill">Always injected</span>
          ) : previewKeys.length > 0 ? (
            <span className="bb-lore-row__keys">
              {previewKeys.map((k, i) => (
                <span
                  key={`${k}-${i}`}
                  className={`bb-lore-row__key-chip ${
                    k.startsWith('/') && k.lastIndexOf('/') > 0 ? 'is-regex' : ''
                  }`}
                >
                  {k}
                </span>
              ))}
              {extraKeyCount > 0 && <span className="bb-lore-row__key-more">+{extraKeyCount}</span>}
              {secondaryCount > 0 && (
                <span className="bb-lore-row__key-logic">
                  {secondaryLogicLabel || 'AND'} {secondaryCount}
                </span>
              )}
            </span>
          ) : (
            <span className="bb-lore-row__no-keys">No trigger keywords set</span>
          )}

          <span className="bb-lore-row__meta">
            {placementLabel && <span className="bb-lore-row__meta-tag">{placementLabel}</span>}
            {advancedBadge && (
              <span className="bb-lore-row__meta-tag is-accent">{advancedBadge}</span>
            )}
          </span>
        </div>
      </button>

      {!multiSelect && (
        <div
          className="bb-lore-row__controls"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {typeof onToggleEnabled === 'function' && (
            <Switch
              bare
              size="sm"
              checked={enabled}
              disabled={disabled}
              title={enabled ? 'Disable lore entry' : 'Enable lore entry'}
              onChange={(val) => onToggleEnabled(val)}
            />
          )}
          {Array.isArray(kebabItems) && kebabItems.length > 0 && (
            <KebabMenu
              size="sm"
              title={resolvedTitle.text}
              items={kebabItems}
              disabled={disabled}
            />
          )}
        </div>
      )}
    </div>
  );
}

