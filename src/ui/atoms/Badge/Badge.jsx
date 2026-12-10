import React from 'react';
import { Icon } from '../Icon/Icon.jsx';
import { Tooltip } from '../Tooltip/Tooltip.jsx';
import './Badge.css';

/**
 * Material You (M3) capsule badge atom for version pills, status chips and compact metadata.
 */
export function Badge({
  variant = 'neutral', // 'neutral' | 'tonal' | 'saved' | 'warning' | 'danger' | 'outlined'
  size = 'sm', // 'xs' | 'sm' | 'md'
  mono = false,
  muted = false,
  counter = false,
  icon = null,
  iconSize,
  title,
  tooltip,
  className = '',
  children,
  ...rest
}) {
  const sizeClass =
    size === 'md'
      ? 'bb-m3-badge--md'
      : size === 'xs'
        ? 'bb-m3-badge--xs'
        : 'bb-m3-badge--sm';

  const classes = [
    'bb-m3-badge',
    `bb-m3-badge--${variant}`,
    sizeClass,
    mono ? 'bb-m3-badge--mono' : '',
    muted ? 'bb-m3-badge--muted' : '',
    counter ? 'bb-m3-badge--counter' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const tipContent = tooltip !== undefined ? tooltip : title;

  const badgeNode = (
    <span className={classes} {...rest}>
      {icon && (
        <span className="bb-m3-badge__icon" aria-hidden="true">
          {typeof icon === 'string' ? (
            <Icon name={icon} size={iconSize ?? (size === 'md' ? 13 : size === 'xs' ? 10 : 11)} />
          ) : (
            icon
          )}
        </span>
      )}
      <span className="bb-m3-badge__label">{children}</span>
    </span>
  );

  if (!tipContent) {
    return badgeNode;
  }

  return <Tooltip content={tipContent}>{badgeNode}</Tooltip>;
}
