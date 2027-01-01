import React, { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import { ToggleGroup } from '../ToggleGroup/ToggleGroup.jsx';
import { KebabMenu } from '../KebabMenu/KebabMenu.jsx';
import { visibleSortActionCount } from './sortToolbarGeometry.js';
import { useViewport } from '@core/hooks/useViewport.js';
import './SortDisplayToolbar.css';

/** Responsive sort actions with measured overflow and an icon-only display selector. */
export function SortDisplayToolbar({ options = [], layoutMode = 'grid', onLayoutChange, showDisplay = true }) {
  const { isMobile } = useViewport();
  const rootRef = useRef(null);
  const displayRef = useRef(null);
  const buttonRefs = useRef([]);
  const [visibleCount, setVisibleCount] = useState(options.length);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const measure = () => {
      const available = root.clientWidth;
      const widths = options.map((_, index) => buttonRefs.current[index]?.offsetWidth || 0);
      const displayWidth = showDisplay ? (displayRef.current?.offsetWidth || 0) + 6 : 0;
      setVisibleCount(visibleSortActionCount(available, widths, displayWidth));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    buttonRefs.current.forEach((button) => { if (button) observer.observe(button); });
    if (displayRef.current) observer.observe(displayRef.current);
    return () => observer.disconnect();
  }, [options, showDisplay]);

  return (
    <div className={`bb-sort-display-toolbar${isMobile ? '' : ' bb-sort-display-toolbar--compact'}`} ref={rootRef}>
      <div className="bb-sort-display-toolbar__sort" role="group" aria-label="Sort order">
        {options.map((option, index) => (
          <Button
            key={option.id}
            ref={(node) => { buttonRefs.current[index] = node; }}
            variant="b2"
            size="sm"
            active={option.active}
            aria-pressed={Boolean(option.active)}
            icon={option.icon}
            iconSize={isMobile ? 15 : 12}
            title={option.title}
            onClick={option.onClick}
            className={index >= visibleCount ? 'bb-sort-display-toolbar__overflow' : ''}
            aria-hidden={index >= visibleCount || undefined}
            tabIndex={index >= visibleCount ? -1 : undefined}
          >
            {option.label}
          </Button>
        ))}
      </div>
      {visibleCount < options.length && (
        <KebabMenu title="More sort options" items={options.slice(visibleCount)} />
      )}
      {showDisplay && (
        <div ref={displayRef} className="bb-sort-display-toolbar__display">
          <ToggleGroup
            size={isMobile ? 'sm' : 'xs'}
            title="Display mode"
            value={layoutMode}
            onChange={onLayoutChange}
            options={[
              { value: 'grid', icon: 'gridView', title: 'Cards grid' },
              { value: 'list', icon: 'bars', title: 'Compact list' },
            ]}
          />
        </div>
      )}
    </div>
  );
}