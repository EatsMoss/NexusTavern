/**
 * Pure geometry helpers for M3 `FloatingPortraitCard`:
 * - Natural aspect-ratio normalization (`width / height`)
 * - Viewport-aware proportional size bounds (`minWidth..maxWidth`, `minHeight..maxHeight`)
 * - Initial smart placement next to clicked chat portraits
 * - Reachability clamping so the card and its top-right close button never get lost off-screen
 * - Anchored opposite-corner position math when resizing from any corner
 */

export const DEFAULT_PORTRAIT_ASPECT_RATIO = 2 / 3;
export const MIN_PORTRAIT_ASPECT_RATIO = 0.35;
export const MAX_PORTRAIT_ASPECT_RATIO = 2.8;

export const FLOATING_PORTRAIT_DEFAULT_WIDTH = 280;
export const FLOATING_PORTRAIT_MIN_WIDTH = 136;
export const FLOATING_PORTRAIT_MAX_WIDTH = 960;
export const FLOATING_PORTRAIT_EDGE_PADDING = 16;
export const FLOATING_PORTRAIT_VISIBLE_MARGIN = 64;

export function normalizePortraitAspectRatio(rawRatio, fallback = DEFAULT_PORTRAIT_ASPECT_RATIO) {
  const num = Number(rawRatio);
  if (!Number.isFinite(num) || num <= 0) {
    const fb = Number(fallback);
    return Number.isFinite(fb) && fb > 0 ? fb : DEFAULT_PORTRAIT_ASPECT_RATIO;
  }
  return Math.max(MIN_PORTRAIT_ASPECT_RATIO, Math.min(MAX_PORTRAIT_ASPECT_RATIO, num));
}

export function resolvePortraitAspectFromNatural(naturalWidth, naturalHeight) {
  const nw = Number(naturalWidth);
  const nh = Number(naturalHeight);
  if (!Number.isFinite(nw) || !Number.isFinite(nh) || nw <= 0 || nh <= 0) {
    return DEFAULT_PORTRAIT_ASPECT_RATIO;
  }
  return normalizePortraitAspectRatio(nw / nh);
}

/**
 * Computes viewport-safe proportional size bounds for a given `aspectRatio`.
 */
export function resolveFloatingPortraitBounds({
  aspectRatio = DEFAULT_PORTRAIT_ASPECT_RATIO,
  minWidth = FLOATING_PORTRAIT_MIN_WIDTH,
  maxWidth = FLOATING_PORTRAIT_MAX_WIDTH,
  viewportWidth = 1280,
  viewportHeight = 800,
  edgePadding = FLOATING_PORTRAIT_EDGE_PADDING,
} = {}) {
  const ratio = normalizePortraitAspectRatio(aspectRatio);
  const vw = Math.max(280, Number(viewportWidth) || 1280);
  const vh = Math.max(240, Number(viewportHeight) || 800);
  const pad = Math.max(8, Number(edgePadding) || FLOATING_PORTRAIT_EDGE_PADDING);

  const availW = Math.max(120, vw - pad * 2);
  const availH = Math.max(140, vh - pad * 2);

  const maxByHeightW = Math.floor(availH * ratio);
  const resolvedMaxW = Math.max(
    96,
    Math.min(Number(maxWidth) || FLOATING_PORTRAIT_MAX_WIDTH, availW, maxByHeightW),
  );
  const resolvedMinW = Math.min(
    resolvedMaxW,
    Math.max(96, Math.round(Number(minWidth) || FLOATING_PORTRAIT_MIN_WIDTH)),
  );

  const resolvedMinH = Math.max(96, Math.round(resolvedMinW / ratio));
  const resolvedMaxH = Math.max(resolvedMinH, Math.round(resolvedMaxW / ratio));

  return {
    aspectRatio: ratio,
    minWidth: resolvedMinW,
    maxWidth: resolvedMaxW,
    minHeight: resolvedMinH,
    maxHeight: resolvedMaxH,
  };
}

/**
 * Computes an aspect-locked `{ width, height }` box from a desired width.
 */
export function computeProportionalPortraitSize(
  desiredWidth = FLOATING_PORTRAIT_DEFAULT_WIDTH,
  bounds = resolveFloatingPortraitBounds(),
) {
  const ratio = normalizePortraitAspectRatio(bounds?.aspectRatio);
  const minW = Number(bounds?.minWidth) || FLOATING_PORTRAIT_MIN_WIDTH;
  const maxW = Math.max(minW, Number(bounds?.maxWidth) || FLOATING_PORTRAIT_MAX_WIDTH);
  const rawW = Number(desiredWidth);
  const safeW = Number.isFinite(rawW) ? rawW : FLOATING_PORTRAIT_DEFAULT_WIDTH;
  const width = Math.max(minW, Math.min(maxW, Math.round(safeW)));
  const height = Math.max(1, Math.round(width / ratio));
  return { width, height };
}

