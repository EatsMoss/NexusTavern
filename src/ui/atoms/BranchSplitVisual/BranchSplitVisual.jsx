import React from 'react';
import './BranchSplitVisual.css';

/**
 * BranchSplitVisual — M3 Tonal Micro-Viewport Atom (`88×54px`, `10px` corner radius)
 * visualizing timeline branching in 3 choreographed beats (~1.15s):
 *  1. Trunk line slides in from the left up to the fork node.
 *  2. Line splits into the continuing straight main timeline (muted) and a new
 *     lower Bezier branch (`--md-sys-color-primary`) with a node popping at its tip.
 *  3. Mini-camera smoothly pans & zooms so the new branch's endpoint settles
 *     at the exact center `(44, 27)` of the frame with a focus ring.
 */
export function BranchSplitVisual({ replayKey = 0, className = '' }) {
  return (
    <span
      className={`bb-branch-visual ${className}`.trim()}
      aria-hidden="true"
    >
      <svg
        key={replayKey}
        viewBox="0 0 88 54"
        width="88"
        height="54"
        fill="none"
        className="bb-branch-visual__svg"
      >
        <g className="bb-branch-visual__camera">
          {/* 1. Incoming timeline trunk */}
          <path
            d="M -16 18 L 28 18"
            pathLength="100"
            className="bb-branch-visual__trunk"
          />

          {/* 2a. Continuing straight main timeline (muted upper path) */}
          <path
            d="M 28 18 L 98 18"
            pathLength="100"
            className="bb-branch-visual__main-line"
          />

          {/* 2b. New lower branch soft glow + crisp Bezier curve */}
          <path
            d="M 28 18 C 40 18, 43 36, 58 36"
            pathLength="100"
            className="bb-branch-visual__branch-glow"
          />
          <path
            d="M 28 18 C 40 18, 43 36, 58 36"
            pathLength="100"
            className="bb-branch-visual__branch-line"
          />

          {/* Fork junction dot */}
          <g transform="translate(28, 18)">
            <circle r="3.1" className="bb-branch-visual__fork-dot" />
          </g>

          {/* 3. Emerging active endpoint dot + focus ring at (58, 36) */}
          <g transform="translate(58, 36)">
            <circle r="5.6" className="bb-branch-visual__focus-pulse" />
            <circle r="10" className="bb-branch-visual__active-halo" />
            <circle r="4.8" className="bb-branch-visual__active-dot" />
            <circle r="1.9" className="bb-branch-visual__active-core" />
          </g>
        </g>
      </svg>
    </span>
  );
}

