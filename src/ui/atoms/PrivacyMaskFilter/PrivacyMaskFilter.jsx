import React from 'react';

/** Shared static privacy surfaces: opaque snippet matte and frosted portraits. */
export function PrivacyMaskFilter() {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: 'absolute', pointerEvents: 'none' }}>
      <defs>
        <filter id="bb-privacy-matte" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feFlood className="bb-privacy-matte__surface" result="surface" />
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch" seed="12" result="noise" />
          <feColorMatrix in="noise" type="saturate" values="0" />
          <feComponentTransfer>
            <feFuncA type="linear" slope="0.07" />
          </feComponentTransfer>
          <feBlend in2="surface" mode="soft-light" />
        </filter>
        <filter id="bb-privacy-matte-selected" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feFlood className="bb-privacy-matte__surface bb-privacy-matte__surface--selected" result="surface" />
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch" seed="12" result="noise" />
          <feColorMatrix in="noise" type="saturate" values="0" />
          <feComponentTransfer>
            <feFuncA type="linear" slope="0.07" />
          </feComponentTransfer>
          <feBlend in2="surface" mode="soft-light" />
        </filter>
        <filter id="bb-privacy-glass" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="14" edgeMode="duplicate" result="portrait" />
          <feFlood className="bb-privacy-glass__surface" result="tint" />
          <feComposite in="tint" in2="portrait" operator="over" result="glass" />
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch" seed="12" result="noise" />
          <feColorMatrix in="noise" type="saturate" values="0" />
          <feComponentTransfer>
            <feFuncA type="linear" slope="0.07" />
          </feComponentTransfer>
          <feBlend in2="glass" mode="soft-light" />
        </filter>
      </defs>
    </svg>
  );
}