import React from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import './ModuleNavCard.css';

const BADGE_TONE_TO_VARIANT = {
  active: 'tonal',
  tonal: 'tonal',
  saved: 'saved',
  warning: 'warning',
  danger: 'danger',
  outlined: 'outlined',
  neutral: 'neutral',
};

/**
 * Reusable M3 Two-Line Module Navigation Card Molecule.
 * Displays an icon badge, title, live status/subtitle, optional quick Switch
 * (click-isolated from navigation), and a trailing navigation chevron.
 * Reused across the Plugins hub and mobile Workspace navigation lists.
 */
export function ModuleNavCard({
  icon = 'puzzle',
  title,
  subtitle = '',
  badge = null,
  badgeTone = 'neutral', // 'neutral' | 'active' | 'saved' | 'warning' | 'danger'
  toggleChecked,
  onToggleChange,
  toggleTitle = '',
  toggleDisabled = false,
  toggleBusy = false,
  ariaLabel,
  onClick,
  disabled = false,
  className = '',
}) {
  const hasToggle = typeof toggleChecked === 'boolean' && typeof onToggleChange === 'function';
  const resolvedBadgeVariant = BADGE_TONE_TO_VARIANT[badgeTone] || 'neutral';

  const handleKeyDown = (e) => {
    if (disabled) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onClick?.();
    }
  };

  return (
    <Tooltip content={subtitle} placement="top">
    <div
      role="button"
      aria-label={ariaLabel}
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      className={[
        'bb-module-nav-card',
        disabled ? 'is-disabled' : '',
        hasToggle && !toggleChecked ? 'is-inactive' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={(event) => {
        if (!disabled) onClick?.(event);
      }}
      onKeyDown={handleKeyDown}
    >
      <span className="bb-module-nav-card__icon" aria-hidden="true">
        <Icon name={icon} size={18} />
      </span>

      <div className="bb-module-nav-card__body">
        <div className="bb-module-nav-card__title-row">
          <span className="bb-module-nav-card__title">{title}</span>
          {badge && (
            <Badge
              variant={resolvedBadgeVariant}
              size="xs"
              mono
              className="bb-module-nav-card__badge"
            >
              {badge}
            </Badge>
          )}
        </div>
        {subtitle && (
          <div className="bb-module-nav-card__subtitle">{subtitle}</div>
        )}
      </div>

      <div
        className="bb-module-nav-card__trailing"
        onClick={(e) => {
          if (hasToggle && e.target.closest('.bb-module-nav-card__switch')) {
            e.stopPropagation();
          }
        }}
        onKeyDown={(e) => {
          if (hasToggle && e.target.closest('.bb-module-nav-card__switch')) {
            e.stopPropagation();
          }
        }}
      >
        {hasToggle && (
          <span className="bb-module-nav-card__switch">
            <Switch
              bare
              checked={toggleChecked}
              disabled={disabled || toggleDisabled}
              busy={toggleBusy}
              title={toggleTitle || `Toggle ${title}`}
              onChange={(val) => onToggleChange(val)}
            />
          </span>
        )}
        <Icon
          name="chevronRight"
          size={18}
          className="bb-module-nav-card__chevron"
        />
      </div>
    </div>
    </Tooltip>
  );
}
