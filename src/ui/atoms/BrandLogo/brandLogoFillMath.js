/**
 * Pure geometry & progress normalization for `BrandLogo` celestial vessel fill.
 *
 * Inside `viewBox="0 0 726 726"`, the actual NexusTavern mark occupies:
 *   X: 112.4 .. 614.3
 *   Y: 103.9 (top) .. 612.5 (bottom)
 * Mapping 0..100% strictly across the glyph's vertical bounds ensures every
 * single percent of progress visibly fills the emblem from bottom to top without
 * dead zones in the viewBox margins.
 */

export const BRAND_LOGO_VIEWBOX_SIZE = 726;
export const BRAND_LOGO_GLYPH_TOP_Y = 102;
export const BRAND_LOGO_GLYPH_BOTTOM_Y = 614;

const EMPTY_CLEARANCE_Y = 8;
const FULL_CLEARANCE_Y = 10;

export function normalizeLogoFillProgress(progress) {
  if (typeof progress === 'number' && Number.isFinite(progress)) {
    const clamped = Math.min(100, Math.max(0, progress));
    return {
      mode: 'determinate',
      percent: clamped,
      ratio: clamped / 100,
    };
  }
  return {
    mode: 'indeterminate',
    percent: null,
    ratio: null,
  };
}

export function computeVesselFillGeometry(progress) {
  const norm = normalizeLogoFillProgress(progress);
  const startY = BRAND_LOGO_GLYPH_BOTTOM_Y + EMPTY_CLEARANCE_Y;
  const endY = BRAND_LOGO_GLYPH_TOP_Y - FULL_CLEARANCE_Y;
  const travel = startY - endY;

  if (norm.mode === 'indeterminate') {
    return {
      mode: 'indeterminate',
      percent: null,
      ratio: null,
      levelY: startY,
      translateY: 0,
      meniscusOpacity: 0.95,
      isComplete: false,
      isEmpty: false,
    };
  }

  const levelY = Number((startY - travel * norm.ratio).toFixed(2));
  const isEmpty = norm.percent <= 0.2;
  const isComplete = norm.percent >= 99.5;

  // Fade the sharp horizon crest smoothly near 0% and 100% so empty is clean
  // and 100% glows as a unified charged emblem.
  let meniscusOpacity = 1;
  if (norm.percent < 4) {
    meniscusOpacity = Number((norm.percent / 4).toFixed(3));
  } else if (norm.percent > 94) {
    meniscusOpacity = Number(Math.max(0, (100 - norm.percent) / 6).toFixed(3));
  }

  return {
    mode: 'determinate',
    percent: norm.percent,
    ratio: norm.ratio,
    levelY,
    translateY: Number((levelY - startY).toFixed(2)),
    meniscusOpacity,
    isComplete,
    isEmpty,
  };
}

/**
 * Advances `currentPercent` smoothly toward `targetPercent` at a readable
 * Genshin-like elemental vessel pace while easing cleanly into the target.
 */
export function stepSmoothLogoProgress(currentPercent, targetPercent, dtMs) {
  const cur = Math.min(100, Math.max(0, Number(currentPercent) || 0));
  const tgt = Math.min(100, Math.max(0, Number(targetPercent) || 0));
  const diff = tgt - cur;
  if (Math.abs(diff) <= 0.15) {
    return tgt;
  }

  const dtSec = Math.min(0.064, Math.max(0.001, (Number(dtMs) || 16.67) / 1000));
  const direction = diff > 0 ? 1 : -1;
  const absDiff = Math.abs(diff);

  // Proportional ease + minimum steady flow (%/sec) so 0 -> 100% visibly glides
  // through the entire emblem in ~0.95s..1.15s instead of snapping in 1 frame.
  const speedPerSec = Math.min(135, Math.max(48, absDiff * 3.6));
  const step = speedPerSec * dtSec;

  if (step >= absDiff) {
    return tgt;
  }
  return Number((cur + direction * step).toFixed(3));
}

