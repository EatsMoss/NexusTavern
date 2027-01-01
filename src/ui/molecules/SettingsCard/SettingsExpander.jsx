import React, { useState } from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { SectionHeading } from '../SectionHeading/SectionHeading.jsx';
import { getSettingsRowIcon } from './settingsRowIcons.js';
import { SettingsIcon } from './SettingsIcon.jsx';

export function SettingsExpander({
  icon,
  title,
  description = '',
  badge = null,
  tooltip = null,
  actions = null,
  checked,
  onToggle,
  defaultOpen = false,
  forceOpen = false,
  disabled = false,
  paddedContent = false,
  sectionHeading = false,
  spacing = 'settings', // 'settings' | 'compact' (no icon/disclosure columns)
  children,
  className = '',
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const resolvedIcon = icon ?? getSettingsRowIcon(title);
  const hasToggle = typeof checked === 'boolean' && typeof onToggle === 'function';
  const canExpand = !disabled && (!hasToggle || checked);
  const effectiveOpen = canExpand && (forceOpen || isOpen);
  const isHeaderInteractive = !disabled && (!forceOpen || (hasToggle && !checked));

  const handleToggleOpen = () => {
    if (disabled) return;
    if (hasToggle && !checked) {
      onToggle(true);
      setIsOpen(true);
      return;
    }
    if (forceOpen) return;
    setIsOpen((prev) => !prev);
  };

  const handleHeaderKeyDown = (e) => {
    if (disabled) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleToggleOpen();
    }
  };

  return (
    <div
      className={[
        'bb-settings-expander',
        effectiveOpen ? 'is-open' : '',
        hasToggle && !checked ? 'is-inactive' : '',
        disabled ? 'is-disabled' : '',
        spacing === 'compact' ? 'bb-settings-spacing--compact' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div
        role={isHeaderInteractive ? 'button' : undefined}
        tabIndex={isHeaderInteractive ? 0 : undefined}
        aria-expanded={isHeaderInteractive ? effectiveOpen : undefined}
        onClick={isHeaderInteractive ? handleToggleOpen : undefined}
        onKeyDown={isHeaderInteractive ? handleHeaderKeyDown : undefined}
        className={`bb-settings-expander__header ${disabled ? 'is-disabled' : ''}`.trim()}
      >
        <div className="bb-settings-card__lead">
          {resolvedIcon && !sectionHeading && (
            <SettingsIcon name={resolvedIcon} className="bb-settings-card__icon" />
          )}
          <div className="bb-settings-card__copy">
            {(title || badge || tooltip) && (
              <div className="bb-settings-card__title-row">
                {title && (sectionHeading
                  ? <SectionHeading title={title} icon={resolvedIcon} />
                  : <span className="bb-settings-card__title">{title}</span>)}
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

        <div className="bb-settings-card__trailing">
          {actions && (
            <div
              className="bb-settings-card__control-wrap"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
            >
              {actions}
            </div>
          )}
          {hasToggle && (
            <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
              <Switch
                bare
                checked={checked}
                disabled={disabled}
                title={typeof title === 'string' ? `Toggle ${title}` : undefined}
                onChange={(nextVal) => {
                  onToggle(nextVal);
                  setIsOpen(Boolean(nextVal));
                }}
              />
            </span>
          )}
          {canExpand && !forceOpen && (
            <Icon name="chevronDown" size={18} className="bb-settings-expander__chevron" />
          )}
        </div>
      </div>

      {effectiveOpen && (
        <div className="bb-settings-expander__body">
          {paddedContent ? <div className="bb-settings-expander__content">{children}</div> : children}
        </div>
      )}
    </div>
  );
}

export function SettingsSubRow({
  icon,
  title,
  description = '',
  badge = null,
  tooltip = null,
  control = null,
  checked,
  onToggle,
  disabled = false,
  children = null,
  className = '',
}) {
  const hasToggle = typeof checked === 'boolean' && typeof onToggle === 'function';
  icon = icon ?? getSettingsRowIcon(title);
  const isInteractive = !disabled && hasToggle && !children;

  const handleRowClick = () => {
    if (!isInteractive) return;
    onToggle(!checked);
  };

  return (
    <div
      role={isInteractive ? 'button' : undefined}
      tabIndex={isInteractive ? 0 : undefined}
      onClick={isInteractive ? handleRowClick : undefined}
      onKeyDown={
        isInteractive
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleRowClick();
              }
            }
          : undefined
      }
      className={[
        'bb-settings-subrow',
        isInteractive ? 'bb-settings-subrow--interactive' : '',
        disabled ? 'is-disabled' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {(title || description || icon || control || hasToggle) && (
        <div className="bb-settings-subrow__top">
          <div className="bb-settings-subrow__lead">
            {icon && <SettingsIcon name={icon} className="bb-settings-subrow__icon" />}
            <div className="bb-settings-card__copy">
              {(title || badge || tooltip) && (
                <div className="bb-settings-card__title-row">
                  {title && <span className="bb-settings-card__title">{title}</span>}
                  {badge}
                  {tooltip}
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

      {children && <div className="bb-settings-subrow__body">{children}</div>}
    </div>
  );
}
