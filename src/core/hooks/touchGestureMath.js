/**
 * Pure touch & pointer gesture physics helpers for:
 * 1. Differentiating mouse vs touch/pen Drag & Drop (instant drag-handle vs 240ms long-press
 *    that yields cleanly to native vertical scrolling).
 * 2. Two-finger Pinch-to-Zoom + Pan camera math around the live pinch midpoint.
 */

export const TOUCH_LONG_PRESS_MS = 240;
export const MOUSE_DRAG_THRESHOLD_PX = 6;
export const TOUCH_HANDLE_THRESHOLD_PX = 3;
export const TOUCH_SCROLL_CANCEL_SLOP_PX = 9;
export const TIMELINE_COMPACT_PREVIEW_MAX_W = 900;

export function isTouchLikePointer(pointerType) {
  return pointerType === 'touch' || pointerType === 'pen';
}

/**
 * Determines how a pointerdown event should initiate a reorder/drag gesture:
 * - `'threshold'` — mouse pointer: start as soon as pointer moves >= threshold px
 * - `'handle'`    — touch/pen on an explicit grip handle (`touch-action: none`): start immediately on move + haptic
 * - `'long-press'`— touch/pen on card/row body: wait `240ms` stationary; cancel immediately if finger scrolls > 9px
 */
export function resolvePointerDragMode({ pointerType = 'mouse', onHandle = false } = {}) {
  if (!isTouchLikePointer(pointerType)) {
    return 'threshold';
  }
  return onHandle ? 'handle' : 'long-press';
}

export function shouldCancelLongPressOnMove(dx, dy, slopPx = TOUCH_SCROLL_CANCEL_SLOP_PX) {
  return Math.hypot(dx, dy) > slopPx;
}

export function triggerDragHaptic(durationMs = 10) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Ignore environments where Vibration API is blocked or unsupported
  }
}

/**
 * Installs a non-passive `touchmove` + `contextmenu` listener from `pointerdown` onward.
 * While `isActive()` returns `false`, `touchmove` is NOT prevented so native 60/120fps scrolling
 * works freely. Once `240ms` long-press (or grip handle) flips `isActive()` to `true`,
 * subsequent `touchmove` events call `preventDefault()` so mobile browsers do not hijack
 * the drag into a `pointercancel` or open a long-press context menu.
 */
export function installTouchDragGuard(isActive) {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const onTouchMove = (ev) => {
    if (isActive() && ev.cancelable) {
      ev.preventDefault();
    }
  };

  const onContextMenu = (ev) => {
    if (isActive()) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  };

  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('contextmenu', onContextMenu, true);

  return () => {
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('contextmenu', onContextMenu, true);
  };
}

/**
 * Swallows the single synthetic `click` event emitted by browsers right after a completed drag
 * or long-press release so dropping an item does not accidentally open/select it.
 */
export function swallowNextSyntheticClick(timeoutMs = 90) {
  if (typeof window === 'undefined') return;
  const blocker = (clickEv) => {
    clickEv.preventDefault();
    clickEv.stopPropagation();
    window.removeEventListener('click', blocker, true);
  };
  window.addEventListener('click', blocker, true);
  setTimeout(() => {
    window.removeEventListener('click', blocker, true);
  }, timeoutMs);
}

/**
 * Captures the world-space anchor under the midpoint between two active touch pointers
 * at the start of a pinch gesture (or whenever pointer pair membership changes).
 */
export function computePinchAnchor(
  p1,
  p2,
  viewportLeft = 0,
  viewportTop = 0,
  camera = { x: 0, y: 0, zoom: 1 },
) {
  const midX = (p1.x + p2.x) / 2 - viewportLeft;
  const midY = (p1.y + p2.y) / 2 - viewportTop;
  const startDist = Math.max(12, Math.hypot(p2.x - p1.x, p2.y - p1.y));
  const safeZoom = Math.max(0.05, Number(camera.zoom) || 1);

  return {
    startDist,
    startZoom: safeZoom,
    worldX: (midX - (Number(camera.x) || 0)) / safeZoom,
    worldY: (midY - (Number(camera.y) || 0)) / safeZoom,
  };
}

/**
 * Computes the next `{ x, y, zoom }` camera transform for a two-finger pinch + pan update,
 * keeping `anchor.worldX, anchor.worldY` pinned directly beneath the live finger midpoint.
 */
export function computePinchCameraUpdate(
  p1,
  p2,
  viewportLeft = 0,
  viewportTop = 0,
  anchor,
  minZoom = 0.17,
  maxZoom = 2.0,
) {
  if (!anchor) {
    return { x: 0, y: 0, zoom: 1 };
  }
  const midX = (p1.x + p2.x) / 2 - viewportLeft;
  const midY = (p1.y + p2.y) / 2 - viewportTop;
  const curDist = Math.max(12, Math.hypot(p2.x - p1.x, p2.y - p1.y));
  const scaleRatio = curDist / Math.max(12, anchor.startDist);
  const rawZoom = anchor.startZoom * scaleRatio;
  const nextZoom = Number(Math.max(minZoom, Math.min(maxZoom, rawZoom)).toFixed(3));

  return {
    x: midX - anchor.worldX * nextZoom,
    y: midY - anchor.worldY * nextZoom,
    zoom: nextZoom,
  };
}
