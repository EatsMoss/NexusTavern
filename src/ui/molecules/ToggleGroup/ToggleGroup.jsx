import React from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import './ToggleGroup.css';

/**
 * M3 Segmented Button in its compact size, for dense switchers inside tomes
 * and popovers (display mode, card size, 2×2 sort order grid, etc.).
 *
 * Kept separate from `SegmentedGroup`, which renders full-size buttons with
 * labels and is too tall for a narrow tome column.
 */
export function ToggleGroup({
  options = [],
  value,
  onChange,
  size = 'md', // 'xs' | 'sm' | 'md'
  columns = null, // optional integer (e.g. 2 for a clean M3 2×2 grid)
  title,
  className = '',
  style,
}) {
  const iconSize = size === 'xs' ? 12 : size === 'sm' ? 13 : 15;
  const gridCols = Number.isInteger(columns) && columns > 0 ? columns : null;
  const mergedStyle = gridCols
    ? { '--bb-toggle-group-cols': gridCols, ...style }
    : style;

  return (
    <div
      role="radiogroup"
      aria-label={title}
      style={mergedStyle}
      className={[
        'bb-toggle-group',
        `bb-toggle-group--${size}`,
        gridCols ? 'bb-toggle-group--grid' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {options.map((opt) => {
        const isActive = opt.value === value;
        const itemTooltip = opt.title || opt.label || title;
        return (
          <Tooltip key={opt.value} content={itemTooltip}>
            <button
              type="button"
              role="radio"
              aria-checked={isActive}
              aria-label={opt.title || opt.label}
              disabled={opt.disabled}
              className={`bb-toggle-group__item ${isActive ? 'is-active' : ''}`}
              onClick={() => onChange?.(opt.value)}
            >
              {opt.icon && <Icon name={opt.icon} size={iconSize} />}
              {opt.label && <span className="bb-toggle-group__label">{opt.label}</span>}
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}
