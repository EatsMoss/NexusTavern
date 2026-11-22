export const EDGE_SWIPE_ZONE_PX = 22;
export const AXIS_LOCK_SLOP_PX = 8;
export const DEFAULT_DRAWER_WIDTH_PX = 304;
export const OPEN_DISTANCE_RATIO = 0.28;
export const CLOSE_DISTANCE_RATIO = 0.3;
export const FLICK_VELOCITY_PX_PER_MS = 0.42;
export const MIN_FLICK_DISTANCE_PX = 22;

/**
 * Checks whether a touch starting at `clientX` qualifies for a left-edge drawer reveal gesture.
 */
export function canStartEdgeDrawerSwipe({
  clientX = 0,
  edgeZonePx = EDGE_SWIPE_ZONE_PX,
  touchCount = 1,
  isZoomed = false,
  hasBlockingOverlay = false,
} = {}) {
  if (touchCount !== 1 || isZoomed || hasBlockingOverlay) return false;
  return clientX >= 0 && clientX <= edgeZonePx;
}

/**
 * Classifies early pointer/touch movement into `'horizontal'`, `'vertical'`, or `'pending'`.
 */
export function classifyDrawerSwipeAxis(deltaX = 0, deltaY = 0, slopPx = AXIS_LOCK_SLOP_PX) {
  const absX = Math.abs(deltaX);
  const absY = Math.abs(deltaY);
  if (absX < slopPx && absY < slopPx) return 'pending';
  if (absX > absY * 1.2) return 'horizontal';
  return 'vertical';
}

/**
 * Clamps the horizontal translate offset (`[-drawerWidth, 0]`) while dragging the drawer:
 * - When `mode === 'closing'`, starts at `0` and follows negative `deltaX` (with tiny rubber-band > 0).
 * - When `mode === 'opening'`, starts at `-drawerWidth` and follows positive `deltaX` up to `0`.
 */
export function computeDrawerDragTranslateX({
  mode = 'closing',
  deltaX = 0,
  drawerWidth = DEFAULT_DRAWER_WIDTH_PX,
} = {}) {
  const width = Math.max(180, Number(drawerWidth) || DEFAULT_DRAWER_WIDTH_PX);
  if (mode === 'opening') {
    const raw = -width + Math.max(0, deltaX);
    return Math.min(0, Math.max(-width, raw));
  }
  if (deltaX > 0) {
    return 0;
  }
  return Math.max(-width, Math.min(0, deltaX));
}

/**
 * Computes normalized `[0..1]` scrim opacity progress for a given drawer translate offset.
 */
export function computeDrawerOpenProgress(translateX = 0, drawerWidth = DEFAULT_DRAWER_WIDTH_PX) {
  const width = Math.max(180, Number(drawerWidth) || DEFAULT_DRAWER_WIDTH_PX);
  const progress = 1 + Number(translateX || 0) / width;
  return Math.max(0, Math.min(1, progress));
}

/**
 * Decides whether releasing an `'opening'` edge-swipe should commit to opening the drawer.
 */
export function shouldCommitDrawerOpen({
  deltaX = 0,
  velocityX = 0,
  drawerWidth = DEFAULT_DRAWER_WIDTH_PX,
} = {}) {
  const width = Math.max(180, Number(drawerWidth) || DEFAULT_DRAWER_WIDTH_PX);
  const clampedDx = Math.max(0, deltaX);
  if (clampedDx >= width * OPEN_DISTANCE_RATIO) return true;
  if (clampedDx >= MIN_FLICK_DISTANCE_PX && velocityX >= FLICK_VELOCITY_PX_PER_MS) return true;
  return false;
}

/**
 * Decides whether releasing a `'closing'` swipe should dismiss the open drawer.
 */
export function shouldCommitDrawerClose({
  deltaX = 0,
  velocityX = 0,
  drawerWidth = DEFAULT_DRAWER_WIDTH_PX,
} = {}) {
  const width = Math.max(180, Number(drawerWidth) || DEFAULT_DRAWER_WIDTH_PX);
  const pullLeft = Math.max(0, -deltaX);
  if (pullLeft >= width * CLOSE_DISTANCE_RATIO) return true;
  if (pullLeft >= MIN_FLICK_DISTANCE_PX && velocityX <= -FLICK_VELOCITY_PX_PER_MS) return true;
  return false;
}
