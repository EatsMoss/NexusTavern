import React from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import './SelectionIndicator.css';

/**
 * M3 SelectionIndicator — the circular "chosen one" marker for single-target lists
 * (model rows, group rows, pickers that replace a radio group).
 *
 * It is purely visual: the row that owns the choice keeps the click target and the
 * `aria-selected` state, so this atom never becomes a second focusable control.
 *
 * Unselected rows render no marker and reserve no space for it.
 */
export function SelectionIndicator({
  selected = false,
  size = 'md', // 'sm' (16px) | 'md' (18px)
  disabled = false,
  className = '',
}) {
  if (!selected) return null;

  const classes = [
    'bb-m3-selection-indicator',
    `bb-m3-selection-indicator--${size}`,
    selected ? 'is-selected' : '',
    disabled ? 'is-disabled' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes} aria-hidden="true">
      {selected && <Icon name="check" size={size === 'sm' ? 11 : 13} />}
    </span>
  );
}
