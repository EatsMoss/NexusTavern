import React from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { SafeImage } from '@ui/atoms/SafeImage/SafeImage.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';

function computeInitials(name = '') {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ME';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function NavigationDrawerHeader({
  profile = null,
  showCloseButton = true,
  closeOnSelect = true,
  inline = false,
  onClose,
}) {
  if (!profile) return null;

  const {
    name = 'User',
    subtitle = 'Active Persona',
    avatarUrl = '',
    avatarInitials = '',
    badge = '',
    onClick: onProfileClick,
    secondaryLabel = '',
    secondaryIcon = 'plug',
    secondaryDotTone = '',
    onSecondaryClick,
  } = profile;

  const initials = avatarInitials || computeInitials(name);
  const isClickableProfile = typeof onProfileClick === 'function';
  const isClickableSecondary = typeof onSecondaryClick === 'function';

  const identityContent = (
    <>
      <span className="bb-nav-drawer__avatar">
        {avatarUrl ? (
          <SafeImage portrait
            src={avatarUrl}
            alt={name}
            className="bb-nav-drawer__avatar-img"
            fallback={<span className="bb-nav-drawer__avatar-initials">{initials}</span>}
          />
        ) : (
          <span className="bb-nav-drawer__avatar-initials">{initials}</span>
        )}
      </span>

      <span className="bb-nav-drawer__profile-text">
        <span className="bb-nav-drawer__profile-title-row">
          <span className="bb-nav-drawer__profile-name">{name}</span>
          {badge && <span className="bb-nav-drawer__profile-badge">{badge}</span>}
        </span>
        {subtitle && <span className="bb-nav-drawer__profile-sub">{subtitle}</span>}
      </span>
    </>
  );

  return (
    <header className="bb-nav-drawer__header">
      <div className="bb-nav-drawer__header-top">
        {isClickableProfile ? (
          <button
            type="button"
            className="bb-nav-drawer__profile-btn"
            onClick={() => {
              onProfileClick();
              if (closeOnSelect && !inline) onClose?.();
            }}
          >
            {identityContent}
          </button>
        ) : (
          <div className="bb-nav-drawer__profile-static">{identityContent}</div>
        )}

        {showCloseButton && onClose && !inline && (
          <Tooltip content="Close menu">
            <button
              type="button"
              className="bb-nav-drawer__close-btn"
              aria-label="Close navigation menu"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
            >
              <Icon name="close" size={18} />
            </button>
          </Tooltip>
        )}
      </div>

      {secondaryLabel &&
        (isClickableSecondary ? (
          <button
            type="button"
            className="bb-nav-drawer__model-pill"
            onClick={() => {
              onSecondaryClick();
              if (closeOnSelect && !inline) onClose?.();
            }}
          >
            {secondaryDotTone ? (
              <span
                className={`bb-nav-drawer__status-dot bb-nav-drawer__status-dot--${secondaryDotTone}`}
                aria-hidden="true"
              />
            ) : (
              <Icon name={secondaryIcon} size={14} className="bb-nav-drawer__model-pill-icon" />
            )}
            <span className="bb-nav-drawer__model-pill-text">{secondaryLabel}</span>
            <Icon name="chevronDown" size={14} className="bb-nav-drawer__model-pill-chevron" />
          </button>
        ) : (
          <div className="bb-nav-drawer__model-pill is-static">
            {secondaryDotTone ? (
              <span
                className={`bb-nav-drawer__status-dot bb-nav-drawer__status-dot--${secondaryDotTone}`}
                aria-hidden="true"
              />
            ) : (
              <Icon name={secondaryIcon} size={14} className="bb-nav-drawer__model-pill-icon" />
            )}
            <span className="bb-nav-drawer__model-pill-text">{secondaryLabel}</span>
          </div>
        ))}
    </header>
  );
}
