import React from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import './EmptyState.css';

/**
 * EmptyState — Reusable M3 Tonal Empty / Zero-Result Placeholder Molecule.
 *
 * Replaces raw dashed boxes with a clean Material You medallion icon, concise
 * heading, supportive description, and an optional contextual action row.
 */
export function EmptyState({
  icon = 'sparkles',
  title,
  description,
  actions = null,
  compact = false,
  className = '',
}) {
  return (
    <div
      className={[
        'bb-m3-empty-state',
        compact ? 'bb-m3-empty-state--compact' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {icon && (
        <span className="bb-m3-empty-state__badge" aria-hidden="true">
          <Icon name={icon} size={compact ? 16 : 20} />
        </span>
      )}

      <div className="bb-m3-empty-state__copy">
        {title && <div className="bb-m3-empty-state__title">{title}</div>}
        {description && (
          <div className="bb-m3-empty-state__desc">{description}</div>
        )}
      </div>

      {actions && <div className="bb-m3-empty-state__actions">{actions}</div>}
    </div>
  );
}
