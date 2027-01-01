import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { shouldInlineRightToggle } from './topBarGeometry.js';

/** Measures the actual reading track and workspace edge, including asymmetric panes. */
export function useTopBarRightToggle(track, edgeTarget) {
  const [inline, setInline] = useState(true);

  const measure = useCallback(() => {
    if (!track || !edgeTarget) {
      setInline(true);
      return;
    }
    const tokens = getComputedStyle(track);
    setInline(shouldInlineRightToggle({
      trackRight: track.getBoundingClientRect().right,
      edgeRight: edgeTarget.getBoundingClientRect().right,
      toggleWidth: parseFloat(tokens.getPropertyValue('--bb-topbar-toggle-size')),
      gap: parseFloat(tokens.getPropertyValue('--bb-topbar-action-gap')),
    }));
  }, [track, edgeTarget]);

  // Pane movement can change the edge position without changing either element's size.
  useLayoutEffect(measure);

  useEffect(() => {
    if (!track || !edgeTarget) return undefined;
    let frame = null;
    const observer = new ResizeObserver(() => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        measure();
      });
    });
    observer.observe(track);
    observer.observe(edgeTarget);
    return () => {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [track, edgeTarget, measure]);

  return inline;
}