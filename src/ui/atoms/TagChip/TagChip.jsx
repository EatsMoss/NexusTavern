import React from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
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
      <Tooltip content={title || `Assign "${label}"`}>
        <button
          type="button"
          className={`bb-tag-chip bb-tag-chip--suggestion ${className}`.trim()}
          onClick={onClick}
        >
          <Icon name={icon || 'plus'} size={11} />
          <span className="bb-tag-chip__label">{label}</span>
        </button>
      </Tooltip>
    );
  }

  if (variant === 'pill' || variant === 'embedded') {
    const isEmbedded = variant === 'embedded';
    const pillNode = (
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
      >
        {icon && <Icon name={icon} size={12} className="bb-tag-chip__icon" />}
        <span className="bb-tag-chip__label">{label}</span>
        {onRemove && (
          <Tooltip content={removeTitle || `Remove ${label}`}>
            <button
              type="button"
              className="bb-tag-chip__pill-rm"
              aria-label={removeTitle || `Remove ${label}`}
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
            >
              <Icon name="close" size={11} />
            </button>
          </Tooltip>
        )}
      </span>
    );
    return title ? <Tooltip content={title}>{pillNode}</Tooltip> : pillNode;
  }

  const safeState = TAG_FILTER_STATES.includes(state) ? state : 'or';

  return (
    <span className={`bb-tag-chip bb-tag-chip--${safeState} ${className}`.trim()}>
      <Tooltip content={title || STATE_TITLE[safeState]}>
        <button
          type="button"
          className="bb-tag-chip__body"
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
      </Tooltip>

      {onRemove && (
        <Tooltip content={removeTitle || 'Remove filter'}>
          <button
            type="button"
            className="bb-tag-chip__remove"
            aria-label={removeTitle || `Remove ${label} filter`}
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
          >
            <Icon name="close" size={12} />
          </button>
        </Tooltip>
      )}
    </span>
  );
}

