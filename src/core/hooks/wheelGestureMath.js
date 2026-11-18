/**
 * Pure cross-browser WheelEvent & Precision Touchpad / Trackpad gesture physics helpers.
 * Normalizes Firefox line/page deltaModes, separates 2-finger touchpad pan vs pinch-zoom vs
 * discrete mouse wheel, and computes smooth exponential zoom without 120Hz rocket-scaling.
 */

export const DOM_DELTA_PIXEL = 0;
export const DOM_DELTA_LINE = 1;
export const DOM_DELTA_PAGE = 2;

export const WHEEL_LINE_HEIGHT_PX = 20;
export const WHEEL_PAGE_SIZE_PX = 800;
export const DISCRETE_MOUSE_WHEEL_MIN_PX = 48;
export const TOUCHPAD_PAN_STREAM_GAP_MS = 160;

const WHEEL_ZOOM_SENSITIVITY = 0.00115;
const WHEEL_ZOOM_MAX_DELTA_PX = 160;
const LINE_MODE_ZOOM_MULTIPLIER = 1.65;

const PINCH_ZOOM_SENSITIVITY = 0.0065;
const PINCH_ZOOM_MAX_DELTA_PX = 24;

function cleanZero(n) {
  if (!Number.isFinite(n) || n === 0) return 0;
  return n;
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function resolveEventTimestampMs(event) {
  const ts = Number(event?.timeStamp);
  return Number.isFinite(ts) && ts > 0 ? ts : Date.now();
}

/**
 * Normalizes raw `WheelEvent` deltas into CSS pixels (`0` = px, `1` = lines * 20px, `2` = pageSize).
 */
export function normalizeWheelDeltas(
  event,
  {
    lineHeightPx = WHEEL_LINE_HEIGHT_PX,
    pageWidthPx = WHEEL_PAGE_SIZE_PX,
    pageHeightPx = WHEEL_PAGE_SIZE_PX,
  } = {},
) {
  const rawDx = cleanZero(Number(event?.deltaX));
  const rawDy = cleanZero(Number(event?.deltaY));
  const modeRaw = Number(event?.deltaMode);
  const deltaMode =
    modeRaw === DOM_DELTA_LINE || modeRaw === DOM_DELTA_PAGE ? modeRaw : DOM_DELTA_PIXEL;

  const scaleX =
    deltaMode === DOM_DELTA_LINE
      ? lineHeightPx
      : deltaMode === DOM_DELTA_PAGE
        ? pageWidthPx
        : 1;
  const scaleY =
    deltaMode === DOM_DELTA_LINE
      ? lineHeightPx
      : deltaMode === DOM_DELTA_PAGE
        ? pageHeightPx
        : 1;

  return {
    dx: cleanZero(rawDx * scaleX),
    dy: cleanZero(rawDy * scaleY),
    rawDx,
    rawDy,
    deltaMode,
    ctrlKey: Boolean(event?.ctrlKey),
    metaKey: Boolean(event?.metaKey),
    shiftKey: Boolean(event?.shiftKey),
    altKey: Boolean(event?.altKey),
  };
}

/**
 * Mutable gesture continuity tracker (`useRef`) to keep fast two-finger touchpad flicks in `pan`.
 */
export function createWheelGestureTracker() {
  return {
    lastPanTimeMs: -Infinity,
  };
}

/**
 * Classifies a `WheelEvent` into `'pinch-zoom'`, `'trackpad-pan'`, or `'mouse-wheel'`.
 */
export function classifyWheelGesture(event, tracker = null) {
  const norm = normalizeWheelDeltas(event);

  if (norm.ctrlKey || norm.metaKey) {
    if (tracker) tracker.lastPanTimeMs = -Infinity;
    return 'pinch-zoom';
  }

  if (norm.shiftKey && (norm.dx !== 0 || norm.dy !== 0)) {
    return 'trackpad-pan';
  }

  const nowMs = resolveEventTimestampMs(event);

  if (norm.deltaMode === DOM_DELTA_LINE || norm.deltaMode === DOM_DELTA_PAGE) {
    if (norm.dy === 0 && norm.dx !== 0) return 'trackpad-pan';
    if (tracker) tracker.lastPanTimeMs = -Infinity;
    return 'mouse-wheel';
  }

  const hasActivePanStream =
    Boolean(tracker) &&
    Number.isFinite(tracker.lastPanTimeMs) &&
    nowMs >= tracker.lastPanTimeMs &&
    nowMs - tracker.lastPanTimeMs <= TOUCHPAD_PAN_STREAM_GAP_MS;

  const isTouchpadLikePixelDelta =
    Math.abs(norm.dx) > 0 ||
    (Math.abs(norm.dy) > 0 && Math.abs(norm.dy) < DISCRETE_MOUSE_WHEEL_MIN_PX);

  if (hasActivePanStream || isTouchpadLikePixelDelta) {
    if (tracker) tracker.lastPanTimeMs = nowMs;
    return 'trackpad-pan';
  }

  if (tracker) tracker.lastPanTimeMs = -Infinity;
  return 'mouse-wheel';
}

/**
 * Exponential smooth zoom multiplier `Math.exp(-clampedDeltaY * sensitivity)`.
 */
export function computeSmoothWheelZoomFactor(
  pixelDeltaY,
  { isPinch = false, deltaMode = DOM_DELTA_PIXEL, sensitivity } = {},
) {
  const dy = cleanZero(Number(pixelDeltaY));
  if (dy === 0) return 1;

  const scaledDy = deltaMode === DOM_DELTA_LINE ? dy * LINE_MODE_ZOOM_MULTIPLIER : dy;
  if (isPinch) {
    const k =
      Number.isFinite(sensitivity) && sensitivity > 0 ? sensitivity : PINCH_ZOOM_SENSITIVITY;
    const clampedDy = clamp(scaledDy, -PINCH_ZOOM_MAX_DELTA_PX, PINCH_ZOOM_MAX_DELTA_PX);
    return Math.exp(-clampedDy * k);
  }

  const k =
    Number.isFinite(sensitivity) && sensitivity > 0 ? sensitivity : WHEEL_ZOOM_SENSITIVITY;
  const clampedDy = clamp(scaledDy, -WHEEL_ZOOM_MAX_DELTA_PX, WHEEL_ZOOM_MAX_DELTA_PX);
  return Math.exp(-clampedDy * k);
}

/**
 * Computes the next clamped zoom value using `currentZoom * Math.exp(-clampedDeltaY * sensitivity)`.
 */
export function computeSmoothWheelZoom(
  currentZoom,
  pixelDeltaY,
  {
    minZoom = 0.1,
    maxZoom = 4,
    sensitivity,
    isPinch = false,
    deltaMode = DOM_DELTA_PIXEL,
    precision = 4,
  } = {},
) {
  const safeCurrent = clamp(Number(currentZoom) || 1, minZoom, maxZoom);
  const factor = computeSmoothWheelZoomFactor(pixelDeltaY, {
    isPinch,
    deltaMode,
    sensitivity,
  });
  const rawNext = clamp(safeCurrent * factor, minZoom, maxZoom);
  return Number(rawNext.toFixed(precision));
}

/**
 * Resolves horizontal `scrollLeft` translation for `ChipScrollStrip`.
 * Returns `0` for native horizontal swipes, two-finger vertical touchpad scrolling, or strip edges.
 */
export function resolveHorizontalStripWheelDelta(
  event,
  { scrollLeft = 0, scrollWidth = 0, clientWidth = 0 } = {},
  tracker = null,
) {
  const maxScroll = Math.max(0, Number(scrollWidth) - Number(clientWidth));
  if (maxScroll <= 1) return 0;

  const norm = normalizeWheelDeltas(event, {
    pageWidthPx: clientWidth > 0 ? clientWidth : WHEEL_PAGE_SIZE_PX,
  });
  if (norm.ctrlKey || norm.metaKey) return 0;

  if (Math.abs(norm.dx) >= Math.abs(norm.dy)) {
    if (norm.deltaMode === DOM_DELTA_PIXEL && Math.abs(norm.dx) > 0 && tracker) {
      tracker.lastPanTimeMs = resolveEventTimestampMs(event);
    }
    return 0;
  }

  if (norm.dy === 0) return 0;

  const shouldTranslate =
    norm.shiftKey || classifyWheelGesture(event, tracker) === 'mouse-wheel';
  if (!shouldTranslate) return 0;

  const curLeft = Math.max(0, Number(scrollLeft) || 0);
  if (norm.dy < 0 && curLeft <= 0.5) return 0;
  if (norm.dy > 0 && curLeft >= maxScroll - 0.5) return 0;

  return norm.dy;
}

export const STREAM_DETACH_UPWARD_THRESHOLD_PX = 6;
export const STREAM_MANUAL_PIN_GUARD_MS = 260;
const STREAM_UPWARD_ACCUM_WINDOW_MS = 180;

/**
 * Mutable state for filtering subpixel touchpad jitter and inertial tails in `ChatViewport`.
 */
export function createStreamWheelDetachState() {
  return {
    upwardAccumPx: 0,
    lastUpwardTimeMs: -Infinity,
    manualPinTimeMs: -Infinity,
  };
}

/**
 * Decides whether a `WheelEvent` inside `ChatViewport` represents a deliberate user upward scroll
 * that should detach live streaming auto-scroll:
 * - Ignores `ctrlKey`/`metaKey` accessibility pinch-zoom;
 * - Ignores horizontal swipes (`|dx| > |dy| * 1.15`);
 * - Suppresses residual touchpad inertia (`deltaMode === 0 && |dy| < 48`) for ~260ms right after
 *   clicking `Scroll to latest message`, while still honoring discrete physical mouse wheel notches;
 * - Accumulates subtle upward touchpad deltas within 180ms so subpixel tap jitter (`-0.3..-3px`)
 *   never breaks auto-scroll, while real two-finger upward scrolling (`>= 6px`) detaches immediately.
 */
export function shouldDetachStreamOnWheel(event, state = null) {
  const norm = normalizeWheelDeltas(event);
  if (norm.ctrlKey || norm.metaKey) return false;

  const nowMs = resolveEventTimestampMs(event);

  if (norm.dy >= 0) {
    if (state) {
      state.upwardAccumPx = 0;
    }
    return false;
  }

  if (Math.abs(norm.dx) > Math.abs(norm.dy) * 1.15) {
    return false;
  }

  const absUpPx = Math.abs(norm.dy);
  const isDiscreteMouseNotch =
    norm.deltaMode !== DOM_DELTA_PIXEL || absUpPx >= DISCRETE_MOUSE_WHEEL_MIN_PX;

  if (
    state &&
    Number.isFinite(state.manualPinTimeMs) &&
    nowMs >= state.manualPinTimeMs &&
    nowMs - state.manualPinTimeMs < STREAM_MANUAL_PIN_GUARD_MS &&
    !isDiscreteMouseNotch
  ) {
    state.upwardAccumPx = 0;
    return false;
  }

  if (isDiscreteMouseNotch || !state) {
    if (state) {
      state.upwardAccumPx = 0;
      state.lastUpwardTimeMs = nowMs;
    }
    return absUpPx >= STREAM_DETACH_UPWARD_THRESHOLD_PX;
  }

  if (
    !Number.isFinite(state.lastUpwardTimeMs) ||
    nowMs < state.lastUpwardTimeMs ||
    nowMs - state.lastUpwardTimeMs > STREAM_UPWARD_ACCUM_WINDOW_MS
  ) {
    state.upwardAccumPx = 0;
  }

  state.upwardAccumPx += absUpPx;
  state.lastUpwardTimeMs = nowMs;

  if (state.upwardAccumPx >= STREAM_DETACH_UPWARD_THRESHOLD_PX) {
    state.upwardAccumPx = 0;
    return true;
  }

  return false;
}
