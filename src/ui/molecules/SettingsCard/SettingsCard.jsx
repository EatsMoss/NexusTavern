import React from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import './SettingsCard.css';

export { SettingsExpander, SettingsSubRow } from './SettingsExpander.jsx';

/**
 * M3 + Windows 11 Settings Section Group.
 */
export function SettingsGroup({
  title,
  icon = '',
  actions = null,
  children,
  className = '',
}) {
  return (
    <section className={`bb-settings-group ${className}`.trim()}>
      {(title || actions) && (
        <header className="bb-settings-group__head">
          <div className="bb-settings-group__label-wrap">
            {icon && <Icon name={icon} size={14} className="bb-settings-group__icon" />}
            {title && <span className="bb-settings-group__label">{title}</span>}
          </div>
          {actions && <div className="bb-settings-group__actions">{actions}</div>}
        </header>
      )}
      <div className="bb-settings-group__stack">{children}</div>
    </section>
  );
}

/**
 * M3 + Windows 11 Settings Row Card Molecule.
 */
export function SettingsCard({
  icon = '',
  title,
  description = '',
  badge = null,
  tooltip = null,
  control = null,
  checked,
  onToggle,
  disabled = false,
  wrapNarrow = false,
  onClick,
  children = null,
  className = '',
}) {
  const hasToggle = typeof checked === 'boolean' && typeof onToggle === 'function';
  const isInteractive = !disabled && (hasToggle || typeof onClick === 'function');
  const hasHeader = Boolean(title || description || icon || control || hasToggle);

  const handleRowActivate = () => {
    if (disabled) return;
    if (hasToggle) {
      onToggle(!checked);
    } else {
      onClick?.();
    }
  };

  const handleKeyDown = (e) => {
    if (!isInteractive) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleRowActivate();
    }
  };

  return (
    <div
      role={isInteractive && !children ? 'button' : undefined}
      tabIndex={isInteractive && !children ? 0 : undefined}
      aria-disabled={disabled || undefined}
      onClick={isInteractive && !children ? handleRowActivate : undefined}
      onKeyDown={isInteractive && !children ? handleKeyDown : undefined}
      className={[
        'bb-settings-card',
        isInteractive && !children ? 'bb-settings-card--interactive' : '',
        hasToggle && !checked ? 'is-inactive' : '',
        disabled ? 'is-disabled' : '',
        wrapNarrow ? 'bb-settings-card--wrap-narrow' : '',
        !hasHeader ? 'bb-settings-card--body-only' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {hasHeader && (
        <div
          role={isInteractive && children ? 'button' : undefined}
          tabIndex={isInteractive && children ? 0 : undefined}
          onClick={isInteractive && children ? handleRowActivate : undefined}
          onKeyDown={isInteractive && children ? handleKeyDown : undefined}
          className={[
            'bb-settings-card__row',
            isInteractive && children ? 'bb-settings-card--interactive' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          <div className="bb-settings-card__lead">
            {icon && (
              <span className="bb-settings-card__icon" aria-hidden="true">
                <Icon name={icon} size={17} />
              </span>
            )}
            <div className="bb-settings-card__copy">
              {(title || badge || tooltip) && (
                <div className="bb-settings-card__title-row">
                  {title && <span className="bb-settings-card__title">{title}</span>}
                  {badge}
                  {tooltip && (
                    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                      {tooltip}
                    </span>
                  )}
                </div>
              )}
              {description && <span className="bb-settings-card__desc">{description}</span>}
            </div>
          </div>

          {(control || hasToggle) && (
            <div
              className="bb-settings-card__trailing"
              onClick={(e) => {
                if (!hasToggle) e.stopPropagation();
              }}
              onKeyDown={(e) => {
                if (!hasToggle) e.stopPropagation();
              }}
            >
              {control && <div className="bb-settings-card__control-wrap">{control}</div>}
              {hasToggle && (
                <Switch
                  bare
                  checked={checked}
                  disabled={disabled}
                  title={typeof title === 'string' ? title : undefined}
                  onChange={onToggle}
                />
              )}
            </div>
          )}
        </div>
      )}

      {children && <div className="bb-settings-card__body">{children}</div>}
    </div>
  );
}
