/**
 * Pure scroll-anchoring, velocity runway, and batch-sizing math for seamless
 * upward Tail-First chat pagination (including fast middle-click autoscroll,
 * trackpad inertia, and high-refresh-rate wheel streams).
 */

export const MIN_PREPEND_RUNWAY_PX = 1200;
export const VIEWPORT_RUNWAY_MULTIPLIER = 1.85;
export const VELOCITY_LOOKAHEAD_MS = 420;
export const MAX_VELOCITY_BONUS_PX = 2800;

/**
 * Computes instantaneous smoothed upward scroll velocity in `px/ms` (`>= 0`).
 * Downward motion decays velocity rapidly so resting or downward scrolling
 * never inflates the top runway unnecessarily.
 */
export function computeUpwardScrollVelocity({
  prevScrollTop = 0,
  currentScrollTop = 0,
  prevTimestampMs = 0,
  currentTimestampMs = 0,
  prevVelocityPxPerMs = 0,
} = {}) {
  const dt = Number(currentTimestampMs) - Number(prevTimestampMs);
  const dy = Number(prevScrollTop) - Number(currentScrollTop);

  if (!(dt > 0) || dt > 250) {
    return dy > 0 ? Math.min(6, dy / 16) : 0;
  }

  if (dy <= 0) {
    return prevVelocityPxPerMs > 0.05 ? prevVelocityPxPerMs * 0.35 : 0;
  }

  const instant = Math.min(8, dy / dt);
  return prevVelocityPxPerMs > 0
    ? prevVelocityPxPerMs * 0.4 + instant * 0.6
    : instant;
}

/**
 * Dynamic top runway distance (`scrollTop <= runwayPx`) at which the next older
 * message batch should be mounted into the stream before the user reaches `0`.
 * Scales with viewport height and active upward velocity (e.g. middle-mouse drag).
 */
export function computePrependRunwayPx({
  clientHeight = 720,
  upwardVelocityPxPerMs = 0,
} = {}) {
  const safeHeight = Math.max(320, Number(clientHeight) || 720);
  const baseRunway = Math.max(
    MIN_PREPEND_RUNWAY_PX,
    Math.round(safeHeight * VIEWPORT_RUNWAY_MULTIPLIER),
  );
  const velocityBonus = Math.min(
    MAX_VELOCITY_BONUS_PX,
    Math.max(0, Math.round((Number(upwardVelocityPxPerMs) || 0) * VELOCITY_LOOKAHEAD_MS)),
  );
  return baseRunway + velocityBonus;
}

/**
 * Scales the older-window batch limit up during rapid upward autoscroll so a
 * single commit covers multiple viewports without hitting the ceiling, while
 * keeping normal reading batches compact (`baseLimit`, capped at server max 100).
 */
export function resolveAdaptiveOlderBatchLimit({
  baseLimit = 20,
  upwardVelocityPxPerMs = 0,
} = {}) {
  const cleanBase = Math.max(10, Math.min(100, Math.round(Number(baseLimit) || 20)));
  const v = Number(upwardVelocityPxPerMs) || 0;
  if (v >= 2.2) {
    return Math.min(80, Math.max(cleanBase * 3, 50));
  }
  if (v >= 0.9) {
    return Math.min(60, Math.max(cleanBase * 2, 36));
  }
  return cleanBase;
}

/**
 * Computes the exact live `scrollTop` restoration after prepending older DOM
 * nodes above an existing anchor message element.
 *
 * Unlike `prevScrollTop + (scrollHeight - prevScrollHeight)` captured before an
 * async `fetch`, anchoring against the live DOM `offsetTop` delta and adding it
 * to `liveScrollTop` preserves every pixel the user scrolled while the batch was
 * loading or rendering — eliminating ceiling hits and backward rubber-banding.
 */
export function computeAnchoredPrependScrollTop({
  liveScrollTop = 0,
  anchorPrevOffsetTop = null,
  anchorNextOffsetTop = null,
  prevScrollHeight = 0,
  nextScrollHeight = 0,
} = {}) {
  const currentTop = Math.max(0, Number(liveScrollTop) || 0);

  if (
    typeof anchorPrevOffsetTop === 'number' &&
    typeof anchorNextOffsetTop === 'number' &&
    Number.isFinite(anchorPrevOffsetTop) &&
    Number.isFinite(anchorNextOffsetTop)
  ) {
    const offsetDelta = anchorNextOffsetTop - anchorPrevOffsetTop;
    if (offsetDelta > 0) {
      return currentTop + offsetDelta;
    }
  }

  const heightDiff = (Number(nextScrollHeight) || 0) - (Number(prevScrollHeight) || 0);
  if (heightDiff > 0) {
    return currentTop + heightDiff;
  }

  return currentTop;
}
