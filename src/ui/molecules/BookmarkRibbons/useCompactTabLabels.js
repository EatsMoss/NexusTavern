import { useLayoutEffect, useRef, useState } from 'react';
import { getCompactTabsWidth } from './compactTabGeometry.js';

/** Collapse compact tabs only when their complete labelled row cannot fit. */
export function useCompactTabLabels(enabled) {
  const containerRef = useRef(null);
  const [labelsHidden, setLabelsHidden] = useState(false);

  useLayoutEffect(() => {
    const root = containerRef.current;
    const track = root?.matches('[role="tablist"]') ? root : root?.querySelector('[role="tablist"]');
    if (!enabled || !track) return undefined;

    const tabs = Array.from(track.querySelectorAll('.bb-m3-tab'));
    const width = (element) => element?.getBoundingClientRect().width || 0;
    const measure = () => {
      const trackStyle = getComputedStyle(track);
      const naturalWidth = getCompactTabsWidth(tabs.map((tab) => {
        const style = getComputedStyle(tab);
        const content = tab.querySelector('.bb-m3-tab__content');
        const wrapper = tab.closest('.bb-m3-tab-with-action');
        return {
          padding: (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0),
          iconWidth: width(tab.querySelector('.bb-m3-tab__icon')),
          labelWidth: width(tab.querySelector('.bb-m3-tab__title')),
          countWidth: width(tab.querySelector('.bb-m3-tab__count')),
          contentGap: parseFloat(getComputedStyle(content).columnGap) || 0,
          actionWidth: width(wrapper?.querySelector('.bb-m3-tab__action')),
        };
      }), parseFloat(trackStyle.columnGap) || 0);
      const availableWidth = track.clientWidth - (parseFloat(trackStyle.paddingLeft) || 0)
        - (parseFloat(trackStyle.paddingRight) || 0);
      setLabelsHidden(naturalWidth > availableWidth + 0.5);
    };

    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(track);
    for (const element of track.querySelectorAll('.bb-m3-tab__title, .bb-m3-tab__icon, .bb-m3-tab__count, .bb-m3-tab__action')) {
      observer?.observe(element);
    }
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  });

  return { containerRef, labelsHidden: enabled && labelsHidden };
}