import React, { useEffect, useRef, useState } from 'react';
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
  order = null,
  tokens = 0,
  advancedBadge = '',
  matchInfo = null,
  editing = false,
  selected = false,
  multiSelect = false,
  draggable = false,
  showDragHandle = false,
  isGhost = false,
  disabled = false,
  kebabItems = [],
  onClick,
  onToggleEnabled,
  onChangeOrder,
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
  const hasOrder = order !== null && order !== undefined && Number.isFinite(Number(order));
  const numericOrder = hasOrder ? Math.trunc(Number(order)) : null;
  const canEditOrder = hasOrder && !disabled && !multiSelect && typeof onChangeOrder === 'function';

  const [editingOrder, setEditingOrder] = useState(false);
  const [orderDraft, setOrderDraft] = useState('');
  const orderInputRef = useRef(null);
  const orderHandledRef = useRef(false);

  useEffect(() => {
    if (!editingOrder) return;
    const input = orderInputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, [editingOrder]);

  useEffect(() => {
    if (!canEditOrder && editingOrder) {
      setEditingOrder(false);
    }
  }, [canEditOrder, editingOrder]);

  const startOrderEdit = (e) => {
    e.stopPropagation();
    if (!canEditOrder) return;
    orderHandledRef.current = false;
    setOrderDraft(String(numericOrder));
    setEditingOrder(true);
  };

  const commitOrderEdit = () => {
    if (orderHandledRef.current) return;
    orderHandledRef.current = true;
    const trimmed = orderDraft.trim();
    const parsed = trimmed === '' ? NaN : Number(trimmed);
    setEditingOrder(false);
    if (Number.isFinite(parsed)) {
      const nextOrder = Math.trunc(parsed);
      if (nextOrder !== numericOrder) {
        onChangeOrder?.(nextOrder);
      }
    }
  };

  const cancelOrderEdit = () => {
    orderHandledRef.current = true;
    setEditingOrder(false);
  };

  const handleOrderKeyDown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      commitOrderEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelOrderEdit();
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.shiftKey) {
      e.preventDefault();
      const base = Number.isFinite(Number(orderDraft.trim())) ? Math.trunc(Number(orderDraft.trim())) : numericOrder;
      const delta = e.key === 'ArrowUp' ? 10 : -10;
      setOrderDraft(String(base + delta));
    }
  };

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
        (showDragHandle || draggable || onPointerDown) && (
          <Tooltip content={draggable || onPointerDown ? 'Drag to move entry' : 'Switch to manual order and clear filters to move entries'}>
            <span className={`bb-lore-row__grip ${!draggable && !onPointerDown ? 'is-disabled' : ''}`} data-bb-drag-handle="true" aria-hidden="true">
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

      {multiSelect && hasOrder && (
        <div className="bb-lore-row__controls" onClick={(e) => e.stopPropagation()}>
          <Tooltip content={`Priority Order: ${numericOrder} (higher values inject later)`}>
            <span className="bb-lore-row__order-chip is-readonly" aria-label={`Priority Order ${numericOrder}`}>
              <span className="bb-lore-row__order-prefix">Ord</span>
              <span>{numericOrder}</span>
            </span>
          </Tooltip>
        </div>
      )}

      {!multiSelect && (
        <div
          className="bb-lore-row__controls"
          data-bb-nodrag="true"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {hasOrder && (
            editingOrder ? (
              <input
                ref={orderInputRef}
                type="number"
                step={1}
                className="bb-lore-row__order-input"
                aria-label={`Priority Order for ${resolvedTitle.text}`}
                value={orderDraft}
                onChange={(e) => setOrderDraft(e.target.value)}
                onKeyDown={handleOrderKeyDown}
                onBlur={commitOrderEdit}
              />
            ) : canEditOrder ? (
              <Tooltip content={`Priority Order: ${numericOrder} — click to edit (Shift+↑/↓ for ±10)`}>
                <button
                  type="button"
                  className="bb-lore-row__order-chip"
                  aria-label={`Edit Priority Order (${numericOrder})`}
                  onClick={startOrderEdit}
                >
                  <span className="bb-lore-row__order-prefix">Ord</span>
                  <span>{numericOrder}</span>
                </button>
              </Tooltip>
            ) : (
              <Tooltip content={`Priority Order: ${numericOrder} (higher values inject later)`}>
                <span className="bb-lore-row__order-chip is-readonly" aria-label={`Priority Order ${numericOrder}`}>
                  <span className="bb-lore-row__order-prefix">Ord</span>
                  <span>{numericOrder}</span>
                </span>
              </Tooltip>
            )
          )}
          {Array.isArray(kebabItems) && kebabItems.length > 0 && (
            <KebabMenu
              size="sm"
              title={resolvedTitle.text}
              items={kebabItems}
              disabled={disabled}
            />
          )}
          {typeof onToggleEnabled === 'function' && (
            <span className="bb-lore-row__switch-cell">
              <Switch
                bare
                size="sm"
                checked={enabled}
                disabled={disabled}
                title={enabled ? 'Disable lore entry' : 'Enable lore entry'}
                onChange={(val) => onToggleEnabled(val)}
              />
            </span>
          )}
        </div>
      )}
    </div>
  );
}

