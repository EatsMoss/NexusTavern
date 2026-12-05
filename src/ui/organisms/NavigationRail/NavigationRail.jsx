import React from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import './NavigationRail.css';

export function NavigationRail({ items = [], bottomItems = [], activeId = '', onSelect, ariaLabel = 'Workspace navigation' }) {
  const renderItem = (item) => (
    <button
      key={item.id}
      type="button"
      className={`bb-navigation-rail__item${item.id === activeId ? ' is-active' : ''}`}
      aria-current={item.id === activeId ? 'page' : undefined}
      disabled={item.disabled}
      onClick={() => onSelect?.(item.id)}
    >
      <span className="bb-navigation-rail__indicator"><Icon name={item.icon} size={24} /></span>
      <span className="bb-navigation-rail__label">{item.label}</span>
    </button>
  );
  return (
    <nav className="bb-navigation-rail" aria-label={ariaLabel}>
      <OverlayScrollArea className="bb-navigation-rail__scroll" viewportClassName="bb-navigation-rail__items">
        {items.map(renderItem)}
      </OverlayScrollArea>
      {bottomItems.length > 0 && <div className="bb-navigation-rail__bottom">{bottomItems.map(renderItem)}</div>}
    </nav>
  );
}