import React from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { KebabMenu } from '../KebabMenu/KebabMenu.jsx';
import './CollapsibleTreeGroup.css';

export function CollapsibleTreeEmptySlot({ children, plain = false, className = '', style = {} }) {
  return (
    <div
      className={['bb-tree-group__empty', plain ? 'is-plain' : '', className]
        .filter(Boolean)
        .join(' ')}
      style={style}
    >
      {children}
    </div>
  );
}

/**
 * CollapsibleTreeGroup — Reusable Material You (M3) Molecule for hierarchical
 * Level-1 Groups/Sections and Level-2 Nested Folders matching PromptManager's
 * framed tonal containers, grip handles, drop-target highlight & dashed slot.
 *
 * Passing `onSelect` turns the header into a target row (e.g. selecting a Model Group as the
 * active generation target): a header click selects, while the chevron keeps expanding. Without
 * `onSelect` the header only toggles open state, exactly as before.
 *
 * `indicator` renders a caller-owned marker in front of the lead content (the model picker puts a
 * circular selection ring there). Pass null to omit both the marker and its slot.
 */
export function CollapsibleTreeGroup({
  variant = 'folder', // 'section' | 'folder'
  level = 1, // 1 | 2
  title = '',
  subtitle = '',
  icon,
  indicator = null,
  count = null,
  metaLabel = '',
  open = true,
  forceOpen = false,
  enabled = null, // boolean | null
  enableTooltip = 'Toggle all items in group',
  controlsDisabled = false,
  selected = false,
  onSelect = null,
  selectTooltip = 'Select this group',
  titleSlot = null,
  draggable = false,
  dragTooltip = 'Drag to reorder',
  dropTarget = false,
  forbiddenTarget = false,
  isGhost = false,
  isHovered = false,
  dropIndicator = null, // { top: number, height: number } | null
  headerActions = null,
  kebabItems = [],
  kebabTitle,
  headerRef = null,
  bodyRef = null,
  suppressToggleRef = null,
  onHeaderPointerDown,
  onToggleOpen,
  onToggleEnabled,
  children,
  className = '',
}) {
  const effectiveOpen = isGhost ? false : forceOpen || open;
  const resolvedIcon = icon || (variant === 'section' ? 'bookmark' : 'folder');
  const hasKebab = !isGhost && Array.isArray(kebabItems) && kebabItems.length > 0;
  const isLevel2 = Number(level) >= 2;
  const canSelect = typeof onSelect === 'function';

  const handleHeaderClick = (e) => {
    if (forceOpen || isGhost) return;
    if (suppressToggleRef?.current) return;
    if (e.target.closest('[data-bb-nodrag], .bb-tree-group__controls, .bb-kebab-menu')) return;
    // A selectable group turns its header into a target row: clicking selects the group while
    // the chevron keeps owning expand/collapse, so both actions stay reachable.
    if (canSelect) {
      onSelect();
      return;
    }
    onToggleOpen?.(!open);
  };

  const handleKeyDown = (e) => {
    if (forceOpen || isGhost || e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (canSelect) onSelect();
      else onToggleOpen?.(!open);
    }
  };

  return (
    <div
      className={[
        'bb-tree-group',
        `bb-tree-group--${variant}`,
        isLevel2 ? 'is-level-2' : '',
        effectiveOpen ? 'is-open' : 'is-collapsed',
        selected ? 'is-selected' : '',
        enabled === false ? 'is-muted' : '',
        dropTarget ? 'is-drop-target' : '',
        forbiddenTarget ? 'is-forbidden-target' : '',
        isGhost ? 'is-ghost' : '',
        isHovered ? 'is-hovered' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Tooltip content={canSelect ? selectTooltip : undefined}>
        <div
          ref={headerRef}
          role={forceOpen || isGhost ? undefined : 'button'}
          tabIndex={forceOpen || isGhost ? undefined : 0}
          aria-expanded={forceOpen || isGhost ? undefined : effectiveOpen}
          aria-pressed={canSelect ? selected : undefined}
          className="bb-tree-group__header"
          onPointerDown={onHeaderPointerDown}
          onClick={handleHeaderClick}
          onKeyDown={handleKeyDown}
        >
        {draggable && (
          <Tooltip content={dragTooltip}>
            <span
              className="bb-tree-group__grip"
              data-bb-drag-handle="true"
              aria-hidden="true"
            >
              <Icon name="gripVertical" size={15} />
            </span>
          </Tooltip>
        )}

        {!isGhost && !forceOpen && (
          <button
            type="button"
            tabIndex={-1}
            data-bb-nodrag="1"
            aria-label={effectiveOpen ? `Collapse ${title}` : `Expand ${title}`}
            className="bb-tree-group__collapse-btn"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (!isGhost && !suppressToggleRef?.current) {
                onToggleOpen?.(!open);
              }
            }}
          >
            <Icon
              name="chevronDown"
              size={14}
              className={`bb-tree-group__chevron ${!effectiveOpen ? 'is-collapsed' : ''}`.trim()}
            />
          </button>
        )}

        {indicator && <span className="bb-tree-group__indicator">{indicator}</span>}

        <div className="bb-tree-group__lead">
          <span className="bb-tree-group__icon" aria-hidden="true">
            <Icon name={resolvedIcon} size={variant === 'section' ? 14 : 13} />
          </span>
          <div className="bb-tree-group__titles">
            <div className="bb-tree-group__title-row">
              {titleSlot || <span className="bb-tree-group__title">{title}</span>}
              {count !== null && count !== undefined && (
                <Badge counter size="xs" variant="tonal" mono>
                  {count}
                </Badge>
              )}
              {metaLabel && <span className="bb-tree-group__meta">{metaLabel}</span>}
            </div>
            {subtitle && <span className="bb-tree-group__subtitle">{subtitle}</span>}
          </div>
        </div>

        {!isGhost && (
          <div
            className="bb-tree-group__controls"
            data-bb-nodrag="1"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {headerActions}
            {hasKebab && (
              <KebabMenu
                size="sm"
                disabled={controlsDisabled}
                title={kebabTitle || title}
                items={kebabItems}
              />
            )}
            {typeof enabled === 'boolean' && typeof onToggleEnabled === 'function' && (
              <span className="bb-tree-group__switch-cell">
                <Switch
                  bare
                  size="sm"
                  checked={enabled}
                  disabled={controlsDisabled}
                  busy={controlsDisabled}
                  title={enableTooltip}
                  onChange={(val) => onToggleEnabled(val)}
                />
              </span>
            )}
          </div>
        )}
        </div>
      </Tooltip>

      {effectiveOpen && (
        <div ref={bodyRef} className="bb-tree-group__body">
          {dropIndicator && (
            <div
              className="bb-tree-group__drop-indicator"
              style={{
                top: `${Math.round(dropIndicator.top)}px`,
                height: `${Math.round(dropIndicator.height)}px`,
              }}
            />
          )}
          {children}
        </div>
      )}
    </div>
  );
}
