import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isTabCountOverflowing } from './tabCountGeometry.js';

export function useTabCountVisibility(enabled, hasCount) {
  const tabRef = useRef(null);
  const countRef = useRef(null);
  const [overflowing, setOverflowing] = useState(false);
  const measure = useCallback(() => {
    const tab = tabRef.current;
    const count = countRef.current;
    if (!enabled || !tab || !count) return;
    const tabRect = tab.getBoundingClientRect();
    const countRect = count.getBoundingClientRect();
    const styles = getComputedStyle(tab);
    setOverflowing(isTabCountOverflowing({
      countLeft: countRect.left,
      countRight: countRect.right,
      tabLeft: tabRect.left,
      tabRight: tabRect.right,
      paddingLeft: parseFloat(styles.paddingLeft) || 0,
      paddingRight: parseFloat(styles.paddingRight) || 0,
    }));
  }, [enabled]);

  useLayoutEffect(measure);
  useEffect(() => {
    if (!enabled || !hasCount || !tabRef.current || !countRef.current) return undefined;
    let frame = null;
    const observer = new ResizeObserver(() => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        measure();
      });
    });
    observer.observe(tabRef.current);
    observer.observe(countRef.current);
    return () => {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [enabled, hasCount, measure]);

  return { tabRef, countRef, countHidden: enabled && overflowing };
}