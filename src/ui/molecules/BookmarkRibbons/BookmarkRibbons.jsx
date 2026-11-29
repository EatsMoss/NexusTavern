import React from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import './BookmarkRibbons.css';

/**
 * BookmarkRibbons — Modern M3 Primary & Secondary Tabs with Bottom Active Underline
 *
 * `variant`:
 *  - `'primary'` (default): Tome top navigation tabs (icon + title).
 *  - `'secondary'`: Sheet / panel sub-tabs (compact label-focused tabs, matching Selected Character).
 *
 * Tabs may carry `disabled` and `disabledReason`; a disabled tab stays visible
 * but cannot be activated, and `title` explains why it is unavailable.
 */
export function BookmarkRibbons({
  tabs = [],
  activeId,
  onChange,
  variant = 'primary',
  className = '',
}) {
  const variantClass = variant === 'secondary' ? 'bb-m3-tabs--secondary' : '';
  return (
    <nav className={`bb-m3-tabs ${variantClass} ${className}`.trim()} role="tablist">
      {tabs.map((tab) => {
        const isActive = tab.id === activeId;
        const isDisabled = Boolean(tab.disabled);
        const tipContent = isDisabled ? tab.disabledReason : tab.title;
        return (
          <Tooltip key={tab.id} content={tipContent}>
            <button
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-disabled={isDisabled || undefined}
              tabIndex={isDisabled ? -1 : undefined}
              onClick={() => {
                if (!isDisabled) onChange?.(tab.id);
              }}
              className={`bb-m3-tab ${isActive ? 'bb-m3-tab--active' : ''} ${
                isDisabled ? 'bb-m3-tab--disabled' : ''
              }`.trim()}
            >
              {tab.icon && (
                <span className="bb-m3-tab__icon">
                  <Icon name={tab.icon} size={18} />
                </span>
              )}
              <span className="bb-m3-tab__title">{tab.label}</span>
            </button>
          </Tooltip>
        );
      })}
    </nav>
  );
}


