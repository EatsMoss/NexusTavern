import React from 'react';
import { SettingsIcon } from './SettingsIcon.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { SectionHeading } from '../SectionHeading/SectionHeading.jsx';
import './SettingsCard.css';
import { getSettingsRowIcon } from './settingsRowIcons.js';

export { SettingsExpander, SettingsSubRow } from './SettingsExpander.jsx';

/**
 * M3 Tonal Settings Section Group.
 * - `surface="container"` (default): renders children inside a unified rounded M3 tonal container
 *   with crisp 1px dividers between rows.
 * - `surface="plain"`: renders children directly below the section header (for multi-card grids).
 * - `padded`: adds comfortable inner padding when placing non-row content inside the container.
 */
export function SettingsGroup({
  title,
  badge = null,
  description = '',
  icon = '',
  actions = null,
  surface = 'container', // 'container' | 'plain'
  padded = false,
  spacing = 'settings', // 'settings' | 'compact' (no icon/disclosure columns)
  children,
  className = '',
}) {
  return (
    <section
      className={[
        'bb-settings-group',
        surface === 'plain' ? 'bb-settings-group--plain' : 'bb-settings-group--container',
        padded ? 'bb-settings-group--padded' : '',
        spacing === 'compact' ? 'bb-settings-spacing--compact' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {(title || description || actions) && (
        <header className="bb-settings-group__head">
          <div className="bb-settings-group__title-block">
            {title && <SectionHeading title={title} icon={icon || false}>{badge}</SectionHeading>}
            {description && <span className="bb-settings-group__desc">{description}</span>}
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
  icon,
  title,
  description = '',
  badge = null,
  tooltip = null,
  control = null,
  checked,
  onToggle,
  disabled = false,
  wrapNarrow = false,
  spacing = 'settings', // 'settings' | 'compact' (no leading icon)
  onClick,
  children = null,
  className = '',
}) {
  const hasToggle = typeof checked === 'boolean' && typeof onToggle === 'function';
  icon = icon ?? getSettingsRowIcon(title);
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
        spacing === 'compact' ? 'bb-settings-spacing--compact' : '',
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
              <SettingsIcon name={icon} className="bb-settings-card__icon" />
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
