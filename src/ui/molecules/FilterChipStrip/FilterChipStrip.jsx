import React from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import './FilterChipStrip.css';

/**
 * Reusable M3 Full-Width Filter / View Chip Strip Molecule.
 *
 * Stretches filter/category pills evenly across the full row width (`fullWidth`),
 * supports optional leading icons, tabular counts, drag-drop highlight state,
 * and an inline `trailing` action slot (e.g. a split-view toggle icon button).
 */
export function FilterChipStrip({
  items = [],
  value,
  onChange,
  fullWidth = true,
  wrap = false,
  role = 'tablist',
  ariaLabel,
  trailing = null,
  className = '',
}) {
  const isTablist = role === 'tablist';

  return (
    <div
      className={[
        'bb-filter-chip-strip',
        fullWidth ? 'bb-filter-chip-strip--full' : '',
        wrap ? 'bb-filter-chip-strip--wrap' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div
        role={role}
        aria-label={ariaLabel}
        className="bb-filter-chip-strip__track bb-scrollbar--hidden"
      >
        {items.map((item) => {
          if (!item) return null;
          const itemId = item.id ?? item.value;
          const isActive = item.active !== undefined ? Boolean(item.active) : value === itemId;
          const showCount = typeof item.count === 'number' && item.count > 0;

          return (
            <Tooltip key={itemId} content={item.title}>
              <button
                type="button"
                role={isTablist ? 'tab' : undefined}
                aria-selected={isTablist ? isActive : undefined}
                aria-pressed={!isTablist ? isActive : undefined}
                disabled={Boolean(item.disabled)}
                {...(item.dataAttrs || {})}
                className={[
                  'bb-filter-chip-strip__pill',
                  isActive ? 'is-active' : '',
                  item.highlighted ? 'is-highlighted' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => {
                  if (!item.disabled) onChange?.(itemId);
                }}
              >
                {item.icon && (
                  <Icon
                    name={item.icon}
                    size={13}
                    className="bb-filter-chip-strip__icon"
                  />
                )}
                <span className="bb-filter-chip-strip__label">{item.label}</span>
                {showCount && (
                  <span className="bb-filter-chip-strip__count">{item.count}</span>
                )}
              </button>
            </Tooltip>
          );
        })}
      </div>

      {trailing && <div className="bb-filter-chip-strip__trailing">{trailing}</div>}
    </div>
  );
}