/**
 * Clamps `(x, y)` so the card can be placed freely anywhere on screen while keeping
 * its top region and close button reachable inside the viewport.
 */
export function clampFloatingPortraitPosition({
  x = 0,
  y = 0,
  width = FLOATING_PORTRAIT_DEFAULT_WIDTH,
  height = 420,
  viewportWidth = 1280,
  viewportHeight = 800,
  visibleMargin = FLOATING_PORTRAIT_VISIBLE_MARGIN,
} = {}) {
  const vw = Math.max(280, Number(viewportWidth) || 1280);
  const vh = Math.max(240, Number(viewportHeight) || 800);
  const w = Math.max(64, Number(width) || FLOATING_PORTRAIT_DEFAULT_WIDTH);
  const h = Math.max(64, Number(height) || 420);
  const margin = Math.min(
    w,
    Math.max(44, Number(visibleMargin) || FLOATING_PORTRAIT_VISIBLE_MARGIN),
  );

  const safeMinX = Math.max(-w + margin, -w + 56);
  const safeMaxX = vw - margin;
  const safeMinY = 8;
  const safeMaxY = Math.max(safeMinY, vh - Math.min(h, margin));

  const rawX = Number.isFinite(Number(x)) ? Number(x) : FLOATING_PORTRAIT_EDGE_PADDING;
  const rawY = Number.isFinite(Number(y)) ? Number(y) : 56;

  return {
    x: Math.round(Math.max(safeMinX, Math.min(safeMaxX, rawX))),
    y: Math.round(Math.max(safeMinY, Math.min(safeMaxY, rawY))),
  };
}

/**
 * Computes anchored `(x, y, width, height)` during corner resize so the opposite corner
 * stays stationary in viewport coordinates.
 */
export function applyAnchoredCornerResize({
  corner = 'bottom-right',
  origin,
  nextSize,
  viewportWidth = 1280,
  viewportHeight = 800,
}) {
  const startX = Number(origin?.x) || 0;
  const startY = Number(origin?.y) || 0;
  const startW = Number(origin?.width) || nextSize.width;
  const startH = Number(origin?.height) || nextSize.height;

  const width = Math.max(1, Math.round(Number(nextSize?.width) || startW));
  const height = Math.max(1, Math.round(Number(nextSize?.height) || startH));

  const x = String(corner).endsWith('left') ? startX + startW - width : startX;
  const y = String(corner).startsWith('top') ? startY + startH - height : startY;

  const clamped = clampFloatingPortraitPosition({
    x,
    y,
    width,
    height,
    viewportWidth,
    viewportHeight,
  });

  return {
    x: clamped.x,
    y: clamped.y,
    width,
    height,
  };
}

/**
 * Computes initial spawn coordinates near the clicked avatar rect (or centered on mobile),
 * keeping the entire floating card cleanly inside the viewport on first open.
 */
export function computeInitialFloatingPlacement({
  anchorRect = null,
  width = FLOATING_PORTRAIT_DEFAULT_WIDTH,
  height = 420,
  viewportWidth = 1280,
  viewportHeight = 800,
  edgePadding = FLOATING_PORTRAIT_EDGE_PADDING,
} = {}) {
  const vw = Math.max(280, Number(viewportWidth) || 1280);
  const vh = Math.max(240, Number(viewportHeight) || 800);
  const pad = Math.max(8, Number(edgePadding) || FLOATING_PORTRAIT_EDGE_PADDING);
  const topSafe = Math.max(pad, 54);

  let targetX = Math.round((vw - width) / 2);
  let targetY = Math.round(Math.max(topSafe, (vh - height) / 2));

  if (
    anchorRect &&
    Number.isFinite(Number(anchorRect.left)) &&
    Number.isFinite(Number(anchorRect.top)) &&
    vw >= 640
  ) {
    const aLeft = Number(anchorRect.left);
    const aRight = Number(anchorRect.right ?? aLeft + 80);
    const aTop = Number(anchorRect.top);
    const gap = 14;

    if (aLeft - gap - width >= pad) {
      targetX = Math.round(aLeft - gap - width);
    } else if (aRight + gap + width <= vw - pad) {
      targetX = Math.round(aRight + gap);
    } else {
      targetX = Math.round(Math.max(pad, Math.min(vw - width - pad, aRight + gap)));
    }

    targetY = Math.round(aTop - 8);
  }

  const maxFullX = Math.max(pad, vw - width - pad);
  const maxFullY = Math.max(topSafe, vh - height - pad);

  return {
    x: Math.round(Math.max(pad, Math.min(maxFullX, targetX))),
    y: Math.round(Math.max(topSafe, Math.min(maxFullY, targetY))),
  };
}

