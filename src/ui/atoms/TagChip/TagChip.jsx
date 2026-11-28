import React from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import './TagChip.css';

/**
 * Filter states a tag chip can carry, mirroring the SillyTavern + BookboundUI
 * search-tag semantics: include-with-OR, require-with-AND, exclude-with-NOT.
 */
export const TAG_FILTER_STATES = ['or', 'and', 'not'];

const STATE_PREFIX = { or: '+', and: '', not: '\u2212' };
const STATE_TITLE = {
  or: 'Include: any of the selected tags (OR). Click to switch to AND.',
  and: 'Require: cards must carry every AND tag. Click to switch to NOT.',
  not: 'Exclude: cards carrying this tag are hidden. Click to switch to OR.',
};

/**
 * M3 TagChip Atom.
 *
 * Supports:
 * - `variant="filter"` (default): gallery filter chip with leading state bar (`or` | `and` | `not`).
 * - `variant="pill"`: tonal M3 tag/entity pill with optional leading `icon` and trailing `onRemove`.
 * - `variant="embedded"`: dashed read-only/removable pill for embedded card metadata tags.
 * - `variant="suggestion"`: interactive dashed `+ tag` suggestion button (`onClick`).
 */
export function TagChip({
  label,
  variant = 'filter', // 'filter' | 'pill' | 'embedded' | 'suggestion'
  state = 'or',
  icon = '',
  count,
  onCycle,
  onClick,
  onRemove,
  title,
  removeTitle = 'Remove',
  className = '',
}) {
  if (variant === 'suggestion') {
    return (
      <button
        type="button"
        className={`bb-tag-chip bb-tag-chip--suggestion ${className}`.trim()}
        title={title || `Assign "${label}"`}
        onClick={onClick}
      >
        <Icon name={icon || 'plus'} size={11} />
        <span className="bb-tag-chip__label">{label}</span>
      </button>
    );
  }

  if (variant === 'pill' || variant === 'embedded') {
    const isEmbedded = variant === 'embedded';
    return (
      <span
        className={[
          'bb-tag-chip',
          'bb-tag-chip--pill',
          isEmbedded ? 'bb-tag-chip--embedded' : '',
          onRemove ? 'has-remove' : '',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        title={title}
      >
        {icon && <Icon name={icon} size={12} className="bb-tag-chip__icon" />}
        <span className="bb-tag-chip__label">{label}</span>
        {onRemove && (
          <button
            type="button"
            className="bb-tag-chip__pill-rm"
            aria-label={removeTitle || `Remove ${label}`}
            title={removeTitle || `Remove ${label}`}
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
          >
            <Icon name="close" size={11} />
          </button>
        )}
      </span>
    );
  }

  const safeState = TAG_FILTER_STATES.includes(state) ? state : 'or';

  return (
    <span className={`bb-tag-chip bb-tag-chip--${safeState} ${className}`.trim()}>
      <button
        type="button"
        className="bb-tag-chip__body"
        title={title || STATE_TITLE[safeState]}
        onClick={() => (onCycle ? onCycle(safeState) : onClick?.())}
      >
        <span className="bb-tag-chip__bar" aria-hidden="true" />
        <span className="bb-tag-chip__prefix" aria-hidden="true">
          {STATE_PREFIX[safeState]}
        </span>
        <span className="bb-tag-chip__label">{label}</span>
        {count !== undefined && count !== null && (
          <span className="bb-tag-chip__count">{count}</span>
        )}
      </button>

      {onRemove && (
        <button
          type="button"
          className="bb-tag-chip__remove"
          aria-label={removeTitle || `Remove ${label} filter`}
          title={removeTitle || 'Remove filter'}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <Icon name="close" size={12} />
        </button>
      )}
    </span>
  );
}

