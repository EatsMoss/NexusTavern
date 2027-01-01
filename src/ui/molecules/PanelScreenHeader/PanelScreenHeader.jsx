import React from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Divider } from '../../atoms/Divider/Divider.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import './PanelScreenHeader.css';

/**
 * Reusable M3 Page and Sub-Screen Header Molecule (`← Plugins`, `← Selected`, etc.).
 * Provides a consistent back button, screen title, optional status badge/subtitle,
 * and trailing contextual actions slot for focused sub-screens inside side tomes
 * or mobile sheets.
 */
export function PanelScreenHeader({
  title,
  subtitle = '',
  icon = '',
  leadingVisual = null,
  badge = null,
  count = null,
  backLabel = 'Back',
  onBack,
  hideBackButton = false,
  actions = null,
  variant = 'subscreen',
  fullBleed = false,
  className = '',
}) {
  return (
    <>
      <header className={`bb-panel-screen-header bb-panel-screen-header--${variant} ${className}`.trim()}>
        <div className="bb-panel-screen-header__left">
          {onBack && !hideBackButton && (
            <Button
              variant="b2"
              size="sm"
              icon="arrowLeft"
              title={backLabel}
              aria-label={backLabel}
              className="bb-panel-screen-header__back"
              onClick={onBack}
            />
          )}
          {leadingVisual}
          <div className="bb-panel-screen-header__titles">
            <div className="bb-panel-screen-header__title-row">
              {icon && (
                <Icon
                  name={icon}
                  size={16}
                  className="bb-panel-screen-header__icon"
                />
              )}
              <h3 className="bb-panel-screen-header__title">{title}</h3>
              {count !== null && <Badge counter size="sm" mono title={`Total: ${count}`}>{count}</Badge>}
              {badge && <span className="bb-panel-screen-header__badge">{badge}</span>}
            </div>
            {subtitle && (
              <div className="bb-panel-screen-header__subtitle">{subtitle}</div>
            )}
          </div>
        </div>

        {actions && (
          <div className="bb-panel-screen-header__actions">{actions}</div>
        )}
      </header>
      {fullBleed && <Divider fullBleed />}
    </>
  );
}
