import React from 'react';
import { PluginButtons } from '../../molecules/PluginButtons/PluginButtons.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { BrandLogo } from '../../atoms/BrandLogo/BrandLogo.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { AmbientSurfaceLight } from '../../atoms/AmbientStageLights/AmbientSurfaceLight.jsx';
import './NavigationRail.css';

export function NavigationRail({
  items = [],
  bottomItems = [],
  activeId = '',
  onSelect,
  brandActive = false,
  onSelectBrand,
  brandLabel = 'NexusTavern Assistant',
  ariaLabel = 'Workspace navigation',
}) {
  const renderItem = (item, compact = false) => (
    <Tooltip key={item.id} content={compact ? item.label : null}>
      <button
        type="button"
        className={`bb-navigation-rail__item${compact ? ' bb-navigation-rail__item--compact' : ''}${item.id === activeId ? ' is-active' : ''}`}
        aria-label={compact ? item.label : undefined}
        aria-current={item.id === activeId ? 'page' : undefined}
        disabled={item.disabled}
        onClick={() => onSelect?.(item.id)}
      >
        <span className="bb-navigation-rail__indicator"><Icon name={item.icon} size={compact ? 20 : 24} /></span>
        {!compact && <span className="bb-navigation-rail__label">{item.label}</span>}
      </button>
    </Tooltip>
  );
  return (
    <nav className="bb-navigation-rail" aria-label={ariaLabel}>
      <AmbientSurfaceLight />
      {onSelectBrand && (
        <div className="bb-navigation-rail__brand">
          <Tooltip content={brandLabel}>
            <button
              type="button"
              className={`bb-navigation-rail__brand-btn${brandActive ? ' is-active' : ''}`}
              aria-label={brandLabel}
              aria-current={brandActive ? 'page' : undefined}
              onClick={onSelectBrand}
            >
              <BrandLogo size={26} tone="on-surface" />
            </button>
          </Tooltip>
        </div>
      )}
      <OverlayScrollArea className="bb-navigation-rail__scroll" viewportClassName="bb-navigation-rail__items">
        {items.map((item) => renderItem(item))}
        <PluginButtons location="navigation.rail" presentation="rail" />
      </OverlayScrollArea>
      {bottomItems.length > 0 && <div className="bb-navigation-rail__bottom">{bottomItems.map((item) => renderItem(item, true))}</div>}
    </nav>
  );
}