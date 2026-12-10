import React from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Badge } from '@ui/atoms/Badge/Badge.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { ChipScrollStrip } from '@ui/molecules/ChipScrollStrip/ChipScrollStrip.jsx';
import { useTabCountVisibility } from './useTabCountVisibility.js';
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
 * Optional counts, highlight state and data attributes support library tabs and drop targets.
 * `hideOverflowCounts` hides each secondary-tab counter when it cannot fit completely.
 */
export function BookmarkRibbons({
  tabs = [],
  activeId,
  onChange,
  variant = 'primary',
  scrollable = false,
  hideOverflowCounts = false,
  ariaLabel,
  className = '',
}) {
  const variantClass = variant === 'secondary' ? 'bb-m3-tabs--secondary' : '';
  const Container = scrollable ? ChipScrollStrip : 'nav';
  const tabsClassName = `bb-m3-tabs ${variantClass} ${scrollable ? 'bb-m3-tabs--scrollable' : ''} ${className}`.trim();
  const containerProps = scrollable
    ? { trackClassName: tabsClassName, role: 'tablist', ariaLabel, fadeBg: 'var(--bb-sheet-bg, var(--md-sys-color-surface-container))' }
    : { className: tabsClassName, role: 'tablist', 'aria-label': ariaLabel };
  return (
    <Container {...containerProps}>
      {tabs.map((tab) => (
        <BookmarkRibbonTab
          key={tab.id}
          tab={tab}
          activeId={activeId}
          onChange={onChange}
          variant={variant}
          hideOverflowCounts={hideOverflowCounts && variant === 'secondary'}
        />
      ))}
    </Container>
  );
}

function BookmarkRibbonTab({ tab, activeId, onChange, variant, hideOverflowCounts }) {
  const showCount = typeof tab.count === 'number' && tab.count > 0;
  const { tabRef, countRef, countHidden } = useTabCountVisibility(hideOverflowCounts, showCount);
  const isActive = tab.id === activeId;
  const isDisabled = Boolean(tab.disabled);
  const tipContent = isDisabled ? tab.disabledReason : tab.title;
  const tabButton = (
    <Tooltip content={tipContent}>
      <button
        ref={tabRef}
        type="button"
        role="tab"
        aria-selected={isActive}
        aria-disabled={isDisabled || undefined}
        tabIndex={isDisabled ? -1 : undefined}
        {...(tab.dataAttrs || {})}
        onClick={() => {
          if (!isDisabled) onChange?.(tab.id);
        }}
        className={`bb-m3-tab ${isActive ? 'bb-m3-tab--active' : ''} ${
          isDisabled ? 'bb-m3-tab--disabled' : ''
        } ${tab.icon ? 'bb-m3-tab--with-icon' : ''} ${tab.highlighted ? 'bb-m3-tab--highlighted' : ''}`.trim()}
      >
        <span className="bb-m3-tab__content">
          {tab.icon && (
            <span className="bb-m3-tab__icon">
              <Icon name={tab.icon} size={variant === 'secondary' ? 16 : 18} />
            </span>
          )}
          {tab.label && <span className="bb-m3-tab__title">{tab.label}</span>}
          {showCount && (
            <Badge counter
              ref={countRef}
              variant="neutral"
              size="sm"
              mono
              aria-hidden={countHidden || undefined}
              className={`bb-m3-tab__count${countHidden ? ' bb-m3-tab__count--hidden' : ''}`}
            >
              {tab.count}
            </Badge>
          )}
        </span>
      </button>
    </Tooltip>
  );
  return tab.trailingAction ? (
    <div className="bb-m3-tab-with-action">
      {tabButton}
      <div className="bb-m3-tab__action">{tab.trailingAction}</div>
    </div>
  ) : tabButton;
}


