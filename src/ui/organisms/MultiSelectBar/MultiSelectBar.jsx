import React from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import './MultiSelectBar.css';

/**
 * NexusTavern M3 Contextual Multi-Select Floating Action Bar (`MultiSelectBar`).
 *
 * Reusable across Characters, Personas, and Backgrounds galleries.
 * Floats at the bottom of a tome/container with Material You elevation-3 surface
 * styling, a status & quick-selection header row, an optional floating popover
 * slot right above the bar, and an icon+label action dock row.
 */
export function MultiSelectBar({
  open = false,
  count = 0,
  totalSelectable = 0,
  allSelected = false,
  onSelectAll,
  onClear,
  onClose,
  actions = [],
  inlineActions = false,
  activeActionId = null,
  popover = null,
  className = '',
}) {
  const barRef = React.useRef(null);

  React.useLayoutEffect(() => {
    if (!open) return undefined;
    const el = barRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return undefined;

    const updateOffset = () => {
      const style = window.getComputedStyle(el);
      const bottomOffset = parseFloat(style.bottom) || 0;
      const barHeight = el.offsetHeight || 0;
      const totalOffset = Math.ceil(barHeight + bottomOffset);
      parent.style.setProperty('--bb-multiselect-bar-height', `${Math.ceil(barHeight)}px`);
      parent.style.setProperty('--bb-multiselect-bar-offset', `${totalOffset}px`);
    };

    updateOffset();

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        parent.style.removeProperty('--bb-multiselect-bar-height');
        parent.style.removeProperty('--bb-multiselect-bar-offset');
      };
    }

    const observer = new ResizeObserver(updateOffset);
    observer.observe(el);

    return () => {
      observer.disconnect();
      parent.style.removeProperty('--bb-multiselect-bar-height');
      parent.style.removeProperty('--bb-multiselect-bar-offset');
    };
  }, [open]);

  if (!open) return null;

  const useSingleRow = Boolean(inlineActions || (actions.length <= 1 && !popover));
  const showClearBtn = Boolean(onClear && count > 0 && !allSelected);

  return (
    <div
      ref={barRef}
      className={[
        'bb-m3-multiselect-bar',
        useSingleRow ? 'bb-m3-multiselect-bar--inline' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      role="region"
      aria-label="Multi-select actions"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {popover && (
        <OverlayScrollArea
          className="bb-m3-multiselect-bar__popover-wrap"
          viewportClassName="bb-m3-multiselect-bar__popover"
          variant="compact"
          data-bb-pop=""
        >
          {popover}
        </OverlayScrollArea>
      )}

      <div className="bb-m3-multiselect-bar__surface">
        {/* Top Strip: Close Button + Counter + Quick Selection Controls */}
        <div className="bb-m3-multiselect-bar__header">
          <div className="bb-m3-multiselect-bar__status">
            {onClose && (
              <Tooltip content="Exit selection mode (Esc)">
                <button
                  type="button"
                  className="bb-m3-multiselect-bar__close"
                  aria-label="Exit selection mode"
                  onClick={onClose}
                >
                  <Icon name="close" size={14} />
                </button>
              </Tooltip>
            )}
            <span className={`bb-m3-multiselect-bar__badge ${count > 0 ? 'has-items' : ''}`.trim()}>
              {count}
            </span>
            <span className="bb-m3-multiselect-bar__label">selected</span>
          </div>

          <div className="bb-m3-multiselect-bar__quick">
            {onSelectAll && totalSelectable > 0 && (
              <Tooltip
                content={
                  allSelected && count > 0
                    ? 'Deselect all items in the current view'
                    : `Select all in current view (${totalSelectable})`
                }
              >
                <button
                  type="button"
                  className={`bb-m3-multiselect-bar__pill ${allSelected && count > 0 ? 'is-active' : ''}`.trim()}
                  onClick={onSelectAll}
                >
                  {allSelected && count > 0 && <Icon name="check" size={12} />}
                  <span>{allSelected && count > 0 ? 'All selected' : 'Select all'}</span>
                </button>
              </Tooltip>
            )}
            {showClearBtn && (
              <Tooltip content="Clear selection">
                <button
                  type="button"
                  className="bb-m3-multiselect-bar__pill"
                  onClick={onClear}
                >
                  Clear
                </button>
              </Tooltip>
            )}
            {useSingleRow && actions.length > 0 && (
              <>
                <span className="bb-m3-multiselect-bar__sep" aria-hidden="true" />
                {actions.map((act) => {
                  const isDisabled = Boolean(act.disabled) || count === 0;
                  const isActive = activeActionId === act.id;
                  return (
                    <Tooltip key={act.id} content={act.title || act.label}>
                      <button
                        type="button"
                        disabled={isDisabled}
                        className={[
                          'bb-m3-multiselect-bar__pill',
                          'bb-m3-multiselect-bar__pill--action',
                          act.danger ? 'is-danger' : '',
                          isActive ? 'is-active' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        onClick={() => act.onClick?.()}
                      >
                        {act.icon && <Icon name={act.icon} size={14} />}
                        <span>{act.label}</span>
                      </button>
                    </Tooltip>
                  );
                })}
              </>
            )}
          </div>
        </div>

        {/* Seamless M3 Action Dock */}
        {!useSingleRow && actions.length > 0 && (
          <div
            className="bb-m3-multiselect-bar__actions"
            style={{
              gridTemplateColumns: `repeat(${actions.length}, minmax(0, 1fr))`,
            }}
          >
            {actions.map((act) => {
              const isDisabled = Boolean(act.disabled) || count === 0;
              const isActive = activeActionId === act.id;
              return (
                <Tooltip key={act.id} content={act.title || act.label}>
                  <button
                    type="button"
                    disabled={isDisabled}
                    className={[
                      'bb-m3-multiselect-bar__action',
                      act.danger ? 'is-danger' : '',
                      isActive ? 'is-active' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => act.onClick?.()}
                  >
                    {act.icon && (
                      <span className="bb-m3-multiselect-bar__action-icon">
                        <Icon name={act.icon} size={16} />
                      </span>
                    )}
                    <span className="bb-m3-multiselect-bar__action-label">{act.label}</span>
                  </button>
                </Tooltip>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
