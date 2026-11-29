import React, { useState } from 'react';
import { resolveViewTransitionVariant } from './viewTransitionMath.js';
import './ViewTransitionStage.css';

/**
 * ViewTransitionStage — Pure M3 Shared Axis & Fade-Through View Transition Atom.
 *
 * Animates tab switches (`variant = 'tab'`) and hierarchical sub-screen drill-downs
 * (`'drill-forward'` when `depth` increases, `'drill-back'` when `depth` decreases)
 * using alternating CSS keyframes (`is-phase-a` / `is-phase-b`) so the container DOM
 * node is preserved without forced reflow or lingering resting transforms.
 */
export function ViewTransitionStage({
  viewKey,
  depth = 0,
  mode = 'auto',
  fill = false,
  className = '',
  style,
  children,
}) {
  const normKey = viewKey === undefined || viewKey === null ? '' : String(viewKey);
  const normDepth = Number.isFinite(Number(depth)) ? Number(depth) : 0;

  const [track, setTrack] = useState(() => ({
    key: normKey,
    depth: normDepth,
    variant: 'none',
    phase: 'a',
  }));

  let activeTrack = track;
  if (track.key !== normKey || track.depth !== normDepth) {
    const nextVariant = resolveViewTransitionVariant({
      prevKey: track.key,
      nextKey: normKey,
      prevDepth: track.depth,
      nextDepth: normDepth,
      mode,
    });
    const nextPhase = track.phase === 'a' ? 'b' : 'a';
    activeTrack = {
      key: normKey,
      depth: normDepth,
      variant: nextVariant,
      phase: nextPhase,
    };
    setTrack(activeTrack);
  }

  const classes = [
    'bb-view-transition-stage',
    fill ? 'bb-view-transition-stage--fill' : '',
    activeTrack.variant !== 'none' ? `bb-view-transition-stage--${activeTrack.variant}` : '',
    activeTrack.variant !== 'none' ? `is-phase-${activeTrack.phase}` : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      style={style}
      data-transition-variant={activeTrack.variant}
    >
      {children}
    </div>
  );
}
