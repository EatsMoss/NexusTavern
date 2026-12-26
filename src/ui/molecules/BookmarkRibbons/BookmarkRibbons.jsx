import React from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Badge } from '@ui/atoms/Badge/Badge.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { ChipScrollStrip } from '@ui/molecules/ChipScrollStrip/ChipScrollStrip.jsx';
import { useTabCountVisibility } from './useTabCountVisibility.js';
import { useCompactTabLabels } from './useCompactTabLabels.js';
import './BookmarkRibbons.css';

/**
 * BookmarkRibbons — M3 tabs with an underline or compact active capsule.
 *
 * `variant`:
 *  - `'primary'` (default): Tome top navigation tabs (icon + title).
 *  - `'secondary'`: Sheet / panel sub-tabs (compact label-focused tabs, matching Selected Character).
 *
 * Tabs may carry `disabled` and `disabledReason`; a disabled tab stays visible
 * but cannot be activated, and `title` explains why it is unavailable.
 * Optional counts, highlight state and data attributes support library tabs and drop targets.
 * `hideOverflowCounts` hides non-compact secondary-tab counters when they cannot fit completely.
 * `compact` fits secondary tabs to their content for an inline library toolbar.
 * Compact tabs collapse labels when the complete row cannot fit, retaining counters.
 */
export function BookmarkRibbons({
  tabs = [],
  activeId,
  onChange,
  variant = 'primary',
  scrollable = false,
  hideOverflowCounts = false,
  compact = false,
  fadeBg = 'var(--bb-sheet-bg, var(--md-sys-color-surface-container))',
  ariaLabel,
  className = '',
}) {
  const variantClass = variant === 'secondary' ? 'bb-m3-tabs--secondary' : '';
  const { containerRef, labelsHidden } = useCompactTabLabels(compact && variant === 'secondary');
  const Container = scrollable ? ChipScrollStrip : 'nav';
  const tabsClassName = `bb-m3-tabs ${variantClass} ${scrollable ? 'bb-m3-tabs--scrollable' : ''} ${compact && variant === 'secondary' ? 'bb-m3-tabs--compact' : ''} ${labelsHidden ? 'bb-m3-tabs--icon-only' : ''} ${className}`.trim();
  const containerProps = scrollable
    ? { containerRef, trackClassName: tabsClassName, role: 'tablist', ariaLabel, fadeBg }
    : { ref: containerRef, className: tabsClassName, role: 'tablist', 'aria-label': ariaLabel };
  return (
    <Container {...containerProps}>
      {tabs.map((tab) => (
        <BookmarkRibbonTab
          key={tab.id}
          tab={tab}
          activeId={activeId}
          onChange={onChange}
          variant={variant}
          compact={compact && variant === 'secondary'}
          labelsHidden={labelsHidden && Boolean(tab.icon)}
          hideOverflowCounts={hideOverflowCounts && variant === 'secondary' && !compact}
        />
      ))}
    </Container>
  );
}

function BookmarkRibbonTab({ tab, activeId, onChange, variant, compact, hideOverflowCounts, labelsHidden }) {
  const showCount = Number.isFinite(tab.count) && (compact ? tab.count >= 0 : tab.count > 0);
  const { tabRef, countRef, countHidden } = useTabCountVisibility(hideOverflowCounts, showCount);
  const isActive = tab.id === activeId;
  const isDisabled = Boolean(tab.disabled);
  const tipContent = isDisabled ? tab.disabledReason || tab.label : tab.title || (labelsHidden ? tab.label : undefined);
  const tabButton = (
    <Tooltip content={tipContent}>
      <button
        ref={tabRef}
        type="button"
        role="tab"
        aria-selected={isActive}
        aria-label={labelsHidden ? tab.label : undefined}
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


